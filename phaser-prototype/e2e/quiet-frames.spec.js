import { test, expect, startGame } from "./fixtures.js";

// Reading an element's size (clientWidth, getBoundingClientRect...) makes the
// browser lay the page out on the spot. Done on every frame of a world's
// animation, while a move has just changed the tiles, it cost a phone most of
// its main thread during play (1.5 s in 20 moves on a 4x slower CPU).

const countLayoutReads = page => page.evaluate(() => {
  window.__layoutReads = 0;
  const canvas = window.gardenEngine.canvas;
  for (const name of ["clientWidth", "clientHeight"]) {
    const getter = Object.getOwnPropertyDescriptor(Element.prototype, name).get;
    Object.defineProperty(canvas, name, { configurable: true, get() { window.__layoutReads++; return getter.call(this); } });
  }
  // Phaser also measured the world's box twice a second, though the game
  // already follows its size (window resize and a ResizeObserver).
  const box = window.gardenEngine.scale.parent;
  const measure = box.getBoundingClientRect;
  box.getBoundingClientRect = function () { window.__layoutReads++; return measure.call(this); };
});

test("a world does not measure the page on every frame", async ({ page }) => {
  await startGame(page);
  await countLayoutReads(page);
  await page.waitForTimeout(1000);
  expect(await page.evaluate(() => window.__layoutReads)).toBe(0);
});

test("a world still fits the screen after the window changes size", async ({ page }) => {
  await startGame(page);
  await page.setViewportSize({ width: 700, height: 500 });
  await expect.poll(() => page.evaluate(() => {
    const camera = window.gardenEngine.scene.getScene("WinterMountainScene").cameras.main;
    return [camera.width, camera.height];
  })).toEqual([700, 500]);
  expect(page.problems).toEqual([]);
});
