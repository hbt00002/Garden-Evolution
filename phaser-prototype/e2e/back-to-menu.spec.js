import { test, expect, startGame, boardSnapshot } from "./fixtures.js";
import { dayKey } from "../src/daily.js";

// The menu is where today's garden, the streak and an unsent score live, so
// the game needs a way back to it, not only a reload.
test.use({ reducedMotion: "reduce" });

async function playSomeMoves(page) {
  const before = await boardSnapshot(page);
  for (const key of ["ArrowLeft", "ArrowUp", "ArrowRight", "ArrowDown"]) {
    await page.keyboard.press(key);
    if (await boardSnapshot(page) !== before) return;
  }
  throw new Error("no move changed the board");
}

test("the home button goes back to the menu, and Play carries on the same game", async ({ page }) => {
  await startGame(page);
  await playSomeMoves(page);
  const board = await boardSnapshot(page);
  await page.locator("#homeBtn").click();
  await expect(page.locator("#startScreen")).toBeVisible();
  await expect(page.locator("main.game")).toHaveJSProperty("inert", true);
  await expect(page.locator("#startPlayBtn")).toBeFocused();
  await page.locator("#startPlayBtn").click();
  await expect(page.locator("#startScreen")).toBeHidden();
  expect(await boardSnapshot(page)).toBe(board);
  expect(page.problems).toEqual([]);
});

test("from today's garden, the menu offers to carry on with it, and Play is the normal game", async ({ page }) => {
  await startGame(page);
  await playSomeMoves(page);
  const normal = await boardSnapshot(page);
  await page.locator("#homeBtn").click();
  await page.locator("#startDailyBtn").click();
  await expect(page.locator("#modeBadge")).toContainText("Today's Garden");
  await playSomeMoves(page);
  await page.locator("#homeBtn").click();
  await expect(page.locator("#startDailySub")).toHaveText("Continue where you left off");
  await page.locator("#startPlayBtn").click();
  await expect(page.locator("#modeBadge")).toBeHidden();
  expect(await boardSnapshot(page)).toBe(normal);
  expect(page.problems).toEqual([]);
});

test("the home button carries a mark while today's ranked try is still to play", async ({ page }) => {
  await startGame(page);
  await expect(page.locator("#homeBtn")).toHaveAttribute("data-daily", "ranked");
  await expect(page.locator("#homeBtn .home-mark")).toBeVisible();
  await expect(page.locator("#homeBtn")).toHaveAccessibleName(/Today's Garden/);
});

test("once today's ranked try is used, the mark goes away", async ({ page }) => {
  await page.addInitScript(today => localStorage.setItem("gardenEvolutionDaily", JSON.stringify({ day: today, seed: 7, used: true })), dayKey());
  await startGame(page);
  await expect(page.locator("#homeBtn")).not.toHaveAttribute("data-daily", "ranked");
  await expect(page.locator("#homeBtn .home-mark")).toBeHidden();
  await expect(page.locator("#homeBtn")).toHaveAccessibleName("Main menu");
});

test("on a 320px phone the controls still fit on one line", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await startGame(page);
  const tops = await page.locator(".controls > .btn:not([hidden])").evaluateAll(buttons => buttons.map(b => Math.round(b.getBoundingClientRect().top)));
  expect(new Set(tops).size).toBe(1);
  const right = await page.locator(".controls").evaluate(el => [...el.children].filter(b => !b.hidden).every(b => b.getBoundingClientRect().right <= innerWidth));
  expect(right).toBe(true);
});
