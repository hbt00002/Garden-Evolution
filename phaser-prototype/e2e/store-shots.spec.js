import { test, expect, openGame } from "./fixtures.js";
import { mkdirSync, readFileSync, rmSync } from "node:fs";
import { dayKey, previousDay } from "../src/daily.js";
import { playUntil } from "./store-player.js";

// The pictures for the store listings, at the sizes the stores ask for. Not a
// test: it only runs when asked for.
//
//   STORE_SHOTS=1 npx playwright test e2e/store-shots.spec.js
//
// Writes store/screenshots/<device>/<language>-<n>-<scene>.png and
// store/feature-graphic-<language>.png (Google Play's 1024 x 500 banner).
//
// Every game shown is a real one: store-player.js plays it with the game's own
// rules from a fixed seed, and the game restores it from its moves, so the
// board, score and world always agree. Each screenshot is then set in a frame:
// the app icon's dithered dusk, a caption in the game's pixel type above it.
test.skip(!process.env.STORE_SHOTS, "Only when making the store pictures (STORE_SHOTS=1).");
test.use({ reducedMotion: "reduce" });
test.setTimeout(600_000);

const DEVICES = [
  { name: "play-phone", viewport: { width: 360, height: 640 }, scale: 3 },       // 1080 x 1920
  { name: "iphone-6.9", viewport: { width: 440, height: 956 }, scale: 3 },      // 1320 x 2868
  { name: "ipad-13", viewport: { width: 1032, height: 1376 }, scale: 2 }        // 2064 x 2752
];
const LANGUAGES = ["en", "tr"];

const CAPTIONS = {
  game: { en: ["Slide, merge,", "grow your garden"], tr: ["Kaydır, birleştir,", "bahçeni büyüt"] },
  menu: { en: ["Five worlds,", "winter to moonlight"], tr: ["Kıştan aya", "beş dünya"] },
  garden: { en: ["Your garden", "changes the world"], tr: ["Bahçen büyüdükçe", "dünya değişir"] },
  daily: { en: ["One shared garden", "every day"], tr: ["Her gün herkese", "aynı bahçe"] },
  achievements: { en: ["18 achievements", "to earn"], tr: ["18 başarım", "seni bekliyor"] },
  sakura: { en: ["Grow the", "Sakura Crown"], tr: ["Sakura Tacı'nı", "yetiştir"] }
};

/* ---------- Real games ---------- */

const making = Boolean(process.env.STORE_SHOTS);
const plants = game => game.board.filter(Boolean);
const played = (seed, stop) => (making ? playUntil(seed, stop) : { seed, moves: "", maxTile: 0, score: 0, bestCombo: 0 });
// The world-3 game: past the 512 tree, with a varied board.
const spring = played(22, g => g.maxTile >= 512 && new Set(plants(g)).size >= 7 && plants(g).length >= 11);
// The sakura world: past the 1024 tree, with a varied board.
const sakura = played(11, g => g.maxTile >= 1024 && new Set(plants(g)).size >= 7 && plants(g).length >= 11);
// The 2048: the run up to the move before the sakura grows; that move is played on screen.
const grown = played(33, g => g.maxTile >= 2048);
const beforeSakura = { seed: grown.seed, moves: grown.moves.slice(0, -1), last: grown.moves.at(-1) };
const save = ({ seed, moves }) => JSON.stringify({ version: 2, savedAt: Date.now(), seed, moves, session: null, mode: "classic", day: null });

// Leaderboard rows: each score is what a real game had when it reached its plant.
const NAMES = ["Sakura", "Mossy", "Fern", "Juniper", "Willow", "Bramble", "Clover", "Hazel", "Maple", "Ivy", "Rowan", "Basil"];
const TARGETS = [2048, 2048, 1024, 1024, 1024, 512, 512, 512, 256, 256, 256, 128];
const STAGE = { 128: 2, 256: 2, 512: 3, 1024: 4, 2048: 5 };
const board = TARGETS.map((target, i) => {
  const game = played(100 + i, g => g.maxTile >= target);
  return { player_name: NAMES[i], score: game.score, max_tile: game.maxTile || target, best_combo: game.bestCombo, reached_stage: STAGE[game.maxTile || target], created_at: new Date().toISOString() };
}).sort((a, b) => b.score - a.score);
// The player: second of the twelve, with a Sakura Crown, so the best score,
// best plant and achievements on every picture belong to one real game.
const ME = board.findIndex(row => row.max_tile >= 2048 && row !== board[0]);

