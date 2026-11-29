import { test, expect, startGame } from "./fixtures.js";

// Redrawing the board for a new world (its frame and sixteen cells, and in
// the third world its meadow of grass and tulips) took 30-60 ms on a phone, on
// the very move that changed the world. The next world's board is now drawn
// while the game is idle, so the change itself only shows it.

const countBoardWork = page => page.evaluate(() => {
  const board = window.gardenBoardEngine.scene.getScene("LivingBoardScene");
  window.__boardWork = { bakeFrame: 0, buildSpringFlora: 0 };
  for (const name of Object.keys(window.__boardWork)) {
    const original = board[name];
    board[name] = function (...args) { window.__boardWork[name]++; return original.apply(this, args); };
  }
});

// The board prepares itself one piece at a time when the game is idle. A
// browser drawing without a GPU (as in CI) is never idle, so each piece waited
// for its 2 s timeout: 8.5 s per world (with a GPU it takes 55-70 ms). Here an
// idle moment comes at once; what is tested is that the board is ready before
// the world changes, not how long the browser takes to be idle.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    window.requestIdleCallback = fn => setTimeout(() => fn({ didTimeout: false, timeRemaining: () => 50 }), 0);
    window.cancelIdleCallback = id => clearTimeout(id);
  });
});

const boardSettled = page => expect.poll(() => page.evaluate(() =>
  window.gardenBoardEngine.scene.getScene("LivingBoardScene").prepareHandle === 0), { timeout: 20000 }).toBe(true);

const frameSample = page => page.evaluate(() => new Promise(resolve => {
  const board = window.gardenBoardEngine.scene.getScene("LivingBoardScene");
  board.frameTexture.snapshot(image => {
    const canvas = document.createElement("canvas");
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext("2d");
    context.drawImage(image, 0, 0);
    resolve(Array.from(context.getImageData(0, 0, canvas.width, canvas.height).data.filter((_, i) => i % 3 === 0)));
  });
}));

test("the next world's board is ready before the world changes", async ({ page }) => {
  await startGame(page);
  await countBoardWork(page);
  for (const stage of [2, 3, 4]) {
    await boardSettled(page);          // idle: the next board is prepared
    // Only the change itself, up to the board having switched (the observer
    // runs as a microtask), before the next idle moment prepares the one after.
    const { before, after, shown } = await page.evaluate(async stage => {
      const before = { ...window.__boardWork };
      window.debugSetEnvironmentStage(stage);
      await Promise.resolve();
      const board = window.gardenBoardEngine.scene.getScene("LivingBoardScene");
      return { before, after: { ...window.__boardWork }, shown: board.stage };
    }, stage);
    expect(shown).toBe(stage);
    expect(after, `world ${stage}`).toEqual(before);
  }
  expect(page.problems).toEqual([]);
});

test("a board prepared ahead looks exactly like one drawn on the spot", async ({ page }) => {
  await startGame(page);
  for (const stage of [2, 3, 4, 5]) {
    await boardSettled(page);
    await page.evaluate(stage => window.debugSetEnvironmentStage(stage), stage);
    await boardSettled(page);          // and settled at the board's exact size
    const prepared = await frameSample(page);
    // Throw the prepared frames away and draw this world's on the spot, as
    // after the browser takes the graphics context away and gives it back.
    await page.evaluate(() => window.gardenBoardEngine.scene.getScene("LivingBoardScene").restoreBoard());
    const drawn = await frameSample(page);
    expect(prepared.length, `world ${stage}`).toBe(drawn.length);
    expect(prepared.every((value, i) => value === drawn[i]), `world ${stage} pixels`).toBe(true);
  }
});

test("turning the phone still gives a board of the right size in every world", async ({ page }) => {
  await startGame(page);
  await boardSettled(page);
  await page.setViewportSize({ width: 360, height: 700 });
  for (const stage of [2, 3]) {
    await page.evaluate(stage => window.debugSetEnvironmentStage(stage), stage);
    await expect.poll(() => page.evaluate(() => {
      const board = window.gardenBoardEngine.scene.getScene("LivingBoardScene");
      return board.frameTexture.width === Math.floor(board.scale.width) && board.frameTexture.height === Math.floor(board.scale.height);
    })).toBe(true);
    await boardSettled(page);
  }
  expect(page.problems).toEqual([]);
});
