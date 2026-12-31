import test from "node:test";
import assert from "node:assert/strict";
import { createLeaderboardApi, leaderboardRequest } from "../src/leaderboard-api.js";
import { createScoreSubmit } from "../src/score-submit.js";
import { TRANSLATIONS } from "../src/i18n.js";

const json = (body, { status = 200, type = "application/json; charset=utf-8" } = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": type } });

function stubFetch(handler) {
  const calls = [];
  globalThis.fetch = async (path, options) => { calls.push({ path, options }); return handler(path, options, calls.length); };
  return calls;
}

/* ---------- The API client ---------- */

test("a board is fetched once and kept for 30 seconds", async () => {
  let clock = 0;
  const calls = stubFetch(() => json({ entries: [{ player_name: "Mira", score: 10 }] }));
  const api = createLeaderboardApi({ now: () => clock });
  assert.equal(api.isFresh("all"), false);
  assert.equal((await api.board("all"))[0].player_name, "Mira");
  assert.equal(calls[0].path, "/api/leaderboard");
  clock = 29_000;
  await api.board("all");
  assert.equal(calls.length, 1, "still fresh");
  assert.equal(api.isFresh("all"), true);
  clock = 31_000;
  await api.board("all");
  assert.equal(calls.length, 2, "expired");
});

test("each period has its own board and its own cache entry", async () => {
  const calls = stubFetch(path => json({ entries: path.includes("week") ? [{ score: 1 }] : [] }));
  const api = createLeaderboardApi();
  await api.board("all");
  await api.board("week");
  await api.board("day");
  assert.deepEqual(calls.map(call => call.path), ["/api/leaderboard", "/api/leaderboard?period=week", "/api/leaderboard?period=day"]);
  api.forget("week");
  assert.equal(api.isFresh("week"), false);
  assert.equal(api.isFresh("day"), true);
  api.forgetAll();
  assert.equal(api.isFresh("day"), false);
});

test("the player's rank is never cached and carries the device id", async () => {
  const calls = stubFetch(() => json({ rank: 3, total: 40 }));
  const api = createLeaderboardApi();
  await api.me("day", "a b/c");
  await api.me("day", "a b/c");
  assert.equal(calls.length, 2);
  assert.equal(calls[0].path, "/api/leaderboard/me?period=day&device=a%20b%2Fc");
});

test("a failed or odd answer is an error, not an empty board", async () => {
  stubFetch(() => json({ error: "x" }, { status: 500 }));
  await assert.rejects(createLeaderboardApi().board("all"), /leaderboard_load_failed/);
  stubFetch(() => json({}, { status: 500 }));
  await assert.rejects(createLeaderboardApi().me("all", "d"), /rank_load_failed/);
  // An ad blocker or proxy answering with a web page instead of JSON.
  stubFetch(() => new Response("<html></html>", { status: 200, headers: { "content-type": "text/html" } }));
  await assert.rejects(leaderboardRequest({}, "/api/leaderboard"), /temporarily unavailable/);
  // entries that are not a list are treated as no entries
  stubFetch(() => json({ entries: "nope" }));
  assert.deepEqual(await createLeaderboardApi().board("all"), []);
});

/* ---------- Saving a score ---------- */

class FakeElement {
  constructor() { this.hidden = false; this.textContent = ""; this.value = ""; this.disabled = false; this.listeners = {}; this.classes = new Set(); this.focused = 0; }
  addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); }
  removeEventListener(type, fn) { this.listeners[type] = (this.listeners[type] || []).filter(other => other !== fn); }
  focus() { this.focused++; }
  get classList() { return { add: name => this.classes.add(name), remove: name => this.classes.delete(name), contains: name => this.classes.has(name) }; }
  fire(type, event = {}) { return Promise.all((this.listeners[type] || []).map(fn => fn({ preventDefault() {}, target: this, ...event }))); }
}

function setupSubmit({ ranked = true, name = "Mira Lane", failures = [] } = {}) {
  const documentListeners = {};
  const bodyClasses = new Set();
  const events = [];
  globalThis.document = {
    body: { classList: { add: n => bodyClasses.add(n), remove: n => bodyClasses.delete(n) } },
    addEventListener: (type, fn) => { (documentListeners[type] ||= []).push(fn); },
    removeEventListener: (type, fn) => { documentListeners[type] = (documentListeners[type] || []).filter(other => other !== fn); }
  };
  globalThis.window = { dispatchEvent: event => events.push([event.type, event.detail]) };
  globalThis.localStorage = (() => { const data = new Map(); return { getItem: k => data.get(k) ?? null, setItem: (k, v) => data.set(k, String(v)), removeItem: k => data.delete(k) }; })();
  const els = Object.fromEntries(["form", "playerName", "submitBtn", "status"].map(key => [key, new FakeElement()]));
  els.playerName.value = name;
  const saved = [];
  const run = { ranked, session: { sid: "s", seed: 5 }, score: 4096, maxValueReached: 512, bestCombo: 7, moves: "LURD" };
  const instance = createScoreSubmit({
    elements: els,
    text: () => TRANSLATIONS.en,
    getRun: () => run,
    onSaved: () => saved.push(true),
    onFailed: (reason, final) => failures.push([reason, final])
  });
  return { instance, els, saved, events, bodyClasses, documentListeners, run, text: TRANSLATIONS.en };
}

test("a name that is too short is refused before anything is sent", async () => {
  const calls = stubFetch(() => json({}));
  const t = setupSubmit({ name: " A " });
  await t.els.form.fire("submit");
  assert.equal(calls.length, 0);
  assert.equal(t.els.status.textContent, t.text.nameTooShort);
  assert.equal(t.els.playerName.focused, 1);
});

