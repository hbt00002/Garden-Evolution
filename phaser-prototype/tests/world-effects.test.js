import test from "node:test";
import assert from "node:assert/strict";
import { createWorldEffects } from "../src/world-effects.js";

function setup({ calm = false, particlesOn = true, reduceMotion = false, hidden = false, perfLow = false, stage = 2 } = {}) {
  const classes = new Set();
  const env = { classList: { add: (...names) => names.forEach(n => classes.add(n)), remove: (...names) => names.forEach(n => classes.delete(n)) } };
  const motes = [];
  const layer = { appendChild: mote => motes.push(mote) };
  globalThis.document = {
    hidden,
    body: { classList: { contains: name => name === "perf-low" && perfLow } },
    createElement: () => {
      const mote = {
        className: "", textContent: "", runs: [], cancelled: 0,
        style: { props: {}, setProperty(k, v) { this.props[k] = v; } },
        animate(keyframes, options) { const run = { keyframes, options, cancel: () => { mote.cancelled++; } }; mote.runs.push(run); return run; },
        getAnimations: () => mote.runs.slice(-1)
      };
      return mote;
    }
  };
  globalThis.window = { innerWidth: 400, innerHeight: 800 };
  globalThis.requestAnimationFrame = fn => fn();
  const idle = [];
  globalThis.requestIdleCallback = fn => idle.push(fn);
  const state = { stage };
  const prefs = { calm, particlesOn, reduceMotion };
  const fx = createWorldEffects({ env, layer, prefs, getStage: () => state.stage });
  const animated = () => motes.filter(m => m.runs.length);
  return { fx, classes, motes, prefs, state, idle, animated };
}
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

// Each flourish used to add new text elements; laying out their symbols (not in
// the game's font, so looked up in the system fonts) froze a phone for
// 50-130 ms on the combo that set it off. The glyphs are now made once and
// only moved by transform, which needs no layout.
test("the glyphs are made once, and a flourish adds no elements", () => {
  const t = setup();
  assert.equal(t.motes.length, 8, "made when the game starts");
  t.fx.event(2, true);
  t.fx.event(2, false);
  assert.equal(t.motes.length, 8);
});

test("a flourish drifts its glyphs up from where they start, as before", () => {
  const t = setup({ stage: 3 });
  t.idle.splice(0).forEach(fn => fn());
  t.fx.event(3, false);
  const moving = t.animated();
  assert.equal(moving.length, 5);
  assert.ok(t.classes.has("event-stage-3"));
  assert.ok(t.classes.has("gust"), "worlds 1-3 get a light gust");
  assert.ok(t.motes.every(m => m.textContent === "✿"));
  const { keyframes, options } = moving[0].runs[0];
  assert.equal(options.duration, 3400);
  assert.ok(options.delay >= 0 && options.delay <= 800);
  assert.deepEqual(keyframes.map(k => k.offset), [0, .22, 1]);
  assert.deepEqual(keyframes.map(k => k.opacity), [0, .9, 0]);
  assert.ok(keyframes.slice(0, 2).every(k => k.easing === "ease-out"), "eased like the CSS animation it replaces");
  const [, x, y] = keyframes[0].transform.match(/^translate\(([\d.]+)px, ([\d.]+)px\) translate\(0px, 25px\) scale\(0\.5\) rotate\(0deg\)$/);
  assert.ok(x >= 400 * .08 && x <= 400 * .92, "8-92% across");
  assert.ok(y >= 800 * .55 && y <= 800 * .93, "55-93% down");
  const end = keyframes[2].transform.match(/^translate\(([\d.]+)px, ([\d.]+)px\) translate\((-?[\d.]+)px, -130px\) scale\(1\.1\) rotate\(110deg\)$/);
  assert.ok(end, keyframes[2].transform);
  assert.deepEqual([end[1], end[2]], [x, y], "it starts and ends from the same spot");
  assert.ok(Math.abs(end[3]) <= 70, "drifts up to 70 px sideways");
});

test("a strong flourish has more glyphs, a weak device fewer", () => {
  assert.equal((() => { const t = setup(); t.fx.event(1, true); return t.animated().length; })(), 8);
  assert.equal((() => { const t = setup({ perfLow: true }); t.fx.event(1, true); return t.animated().length; })(), 3);
  const late = setup();
  late.fx.event(4, false);
  assert.ok(late.classes.has("gust-strong"), "the later worlds have a stronger breeze");
});

test("a glyph still drifting starts over cleanly", () => {
  const t = setup();
  t.fx.event(2, true);
  t.fx.event(2, true);
  assert.ok(t.motes.every(m => m.cancelled === 1 && m.runs.length === 2));
});

test("a new world's glyph, colour and sizes are set while idle, not on a combo", () => {
  const t = setup({ stage: 1 });
  t.idle.splice(0).forEach(fn => fn());
  assert.ok(t.motes.every(m => m.textContent === "✦"));
  t.state.stage = 4;
  t.fx.transition();
  assert.ok(t.motes.every(m => m.textContent === "✦"), "not yet: the world has only just changed");
  t.idle.splice(0).forEach(fn => fn());
  assert.ok(t.motes.every(m => m.textContent === "❀" && m.style.props["--event-color"] === "#f39abb"));
  const sizes = t.motes.map(m => parseFloat(m.style.props["--size"]));
  assert.ok(sizes.every(size => size >= 10 && size <= 23));
  // A flourish before that idle moment still shows the right glyph.
  t.state.stage = 5;
  t.fx.event(5, false);
  assert.ok(t.motes.every(m => m.textContent === "✧"));
});

test("nothing moves when the player wants calm, has particles off, or the page is hidden", () => {
  for (const options of [{ calm: true }, { particlesOn: false }, { hidden: true }]) {
    const t = setup(options);
    t.fx.event(2, true);
    assert.equal(t.animated().length, 0, JSON.stringify(options));
    assert.equal([...t.classes].length, 0, JSON.stringify(options));
  }
});

test("a gust is skipped when the system asks for reduced motion", () => {
  const t = setup({ reduceMotion: true });
  t.fx.gust(true);
  assert.equal(t.classes.size, 0);
  const normal = setup();
  normal.fx.gust(false);
  assert.ok(normal.classes.has("gust"));
  normal.fx.gust(true);
  assert.ok(normal.classes.has("gust-strong"));
});

test("the veil for a new world is brief, and shorter still when calm", async () => {
  const quick = setup({ calm: true });
  quick.fx.transition();
  assert.ok(quick.classes.has("stage-soft-transition"));
  await wait(160);
  assert.equal(quick.classes.has("stage-soft-transition"), false);
});
