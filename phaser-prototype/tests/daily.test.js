import test from "node:test";
import assert from "node:assert/strict";
import worker, { seedForDay, seedForSession } from "../cloudflare/worker.js";
import { stageFor } from "../src/levels.js";
import { dayEnd, dayKey, dayLabel, dayStart, isDayKey, isDayOpen, msUntilNextDay, nextDay, previousDay, utcDayKey } from "../src/daily.js";
import { ORIGIN, RATE_LIMIT_SALT, SESSION_SECRET, hmacHex, installCacheStub as installCache, makeEnv, playRun } from "./helpers/worker-env.js";

/* ---------- What "today" is ---------- */

const H = 60 * 60 * 1000;

test("a day is the player's own date, changing at their midnight", () => {
  const turkey = 180, newYork = -300, kiribati = 840;
  assert.equal(dayKey(Date.parse("2026-10-22T20:59:59Z"), turkey), "2026-10-22");
  assert.equal(dayKey(Date.parse("2026-10-22T21:00:00Z"), turkey), "2026-10-23");
  assert.equal(dayKey(Date.parse("2026-10-23T03:00:00Z"), newYork), "2026-10-22", "still the evening before in New York");
  assert.equal(dayKey(Date.parse("2026-10-22T10:00:00Z"), kiribati), "2026-10-23", "already tomorrow in Kiribati");
  assert.equal(dayKey(Date.parse("2026-12-31T21:00:00Z"), turkey), "2027-01-01");
  const now = Date.now();
  assert.equal(dayKey(now), dayKey(now, -new Date(now).getTimezoneOffset()), "by default, this device's clock");
  assert.equal(utcDayKey(Date.parse("2026-10-22T23:59:59Z")), "2026-10-22");
});

test("a day is open from its first midnight on Earth (UTC+14) to its last (UTC-12)", () => {
  assert.equal(new Date(dayStart("2026-10-22")).toISOString(), "2026-10-21T10:00:00.000Z");
  assert.equal(new Date(dayEnd("2026-10-22")).toISOString(), "2026-10-23T12:00:00.000Z");
  assert.equal(isDayOpen("2026-10-22", dayStart("2026-10-22") - 1), false);
  assert.equal(isDayOpen("2026-10-22", dayStart("2026-10-22")), true);
  assert.equal(isDayOpen("2026-10-22", dayEnd("2026-10-22") - 1), true);
  assert.equal(isDayOpen("2026-10-22", dayEnd("2026-10-22")), false);
  assert.equal(isDayOpen("nonsense", Date.now()), false);
  for (const offset of [-720, -300, 0, 180, 540, 840]) {
    assert.equal(isDayOpen(dayKey(Date.now(), offset)), true, `the player's today at UTC${offset / 60}`);
  }
});

test("the next and the previous day, and the wait for the next garden on the player's clock", () => {
  assert.equal(nextDay("2026-10-31"), "2026-11-01");
  assert.equal(previousDay("2026-03-01"), "2026-02-28");
  assert.equal(previousDay("2027-01-01"), "2026-12-31");
  assert.equal(msUntilNextDay(Date.parse("2026-10-22T20:00:00Z"), 180), H, "an hour before midnight in Turkey");
  assert.equal(msUntilNextDay(Date.parse("2026-10-22T20:00:00Z"), -300), 9 * H, "nine hours before midnight in New York");
});

test("only a real date is a day", () => {
  assert.equal(isDayKey("2026-10-22"), true);
  for (const bad of ["2026-13-01", "2026-02-30", "26-10-22", "2026-10-22T00", "", null, 20261022]) {
    assert.equal(isDayKey(bad), false, String(bad));
  }
});

test("a day is shown in the player's language", () => {
  assert.match(dayLabel("2026-10-22", "en"), /22/);
  assert.match(dayLabel("2026-10-22", "tr"), /22/);
  assert.notEqual(dayLabel("2026-10-22", "en"), dayLabel("2026-10-22", "tr"));
});

/* ---------- The Worker ---------- */

const ctx = { waitUntil() {} };

