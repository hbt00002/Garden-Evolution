// Makes the game's icon in every size the stores, the phones and the browser
// ask for, from the game's own 2048 tree (public/assets/tiles/v3/tile-2048.png).
//
//   npm run app:icons        (node tools/make-icons.mjs)
//
// The tile art is painted, not drawn on a pixel grid, so it is first redrawn as
// real pixel art: the tree is sampled onto a 64 x 64 grid, loose specks are
// dropped and its colours reduced to a small palette. It stands on a dusk sky
// of close, dithered plum tones (the sakura world's) and a strip of moss with a
// few fallen petals. Every size is cut from that one grid: whole multiples of
// it are drawn with hard edges, other sizes are averaged down from the next
// multiple. Uses the Chrome Playwright already drives for the browser tests.
import { createRequire } from "node:module";
import { readFileSync, writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const { chromium } = createRequire(import.meta.url)("@playwright/test");
const G = 64;

/* ---------- The grid: drawn in the browser, which can read the PNG ---------- */

const tile = "data:image/png;base64," + readFileSync(`${root}public/assets/tiles/v3/tile-2048.png`).toString("base64");
const browser = await chromium.launch({ channel: process.env.CI ? undefined : "chrome", headless: true });
const page = await browser.newPage();
const { sky, tree } = await page.evaluate(async ({ tile, G }) => {
  const N = 52, COLORS = 18;
  const img = new Image(); img.src = tile; await img.decode();
  const canvas = document.createElement("canvas"); canvas.width = img.width; canvas.height = img.height;
  const context = canvas.getContext("2d"); context.drawImage(img, 0, 0);
  const data = context.getImageData(0, 0, img.width, img.height).data;
  // The tree on an N x N grid, each cell the alpha-weighted mean of its area.
  let cells = [];
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    let r = 0, g = 0, b = 0, a = 0, n = 0;
    for (let yy = Math.floor(y * img.height / N); yy < Math.floor((y + 1) * img.height / N); yy++)
      for (let xx = Math.floor(x * img.width / N); xx < Math.floor((x + 1) * img.width / N); xx++) {
        const i = (yy * img.width + xx) * 4, alpha = data[i + 3] / 255;
        r += data[i] * alpha; g += data[i + 1] * alpha; b += data[i + 2] * alpha; a += alpha; n++;
      }
    cells.push(a / n > .45 ? [r / a, g / a, b / a] : null);
  }
  // Loose specks: a cell with fewer than two neighbours, then any piece under 8 cells.
  const at = (x, y) => x >= 0 && y >= 0 && x < N && y < N ? cells[y * N + x] : null;
  for (let pass = 0; pass < 2; pass++) {
    cells = cells.map((cell, i) => {
      if (!cell) return cell;
      let n = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if ((dx || dy) && at(i % N + dx, Math.floor(i / N) + dy)) n++;
      return n >= 2 ? cell : null;
    });
  }
  const seen = new Uint8Array(N * N);
  for (let i = 0; i < N * N; i++) {
    if (!cells[i] || seen[i]) continue;
    const stack = [i], piece = []; seen[i] = 1;
    while (stack.length) {
      const j = stack.pop(); piece.push(j);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const x = j % N + dx, y = Math.floor(j / N) + dy, k = y * N + x;
        if (x >= 0 && y >= 0 && x < N && y < N && cells[k] && !seen[k]) { seen[k] = 1; stack.push(k); }
      }
    }
    if (piece.length < 8) piece.forEach(j => { cells[j] = null; });
  }
  // A small palette (k-means, seeded evenly so the result is always the same).
  const points = cells.filter(Boolean);
  let palette = Array.from({ length: COLORS }, (_, i) => points[Math.floor(i * points.length / COLORS)].slice());
  const nearest = q => { let best = 0, bestD = Infinity; palette.forEach((m, i) => { const d = (q[0] - m[0]) ** 2 + (q[1] - m[1]) ** 2 + (q[2] - m[2]) ** 2; if (d < bestD) { bestD = d; best = i; } }); return best; };
  for (let round = 0; round < 16; round++) {
    const sums = palette.map(() => [0, 0, 0, 0]);
    points.forEach(q => { const k = nearest(q); sums[k][0] += q[0]; sums[k][1] += q[1]; sums[k][2] += q[2]; sums[k][3]++; });
    palette = palette.map((m, i) => sums[i][3] ? sums[i].slice(0, 3).map(v => v / sums[i][3]) : m);
  }
  const rgb = q => q.map(Math.round);
  const hex = h => [1, 3, 5].map(o => parseInt(h.slice(o, o + 2), 16));
  const mix = (a, b, t) => a.map((v, i) => Math.round(v * (1 - t) + b[i] * t));
  // The sky and the ground, on the whole grid.
  const skyGrid = [];
  const tones = Array.from({ length: 9 }, (_, i) => mix(hex("#2b1830"), hex("#7a4a6a"), i / 8));
  for (let y = 0; y < G; y++) for (let x = 0; x < G; x++) {
    if (y < 50) {
      const f = y / (50 / 9), i = Math.min(8, Math.floor(f));
      skyGrid.push(i < 8 && f - i > .5 && (x + y) % 2 === 0 ? tones[i + 1] : tones[i]);
    } else skyGrid.push(hex(y < 55 || (y === 55 && (x + y) % 2) ? "#4f6e3c" : "#3a5430"));
  }
  [[9, 52], [14, 57], [20, 53], [44, 52], [50, 58], [55, 53], [27, 60], [38, 61]].forEach(([x, y]) => { skyGrid[y * G + x] = hex("#f3a6c4"); });
  // The tree alone, on its own N x N grid.
  const treeGrid = cells.map(cell => cell ? rgb(palette[nearest(cell)]) : null);
  return { sky: skyGrid, tree: treeGrid };
}, { tile, G });
// The launch screen's picture (tools/splash-scene.js), as rows of "#rrggbb" cells.
const tileUrl = v => "data:image/png;base64," + readFileSync(`${root}public/assets/tiles/v3/tile-${v}.png`).toString("base64");
await page.addScriptTag({ path: `${root}tools/splash-scene.js` });
await page.evaluate(tiles => window.L.loadTiles(tiles), Object.fromEntries([2, 4, 8, 16, 32, 64, 256, 2048].map(v => [v, tileUrl(v)])));
const scene = await page.evaluate(() => window.drawB());
await browser.close();
const N = Math.sqrt(tree.length);

