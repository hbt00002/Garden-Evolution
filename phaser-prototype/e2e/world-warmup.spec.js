import { test, expect, openGame } from "./fixtures.js";

// The next world is drawn once, practically transparent, while the player is
// still in this one, so its pictures reach the GPU before they are needed. A
// camera's background colour ignores the camera's alpha, though: that frame
// covered the whole world in the next world's flat sky colour, a pale flash
// of about 33 ms (at 30 frames a second) a second or so after Play.

// Reads the world canvas's top-left pixel after every frame Phaser draws.
const watchCorner = page => page.evaluate(() => {
  window.__corners = [];
  const game = window.gardenEngine, gl = game.renderer.gl;
  game.events.on("postrender", () => {
    const px = new Uint8Array(4);
    gl.readPixels(4, gl.drawingBufferHeight - 5, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    window.__corners.push([...px]);
  });
});

test("preparing the next world never shows its sky over this one", async ({ page }) => {
  await openGame(page);
  await watchCorner(page);
  await page.locator("#startPlayBtn").click();
  await expect(page.locator("#startScreen")).toBeHidden();
  // The second world is prepared, drawn once and put to sleep.
  await expect.poll(() => page.evaluate(() => window.gardenEngine.scene.isSleeping("SnowmeltValleyScene")), { timeout: 15_000 }).toBe(true);
  await page.waitForTimeout(300);
  const SNOWMELT_SKY = [0xb8, 0xd6, 0xd5];
  const flashes = await page.evaluate(sky => window.__corners.filter(([r, g, b]) => Math.abs(r - sky[0]) + Math.abs(g - sky[1]) + Math.abs(b - sky[2]) < 12).length, SNOWMELT_SKY);
  expect(flashes, "frames that showed the next world's sky").toBe(0);
  // The second world keeps its own sky for when the player gets there.
  expect(await page.evaluate(() => window.gardenEngine.scene.getScene("SnowmeltValleyScene").cameras.main.backgroundColor.rgba)).toBe("rgba(184,214,213,1)");
  expect(page.problems).toEqual([]);
});