// A signed session for a day, issued `ageMs` ago (old enough to pass the timing checks).
async function dailySession(day = utcDayKey(), ageMs = 30 * 60 * 1000) {
  const sid = crypto.randomUUID();
  const iat = Date.now() - ageMs;
  return { sid, iat, daily: day, sig: await hmacHex(SESSION_SECRET, `${sid}.${iat}.daily.${day}`) };
}

async function submission(session, overrides = {}) {
  const seed = await seedForDay(SESSION_SECRET, session.daily);
  const run = playRun(seed);
  return {
    playerName: "Mira", score: run.score, maxTile: run.maxTile, bestCombo: run.bestCombo, comboRules: 2,
    reachedStage: stageFor(run.maxTile), moves: run.moves, deviceId: crypto.randomUUID(), session, ...overrides
  };
}

const post = (env, path, body, agent = "daily-test") => worker.fetch(new Request(`${ORIGIN}${path}`, {
  method: "POST", headers: { origin: ORIGIN, "content-type": "application/json", "user-agent": agent }, body: body === undefined ? undefined : JSON.stringify(body)
}), env, ctx);
const get = (env, path) => worker.fetch(new Request(`${ORIGIN}${path}`, { headers: { "user-agent": "daily-test" } }), env, ctx);

test("today's garden hands everyone the same seed, which a normal game does not", async () => {
  installCache();
  const env = makeEnv();
  const a = await (await post(env, "/api/session?mode=daily", undefined, "a")).json();
  const b = await (await post(env, "/api/session?mode=daily", undefined, "b")).json();
  assert.equal(a.daily, utcDayKey(), "an old app that names no day gets the UTC day");
  assert.equal(a.seed, b.seed, "same seed for everyone");
  assert.notEqual(a.sid, b.sid, "but separate sessions");
  assert.equal(a.seed, await seedForDay(SESSION_SECRET, utcDayKey()));
  const normal = await (await post(env, "/api/session", undefined, "c")).json();
  assert.equal(normal.daily, undefined);
  assert.equal(normal.seed, await seedForSession(SESSION_SECRET, normal.sid));
  assert.notEqual(await seedForDay(SESSION_SECRET, "2026-10-22"), await seedForDay(SESSION_SECRET, "2026-10-23"), "a new seed every day");
});

test("a finished daily run goes on today's board, and only there", async () => {
  installCache();
  const env = makeEnv();
  const body = await submission(await dailySession());
  const response = await post(env, "/api/leaderboard", body);
  assert.equal(response.status, 201, await response.clone().text());
  assert.equal((await response.json()).daily, utcDayKey());

  const board = await (await get(env, "/api/leaderboard?period=daily")).json();
  assert.equal(board.day, utcDayKey());
  assert.equal(board.entries.length, 1);
  assert.equal(board.entries[0].score, body.score);
  const allTime = await (await get(env, "/api/leaderboard")).json();
  assert.equal(allTime.entries.length, 0, "everyone knew the seed, so it stays off the other boards");

  const me = await (await get(env, `/api/leaderboard/me?period=daily&device=${body.deviceId}`)).json();
  assert.equal(me.rank, 1);
  assert.equal(me.total, 1);
});

test("a device's first daily run counts; a second one that day is refused", async () => {
  installCache();
  const env = makeEnv();
  const first = await submission(await dailySession());
  assert.equal((await post(env, "/api/leaderboard", first)).status, 201);
  const second = await submission(await dailySession(), { deviceId: first.deviceId });
  const response = await post(env, "/api/leaderboard", second);
  assert.equal(response.status, 409);
  assert.equal((await response.json()).code, "daily_already_played");
  // Another device can still play.
  assert.equal((await post(env, "/api/leaderboard", await submission(await dailySession()), "other")).status, 201);
});

test("a daily session cannot be moved to another day or reused, and expires after its day", async () => {
  installCache();
  const env = makeEnv();
  const session = await dailySession();
  const moved = await submission({ ...session, daily: nextDay(session.daily) });
  assert.equal((await post(env, "/api/leaderboard", moved)).status, 400, "the signature covers the day");

  const old = await submission(await dailySession("2020-01-01"));
  assert.equal((await post(env, "/api/leaderboard", old)).status, 400, "long past its day");

  const body = await submission(session);
  assert.equal((await post(env, "/api/leaderboard", body)).status, 201);
  assert.equal((await post(env, "/api/leaderboard", { ...body, deviceId: crypto.randomUUID() })).status, 400, "a session is used once");
});

