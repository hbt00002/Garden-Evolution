import { test, expect, openGame, startGame } from "./fixtures.js";

// A phone set to reduce motion: the painted worlds and the board's living
// layer hold still, as they do when the game's own Motion switch is off.
test.describe("with the system set to reduce motion", () => {
  test.use({ reducedMotion: "reduce" });

  test("the worlds and the board stop moving", async ({ page }) => {
    await openGame(page);
    await page.locator("#startPlayBtn").click();
    await expect(page.locator("#tiles .tile")).toHaveCount(2);
    await expect.poll(() => page.evaluate(() => [window.gardenEngine.loop.running, window.gardenBoardEngine.loop.running])).toEqual([false, false]);
    expect(page.problems).toEqual([]);
  });
});

test("when the system starts asking for less motion mid-game, the worlds stop too", async ({ page }) => {
  await openGame(page);
  await page.locator("#startPlayBtn").click();
  await expect(page.locator("#tiles .tile")).toHaveCount(2);
  await expect.poll(() => page.evaluate(() => window.gardenEngine.loop.running)).toBe(true);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect.poll(() => page.evaluate(() => [window.gardenEngine.loop.running, window.gardenBoardEngine.loop.running])).toEqual([false, false]);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await expect.poll(() => page.evaluate(() => window.gardenEngine.loop.running)).toBe(true);
  expect(page.problems).toEqual([]);
});

// Holding still must not mean staying in the old world: the next world is
// still painted once, then the loops go back to sleep. (Before, a player with
// Motion off kept seeing the first world for the whole game.)
for (const [how, setUp] of [
  ["the Motion switch is off", page => page.addInitScript(() => localStorage.setItem("gardenEvolutionMotion", "false"))],
  ["the system asks for less motion", page => page.emulateMedia({ reducedMotion: "reduce" })]
]) {
  test(`when ${how}, a new world is still painted`, async ({ page }) => {
    await setUp(page);
    await startGame(page);
    await page.evaluate(() => window.debugSetEnvironmentStage(2));
    await expect.poll(() => page.evaluate(() => window.gardenEngine.scene.getScene("SnowmeltValleyScene").cameras.main.worldView.width), { timeout: 8000 }).toBeGreaterThan(0);
    await expect.poll(() => page.evaluate(() => window.gardenEngine.loop.running), { timeout: 8000 }).toBe(false);
    expect(page.problems).toEqual([]);
  });
}

// All the game's sound comes from src/audio.js; Phaser opening an audio
// context of its own for each canvas only costs memory on a phone.
test("Phaser opens no sound system of its own", async ({ page }) => {
  await openGame(page);
  const contexts = await page.evaluate(() => [window.gardenEngine, window.gardenBoardEngine].map(game => Boolean(game.sound?.context)));
  expect(contexts).toEqual([false, false]);
});
