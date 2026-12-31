import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

// A phone keeps every texture of the worlds it has visited decoded in memory
// (width x height x 4 bytes), however small the file is. These budgets keep a
// new painting from quietly doubling that; shrink it with tools/shrink-sprites.mjs.
const assets = new URL("../public/assets/", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");

function decodedBytes(folder) {
  let total = 0;
  const walk = dir => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path);
      else if (name.endsWith(".png") || name.endsWith(".webp")) {
        const { width, height } = imageSize(path);
        total += width * height * 4;
      }
    }
  };
  if (existsSync(join(assets, folder))) walk(join(assets, folder));
  return total;
}

// The pixel size of a PNG or WebP file, read from its header.
export function imageSize(path) {
  const data = readFileSync(path);
  if (data.toString("ascii", 1, 4) === "PNG") return { width: data.readUInt32BE(16), height: data.readUInt32BE(20) };
  const chunk = data.toString("ascii", 12, 16);
  if (chunk === "VP8X") return { width: 1 + data.readUIntLE(24, 3), height: 1 + data.readUIntLE(27, 3) };
  if (chunk === "VP8 ") return { width: data.readUInt16LE(26) & 0x3fff, height: data.readUInt16LE(28) & 0x3fff };
  if (chunk === "VP8L") {
    const bits = data.readUInt32LE(21);
    return { width: 1 + (bits & 0x3fff), height: 1 + ((bits >> 14) & 0x3fff) };
  }
  throw new Error(`${path}: not a PNG or WebP`);
}

const MB = 1024 * 1024;

test("each world's textures stay within a memory budget on a phone", () => {
  // Only the folders the game loads today (older folders are kept for caches and not loaded).
  const loaded = { "stage1": 1, "stage1-v3": 4, "stage1-v2": 4, "stage2-v3": 18, "stage3-v1": 22, "stage3-v2": 1, "stage4-v1": 28, "stage4-v2": 1, "stage5-v2": 10 };
  for (const [folder, budget] of Object.entries(loaded)) {
    const mb = decodedBytes(folder) / MB;
    assert.ok(mb <= budget, `${folder} decodes to ${mb.toFixed(1)} MB, over its ${budget} MB budget`);
  }
});

// Every texture the worlds' scenes load, as a path under public/.
function sceneTextures() {
  const scenes = new URL("../src/scenes/", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
  const found = [];
  for (const file of readdirSync(scenes)) {
    const source = readFileSync(join(scenes, file), "utf8");
    const roots = Object.fromEntries([...source.matchAll(/(\w+) = "(\/assets\/[^"]+\/)"/g)].map(m => [m[1], m[2]]));
    for (const [, quoted] of source.matchAll(/load\.(?:image|spritesheet)\(\s*[^,]+,\s*(`[^`]+`|"[^"]+")/g)) {
      found.push(quoted.slice(1, -1).replace(/\$\{(\w+)\}/, (_, name) => roots[name]));
    }
  }
  return found;
}

// The paintings are most of the app's download. As WebP (quality 90, made
// by tools/make-stage-webp.mjs) they are a third of the PNG size and look
// the same; the small pixel sprites stay PNG, where WebP saves next to nothing.
test("the worlds' big paintings are WebP, and their PNG masters stay out of the app", () => {
  const textures = sceneTextures();
  assert.ok(textures.length >= 30, `found ${textures.length} textures`);
  const publicDir = new URL("../public", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
  const art = new URL("../art", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
  const bigPngs = [];
  for (const texture of textures) {
    const file = join(publicDir, texture);
    assert.ok(existsSync(file), `${texture} is missing`);
    if (texture.endsWith(".png") && statSync(file).size >= 100 * 1024) bigPngs.push(texture);
    if (texture.endsWith(".webp")) {
      const master = join(art, texture.replace(/^\/assets\//, "").replace(/\.webp$/, ".png"));
      assert.ok(existsSync(master), `${texture} has its PNG master in art/`);
      assert.ok(!existsSync(file.replace(/\.webp$/, ".png")), `${texture}: the PNG is not shipped too`);
      assert.deepEqual(imageSize(file), imageSize(master), `${texture} has its master's size`);
    }
  }
  assert.deepEqual(bigPngs, []);
});
