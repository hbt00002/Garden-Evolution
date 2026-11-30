import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

// The game's icon, made by tools/make-icons.mjs from its own 2048 tree, in
// every size the stores, the phones and the browser ask for.

const file = path => readFileSync(fileURLToPath(new URL(`../${path}`, import.meta.url)));
// A PNG's width, height and colour type from its header (type 6 has an alpha channel, 2 has not).
const png = path => { const b = file(path); return { width: b.readUInt32BE(16), height: b.readUInt32BE(20), colourType: b[25] }; };

const ANDROID = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };

test("the App Store icon is 1024 square with no transparency, as Apple requires", () => {
  for (const path of ["store/app-store-icon-1024.png", "ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png"]) {
    const icon = png(path);
    assert.deepEqual([icon.width, icon.height], [1024, 1024], path);
    assert.equal(icon.colourType, 2, `${path} has no alpha channel`);
  }
});

test("Google Play's icon is 512 square", () => {
  const icon = png("store/play-icon-512.png");
  assert.deepEqual([icon.width, icon.height], [512, 512]);
});

test("Android has the icon in every density, whole and as two adaptive layers", () => {
  for (const [density, scale] of Object.entries(ANDROID)) {
    for (const name of ["ic_launcher", "ic_launcher_round"]) {
      const icon = png(`android/app/src/main/res/mipmap-${density}/${name}.png`);
      assert.deepEqual([icon.width, icon.height], [48 * scale, 48 * scale], `${density}/${name}`);
    }
    for (const name of ["ic_launcher_foreground", "ic_launcher_background"]) {
      const icon = png(`android/app/src/main/res/mipmap-${density}/${name}.png`);
      assert.deepEqual([icon.width, icon.height], [108 * scale, 108 * scale], `${density}/${name}`);
    }
    assert.equal(png(`android/app/src/main/res/mipmap-${density}/ic_launcher_foreground.png`).colourType, 6, "the tree stands on a transparent layer");
  }
});

test("the web app has its icons, and the browser tab a small one", () => {
  for (const [path, size] of [["public/icons/icon-192.png", 192], ["public/icons/icon-512.png", 512], ["public/icons/icon-maskable-512.png", 512], ["public/icons/apple-touch-icon.png", 180], ["public/icons/favicon-32.png", 32]]) {
    const icon = png(path);
    assert.deepEqual([icon.width, icon.height], [size, size], path);
  }
  assert.match(file("index.html").toString(), /<link rel="icon" type="image\/png" href="\/icons\/favicon-32.png"/);
});