async function prepare(page, language, { saved } = {}) {
  // A four-day streak that today's garden can carry on (the menu shows it), and
  // a best score and achievements a player of these games would have.
  const yesterday = previousDay(dayKey());
  await page.addInitScript(({ language, yesterday, saved, best }) => {
    localStorage.setItem("gardenEvolutionLanguage", language);
    localStorage.setItem("gardenEvolutionBest", String(best));
    if (saved) localStorage.setItem("gardenEvolutionSave", saved);
    localStorage.setItem("gardenEvolutionAchievements", JSON.stringify({
      stats: { gamesFinished: 23, bestScore: best, bestTile: 2048, bestCombo: 8, dailiesPlayed: 6, dailyStreak: 4, bestDailyStreak: 4, lastDailyDay: yesterday, shares: 1, gardenViews: 3 },
      unlocked: { firstGame: 1, world2: 1, world3: 1, world4: 1, sakuraCrown: 1, combo5: 1, score10k: 1, games10: 1, dailyFirst: 1, dailyStreak3: 1, sharer: 1, explorer: 1 }
    }));
  }, { language, yesterday, saved, best: board[ME].score });
  await page.route("**/api/leaderboard?period=daily*", route => route.fulfill({ json: { period: "daily", day: dayKey(), entries: board } }));
  await page.route("**/api/leaderboard", route => (route.request().method() === "GET" ? route.fulfill({ json: { period: "all", entries: board } }) : route.continue()));
  await page.route("**/api/leaderboard/me**", route => route.fulfill({ json: { rank: ME + 1, total: board.length, entry: board[ME] } }));
}

const startPlaying = async page => {
  await openGame(page);
  await page.locator("#startPlayBtn").click();
  await expect(page.locator("#startScreen")).toBeHidden();
  await page.waitForTimeout(1500);
};

// Each scene: what to show before the picture is taken.
const SCENES = [
  ["game", { saved: save(spring) }, startPlaying],
  ["menu", {}, async page => { await openGame(page); await page.waitForTimeout(1500); }],
  ["garden", { saved: save(sakura) }, async page => {
    await startPlaying(page);
    await page.locator("#viewBtn").click();
    await expect(page.locator("#gardenView.show")).toBeVisible();
    await page.waitForTimeout(1500);
  }],
  ["daily", {}, async page => {
    await openGame(page);
    await page.locator("#startLeaderboardBtn").click();
    await page.locator("#lbTab-daily").click();
    await expect(page.locator("#leaderboardList .leaderboard-entry").first()).toBeVisible();
    await page.waitForTimeout(600);
  }],
  ["achievements", {}, async page => {
    await openGame(page);
    await page.locator("#startAchievementsBtn").click();
    await expect(page.locator("#achievementsModal")).toBeVisible();
    await page.waitForTimeout(600);
  }],
  ["sakura", { saved: save(beforeSakura) }, async page => {
    await startPlaying(page);
    const key = { L: "ArrowLeft", R: "ArrowRight", U: "ArrowUp", D: "ArrowDown" }[beforeSakura.last];
    await page.keyboard.press(key);
    await expect(page.locator("#overlay.ready")).toBeVisible({ timeout: 15_000 });
    // The game was played here, not on the leaderboard: the card as a ranked run shows it.
    await page.evaluate(() => { document.getElementById("unrankedNote").hidden = true; });
    // The achievement it unlocked is announced first; wait for that note to go.
    await expect(page.locator("#toast")).toBeHidden({ timeout: 15_000 });
    await page.waitForTimeout(600);
  }]
];

/* ---------- The frame ---------- */

const font = file => readFileSync(`node_modules/@fontsource/pixelify-sans/files/${file}`).toString("base64");
const FONTS = `@font-face{font-family:Pix;src:url(data:font/woff2;base64,${font("pixelify-sans-latin-700-normal.woff2")}) format("woff2");unicode-range:U+0000-00FF}
@font-face{font-family:Pix;src:url(data:font/woff2;base64,${font("pixelify-sans-latin-ext-700-normal.woff2")}) format("woff2");unicode-range:U+0100-024F}`;

