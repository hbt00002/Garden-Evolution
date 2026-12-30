// The Phaser scenery: a full-screen world behind the game and a living board
// frame. Loaded by main.js only when WebGL is available; the game itself
// (script.js) does not depend on this module.
import Phaser from "phaser";
import { WinterMountainScene } from "./scenes/WinterMountainScene.js";
import { SnowmeltValleyScene } from "./scenes/SnowmeltValleyScene.js";
import { SpringBloomScene } from "./scenes/SpringBloomScene.js";
import { SakuraGardenScene } from "./scenes/SakuraGardenScene.js";
import { MoonlitFinaleScene } from "./scenes/MoonlitFinaleScene.js";
import { LivingBoardScene } from "./scenes/LivingBoardScene.js";
import { setFrameLimit } from "./frame-rate.js";
import { decodeImagesOffThread } from "./bitmap-images.js";

const mount = document.getElementById("phaserWorld");
const env = document.getElementById("env");
const lowPowerDevice = Boolean(
  (navigator.deviceMemory && navigator.deviceMemory <= 4) ||
  (navigator.hardwareConcurrency && navigator.hardwareConcurrency <= 4)
);
// The worlds and the board's living frame are ambience: slow drifts and soft
// light, nothing that needs 60 frames a second. On a phone or tablet (a touch
// screen) and on weak devices they run at 30, which halves the work they take
// from the main thread that the game's own controls also need. (The tiles
// themselves slide with CSS and stay smooth either way.)
const ambientFps = lowPowerDevice || window.matchMedia("(pointer: coarse)").matches ? 30 : 60;
const ambientFpsConfig = { target: ambientFps, limit: ambientFps === 30 ? 30 : 0 };


// Phaser starts the first scene of its list by itself, before anything here
// can watch that scene's pictures load. An empty scene goes first, so every
// world, the first one too, is started by syncScene below and its loading is
// watched (a failed first world then falls back like any other).
decodeImagesOffThread(Phaser);

class RestingScene extends Phaser.Scene {
  constructor() { super("RestingScene"); }
}

const game = new Phaser.Game({
  type: Phaser.WEBGL,
  audio: { noAudio: true },        // the game's sound is src/audio.js
  parent: mount,
  transparent: true,
  pixelArt: true,
  antialias: false,
  roundPixels: true,
  scale: {
    mode: Phaser.Scale.RESIZE,
    width: window.innerWidth,
    height: window.innerHeight
  },
  render: {
    powerPreference: "high-performance",
    antialias: false,
    pixelArt: true
  },
  fps: { ...ambientFpsConfig, forceSetTimeOut: lowPowerDevice },
  scene: [RestingScene, WinterMountainScene, SnowmeltValleyScene, SpringBloomScene, SakuraGardenScene, MoonlitFinaleScene]
});

// Phaser's RESIZE mode can miss viewport width changes caused by browser
// sidebars, zoom/UI changes or mobile visualViewport updates. Keep the world
// render surface explicitly synchronized so no uncovered strip remains.
let environmentResizeFrame = 0;
const syncEnvironmentViewport = () => {
  cancelAnimationFrame(environmentResizeFrame);
  environmentResizeFrame = requestAnimationFrame(() => {
    // Keep CSS in charge of the host box and resize Phaser to the layout
    // viewport. visualViewport is intentionally not used for dimensions: at
    // browser/pinch zoom it can be substantially narrower than 100vw and an
    // inline width based on it leaves a black strip on the right.
    mount.style.removeProperty("width");
    mount.style.removeProperty("height");
    const bounds = mount.getBoundingClientRect();
    const width = Math.ceil(Math.max(bounds.width, window.innerWidth, document.documentElement.clientWidth));
    const height = Math.ceil(Math.max(bounds.height, window.innerHeight, document.documentElement.clientHeight));
    if (game.scale.width !== width || game.scale.height !== height) game.scale.resize(width, height);
    game.scene.getScenes(true).forEach(scene => scene.fitWorld?.());
  });
};
// Phaser would also measure the world's box every half second
// (getBoundingClientRect), forcing the page to be laid out on that frame, often
// one where a move has just changed the tiles. The game follows its size above,
// and Phaser still checks after a window resize.
game.scale.resizeInterval = Infinity;
window.addEventListener("resize", syncEnvironmentViewport, { passive: true });
window.visualViewport?.addEventListener("resize", syncEnvironmentViewport, { passive: true });
new ResizeObserver(syncEnvironmentViewport).observe(document.documentElement);

