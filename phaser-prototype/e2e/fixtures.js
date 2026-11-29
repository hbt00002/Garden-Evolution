import { test as base, expect } from "@playwright/test";
import { createHmac } from "node:crypto";
import { isTimingPlausible } from "../cloudflare/worker.js";
import { E2E_SESSION_SECRET } from "./e2e-secrets.js";

// How much older than it is a test's game session looks (see the page fixture).
export const SESSION_HEAD_START = 30 * 60_000;

// The device the seeded leaderboard knows as "E2E Me" (see seed.sql).
export const ME_DEVICE = "11111111-1111-4111-8111-111111111111";

// Console errors that are not the game's fault. Headless Chrome renders WebGL
// in software, which can fail to create a framebuffer inside Phaser.
const BENIGN = [/Framebuffer status: Incomplete Attachment/];

export const test = base.extend({
  // The test server restarts itself if it ever stops (see serve.mjs). Make each
  // test wait for it rather than fail with "connection refused" in the moment
  // it is coming back.
  serverUp: [async ({ baseURL }, use) => {
    const deadline = Date.now() + 90_000;
    for (;;) {
      try {
        const response = await fetch(`${baseURL}/api/leaderboard`, { signal: AbortSignal.timeout(3000) });
        if (response.ok) break;
      } catch (error) { /* not up yet */ }
      if (Date.now() > deadline) throw new Error("The test server did not come back within 90 seconds.");
      await new Promise(resolve => setTimeout(resolve, 500));
    }
    await use();
  }, { auto: true }],

  // Every test is a visitor of its own: the Worker limits new games and scores
  // by IP (CF-Connecting-IP, which Cloudflare sets itself in production), so
  // one test's games cannot use up another's allowance. A retry is a new one.
  extraHTTPHeaders: async ({ extraHTTPHeaders }, use, testInfo) => {
    const id = [...`${testInfo.testId}.${testInfo.retry}.${testInfo.repeatEachIndex}`]
      .reduce((hash, char) => (Math.imul(hash, 31) + char.charCodeAt(0)) >>> 0, 7);
    const ip = `10.${(id >>> 16) & 255}.${(id >>> 8) & 255}.${id & 255}`;
    await use({ ...extraHTTPHeaders, "CF-Connecting-IP": ip });
  },

  // The page, plus a list of everything that went wrong in it.
  page: async ({ page }, use) => {
    // The Worker refuses a game finished faster than a person could play it,
    // so a test sending a score had to wait in real time (11-25 s). Its game
    // sessions are signed, with the test server's secret, as if begun
    // SESSION_HEAD_START earlier. The seed comes from the session id alone, so
    // the game is the same. A test that routes /api/session itself wins.
    await page.route(/\/api\/session(\?|$)/, async route => {
      // If the server is down for a moment, fail like the browser's own request
      // would: the game then plays unranked, as it should.
      const response = await route.fetch().catch(() => null);
      if (!response) return route.abort("connectionreset");
      const session = await response.json().catch(() => null);
      if (!response.ok() || !session?.sid) return route.fulfill({ response });
      session.iat -= SESSION_HEAD_START;
      session.sig = createHmac("sha256", E2E_SESSION_SECRET)
        .update(session.daily ? `${session.sid}.${session.iat}.daily.${session.daily}` : `${session.sid}.${session.iat}`)
        .digest("hex");
      await route.fulfill({ response, json: session });
    });
    page.problems = [];
    page.on("pageerror", error => page.problems.push(`page error: ${error.message}`));
    page.on("console", message => {
      if (message.type() === "error" && !BENIGN.some(pattern => pattern.test(message.text()))) {
        page.problems.push(`console: ${message.text()}`);
      }
    });
    await use(page);
  }
});

export { expect };

/* ---------- Helpers ---------- */

// Opens the game and waits until the menu is usable.
export async function openGame(page) {
  await page.goto("/");
  await expect(page.locator("#startPlayBtn")).toBeVisible();
  // The game's code arrives after the first paint; its marker is the board grid.
  await expect(page.locator("#grid .cell")).toHaveCount(16);
}

// Presses Play with a real click and waits for the first two tiles.
export async function startGame(page) {
  await openGame(page);
  // The Worker's session starts when Play is pressed; remember when, so a test
  // can wait until a submission would look humanly paced (see waitUntilHumanPaced).
  page.playStartedAt = Date.now();
  await page.locator("#startPlayBtn").click();
  await expect(page.locator("#startScreen")).toBeHidden();
  await expect(page.locator("#tiles .tile")).toHaveCount(2);
}

// A snapshot of the board: every tile's label and position.
export const boardSnapshot = page =>
  page.evaluate(() =>
    [...document.querySelectorAll("#tiles .tile")]
      .map(tile => `${tile.getAttribute("aria-label")}@${tile.style.transform}`)
      .sort()
      .join("|")
  );

// Plays random moves from inside the page until the run ends (or `limit`).
// Pair it with reduced motion so a move takes one frame, not a slide animation.
// `pace` adds a pause per move: the Worker refuses runs that were played faster
// than a person can (at least 40 ms a move), so a run that is going to be
// submitted must not be rushed. Runs that are not submitted can use pace 0.
export async function playToTheEnd(page, { limit = 4000, pace = 0 } = {}) {
  await page.evaluate(async ({ max, delay }) => {
    const keys = ["ArrowLeft", "ArrowUp", "ArrowRight", "ArrowDown"];
    const overlay = document.getElementById("overlay");
    const frame = () => new Promise(resolve => requestAnimationFrame(() => resolve()));
    for (let move = 0; move < max && overlay.hidden; move++) {
      const key = keys[Math.floor(Math.random() * keys.length)];
      window.dispatchEvent(new KeyboardEvent("keydown", { key, code: key, bubbles: true, cancelable: true }));
      await frame();
      if (delay) await new Promise(resolve => setTimeout(resolve, delay));
    }
  }, { max: limit, delay: pace });
  await expect(page.locator("#overlay")).toBeVisible();
}

// The Worker also expects a run that reached a big plant to have taken a
// while (a 256 needs 35 s). Waits, if needed, until the finished run's age
// passes that floor, with a margin for the session starting just after Play.
export async function waitUntilHumanPaced(page) {
  const maxTile = Number((await page.locator("#finalTile").innerText()).replace(/\D/g, ""));
  while (!isTimingPlausible(maxTile, Date.now() - page.playStartedAt + SESSION_HEAD_START - 2500)) {
    await page.waitForTimeout(500);
  }
}

// Plays `count` valid moves (full animation speed) so a saved game exists.
export async function playMoves(page, count) {
  let played = 0;
  const keys = ["ArrowLeft", "ArrowUp", "ArrowRight", "ArrowDown"];
  for (let attempt = 0; played < count && attempt < count * 6; attempt++) {
    const before = await boardSnapshot(page);
    await page.keyboard.press(keys[attempt % keys.length]);
    await page.waitForTimeout(260);
    if ((await boardSnapshot(page)) !== before) played++;
  }
  return played;
}

// Starts the page as a returning player the seeded leaderboard knows.
export const asSeededPlayer = page =>
  page.addInitScript(device => localStorage.setItem("gardenEvolutionDeviceId", device), ME_DEVICE);