async function frame(browser, raw, [first, second], width, height, path, seed) {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
  const inset = Math.round(width * .78), cell = Math.max(4, Math.round(width / 135));
  await page.setContent(`<style>${FONTS}
html,body{margin:0;width:${width}px;height:${height}px;overflow:hidden}
canvas{position:absolute;inset:0;width:${width}px;height:${height}px;image-rendering:pixelated}
.cap{position:absolute;top:${Math.round(height * .055)}px;left:0;right:0;text-align:center;font:700 ${Math.round(width * .089)}px/1.08 Pix;color:#f5ead0;letter-spacing:${Math.round(width / 540)}px}
.cap em{display:block;font-style:normal;color:#f4aac6}
.shot{position:absolute;left:${Math.round((width - inset) / 2)}px;top:${Math.round(height * .235)}px;width:${inset}px;border-radius:${Math.round(width * .041)}px;overflow:hidden;box-shadow:0 0 0 ${Math.round(width * .011)}px #1e1022}
.shot img{display:block;width:100%}
</style><canvas id="c" width="${Math.ceil(width / cell)}" height="${Math.ceil(height / cell)}"></canvas>
<div class="cap">${first}<em>${second}</em></div>
<div class="shot"><img src="data:image/png;base64,${raw.toString("base64")}"></div>
<script>
// The icon's dusk, in dithered steps on a coarse grid, a few petals drifting.
const c = document.getElementById("c"), g = c.getContext("2d"), W = c.width, H = c.height;
const hex = h => [1, 3, 5].map(o => parseInt(h.slice(o, o + 2), 16));
const dusk = hex("#2b1830"), glow = hex("#6a3d60"), steps = 10;
for (let y = 0; y < H; y++) { const f = y / H * (steps - 1), i = Math.floor(f);
  for (let x = 0; x < W; x++) { const k = (i + (f - i > .5 && (x + y) % 2 === 0 ? 1 : 0)) / (steps - 1); g.fillStyle = "rgb(" + dusk.map((v, j) => Math.round(v + (glow[j] - v) * k)) + ")"; g.fillRect(x, y, 1, 1); } }
let s = ${seed}; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
for (let i = 0; i < 26; i++) { const x = Math.floor(rnd() * W), y = Math.floor(rnd() * H); g.fillStyle = rnd() > .5 ? "#f4aac6" : "#e98ab0"; g.fillRect(x, y, 1, 1); if (rnd() > .6) g.fillRect(x + 1, y, 1, 1); }
</script>`);
  await page.waitForTimeout(300);
  await page.screenshot({ path });
  await page.close();
}

/* ---------- The pictures ---------- */

for (const device of DEVICES) {
  for (const language of LANGUAGES) {
    test(`${device.name} ${language}`, async ({ browser }) => {
      const dir = `store/screenshots/${device.name}`;
      mkdirSync(dir, { recursive: true });
      for (const [n, [scene, options, show]] of SCENES.entries()) {
        const context = await browser.newContext({ viewport: device.viewport, deviceScaleFactor: device.scale, hasTouch: true, isMobile: device.name !== "ipad-13", reducedMotion: "reduce" });
        const page = await context.newPage();
        page.problems = [];
        await prepare(page, language, options);
        await show(page);
        const raw = await page.screenshot();
        await context.close();
        const { width, height } = { width: device.viewport.width * device.scale, height: device.viewport.height * device.scale };
        await frame(browser, raw, CAPTIONS[scene][language], width, height, `${dir}/${language}-${n + 1}-${scene}.png`, 7 + n * 13);
      }
    });
  }
}

test.beforeAll(() => {
  if (!process.env.STORE_SHOTS) return;
  // The pictures of an earlier set (other scenes) would otherwise stay behind.
  for (const device of DEVICES) rmSync(`store/screenshots/${device.name}`, { recursive: true, force: true });
});

for (const language of LANGUAGES) {
  test(`feature graphic ${language}`, async ({ browser }) => {
    mkdirSync("store", { recursive: true });
    const context = await browser.newContext({ viewport: { width: 1024, height: 500 }, deviceScaleFactor: 1, reducedMotion: "reduce" });
    const page = await context.newPage();
    page.problems = [];
    await prepare(page, language);
    await openGame(page);
    // Just the painting and the title: no buttons on a banner.
    await page.addStyleTag({ content: ".start-actions { display: none !important; } .start-menu { grid-template-columns: 1fr !important; } .start-title { font-size: 6.2rem !important; }" });
    await page.waitForTimeout(1500);
    await page.screenshot({ path: `store/feature-graphic-${language}.png` });
    await context.close();
  });
}