window.gardenEngine = game;
game.registry.set("lowPower", lowPowerDevice);
env.dataset.phaserActive = "";

const boardMount = document.getElementById("boardEngine");
const boardGame = new Phaser.Game({
  type: Phaser.WEBGL,
  audio: { noAudio: true },
  parent: boardMount,
  transparent: true,
  pixelArt: true,
  antialias: false,
  roundPixels: true,
  scale: { mode: Phaser.Scale.RESIZE, width: boardMount.clientWidth || 480, height: boardMount.clientHeight || 480 },
  render: { powerPreference: "high-performance", antialias: false, pixelArt: true },
  fps: ambientFpsConfig,
  scene: [LivingBoardScene]
});
window.gardenBoardEngine = boardGame;

// The board's size, as laid out. Phaser would read it from the board's
// on-screen box (getBoundingClientRect), which includes the little bounce the
// board does on every merge (a transform: scale) and the box's position: each
// merge then looked like a resize and rebuilt the frame, about 150 ms of
// frozen screen on a mid-range phone (Galaxy M31) while the tiles slid. A
// ResizeObserver reports the layout size, which a transform does not change.
let boardBox = { width: boardMount.clientWidth, height: boardMount.clientHeight };
boardGame.scale.getParentBounds = function () {
  if (this.parentSize.width === boardBox.width && this.parentSize.height === boardBox.height) return false;
  this.parentSize.setSize(boardBox.width, boardBox.height);
  return true;
};

// Phaser's RESIZE mode measures its parent when the window announces a resize.
// Turning a phone fires that event before the new layout has settled, so the
// board's canvas can keep an in-between size (a frame smaller than the tiles
// laid over it) until the next resize, which may never come. Check the canvas
// against the real box whenever that box changes, and once more shortly after a
// rotation, which iPhones finish in two steps.
let boardSyncFrame = 0;
const syncBoardViewport = () => {
  cancelAnimationFrame(boardSyncFrame);
  boardSyncFrame = requestAnimationFrame(() => {
    if (boardBox.width < 1 || boardBox.height < 1) return;
    // In RESIZE mode Phaser takes its size from the parent size it last
    // measured, so give it the box first, then let it refresh itself.
    boardGame.scale.getParentBounds();
    if (Math.abs(boardGame.scale.width - boardBox.width) >= 1 || Math.abs(boardGame.scale.height - boardBox.height) >= 1) {
      boardGame.scale.refresh();
      paintBoardOnce();
    }
  });
};
new ResizeObserver(([entry]) => {
  boardBox = { width: entry.contentRect.width, height: entry.contentRect.height };
  syncBoardViewport();
}).observe(boardMount);
window.addEventListener("resize", syncBoardViewport, { passive: true });
window.visualViewport?.addEventListener("resize", syncBoardViewport, { passive: true });
window.addEventListener("orientationchange", () => [0, 150, 500, 1200].forEach(ms => setTimeout(syncBoardViewport, ms)));

// A canvas that is resized while its loop sleeps goes blank until the next
// frame, so give a sleeping board a moment to paint the new size. (Not while
// the garden view hides it: it is repainted when the view closes.)
let lookingAround = false;
let boardPaintTimer = 0;
const paintBoardOnce = () => {
  if (boardGame.loop.running || lookingAround) return;
  boardGame.loop.wake();
  clearTimeout(boardPaintTimer);
  boardPaintTimer = setTimeout(() => {
    if (!motionAllowed || lookingAround || document.hidden) boardGame.loop.sleep();
  }, 300);
};
boardGame.registry.set("lowPower", lowPowerDevice);
env.dataset.boardEngine = "";

let motionAllowed = true;
const applyEnginePreferences = ({ motionOn = true, particlesOn = true } = {}) => {
  motionAllowed = motionOn;
  game.scene.getScenes(false).forEach(scene => scene.setExtraParticles?.(particlesOn));
  boardGame.scene.getScene("LivingBoardScene")?.setExtraParticles?.(particlesOn);

  // Sleeping Phaser's loops freezes the current rendered frame, so disabling
  // motion does not blank either canvas and can be resumed instantly.
  if (motionOn && !document.hidden) {
    game.loop.wake();
    boardGame.loop.wake();
  } else {
    game.loop.sleep();
    boardGame.loop.sleep();
  }
};
window.addEventListener("garden:preferences", event => applyEnginePreferences(event.detail));

