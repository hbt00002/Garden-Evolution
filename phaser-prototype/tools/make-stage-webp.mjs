// Makes the worlds' big paintings as WebP from their PNG masters in art/.
//
// The paintings are most of what the game downloads (about 16 MB as PNG).
// At quality 90, with lossless alpha, the WebP files are about a third of
// that and cannot be told apart from the PNG, even magnified (pixel art is
// drawn with nearest-neighbour scaling, so blur would show). The small
// sprites stay PNG: WebP saves next to nothing on them.
//
// The masters live in art/ (same folders as public/assets/), so the app
// does not ship both. To change a painting, edit its PNG in art/ and run:
//
//   npm install --no-save sharp
//   node tools/make-stage-webp.mjs
import { mkdir, readdir, stat } from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const art = fileURLToPath(new URL("../art/", import.meta.url));
const assets = fileURLToPath(new URL("../public/assets/", import.meta.url));

async function* pngs(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) yield* pngs(path);
    else if (entry.name.endsWith(".png")) yield path;
  }
}

let before = 0;
let after = 0;
for await (const source of pngs(art)) {
  const output = join(assets, relative(art, source)).replace(/\.png$/, ".webp");
  await mkdir(dirname(output), { recursive: true });
  await sharp(source).webp({ quality: 90, alphaQuality: 100, effort: 6 }).toFile(output);
  before += (await stat(source)).size;
  after += (await stat(output)).size;
}
const mb = bytes => (bytes / 1024 / 1024).toFixed(1);
console.log(`${mb(before)} MB (png) -> ${mb(after)} MB (webp)`);
