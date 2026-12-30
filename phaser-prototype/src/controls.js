// Turning the player's keys, swipes and drags into moves. The keyboard works
// anywhere on the page (except while typing); swipes and drags work on the
// board. The board stops the browser from scrolling or zooming under a finger.
import { directionForKey, swipeDirection } from "./input.js";

const SWIPE_THRESHOLD = 24;
// The strip along each side of the screen where Android's back gesture (and
// iOS's) begins: about 24 dp at the default sensitivity.
const EDGE_ZONE = 24;

// A touch that starts in a side edge zone and heads inwards is the system's
// back gesture; the phone acts on it, so the board must not make a move too.
// Along the edge (up or down), or with a mouse, it is an ordinary swipe.
function isEdgeGesture(start, dir) {
  if (start.type !== "touch") return false;
  if (dir === "right") return start.x < EDGE_ZONE;
  if (dir === "left") return start.x > window.innerWidth - EDGE_ZONE;
  return false;
}

const INTERACTIVE = "input, textarea, select, button, form, [contenteditable='true']";
const isInteractiveControl = target => target instanceof Element && Boolean(target.closest(INTERACTIVE));

// board: the board element. onMove(direction): make a move. blocked(): true
// while something else (a dialog, the menu) owns the input. onGesture(): the
// player touched the game (the first one unlocks sound).
export function installControls({ board, onMove, blocked, onGesture }) {
  window.addEventListener("keydown", event => {
    if (event.target instanceof HTMLElement && event.target.matches("input, textarea, select, [contenteditable='true']")) return;
    const dir = directionForKey(event);
    // Leave the key alone while a dialog is open so arrows can still scroll
    // the leaderboard list and browser shortcuts keep working.
    if (!dir || blocked()) return;
    event.preventDefault();
    onGesture();
    onMove(dir);
  }, { passive: false });

  let pointerStart = null;
  board.addEventListener("pointerdown", event => {
    if (isInteractiveControl(event.target)) {
      pointerStart = null;
      return;
    }
    onGesture();
    pointerStart = { x: event.clientX, y: event.clientY, id: event.pointerId, type: event.pointerType };
  });
  board.addEventListener("pointermove", event => {
    if (isInteractiveControl(event.target)) return;
    if (!pointerStart || event.pointerId !== pointerStart.id) return;
    const dir = swipeDirection(event.clientX - pointerStart.x, event.clientY - pointerStart.y, SWIPE_THRESHOLD);
    if (!dir) return;
    const start = pointerStart;
    pointerStart = null;
    if (!isEdgeGesture(start, dir)) onMove(dir);
  });
  const endPointer = event => { if (pointerStart && event.pointerId === pointerStart.id) pointerStart = null; };
  board.addEventListener("pointerup", endPointer);
  board.addEventListener("pointercancel", endPointer);
  board.addEventListener("pointerleave", endPointer);

  const holdStill = event => { if (!isInteractiveControl(event.target)) event.preventDefault(); };
  board.addEventListener("touchstart", holdStill, { passive: false });
  board.addEventListener("touchmove", holdStill, { passive: false });
}
