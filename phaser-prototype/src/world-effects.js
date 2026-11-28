// The small visual flourishes of the world behind the game: the soft veil when
// a new world arrives, drifting glyphs that come and go, and a gust of wind.
// They are all light CSS-class and element tricks, and all stay quiet when the
// player (or their system) wants little movement.

const EVENT_GLYPHS = ["✦", "●", "✿", "❀", "✧"];
const MOTES = 8;
const EVENT_COLORS = ["#eff9ff", "#82b85f", "#f5d76f", "#f39abb", "#ffe98f"];

// env: the #env element; layer: where the drifting glyphs are added;
// prefs: see preferences.js; getStage(): which world is showing (1-5).
export function createWorldEffects({ env, layer, prefs, getStage }) {
  let eventTimer = null;
  let eventClassTimer = null;
  let veilTimer = null;
  let gustTimer = null;

  // A compositor-only veil softens the scene swap without text, layout work
  // or a synchronous reflow. The game UI remains stable and interactive.
  function transition() {
    labelWhenIdle();
    env.classList.remove("stage-soft-transition");
    clearTimeout(veilTimer);
    requestAnimationFrame(() => env.classList.add("stage-soft-transition"));
    veilTimer = setTimeout(() => {
      env.classList.remove("stage-soft-transition");
    }, prefs.calm ? 100 : 390);
  }

  // Subtle gust: briefly intensify particle drift via a CSS class
  function gust(strong) {
    if (prefs.reduceMotion) return;
    env.classList.add(strong ? "gust-strong" : "gust");
    clearTimeout(gustTimer);
    gustTimer = setTimeout(() => {
      env.classList.remove("gust", "gust-strong");
    }, strong ? 1800 : 1200);
  }

  // The drifting glyphs are made once and only moved by transform. Each
  // flourish used to add new text elements, and laying out their symbols (not
  // in the game's font, so looked up in the system fonts) froze a phone for
  // 50-130 ms on the combo that set it off. A world's glyph, colour and the
  // glyphs' sizes are set when the world changes, while the game is idle.
  const motes = Array.from({ length: MOTES }, () => {
    const mote = document.createElement("span");
    mote.className = "world-event";
    layer.appendChild(mote);
    return mote;
  });
  let labelled = 0;
  function label(stage) {
    if (labelled === stage) return;
    labelled = stage;
    for (const mote of motes) {
      mote.textContent = EVENT_GLYPHS[stage - 1];
      mote.style.setProperty("--event-color", EVENT_COLORS[stage - 1]);
      mote.style.setProperty("--size", `${10 + Math.random() * 13}px`);
    }
  }
  function labelWhenIdle() {
    const run = () => label(getStage());
    if (typeof requestIdleCallback === "function") requestIdleCallback(run, { timeout: 2000 });
    else setTimeout(run, 500);
  }
  labelWhenIdle();

  function event(stage, strong) {
    if (prefs.calm || !prefs.particlesOn || document.hidden) return;
    const count = document.body.classList.contains("perf-low") ? 3 : (strong ? 8 : 5);
    env.classList.remove("event-stage-1", "event-stage-2", "event-stage-3", "event-stage-4", "event-stage-5");
    env.classList.add(`event-stage-${stage}`);
    clearTimeout(eventClassTimer);
    eventClassTimer = setTimeout(() => env.classList.remove(`event-stage-${stage}`), 3600);
    label(stage);
    // A random few, so their sizes vary from one flourish to the next.
    const chosen = motes.slice().sort(() => Math.random() - .5).slice(0, count);
    for (const mote of chosen) {
      mote.getAnimations().forEach(animation => animation.cancel());
      const at = `translate(${(window.innerWidth * (8 + Math.random() * 84) / 100).toFixed(1)}px, ${(window.innerHeight * (55 + Math.random() * 38) / 100).toFixed(1)}px)`;
      const drift = (-70 + Math.random() * 140).toFixed(1);
      mote.animate([
        { offset: 0, opacity: 0, transform: `${at} translate(0px, 25px) scale(0.5) rotate(0deg)`, easing: "ease-out" },
        { offset: .22, opacity: .9, easing: "ease-out" },
        { offset: 1, opacity: 0, transform: `${at} translate(${drift}px, -130px) scale(1.1) rotate(110deg)` }
      ], { duration: 3400, delay: Math.random() * 800, fill: "forwards" });
    }
    gust(stage >= 4 || strong);
  }

  // Every 15-29 seconds the world does something small on its own.
  function schedule() {
    clearTimeout(eventTimer);
    eventTimer = setTimeout(() => {
      event(getStage(), false);
      schedule();
    }, 15000 + Math.random() * 14000);
  }

  return { transition, gust, event, schedule };
}