// With the living background off the loops sleep, and a sleeping loop neither
// starts a scene nor draws one. Wake them for a moment whenever the picture
// must change anyway (a new world, a pan), then let them sleep again.
let stillSleepTimer = 0;
const paintWhileStill = ms => {
  if (motionAllowed) return;
  game.loop.wake();
  boardGame.loop.wake();
  clearTimeout(stillSleepTimer);
  stillSleepTimer = setTimeout(() => {
    if (!motionAllowed) {
      game.loop.sleep();
      boardGame.loop.sleep();
    }
  }, ms);
};

// Looking around the garden: slide the visible worlds' cameras across the
// painting (src/world-view.js). Drags arrive faster than frames, so only the
// newest position is applied, once per frame. With the living background off
// the loops are asleep, so wake them for a moment so the new framing is painted.
let panFrame = 0;
let pendingPan;
const applyPan = () => {
  panFrame = 0;
  const fraction = pendingPan;
  game.scene.getScenes(true).forEach(scene => scene.setPan?.(fraction));
};
window.addEventListener("garden:world-pan", event => {
  pendingPan = event.detail?.fraction ?? null;
  if (pendingPan === null) {      // going back to the normal framing: no waiting
    cancelAnimationFrame(panFrame);
    applyPan();
  } else if (!panFrame) {
    panFrame = requestAnimationFrame(applyPan);
  }
  paintWhileStill(300);
});

// While the garden view or a world showcase has the screen, the world follows
// the player's finger at the screen's full rate and the board's frame, which is
// hidden behind the view, rests.
window.addEventListener("garden:world-focus", event => {
  const looking = Boolean(event.detail?.active);
  lookingAround = looking;
  setFrameLimit(game.loop, looking ? 0 : ambientFpsConfig.limit);
  if (looking) boardGame.loop.sleep();
  else {
    syncBoardViewport();            // the phone may have been turned meanwhile
    if (motionAllowed && !document.hidden) boardGame.loop.wake();
  }
});

window.addEventListener("garden:score-confirm", event => {
  if (event.detail?.open) {
    game.loop.sleep();
    boardGame.loop.sleep();
  } else if (!document.hidden && motionAllowed) {
    game.loop.wake();
    boardGame.loop.wake();
  }
});

document.addEventListener("visibilitychange", () => {
  if (document.hidden || !motionAllowed) {
    game.loop.sleep();
    boardGame.loop.sleep();
  } else {
    game.loop.wake();
    boardGame.loop.wake();
  }
});