/* ---------- Pictures as RGBA arrays ---------- */

const picture = (size, fill = [0, 0, 0, 0]) => { const p = new Float64Array(size * size * 4); for (let i = 0; i < p.length; i += 4) p.set(fill, i); return { size, p }; };
// Paints a grid (array of [r,g,b] or null) at (x, y), each cell `cell` pixels.
const paint = (pic, grid, width, x0, y0, cell) => {
  grid.forEach((colour, i) => {
    if (!colour) return;
    const gx = x0 + (i % width) * cell, gy = y0 + Math.floor(i / width) * cell;
    for (let y = gy; y < gy + cell; y++) for (let x = gx; x < gx + cell; x++) {
      if (x < 0 || y < 0 || x >= pic.size || y >= pic.size) continue;
      pic.p.set([...colour, 255], (y * pic.size + x) * 4);
    }
  });
  return pic;
};
// Averages a picture down to `size` (premultiplied, so transparent edges stay clean).
const shrink = (pic, size) => {
  if (pic.size === size) return pic;
  const out = picture(size), k = pic.size / size;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let r = 0, g = 0, b = 0, a = 0, w = 0;
    for (let sy = Math.floor(y * k); sy < Math.ceil((y + 1) * k); sy++) for (let sx = Math.floor(x * k); sx < Math.ceil((x + 1) * k); sx++) {
      const cover = (Math.min(sy + 1, (y + 1) * k) - Math.max(sy, y * k)) * (Math.min(sx + 1, (x + 1) * k) - Math.max(sx, x * k));
      const i = (sy * pic.size + sx) * 4, alpha = pic.p[i + 3] / 255;
      r += pic.p[i] * alpha * cover; g += pic.p[i + 1] * alpha * cover; b += pic.p[i + 2] * alpha * cover; a += alpha * cover; w += cover;
    }
    out.p.set(a ? [r / a, g / a, b / a, 255 * a / w] : [0, 0, 0, 0], (y * size + x) * 4);
  }
  return out;
};
// The middle `size` x `size` of a picture.
const middle = (pic, size) => {
  const out = picture(size), o = (pic.size - size) / 2;
  for (let y = 0; y < size; y++) out.p.set(pic.p.subarray(((y + o) * pic.size + o) * 4, ((y + o) * pic.size + o + size) * 4), y * size * 4);
  return out;
};
// Keeps only what lies inside a rounded square (radius as a share of the side) or a circle.
const clip = (pic, shape) => {
  const s = pic.size, r = shape === "circle" ? s / 2 : s * shape;
  for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
    const dx = Math.max(r - x - .5, x + .5 - (s - r), 0), dy = Math.max(r - y - .5, y + .5 - (s - r), 0);
    const outside = Math.hypot(dx, dy) - r;
    const keep = Math.max(0, Math.min(1, .5 - outside));
    pic.p[(y * s + x) * 4 + 3] *= keep;
  }
  return pic;
};

