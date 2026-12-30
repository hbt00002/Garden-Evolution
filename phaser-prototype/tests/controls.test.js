import test from "node:test";
import assert from "node:assert/strict";

class FakeElement {
  constructor({ interactive = false } = {}) { this.interactive = interactive; this.listeners = {}; }
  addEventListener(type, fn, options) { (this.listeners[type] ||= []).push({ fn, options }); }
  closest() { return this.interactive ? this : null; }
  fire(type, event = {}) {
    const prevented = { value: false };
    (this.listeners[type] || []).forEach(({ fn }) => fn({ target: this, preventDefault: () => { prevented.value = true; }, ...event }));
    return prevented.value;
  }
}

async function setup({ blocked = false } = {}) {
  globalThis.Element = FakeElement;
  globalThis.HTMLElement = class {};
  const win = new FakeElement();
  win.innerWidth = 400;
  globalThis.window = win;
  const board = new FakeElement();
  const moves = [];
  const state = { blocked, gestures: 0 };
  const { installControls } = await import(`../src/controls.js?${Math.random()}`);
  installControls({ board, onMove: dir => moves.push(dir), blocked: () => state.blocked, onGesture: () => state.gestures++ });
  return { win, board, moves, state };
}

const key = (win, code, extra = {}) => win.fire("keydown", { code, key: code, target: {}, ...extra });

test("arrow keys and WASD make moves, and stop the page from scrolling", async () => {
  const t = await setup();
  assert.equal(key(t.win, "ArrowLeft"), true);
  assert.equal(key(t.win, "KeyW"), true);
  assert.deepEqual(t.moves, ["left", "up"]);
  assert.equal(t.state.gestures, 2);
});

test("other keys, shortcuts and a blocked game are left alone", async () => {
  const t = await setup();
  assert.equal(key(t.win, "KeyQ"), false);
  assert.equal(key(t.win, "KeyA", { ctrlKey: true }), false);
  t.state.blocked = true;
  assert.equal(key(t.win, "ArrowUp"), false, "the key still scrolls a dialog's list");
  assert.deepEqual(t.moves, []);
});

test("a swipe on the board makes one move, then waits for the next touch", async () => {
  const t = await setup();
  t.board.fire("pointerdown", { clientX: 100, clientY: 100, pointerId: 1 });
  t.board.fire("pointermove", { clientX: 110, clientY: 105, pointerId: 1 });   // too short
  t.board.fire("pointermove", { clientX: 160, clientY: 110, pointerId: 1 });   // far enough
  t.board.fire("pointermove", { clientX: 220, clientY: 110, pointerId: 1 });   // already used
  assert.deepEqual(t.moves, ["right"]);
  assert.equal(t.state.gestures, 1);
});

test("another finger, a cancelled touch or a control on the board does not swipe", async () => {
  const t = await setup();
  t.board.fire("pointerdown", { clientX: 100, clientY: 100, pointerId: 1 });
  t.board.fire("pointermove", { clientX: 200, clientY: 100, pointerId: 2 });
  assert.deepEqual(t.moves, []);
  t.board.fire("pointercancel", { pointerId: 1 });
  t.board.fire("pointermove", { clientX: 200, clientY: 100, pointerId: 1 });
  assert.deepEqual(t.moves, []);

  const button = new FakeElement({ interactive: true });
  t.board.fire("pointerdown", { target: button, clientX: 1, clientY: 1, pointerId: 3 });
  t.board.fire("pointermove", { target: button, clientX: 90, clientY: 1, pointerId: 3 });
  assert.deepEqual(t.moves, []);
});

test("the board keeps the browser from scrolling under a finger, except on its controls", async () => {
  const t = await setup();
  assert.equal(t.board.fire("touchstart"), true);
  assert.equal(t.board.fire("touchmove"), true);
  assert.equal(t.board.fire("touchstart", { target: new FakeElement({ interactive: true }) }), false);
  assert.equal(t.board.listeners.touchstart[0].options.passive, false);
});

// Android's back gesture (and iOS's) is a finger moving in from the screen's
// side edge. The phone takes it, but the board would see it too: one touch
// would make a move and leave the game.
test("a finger coming in from the screen's side edge is the system's back gesture, not a move", async () => {
  const t = await setup();
  const swipe = (x0, x1, y0 = 300, y1 = y0, pointerType = "touch") => {
    t.board.fire("pointerdown", { clientX: x0, clientY: y0, pointerId: 1, pointerType });
    t.board.fire("pointermove", { clientX: x1, clientY: y1, pointerId: 1, pointerType });
    t.board.fire("pointerup", { clientX: x1, clientY: y1, pointerId: 1, pointerType });
  };
  swipe(10, 90);     // in from the left edge
  swipe(392, 300);   // in from the right edge
  assert.deepEqual(t.moves, []);
  swipe(10, 10, 200, 280);   // down along the edge: the system does not take it
  swipe(392, 392, 280, 200);
  swipe(30, 110);            // just inside the edge zone
  swipe(10, 90, 300, 300, "mouse");   // a mouse has no back gesture
  assert.deepEqual(t.moves, ["down", "up", "right", "right"]);
});