const SCENE_TEXTURES = {
  WinterMountainScene: ["mountain-ridge-v2", "snow-tile", "spruce-large", "spruce-medium", "spruce-small", "shrub-a", "shrub-b", "rock-large", "rock-medium", "snow-dot"],
  SnowmeltValleyScene: ["s2v3-mountains", "s2v3-meadow", "s2v3-acacia", "s2v3-hornbeam", "s2v3-cottage", "s2v3-frog", "s2v3-mote"],
  SpringBloomScene: ["s3-hills", "s3-terrain", "s3-tree", "s3-turtle", "s3-bird", "s3-flying-bird", "s3-hive", "s3-nest", "s3-bee", "s3-terrain-horizon-mask"],
  SakuraGardenScene: ["s4-mountains", "s4-valley", "s4-tree", "s4-mid-tree", "s4-petal-pile", "s4-valley-mask", "s4-mid-tree-pixel", "s4-petal-pile-pixel", "s4-petal"],
  MoonlitFinaleScene: ["s5-garden", "s5-moon-branch", "s5-moon-reeds", "s5-moon-moth", "s5-lantern-glow", "s5-water-glow", "s5-firefly", "s5-night-petal"]
};
const SCENE_KEYS = Object.keys(SCENE_TEXTURES);
const sceneKeyForStage = stage => stage === 1 ? "WinterMountainScene" : stage === 2 ? "SnowmeltValleyScene" : stage === 3 ? "SpringBloomScene" : stage === 4 ? "SakuraGardenScene" : stage === 5 ? "MoonlitFinaleScene" : null;
const stageForSceneKey = key => SCENE_KEYS.indexOf(key) + 1;
const warmedWorlds = new Set();
const pendingWorldWarms = new Set();
const pendingSceneStarts = new Set();
const pendingSceneDisposals = new Map();
// A world whose pictures did not all arrive (a dropped connection on a phone)
// is never shown: Phaser would draw a black world full of green "missing"
// squares. The world the player was in stays on screen, or, when there is
// none, the game's own drawn scenery; the new world is tried again when the
// connection comes back and every few seconds until it loads.
const failedWorlds = new Set();
let drawnScenery = false;
let worldRetryTimer = 0;
let worldRetryDelay = 4000;
const watchWorldLoading = () => SCENE_KEYS.forEach(key => {
  const scene = game.scene.getScene(key);
  if (!scene?.events || scene.loadWatched) return;
  scene.loadWatched = true;
  // A scene's create() cannot build a world from pictures that are missing
  // (it stops halfway, the scene stuck): skip it this time; the world is
  // closed again as soon as it reports being created (see worldFailedToLoad).
  const failed = () => {
    failedWorlds.add(key);
    scene.create = () => {};
  };
  // Every start begins afresh. Phaser drops a loader's listeners when its scene
  // shuts down, so the loader is watched again on each start (the scene's own
  // events last).
  scene.events.on(Phaser.Scenes.Events.START, () => {
    failedWorlds.delete(key);
    delete scene.create;   // its own create() again
    scene.load.off(Phaser.Loader.Events.FILE_LOAD_ERROR, failed);
    scene.load.on(Phaser.Loader.Events.FILE_LOAD_ERROR, failed);
  });
});
const showDrawnScenery = on => {
  if (drawnScenery === on) return;
  drawnScenery = on;
  env.toggleAttribute("data-phaser-active", !on);
  mount.hidden = on;
  if (on) window.dispatchEvent(new CustomEvent("garden:scenery-failed"));
};
const retryWorld = () => {
  clearTimeout(worldRetryTimer);
  worldRetryTimer = 0;
  const key = sceneKeyForStage(Number(env.dataset.stage || 1));
  if (!key || !failedWorlds.has(key) || game.scene.isActive(key) || pendingSceneStarts.has(key)) return;
  syncScene();
};
const scheduleWorldRetry = () => {
  clearTimeout(worldRetryTimer);
  worldRetryTimer = setTimeout(retryWorld, worldRetryDelay);
  worldRetryDelay = Math.min(worldRetryDelay * 2, 30000);
};
window.addEventListener("online", retryWorld);
const worldFailedToLoad = key => {
  const scene = game.scene.getScene(key);
  scene?.cameras?.main?.setVisible(false);
  game.scene.stop(key);
  if (key !== sceneKeyForStage(Number(env.dataset.stage || 1))) return;
  const anotherShown = SCENE_KEYS.some(other => other !== key && !failedWorlds.has(other) &&
    game.scene.isActive(other) && game.scene.getScene(other)?.cameras?.main?.visible);
  if (!anotherShown) showDrawnScenery(true);
  scheduleWorldRetry();
};
const worldLoaded = () => {
  worldRetryDelay = 4000;
  showDrawnScenery(false);
};
const cancelSceneDisposal = key => {
  const timer = pendingSceneDisposals.get(key);
  if (timer) clearTimeout(timer);
  pendingSceneDisposals.delete(key);
};
const warmWorldScene = stage => {
  const sceneKey = sceneKeyForStage(stage);
  if (!sceneKey || warmedWorlds.has(stage) || pendingWorldWarms.has(stage) || pendingSceneStarts.has(sceneKey) || game.scene.isActive(sceneKey) || game.scene.isSleeping(sceneKey)) return;
  pendingWorldWarms.add(stage);
  const prepare = () => {
    if (Number(env.dataset.stage || 1) >= stage || pendingSceneStarts.has(sceneKey) || game.scene.isActive(sceneKey) || game.scene.isSleeping(sceneKey)) {
      pendingWorldWarms.delete(stage);
      return;
    }
    const target = game.scene.getScene(sceneKey);
    if (!target) {
      pendingWorldWarms.delete(stage);
      return;
    }
    target.events.once(Phaser.Scenes.Events.CREATE, () => {
      pendingSceneStarts.delete(sceneKey);
      const createdScene = game.scene.getScene(sceneKey);
      if (!createdScene?.cameras?.main) {
        warmedWorlds.delete(stage);
        requestAnimationFrame(syncScene);
        return;
      }
      // Never keep a half-loaded world asleep to wake it later.
      if (failedWorlds.has(sceneKey)) {
        warmedWorlds.delete(stage);
        worldFailedToLoad(sceneKey);
        return;
      }
      // The player may reach this world while its hidden warm-up is still
      // finishing. Never hide/sleep a scene that has become the active world.
      if (Number(env.dataset.stage || 1) >= stage) {
        createdScene.cameras.main.setVisible(true);
        releaseOtherScenes(sceneKey);
        requestAnimationFrame(syncScene);
        return;
      }
      // Render one practically transparent frame before sleeping. That first
      // draw uploads decoded textures to WebGL now instead of on transition.
      // A camera's background colour ignores its alpha: drawn opaque, it covered
      // this world in the next world's flat sky for that frame (a pale flash
      // about a second after Play). Keep it clear for the frame, then give it back.
      const sky = createdScene.cameras.main.backgroundColor.clone();
      createdScene.cameras.main.setBackgroundColor("rgba(0,0,0,0)").setAlpha(.001).setVisible(true);
      game.events.once(Phaser.Core.Events.POST_RENDER, () => {
        if (!createdScene.cameras?.main) return;
        createdScene.cameras.main.setBackgroundColor(sky);
        if (Number(env.dataset.stage || 1) >= stage) {
          createdScene.cameras.main.setAlpha(1).setVisible(true);
          releaseOtherScenes(sceneKey);
          return;
        }
        // Restore full opacity only after the warm scene is no longer
        // renderable. Setting alpha to 1 while visible exposed one complete
        // frame of the next world on some devices.
        createdScene.cameras.main.setVisible(false);
        createdScene.scene.sleep();
        createdScene.cameras.main.setAlpha(1);
      });
    });
    // SceneManager does not expose ScenePlugin.launch(). Starting through the
    // manager keeps the current world alive while the next one renders its
    // hidden warm-up frame.
    pendingWorldWarms.delete(stage);
    warmedWorlds.add(stage);
    watchWorldLoading();
    pendingSceneStarts.add(sceneKey);
    target.events.once(Phaser.Scenes.Events.SHUTDOWN, () => pendingSceneStarts.delete(sceneKey));
    try {
      game.scene.start(sceneKey);
    } catch (error) {
      pendingSceneStarts.delete(sceneKey);
      throw error;
    }
  };
  if ("requestIdleCallback" in window) requestIdleCallback(prepare, { timeout: 1600 });
  else setTimeout(prepare, 700);
};
window.addEventListener("garden:game-started", () => warmWorldScene(2), { once: true });
// The game now starts before this module has loaded, so on a slow connection
// the player may already be playing: prepare the next world right away.
if (!document.body.classList.contains("start-menu-active")) warmWorldScene(2);