test("a daily run that does not match its seed is refused like any other", async () => {
  installCache();
  const env = makeEnv();
  const body = await submission(await dailySession());
  const response = await post(env, "/api/leaderboard", { ...body, score: body.score + 4 });
  assert.equal(response.status, 400);
});

test("yesterday's garden can still be sent a while after midnight", async () => {
  installCache();
  const env = makeEnv();
  // A run of yesterday's garden finished just now (within the grace period after midnight).
  const yesterday = previousDay(utcDayKey());
  if (Date.now() - dayEnd(yesterday) < 12 * 60 * 60 * 1000) {
    const response = await post(env, "/api/leaderboard", await submission(await dailySession(yesterday)));
    assert.equal(response.status, 201);
  }
});

test("the board is not offered before its table exists, and old days are trimmed", async () => {
  installCache();
  const env = makeEnv();
  const insert = env.DB.sqlite.prepare("INSERT INTO daily_scores (day, device_id, player_name, score, max_tile, best_combo, reached_stage, created_at) VALUES (?, ?, 'Mira', 10, 8, 0, 1, 'x')");
  insert.run("2020-01-01", crypto.randomUUID());
  insert.run(utcDayKey(), crypto.randomUUID());
  await worker.scheduled({}, env, { waitUntil: promise => promise });
  await new Promise(resolve => setTimeout(resolve, 10));
  const days = env.DB.sqlite.prepare("SELECT day FROM daily_scores").all().map(row => row.day);
  assert.deepEqual(days, [utcDayKey()]);

  env.DB.sqlite.exec("DROP TABLE daily_scores");
  installCache();
  assert.equal((await get(env, "/api/leaderboard?period=daily")).status, 503);
});

test("a player anywhere gets the garden of their own date, and only a date open somewhere on Earth", async () => {
  installCache();
  const env = makeEnv();
  for (const offset of [-720, 840]) {
    const day = dayKey(Date.now(), offset);
    const issued = await (await post(env, `/api/session?mode=daily&day=${day}`, undefined, `tz${offset}`)).json();
    assert.equal(issued.daily, day);
    assert.equal(issued.seed, await seedForDay(SESSION_SECRET, day));
  }
  for (const day of [nextDay(nextDay(utcDayKey())), "2020-01-01", "2026-02-30", "soon"]) {
    const refused = await post(env, `/api/session?mode=daily&day=${day}`, undefined, `bad-${day}`);
    assert.equal(refused.status, 400, day);
    assert.equal((await refused.json()).code, "day_not_open", day);
  }
});

test("each date has its own board, and a new score shows on its own date's board at once", async () => {
  installCache();
  const env = makeEnv();
  const early = dayKey(Date.now(), 840);
  const late = dayKey(Date.now(), -720);
  const board = async day => (await (await get(env, `/api/leaderboard?period=daily&day=${day}`)).json());
  assert.deepEqual((await board(early)).entries, [], "cached empty");
  const body = await submission(await dailySession(early), { playerName: "Kiri" });
  assert.equal((await post(env, "/api/leaderboard", body)).status, 201);
  const after = await board(early);
  assert.equal(after.day, early);
  assert.deepEqual(after.entries.map(e => e.player_name), ["Kiri"]);
  if (late !== early) assert.deepEqual((await board(late)).entries, [], "another date's board");

  const me = await (await get(env, `/api/leaderboard/me?period=daily&day=${early}&device=${body.deviceId}`)).json();
  assert.equal(me.entry.player_name, "Kiri");
  assert.equal(me.rank, 1);
  assert.equal((await get(env, `/api/leaderboard?period=daily&day=2020-01-01`)).status, 400, "an old date's board is not served");
});

/* ---------- The store apps ---------- */

const fromApp = (env, path, { method = "GET", body, origin = "https://localhost" } = {}) => worker.fetch(new Request(`${ORIGIN}${path}`, {
  method,
  headers: { origin, "content-type": "application/json", "user-agent": `app-${origin}` },
  body: body === undefined ? undefined : JSON.stringify(body)
}), env, ctx);