/* ---------- The compositions ---------- */

const TREE_AT = [6, 6];   // the tree's top-left cell in the whole icon (64 grid)
// The whole icon: sky, ground and the tree, `cell` pixels per grid cell.
const whole = cell => paint(paint(picture(G * cell), sky, G, 0, 0, cell), tree, N, TREE_AT[0] * cell, TREE_AT[1] * cell, cell);
const wholeAt = size => shrink(whole(Math.ceil(size / G)), size);
// Android's adaptive icon, 108 dp: the sky and ground fill it, the tree stands
// in the middle 52 dp, inside the 66 dp every launcher shape keeps, its foot on
// the ground line. Drawn at 432 px (xxxhdpi), 4 px per tree cell.
const adaptiveSky = () => shrink(paint(picture(G * 8), sky, G, 0, 0, 8), 432);
const adaptiveTree = () => paint(picture(432), tree, N, 216 - N * 2, 345 - N * 4, 4);
const over = (below, above) => {
  const out = picture(below.size);
  for (let i = 0; i < out.p.length; i += 4) {
    const a = above.p[i + 3] / 255, b = below.p[i + 3] / 255, alpha = a + b * (1 - a);
    for (let c = 0; c < 3; c++) out.p[i + c] = alpha ? (above.p[i + c] * a + below.p[i + c] * b * (1 - a)) / alpha : 0;
    out.p[i + 3] = alpha * 255;
  }
  return out;
};
const adaptiveWhole = () => over(adaptiveSky(), adaptiveTree());

/* ---------- PNG ---------- */