const releaseOtherScenes = activeKey => {
  SCENE_KEYS.forEach(key => {
    if (key === activeKey || (!game.scene.isActive(key) && !game.scene.isSleeping(key) && !game.scene.isPaused(key))) return;
    const keyStage = stageForSceneKey(key);
    const activeStage = Number(env.dataset.stage || 1);
    // A prepared next world is deliberately sleeping; do not dispose it when
    // a late viewport/boot synchronization reaffirms the current world.
    if (game.scene.isSleeping(key) && warmedWorlds.has(keyStage) && keyStage > activeStage) return;
    game.scene.getScene(key)?.cameras?.main?.setVisible(false);
    if (pendingSceneDisposals.has(key)) return;
    // Hide immediately, dispose after the visual swap. Deleting the old GPU
    // textures on the same frame as the new world's first frame caused a spike.
    const timer = setTimeout(() => {
      pendingSceneDisposals.delete(key);
      const currentKey = sceneKeyForStage(Number(env.dataset.stage || 1));
      if (currentKey === key) {
        game.scene.getScene(key)?.cameras?.main?.setVisible(true);
        return;
      }
      const dispose = () => {
        if (sceneKeyForStage(Number(env.dataset.stage || 1)) === key) return;
        pendingSceneStarts.delete(key);
        game.scene.stop(key);
        SCENE_TEXTURES[key].forEach(textureKey => {
          if (game.textures.exists(textureKey)) game.textures.remove(textureKey);
        });
        warmedWorlds.delete(keyStage);
        pendingWorldWarms.delete(keyStage);
      };
      if ("requestIdleCallback" in window) requestIdleCallback(dispose, { timeout: 3000 });
      else setTimeout(dispose, 80);
    }, 1200);
    pendingSceneDisposals.set(key, timer);
  });
};