test("the Android and iPhone apps may start a game, send a score and read the boards", async () => {
  installCache();
  const env = makeEnv();
  for (const origin of ["https://localhost", "capacitor://localhost"]) {
    const preflight = await fromApp(env, "/api/leaderboard", { method: "OPTIONS", origin });
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get("access-control-allow-origin"), origin);
    assert.match(preflight.headers.get("access-control-allow-headers"), /content-type/);

    const session = await fromApp(env, "/api/session?mode=daily", { method: "POST", origin });
    assert.equal(session.status, 200);
    assert.equal(session.headers.get("access-control-allow-origin"), origin);

    const sent = await fromApp(env, "/api/leaderboard", { method: "POST", origin, body: await submission(await dailySession()) });
    assert.equal(sent.status, 201, await sent.clone().text());
    assert.equal(sent.headers.get("access-control-allow-origin"), origin);

    // Twice, so the second answer comes from the edge cache and still carries the header.
    for (let i = 0; i < 2; i++) {
      const board = await fromApp(env, "/api/leaderboard?period=daily", { origin });
      assert.equal(board.status, 200);
      assert.equal(board.headers.get("access-control-allow-origin"), origin);
    }
  }
});

test("other sites are still refused, and the website gets no CORS headers", async () => {
  installCache();
  const env = makeEnv();
  const evil = await fromApp(env, "/api/session", { method: "POST", origin: "https://evil.example" });
  assert.equal(evil.status, 403);
  assert.equal(evil.headers.get("access-control-allow-origin"), null);
  const lookalike = await fromApp(env, "/api/session", { method: "POST", origin: "https://localhost.evil.example" });
  assert.equal(lookalike.status, 403);
  const site = await post(env, "/api/session");
  assert.equal(site.status, 200);
  assert.equal(site.headers.get("access-control-allow-origin"), null);
  // The app origins only reach the API, not the pages.
  const page = await fromApp(env, "/", { origin: "https://localhost" });
  assert.equal(page.headers.get("access-control-allow-origin"), null);
});

test("a banned device cannot send today's garden either", async () => {
  installCache();
  const env = makeEnv();
  const body = await submission(await dailySession());
  env.DB.sqlite.prepare("INSERT INTO banned_devices (device_id, created_at) VALUES (?, ?)").run(body.deviceId, new Date().toISOString());
  const refused = await post(env, "/api/leaderboard", body);
  assert.equal(refused.status, 403);
  assert.equal((await refused.json()).code, "banned");
});

test("today's garden refuses a run without a device id", async () => {
  installCache();
  const env = makeEnv();
  for (const deviceId of [undefined, "not-a-uuid"]) {
    const refused = await post(env, "/api/leaderboard", await submission(await dailySession(), { deviceId }));
    assert.equal(refused.status, 400);
    assert.equal((await refused.json()).code, "device_required");
  }
});

test("an address can enter today's garden 6 times a day; refused entries don't count", async () => {
  installCache();
  const env = makeEnv();
  const send = (body, ip = "198.51.100.20") => worker.fetch(new Request(`${ORIGIN}/api/leaderboard`, {
    method: "POST", headers: { origin: ORIGIN, "content-type": "application/json", "CF-Connecting-IP": ip }, body: JSON.stringify(body)
  }), env, ctx);
  const first = await submission(await dailySession());
  assert.equal((await send(first)).status, 201);
  // The same device again is refused, and that does not use up the cap.
  assert.equal((await send(await submission(await dailySession(), { deviceId: first.deviceId }))).status, 409);
  for (let i = 2; i <= 6; i++) assert.equal((await send(await submission(await dailySession()))).status, 201, `entry ${i}`);
  const refused = await send(await submission(await dailySession()));
  assert.equal(refused.status, 429);
  assert.equal((await refused.json()).code, "daily_cap");
  assert.equal((await send(await submission(await dailySession()), "198.51.100.21")).status, 201);
  const key = (await hmacHex(RATE_LIMIT_SALT, "day|198.51.100.20")).slice(0, 32);
  assert.equal(env.DB.sqlite.prepare("SELECT count FROM ip_daily WHERE ip = ? AND kind = 'daily'").get(key).count, 6);
});