const CRC = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = buffer => { let c = 0xffffffff; for (const byte of buffer) c = CRC[(c ^ byte) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0); out.write(type, 4, "ascii"); data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
};
// alpha: false writes a plain RGB PNG (colour type 2), which the App Store requires.
const encode = (pic, { alpha = true } = {}) => {
  const channels = alpha ? 4 : 3, w = pic.width ?? pic.size, h = pic.height ?? pic.size, rows = Buffer.alloc((w * channels + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < channels; c++)
    rows[y * (w * channels + 1) + 1 + x * channels + c] = Math.round(Math.max(0, Math.min(255, pic.p[(y * w + x) * 4 + c])));
  const header = Buffer.alloc(13);
  header.writeUInt32BE(w, 0); header.writeUInt32BE(h, 4); header[8] = 8; header[9] = alpha ? 6 : 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", header), chunk("IDAT", deflateSync(rows, { level: 9 })), chunk("IEND", Buffer.alloc(0))]);
};
const write = (path, pic, options) => { writeFileSync(`${root}${path}`, encode(pic, options)); console.log(`${path} ${pic.size}x${pic.size}`); };

/* ---------- Every file ---------- */

write("store/app-store-icon-1024.png", whole(16), { alpha: false });
write("ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png", whole(16), { alpha: false });
write("store/play-icon-512.png", whole(8));
write("public/icons/icon-512.png", whole(8));
write("public/icons/icon-192.png", whole(3));
write("public/icons/apple-touch-icon.png", wholeAt(180), { alpha: false });
write("public/icons/favicon-32.png", shrink(whole(1), 32));
// A maskable icon is cut to any shape inside its middle 80%: the adaptive composition fits.
// Drawn at 1024 (whole pixels per cell), as Android's adaptive icon is, then halved.
write("public/icons/icon-maskable-512.png", shrink(over(paint(picture(1024), sky, G, 0, 0, 16), paint(picture(1024), tree, N, 512 - N * 5, 818 - N * 10, 10)), 512));
const ANDROID = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
const sky432 = adaptiveSky(), tree432 = adaptiveTree(), whole432 = adaptiveWhole();
for (const [density, scale] of Object.entries(ANDROID)) {
  const dir = `android/app/src/main/res/mipmap-${density}`;
  write(`${dir}/ic_launcher_background.png`, shrink(sky432, 108 * scale));
  write(`${dir}/ic_launcher_foreground.png`, shrink(tree432, 108 * scale));
  // Before adaptive icons (Android 7 and older): the icon whole, in a rounded square and a circle.
  write(`${dir}/ic_launcher.png`, clip(wholeAt(48 * scale), .18));
  // A launcher shows the middle 72 of the adaptive icon's 108 dp; so does this one.
  write(`${dir}/ic_launcher_round.png`, clip(shrink(middle(whole432, 288), 48 * scale), "circle"));
}

/* ---------- Launch screens ---------- */

// The brook of tools/splash-scene.js: frozen at the top, the garden growing
// along it to the sakura at its foot. Each screen shows the part of the square
// that fits its shape, around the story, scaled up by a whole number with hard
// edges. No words: Apple advises against them on a launch screen, and Android
// 12 and later show only the icon, on the snow's colour (windowSplashScreenBackground
// in android/app/src/main/res/values/styles.xml).
const CELLS = scene.length, STORY_X = 108, STORY_Y = 124;
const sceneRGB = scene.map(row => row.map(h => [1, 3, 5].map(o => parseInt(h.slice(o, o + 2), 16))));
const splash = (width, height, { fill = false } = {}) => {
  // The cells to show: the whole square, or a slice as wide (or as tall) as the screen allows.
  const cw = fill ? CELLS : Math.min(CELLS, Math.round(CELLS * width / height));
  const ch = fill ? CELLS : Math.min(CELLS, Math.round(CELLS * height / width));
  const x0 = Math.max(0, Math.min(CELLS - cw, Math.round(STORY_X - cw / 2)));
  const y0 = Math.max(0, Math.min(CELLS - ch, Math.round(STORY_Y - ch / 2)));
  const k = Math.ceil(Math.max(width / cw, height / ch)), ox = Math.floor((cw * k - width) / 2), oy = Math.floor((ch * k - height) / 2);
  const pic = { width, height, size: width, p: new Float64Array(width * height * 4) };
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    pic.p.set([...sceneRGB[y0 + Math.floor((y + oy) / k)][x0 + Math.floor((x + ox) / k)], 255], (y * width + x) * 4);
  }
  return pic;
};
const writeSplash = (path, pic) => { writeFileSync(`${root}${path}`, encode(pic, { alpha: false })); console.log(`${path} ${pic.width}x${pic.height}`); };
// iOS fills the screen with this square itself (a phone held upright sees its middle 46%).
for (const name of ["splash-2732x2732.png", "splash-2732x2732-1.png", "splash-2732x2732-2.png"]) {
  writeSplash(`ios/App/App/Assets.xcassets/Splash.imageset/${name}`, splash(2732, 2732, { fill: true }));
}
const SPLASH_SIZES = { mdpi: [320, 480], hdpi: [480, 800], xhdpi: [720, 1280], xxhdpi: [960, 1600], xxxhdpi: [1280, 1920] };
for (const [density, [short, long]] of Object.entries(SPLASH_SIZES)) {
  writeSplash(`android/app/src/main/res/drawable-port-${density}/splash.png`, splash(short, long));
  writeSplash(`android/app/src/main/res/drawable-land-${density}/splash.png`, splash(long, short));
}
writeSplash("android/app/src/main/res/drawable/splash.png", splash(480, 320));