const syncScene = () => {
  paintWhileStill(1500);           // long enough to load, start and crossfade the world
  const stage = Number(env.dataset.stage || 1);
  const sceneKey = sceneKeyForStage(stage);
  mount.hidden = !sceneKey || drawnScenery;
  env.toggleAttribute("data-phaser-active", Boolean(sceneKey) && !drawnScenery);
  watchWorldLoading();
  const targetScene = game.scene.getScene(sceneKey);
  // The local ?stage=N art-review helper can update the DOM a frame before
  // Phaser has registered every configured scene. Retry after registration
  // instead of dereferencing a temporary null scene and leaving all scenes
  // stacked in their startup order.
  if (!targetScene) {
    requestAnimationFrame(syncScene);
    return;
  }
  cancelSceneDisposal(sceneKey);
  if (game.scene.isSleeping(sceneKey) || game.scene.isPaused(sceneKey)) {
    worldLoaded();
    targetScene.cameras?.main?.setVisible(true);
    game.scene.wake(sceneKey);
    releaseOtherScenes(sceneKey);
  } else if (!game.scene.isActive(sceneKey)) {
    if (pendingSceneStarts.has(sceneKey)) return;
    // A previously warmed/stopped scene can retain its hidden camera flag.
    // Restore visibility before starting; CREATE is not guaranteed on every
    // restart path in the same order as the warm-up callback.
    targetScene.cameras?.main?.setVisible(true);
    targetScene.events.once(Phaser.Scenes.Events.CREATE, () => {
      pendingSceneStarts.delete(sceneKey);
      const createdScene = game.scene.getScene(sceneKey);
      if (!createdScene?.cameras?.main) {
        requestAnimationFrame(syncScene);
        return;
      }
      if (failedWorlds.has(sceneKey)) {
        worldFailedToLoad(sceneKey);
        return;
      }
      worldLoaded();
      createdScene.cameras.main.setVisible(true);
      releaseOtherScenes(sceneKey);
    });
    pendingSceneStarts.add(sceneKey);
    targetScene.events.once(Phaser.Scenes.Events.SHUTDOWN, () => pendingSceneStarts.delete(sceneKey));
    try {
      game.scene.start(sceneKey);
    } catch (error) {
      pendingSceneStarts.delete(sceneKey);
      throw error;
    }
  } else {
    if (!targetScene.cameras?.main) {
      requestAnimationFrame(syncScene);
      return;
    }
    if (failedWorlds.has(sceneKey)) {
      worldFailedToLoad(sceneKey);
      return;
    }
    worldLoaded();
    targetScene.cameras.main.setVisible(true);
    releaseOtherScenes(sceneKey);
  }
  // A scene may be created for the first time during the stage switch. Apply
  // the saved particle preference again after its create() lifecycle runs.
  setTimeout(() => game.scene.getScene(sceneKey)?.setExtraParticles?.(
    !document.body.classList.contains("particles-off")
  ), 0);
  // Prepare only the next world, incrementally during idle time. This avoids
  // decoding several large PNGs on the exact frame the stage changes.
  if (stage > 1) setTimeout(() => warmWorldScene(stage + 1), 1400);
};
const observer = new MutationObserver(syncScene);
observer.observe(env, { attributes: true, attributeFilter: ["data-stage"] });
const syncBoardStage = () => boardGame.scene.getScene("LivingBoardScene")?.setStage(Number(env.dataset.stage || 1));
const boardObserver = new MutationObserver(syncBoardStage);
boardObserver.observe(env, { attributes: true, attributeFilter: ["data-stage"] });

window.addEventListener("garden:combo", (event) => {
  const stage = Number(env.dataset.stage || 1);
  const key = stage === 5 ? "MoonlitFinaleScene" : stage === 4 ? "SakuraGardenScene" : stage === 3 ? "SpringBloomScene" : stage === 2 ? "SnowmeltValleyScene" : "WinterMountainScene";
  game.scene.getScene(key)?.setHype(event.detail?.combo || 0);
});

// The game (script.js) is loaded alongside this module, in either order, and
// may already have set the stage or the preferences before the observers and
// listeners above existed. Synchronize once more now that both systems are
// ready instead of waiting for a later change.
game.events.once("ready", syncScene);
requestAnimationFrame(syncScene);
setTimeout(syncScene, 500);
setTimeout(syncEnvironmentViewport, 0);
setTimeout(syncEnvironmentViewport, 500);
setTimeout(syncBoardStage, 120);
setTimeout(() => applyEnginePreferences({
  motionOn: !document.body.classList.contains("motion-off") && !matchMedia("(prefers-reduced-motion: reduce)").matches,
  particlesOn: !document.body.classList.contains("particles-off")
}), 180);