test("only a run played from its own server session can be saved", async () => {
  const calls = stubFetch(() => json({}));
  const t = setupSubmit({ ranked: false });
  await t.els.form.fire("submit");
  assert.equal(calls.length, 0);
  assert.equal(t.els.status.textContent, t.text.sessionError);
  assert.equal(t.els.submitBtn.disabled, false, "the player can try again");
  assert.deepEqual(t.saved, []);
});

test("the record of the run is what is sent, and success reports back once", async () => {
  const calls = stubFetch(() => json({ ok: true, playerName: "Mira Lane" }, { status: 201 }));
  const t = setupSubmit();
  await t.els.form.fire("submit");
  assert.equal(calls.length, 1);
  const body = JSON.parse(calls[0].options.body);
  assert.deepEqual(
    { name: body.playerName, score: body.score, maxTile: body.maxTile, combo: body.bestCombo, stage: body.reachedStage, moves: body.moves, sid: body.session.sid },
    { name: "Mira Lane", score: 4096, maxTile: 512, combo: 7, stage: 3, moves: "LURD", sid: "s" }
  );
  assert.match(body.deviceId, /^[0-9a-f-]{36}$/);
  assert.deepEqual(t.saved, [true]);
  assert.equal(t.els.status.textContent, t.text.submitSuccess);
  assert.ok(t.els.form.classes.has("success"));
  assert.equal(t.els.playerName.value, "", "the field is cleared");
  assert.equal(localStorage.getItem("gardenEvolutionPlayerName"), "Mira Lane");
  // The same run cannot be saved twice.
  await t.els.form.fire("submit");
  assert.equal(calls.length, 1);
});

test("a lower score is sent once, with no question and no replace flag", async () => {
  const calls = stubFetch(() => json({ ok: true, playerName: "Mira Lane" }, { status: 201 }));
  const t = setupSubmit();
  await t.els.form.fire("submit");
  assert.equal(calls.length, 1);
  assert.equal("replaceLowerScore" in JSON.parse(calls[0].options.body), false);
  assert.deepEqual(t.saved, [true]);
});

test("each kind of server refusal is explained", async () => {
  const cases = [
    [{ code: "name_not_allowed" }, 400, "nameNotAllowed"],
    [{}, 429, "submitRateLimited"],
    [{}, 500, "submitError"]
  ];
  for (const [body, status, key] of cases) {
    stubFetch(() => json(body, { status }));
    const t = setupSubmit();
    await t.els.form.fire("submit");
    assert.equal(t.els.status.textContent, t.text[key], `status ${status}`);
    assert.equal(t.els.submitBtn.disabled, false);
    assert.deepEqual(t.saved, []);
  }
});

test("after a new run the score can be saved again", async () => {
  const calls = stubFetch(() => json({ ok: true, playerName: "Mira Lane" }, { status: 201 }));
  const t = setupSubmit();
  await t.els.form.fire("submit");
  await t.els.form.fire("submit");
  assert.equal(calls.length, 1, "the same run is saved once");
  t.instance.reset();
  t.els.playerName.value = "Mira Lane";
  await t.els.form.fire("submit");
  assert.equal(calls.length, 2);
});

test("a report posts the name as JSON", async () => {
  const calls = stubFetch(() => json({ ok: true }));
  await createLeaderboardApi().report("Bora");
  assert.equal(calls[0].path, "/api/report");
  assert.equal(calls[0].options.method, "POST");
  assert.equal(calls[0].options.headers["content-type"], "application/json");
  assert.deepEqual(JSON.parse(calls[0].options.body), { name: "Bora" });
});

test("a refused report throws", async () => {
  stubFetch(() => json({ error: "Too many reports." }, { status: 429 }));
  await assert.rejects(createLeaderboardApi().report("Bora"));
});

test("a failed send is reported, and whether trying again could help", async () => {
  const cases = [
    [{}, 500, "score_submit_failed", false],
    [{ code: "daily_already_played" }, 409, "daily_already_played", true],
    [{ code: "banned" }, 403, "banned", true]
  ];
  for (const [body, status, reason, final] of cases) {
    stubFetch(() => json(body, { status }));
    const failures = [];
    const t = setupSubmit({ failures });
    await t.els.form.fire("submit");
    assert.deepEqual(failures, [[reason, final]], reason);
  }
});

test("without storage there is no device id, so nothing is sent and the player is told why", async () => {
  const calls = stubFetch(() => json({ ok: true }, { status: 201 }));
  const failures = [];
  const t = setupSubmit({ failures });
  globalThis.localStorage = { getItem() { throw new Error("blocked"); }, setItem() { throw new Error("blocked"); }, removeItem() {} };
  await t.els.form.fire("submit");
  assert.equal(calls.length, 0);
  assert.equal(t.els.status.textContent, t.text.submitNeedsStorage);
  assert.deepEqual(failures, [["device_required", false]]);
});

test("today's garden board is the player's own date, and a new date is a new board", async () => {
  const calls = stubFetch(() => json({ entries: [] }));
  let day = "2026-10-22";
  const api = createLeaderboardApi({ now: () => 0, today: () => day });
  await api.board("daily");
  await api.me("daily", "11111111-1111-4111-8111-111111111111");
  assert.deepEqual(calls.map(call => call.path), [
    "/api/leaderboard?period=daily&day=2026-10-22",
    "/api/leaderboard/me?period=daily&day=2026-10-22&device=11111111-1111-4111-8111-111111111111"
  ]);
  assert.equal(api.isFresh("daily"), true);
  day = "2026-10-23";
  assert.equal(api.isFresh("daily"), false, "midnight: yesterday's board is not kept");
  await api.board("daily");
  assert.equal(calls.at(-1).path, "/api/leaderboard?period=daily&day=2026-10-23");
});
