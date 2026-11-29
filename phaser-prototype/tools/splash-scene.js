// The launch screen, drawn as pixel art on a 217 x 217 grid, run inside a page
// by tools/make-icons.mjs (window.L: helpers; window.drawB(): the picture).
//
// A brook runs down the screen, frozen at the top, breaking into floes, then
// flowing through a meadow where the snow has gone; along it the garden grows:
// the first sprout by the snow, a grown tree (256) where the snow is melting,
// and the sakura (2048) at the foot, where it has all thawed. The plants are
// the game's own tiles redrawn on the grid; the sakura's crown keeps the
// tile's shape and light in four clean pinks, and casts its pink on the water.
// iOS fills the screen with the square: a phone held upright sees x 59-158,
// iPad held sideways y 26-191; the story sits inside both.
//
// The tiles must be loaded first: await L.loadTiles({ 2: dataUrl, ... }) with
// 2, 4, 8, 16, 32, 64, 256 and 2048.

// Shared pixel-art helpers (run inside the page). Grid is W x W cells, every cell a flat colour.
window.L = (() => {
  const W = 217;
  const imgs = {};
  const hex = h => [1, 3, 5].map(o => parseInt(h.slice(o, o + 2), 16));
  const toHex = a => "#" + a.map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0")).join("");
  const mix = (a, b, t) => toHex(hex(a).map((v, i) => v * (1 - t) + hex(b)[i] * t));
  const hash = (x, y, s) => { let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(s | 0, 1274126177); h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; return (h >>> 0) / 4294967295; };
  const vn = (x, y, sc, s) => { x /= sc; y /= sc; const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi, u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
    const a = hash(xi, yi, s), b = hash(xi + 1, yi, s), c = hash(xi, yi + 1, s), d = hash(xi + 1, yi + 1, s); return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v; };
  const fbm = (x, y, sc, s) => vn(x, y, sc, s) * .6 + vn(x, y, sc / 2, s + 1) * .3 + vn(x, y, sc / 4, s + 2) * .1;
  const grid = (fill) => { const G = Array.from({ length: W }, () => Array(W).fill(fill)); return { G, put(x, y, c) { x |= 0; y |= 0; if (x >= 0 && y >= 0 && x < W && y < W && c) G[y][x] = c; }, get(x, y) { return x >= 0 && y >= 0 && x < W && y < W ? G[y][x] : null; } }; };
  const toURL = (G, scale = 1) => { const c = document.createElement("canvas"); c.width = c.height = W * scale; const g = c.getContext("2d");
    for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) { g.fillStyle = G[y][x]; g.fillRect(x * scale, y * scale, scale, scale); } return c.toDataURL(); };
  // Connected pieces of one boolean value smaller than min get flipped.
  const despeckle = (M, val, min) => { const seen = Array.from({ length: W }, () => Array(W).fill(false));
    for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) { if (seen[y][x] || M[y][x] !== val) continue; const st = [[x, y]], comp = []; seen[y][x] = true;
      while (st.length) { const [a, b] = st.pop(); comp.push([a, b]); for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const q = a + dx, r = b + dy; if (q >= 0 && r >= 0 && q < W && r < W && !seen[r][q] && M[r][q] === val) { seen[r][q] = true; st.push([q, r]); } } }
      if (comp.length < min) comp.forEach(([a, b]) => M[b][a] = !val); } };
  const pixelize = (v, N, COLORS) => {
    const img = imgs[v], c = document.createElement("canvas"); c.width = img.width; c.height = img.height;
    const x = c.getContext("2d"); x.drawImage(img, 0, 0); const d = x.getImageData(0, 0, img.width, img.height).data;
    let cells = [];
    for (let y = 0; y < N; y++) for (let xx = 0; xx < N; xx++) { let r = 0, g = 0, bl = 0, a = 0, n = 0;
      for (let yy = Math.floor(y * img.height / N); yy < Math.floor((y + 1) * img.height / N); yy++) for (let x2 = Math.floor(xx * img.width / N); x2 < Math.floor((xx + 1) * img.width / N); x2++) { const i = (yy * img.width + x2) * 4, al = d[i + 3] / 255; r += d[i] * al; g += d[i + 1] * al; bl += d[i + 2] * al; a += al; n++; }
      cells.push(a / n > .45 ? [r / a, g / a, bl / a] : null); }
    const at = (x, y) => x >= 0 && y >= 0 && x < N && y < N ? cells[y * N + x] : null;
    cells = cells.map((q, i) => { if (!q) return q; let n = 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if ((dx || dy) && at(i % N + dx, Math.floor(i / N) + dy)) n++; return n >= 2 ? q : null; });
    // drop connected pieces under 8 cells
    const seen = new Array(N * N).fill(false);
    for (let i = 0; i < N * N; i++) { if (!cells[i] || seen[i]) continue; const st = [i], comp = []; seen[i] = true;
      while (st.length) { const k = st.pop(); comp.push(k); const kx = k % N, ky = Math.floor(k / N); for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) { const qx = kx + dx, qy = ky + dy; if (qx < 0 || qy < 0 || qx >= N || qy >= N) continue; const j = qy * N + qx; if (cells[j] && !seen[j]) { seen[j] = true; st.push(j); } } }
      if (comp.length < 8) comp.forEach(k => cells[k] = null); }
    const pts = cells.filter(Boolean);
    let cent = Array.from({ length: COLORS }, (_, i) => pts[Math.floor(i * pts.length / COLORS)].slice());
    const near = q => { let best = 0, bd = 1e9; cent.forEach((m, i) => { const dd = (q[0] - m[0]) ** 2 + (q[1] - m[1]) ** 2 + (q[2] - m[2]) ** 2; if (dd < bd) { bd = dd; best = i; } }); return best; };
    for (let it = 0; it < 12; it++) { const s = cent.map(() => [0, 0, 0, 0]); pts.forEach(q => { const k = near(q); s[k][0] += q[0]; s[k][1] += q[1]; s[k][2] += q[2]; s[k][3]++; }); cent = cent.map((m, i) => s[i][3] ? [s[i][0] / s[i][3], s[i][1] / s[i][3], s[i][2] / s[i][3]] : m); }
    let x0 = N, x1 = 0, y0 = N, y1 = 0; cells.forEach((q, i) => { if (q) { const cx = i % N, cy = Math.floor(i / N); x0 = Math.min(x0, cx); x1 = Math.max(x1, cx); y0 = Math.min(y0, cy); y1 = Math.max(y1, cy); } });
    const out = cells.map(q => q ? toHex(cent[near(q)]) : null);
    return { N, x0, x1, y0, y1, w: x1 - x0 + 1, h: y1 - y0 + 1, cells: out, at: (x, y) => out[(y + y0) * N + x + x0] };
  };
  // stamp sprite with bbox-bottom-centre at (cx, fy). flip = mirror.
  const stamp = (P, s, cx, fy, flip) => { for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) { const c = s.at(flip ? s.w - 1 - x : x, y); if (c) P.put(cx - Math.floor(s.w / 2) + x, fy - s.h + 1 + y, c); } };
  const loadTiles = async m => { for (const [k, src] of Object.entries(m)) { const i = new Image(); i.src = src; await i.decode(); imgs[k] = i; } };
  return { W, hex, toHex, mix, hash, vn, fbm, grid, toURL, despeckle, pixelize, stamp, loadTiles, imgs };
})();

window.drawB = () => {
  const { W, hash, fbm, vn, grid, despeckle, pixelize, stamp } = L;
  const P = grid("#f4f5f3");
  // Palette: snow-tile.png, meadow-river.png (k-means) + brief values for pink
  const SNOW = ["#f4f5f3", "#e5e9ea", "#d0dae3", "#b4c1d8", "#a3b3d2", "#93a5cc"];
  const GR = ["#34432b", "#4a5f2a", "#5d7a2a", "#74912d", "#8aa633", "#a3bb3a", "#bfc84a"];
  const ICE = ["#eef6fa", "#d3e6f1", "#bfd9ea", "#a8c7e1", "#8fb2d4"];
  const WAT = ["#1f566e", "#2b6982", "#3a7f9b", "#4893a8", "#62a9bf"];
  const chk = (x, y) => (x + y) % 2 === 0;
  // river centre line (S-curve), width
  const keys = [[-30, 111], [26, 112], [58, 103], [90, 116], [118, 120], [146, 106], [172, 97], [191, 94], [250, 94]];
  const xc = y => { for (let i = 1; i < keys.length; i++) if (y <= keys[i][0]) { const [y0, x0] = keys[i - 1], [y1, x1] = keys[i], t = (y - y0) / (y1 - y0), s = (1 - Math.cos(t * Math.PI)) / 2; return x0 + (x1 - x0) * s; } return 94; };
  const hw = y => 6.6 + 2.4 * Math.max(0, Math.min(1, (y - 26) / 165));
  const inner = (x, y) => hw(y) + (fbm(x, y, 4, 91) - .5) * 3 - Math.abs(x - xc(y));  // >0 inside the stream
  const IN = Array.from({ length: W }, (_, y) => Array.from({ length: W }, (_, x) => inner(x, y)));
  const inWater = (x, y) => x >= 0 && y >= 0 && x < W && y < W && IN[y][x] > 0;
  // --- ground state: spring progress grows downstream and to the right (the diagonal)
  const M = Array.from({ length: W }, () => Array(W).fill(false));
  for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
    const q = y + .9 * (x - 108);
    const near = Math.max(0, 7 - Math.abs(IN[y][x]) ) * 1.6;  // thaw starts at the water
    let n = fbm(x, y, 4.6, 12) * .6 + fbm(x, y, 15, 14) * .4; n = Math.max(0, Math.min(1, (n - .5) * 2.6 + .5));
    const sp = (q + near - 96) / 62;                          // 0..1 over the thaw band
    M[y][x] = sp > 1.12 ? true : sp < -.12 ? false : n < sp;
  }
  despeckle(M, false, 6); despeckle(M, true, 8);
  const isG = (x, y) => x >= 0 && y >= 0 && x < W && y < W && M[y][x] && !inWater(x, y);
  // --- snow banks
  for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
    if (M[y][x]) continue;
    const corner = Math.hypot(x - 108, y - 70) / 160;
    let t = Math.max(0, corner - .4) * 5 + (fbm(x, y, 26, 21) - .5) * .9 + .3;
    t = Math.max(0, Math.min(4.9, t)); const i = Math.floor(t), fr = t - i;
    P.put(x, y, SNOW[Math.min(5, i + (fr > .66 ? 1 : fr > .33 && chk(x, y) ? 1 : 0))]);
  }
  for (let k = 0; k < 150; k++) { const x = Math.floor(hash(k, 1, 77) * W), y = Math.floor(hash(k, 2, 77) * W); if (M[y][x]) continue; const L2 = 2 + Math.floor(hash(k, 3, 77) * 3);
    for (let j = 0; j < L2; j++) if (!M[y][x + j] && !inWater(x + j, y)) { const si = SNOW.indexOf(P.get(x + j, y)); if (si >= 0 && si < 5) P.put(x + j, y, SNOW[si + 1]); } }
  for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) { if (M[y][x]) continue;
    const gUp = isG(x, y - 1) || isG(x - 1, y), gDown = isG(x, y + 1) || isG(x + 1, y);
    if (gDown) { if (hash(x, y, 4) < .55) P.put(x, y, "#c3cfe0"); } else if (gUp) P.put(x, y, hash(x, y, 5) < .6 ? "#f7f8f7" : "#eef1f1"); }
  // --- meadow
  const bayer = [[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]];
  for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) { if (!M[y][x]) continue;
    const q = y + .9 * (x - 108);
    let t = 2.9 + (fbm(x, y, 6, 31) - .5) * 3.4 + (fbm(x, y, 2.5, 9) - .5) * 1.4 + Math.max(0, (q - 150) * .012);
    const i = Math.max(0, Math.min(5.9, t)), f = Math.floor(i), fr = i - f;
    let c = GR[f + ((fr * 16 > bayer[y % 4][x % 4]) ? 1 : 0)] || GR[6];
    if (!isG(x, y - 1) || !isG(x - 1, y) || !isG(x + 1, y) || !isG(x, y + 1)) c = hash(x, y, 8) < .7 ? GR[1] : GR[2];
    P.put(x, y, c); }
  const blade = (x, y, h, dark, light) => { for (let j = 0; j < h; j++) P.put(x, y - j, j === h - 1 ? light : dark); };
  for (let k = 0; k < 700; k++) { const x = Math.floor(hash(k, 1, 90) * W), y = Math.floor(hash(k, 2, 90) * W); if (!isG(x, y)) continue; const h = 2 + Math.floor(hash(k, 3, 90) * 2);
    blade(x, y, h, GR[2], GR[5]); if (hash(k, 5, 90) < .5) blade(x + 1, y, h - 1, GR[1], GR[4]); }
  for (let k = 0; k < 5000; k++) { const x = Math.floor(hash(k, 1, 51) * W), y = Math.floor(hash(k, 2, 51) * W); if (!isG(x, y) || hash(k, 3, 51) > .2 || isG(x, y - 1) || inWater(x, y - 1)) continue;
    const h = 2 + Math.floor(hash(k, 4, 51) * 3); for (let j = 1; j <= h; j++) if (!isG(x, y - j) && !inWater(x, y - j)) P.put(x, y - j, j === h ? GR[4] : GR[2]); }
  // --- soft snow drifts and bare shrubs poking through (upper left)
  const drift = (cx, cy, rx, ry) => { for (let y = cy - ry; y <= cy + ry; y++) for (let x = cx - rx; x <= cx + rx; x++) { if (M[y][x] || inWater(x, y)) continue; const e = ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2; if (e > 1) continue;
      const dy = (y - cy) / ry; if (dy > .1 && e > .5) P.put(x, y, e > .8 || chk(x, y) ? "#d0dae3" : "#e5e9ea"); else if (dy > .1 && e > .3 && chk(x, y)) P.put(x, y, "#e5e9ea"); else if (dy < 0) P.put(x, y, "#f9faf9"); } };
  drift(76, 46, 17, 5); drift(70, 88, 14, 4); drift(90, 68, 11, 4); drift(66, 128, 12, 4); drift(150, 40, 14, 4);
  const shrub = (x, y, seed) => { const WD = ["#5b4030", "#3b2a24"];
    const branch = (bx, by, dx, len, depth) => { for (let j = 0; j < len; j++) { P.put(bx, by, WD[hash(bx, by, seed) < .4 ? 1 : 0]); by--; if (hash(bx, by, seed + 1) < .45) bx += dx; if (depth < 2 && j > 1 && hash(bx, by, seed + 2) < .22) branch(bx, by, -dx, 3 + Math.floor(hash(bx, by, seed + 3) * 3), depth + 1); } P.put(bx, by, "#f4f5f3"); };
    branch(x, y, -1, 7, 0); branch(x + 1, y, 1, 8, 0); branch(x, y, 0, 6, 1); P.put(x - 1, y + 1, "#d0dae3"); P.put(x, y + 1, "#c3cfe0"); P.put(x + 1, y + 1, "#c3cfe0"); P.put(x + 2, y + 1, "#d0dae3"); };
  // --- the stream: ice -> broken ice and open water -> flowing water
  const iceN = (x, y) => { let n = fbm(x * 1.15, y * .62, 3.4, 40) * .6 + fbm(x, y * .5, 9, 42) * .4; return Math.max(0, Math.min(1, (n - .5) * 1.9 + .5)); };
  const floeHit = (x, y) => { const gi0 = Math.floor(x / 8), gj0 = Math.floor(y / 9);
    for (let gi = gi0 - 1; gi <= gi0 + 1; gi++) for (let gj = gj0 - 1; gj <= gj0 + 1; gj++) {
      const base = gj * 9 + 4.5, prog = (base - 44) / 80, prob = Math.min(.93, 1.05 - prog * 1.3); if (hash(gi, gj, 201) > prob) continue;
      const sx = gi * 8 + 4 + (hash(gi, gj, 202) - .5) * 6, sy = base + (hash(gi, gj, 203) - .5) * 6, size = .8 + Math.max(0, 1 - (sy - 44) / 80) * .6;
      const rx = (3 + 2.5 * hash(gi, gj, 204)) * size, ry = (3 + 3 * hash(gi, gj, 205)) * size;
      const e = ((x - sx) / rx) ** 2 + ((y - sy) / ry) ** 2 + (fbm(x, y, 3, 206) - .5) * .7; if (e < 1) return true; } return false; };
  const floe2 = (x, y) => { const gi0 = Math.floor(x / 6), gj0 = Math.floor(y / 7);
    for (let gi = gi0 - 1; gi <= gi0 + 1; gi++) for (let gj = gj0 - 1; gj <= gj0 + 1; gj++) { const by = gj * 7 + 3.5; if (by < 60 || by > 128 || hash(gi, gj, 211) > .9 - (by - 60) / 85) continue;
      const sx = gi * 6 + 3 + (hash(gi, gj, 212) - .5) * 4, sy = by + (hash(gi, gj, 213) - .5) * 4, rx = 2 + 2.2 * hash(gi, gj, 214), ry = 1.8 + 2.2 * hash(gi, gj, 215);
      if (((x - sx) / rx) ** 2 + ((y - sy) / ry) ** 2 + (fbm(x, y, 2.5, 216) - .5) * .8 < 1) return true; } return false; };
  const isIce = (x, y) => y < 44 ? true : floeHit(x, y) || floe2(x, y) || (IN[y][x] < 2.2 && y < 112 && iceN(x, y) > (y - 44) / 62);
  const ICEM = Array.from({ length: W }, () => Array(W).fill(false));
  for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) if (IN[y][x] > 0) ICEM[y][x] = isIce(x, y);
  despeckle(ICEM, true, 3); despeckle(ICEM, false, 4);
  const iceAt = (x, y) => x >= 0 && y >= 0 && x < W && y < W && inWater(x, y) && ICEM[y][x];
  for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) { if (!inWater(x, y)) continue;
    if (ICEM[y][x]) {
      const s = fbm(x * 1.6, y * .35, 3, 44);   // vertical streaks
      let t = 1.4 + (s - .5) * 4.2; t = Math.max(0, Math.min(3.9, t)); const i = Math.floor(t), fr = t - i;
      let c = ICE[Math.min(4, i + (fr > .66 ? 1 : fr > .33 && chk(x, y) ? 1 : 0))];
      if (!iceAt(x, y + 1) || !iceAt(x + 1, y)) c = hash(x, y, 3) < .75 ? ICE[4] : "#8fb0d0";           // shaded lip toward water
      else if (!iceAt(x, y - 1) || !iceAt(x - 1, y)) c = hash(x, y, 2) < .6 ? ICE[0] : ICE[1];            // lit lip
      if (IN[y][x] < 1.6 && IN[y][x] > 0 && !(!iceAt(x, y + 1))) c = hash(x, y, 7) < .5 ? ICE[3] : c;  // bank-side frost shade
      P.put(x, y, c);
    } else {
      const open = Math.max(0, Math.min(1, (y - 90) / 50));
      let t = 1.5 + open * 1.3 + (fbm(x, y * .6, 5, 50) - .5) * 2.4 - (IN[y][x] < 1.5 ? .5 : 0);
      if (iceAt(x, y - 1) || iceAt(x - 1, y) || iceAt(x + 1, y)) t -= .6;                         // dark under the ice edge
      t = Math.max(0, Math.min(4.9, t)); const i = Math.floor(t), fr = t - i;
      P.put(x, y, WAT[Math.min(4, i + (fr > .66 ? 1 : fr > .33 && chk(x, y) ? 1 : 0))]);
    } }
  for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) { if (inWater(x, y) || M[y][x]) continue; if (y > 140) continue;
    if (inWater(x - 1, y) || inWater(x + 1, y) || inWater(x, y + 1)) P.put(x, y, hash(x, y, 98) < .6 ? "#b4c1d8" : "#c9d5e3"); }
  // hand-pixelled cracks in the ice (random-walk zigzags that end at open water)
  for (let k = 0; k < 70; k++) { let x = Math.floor(95 + hash(k, 1, 33) * 30), y = Math.floor(30 + hash(k, 2, 33) * 100); if (!iceAt(x, y)) continue;
    const len = 4 + Math.floor(hash(k, 3, 33) * 9); let dx = hash(k, 4, 33) < .5 ? -1 : 1;
    for (let j = 0; j < len; j++) { if (!iceAt(x, y)) break; P.put(x, y, hash(k, j, 34) < .8 ? "#86a8cc" : ICE[0]); if (hash(k, j, 35) < .5) { if (iceAt(x + dx, y)) x += dx; else break; } else y++; } }
  // white ripple pixels in the open water next to ice, and flow streaks downstream
  for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) { if (!inWater(x, y) || ICEM[y][x]) continue;
    const nIce = [[1, 0], [-1, 0], [0, -1], [2, 0], [-2, 0], [0, -2]].filter(([a, b]) => iceAt(x + a, y + b)).length;
    if (nIce && hash(x, y, 60) < .22) P.put(x, y, hash(x, y, 61) < .5 ? "#8cc7e4" : "#e5eaeb"); }
  for (let k = 0; k < 90; k++) { let y = 92 + Math.floor(hash(k, 1, 70) * 100), x = Math.round(xc(y) + (hash(k, 2, 70) - .5) * hw(y) * 1.6); const len = 3 + Math.floor(hash(k, 3, 70) * 5), sl = (xc(y + 4) - xc(y - 4)) / 8;
    for (let j = 0; j < len; j++) { const px = Math.round(x + sl * j), py = y + j; if (inWater(px, py) && !iceAt(px, py) && (j % 2 === 0 || hash(k, j, 71) < .3)) P.put(px, py, hash(k, j, 72) < .5 ? "#cfe9f3" : "#8cc7e4"); } }
  // --- stones along the banks (meadow-river look) and a few in the stream
  const stone = (cx, cy, rx, ry, snowy) => {
    for (let y = -ry; y <= ry; y++) for (let x = -rx; x <= rx; x++) { const e = (x / (rx + .4)) ** 2 + (y / (ry + .4)) ** 2; if (e > 1) continue;
      const lit = (-x * .5 - y) / (rx + ry) + hash(cx + x, cy + y, 80) * .35;
      let c = lit > .22 ? "#c3c8c0" : lit > -.12 ? "#9ea298" : "#767a70"; if (y === ry && e > .4) c = "#565a50";
      if (snowy && y <= -ry + 1 && e < .95) c = hash(cx + x, cy, 81) < .7 ? "#f4f5f3" : "#dbe3ea";
      else if (hash(cx + x, cy + y, 82) < .08) c = GR[2];
      P.put(cx + x, cy + y, c); }
  };
  for (const side of [-1, 1]) for (let y = 100; y < 196; y += 4 + Math.floor(hash(y, side, 83) * 4)) { if (hash(y, side, 84) < .22) continue;
    const e = Math.ceil(hw(y) + 1), x = Math.round(xc(y) + side * (e + 1)); let ex = x; while (inWater(ex, y) && ex > 0 && ex < W - 1) ex += side; stone(ex + side, y, 2 + Math.floor(hash(y, side, 85) * 2), 1 + Math.floor(hash(y, side, 86) * 2), y < 135 && !isG(ex + side, y)); }
  [[xc(138) - 2, 139, 2, 1], [xc(160) + 3, 161, 2, 2], [xc(178) - 3, 180, 2, 1]].forEach(([x, y, rx, ry]) => stone(Math.round(x), y, rx, ry, false));
  const clump = (x, y, k) => { const hs = [3, 4, 5, 4, 3]; hs.forEach((h, i) => { const dx = i - 2, hh = h + Math.floor(hash(x, y + i, 96) * 2); for (let j = 0; j < hh; j++) P.put(x + dx + Math.round(dx * j * .25), y - j, j === hh - 1 ? GR[5] : j > hh - 3 ? GR[3] : GR[1]); }); };
  for (let k = 0; k < 600; k++) { const x = Math.floor(hash(k, 1, 97) * W), y = Math.floor(hash(k, 2, 97) * W), q = y + .9 * (x - 108); if (q < 135 || !isG(x - 3, y) || !isG(x + 3, y) || !isG(x, y + 1) || hash(k, 3, 97) > (x > 120 ? .16 : .1)) continue; clump(x, y, k); }
  // --- small flowers on the greens (white / yellow / a blue)
  const daisy = (x, y) => { P.put(x, y, "#e8c24a"); [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(([a, b]) => P.put(x + a, y + b, "#f4f5f3")); };
  for (let k = 0; k < 800; k++) { const x = Math.floor(hash(k, 1, 95) * W), y = Math.floor(hash(k, 2, 95) * W), q = y + .9 * (x - 108); if (!isG(x, y) || !isG(x + 1, y) || !isG(x, y + 1) || q < 120) continue; const r = hash(k, 3, 95);
    if (r < .3) daisy(x, y); else if (r < .7) P.put(x, y, "#e3c94f"); else if (r < .85) P.put(x, y, "#7aa6d8"); else { P.put(x, y, "#f4f5f3"); P.put(x + 1, y, "#f4f5f3"); } }
  // --- sakura: the icon's tree on the right bank, and two small blossoms outside the phone strip
  // --- sakura planted into the meadow. Tile base cropped off, canopy re-palleted to soft pinks that share the scene light.
  // --- the game's own sakura crown, cleaned: the tile gives the shape and the
  // light; the brightness of the pink cells is smoothed among pink neighbours
  // and cut into four tones, so the crown falls into a few large, uneven masses
  // lit like the tile (no round clumps, no per-pixel speckle). Plum only on the
  // underside and where the crown meets trunk and branches (never round the edge: no outline).
  const HI = "#fbe2ea", LT = "#f4aac6", MAIN = "#e98ab0", SHADE = "#c9709a", DEEP = "#9a4f78";
  const TONES = [SHADE, MAIN, LT, HI];
  const prepClean = (v, N, flip) => { const s = pixelize(v, N, 16), cut = Math.floor(s.h * .86);
    // The tile's own fallen petals at its foot are left out: the scene scatters its own.
    const raw = (x, y) => { if (!(x >= 0 && y >= 0 && x < s.w && y < cut)) return null; const c = s.at(x, y); if (c && y >= cut * .8) { const [r, g, b] = L.hex(c); if (b > g + 10 && r > g + 25) return null; } return c; };
    const pinkish = c => { const [r, g, b] = L.hex(c); return b > g + 10 && r > g + 25; };
    // Crown: pink cells, and any other cell in the upper two thirds (the tile's few leaf pixels there).
    const crown = Array.from({ length: cut }, (_, y) => Array.from({ length: s.w }, (_, x) => { const c = raw(x, y); return !!c && ((pinkish(c) && y < cut * .8) || y < cut * .66); }));
    const isCrown = (x, y) => x >= 0 && y >= 0 && x < s.w && y < cut && crown[y][x];
    let lum = Array.from({ length: cut }, (_, y) => Array.from({ length: s.w }, (_, x) => { const c = raw(x, y); if (!c) return 0; const [r, g, b] = L.hex(c); return .3 * r + .59 * g + .11 * b; }));
    for (let pass = 0; pass < 2; pass++) lum = lum.map((row, y) => row.map((l, x) => { if (!isCrown(x, y)) return l; let sum = 0, n = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (isCrown(x + dx, y + dy)) { sum += lum[y + dy][x + dx]; n++; } return sum / n; }));
    const values = []; for (let y = 0; y < cut; y++) for (let x = 0; x < s.w; x++) if (crown[y][x]) values.push(lum[y][x]);
    values.sort((p, q) => p - q); const q = f => values[Math.min(values.length - 1, Math.floor(f * values.length))];
    const cuts = [q(.24), q(.66), q(.9)];                   // shade 24%, main 42%, light 24%, highlight 10%
    const cells = Array.from({ length: cut }, () => Array(s.w).fill(null));
    for (let y = 0; y < cut; y++) for (let x = 0; x < s.w; x++) { const c = raw(x, y); if (!c) continue;
      if (crown[y][x]) { const l = lum[y][x]; cells[y][x] = TONES[l < cuts[0] ? 0 : l < cuts[1] ? 1 : l < cuts[2] ? 2 : 3]; }
      else { const [r, g, b] = L.hex(c), l = .3 * r + .59 * g + .11 * b; cells[y][x] = l < 80 ? (hash(x, y, 122) < .25 ? "#664038" : "#52332f") : "#94673a"; } }
    // The crown shades itself: its lower third one tone darker.
    let top = cut, bottom = 0; for (let y = 0; y < cut; y++) for (let x = 0; x < s.w; x++) if (crown[y][x]) { top = Math.min(top, y); bottom = Math.max(bottom, y); }
    for (let y = 0; y < cut; y++) for (let x = 0; x < s.w; x++) if (crown[y][x] && y > top + (bottom - top) * .72 + Math.round((L.vn(x, 3, 4, 77) - .5) * 9) && cells[y][x] !== HI) { const i = TONES.indexOf(cells[y][x]); if (i > 0) cells[y][x] = TONES[i - 1]; }
    // Plum where the crown sits on wood or on nothing below it.
    const wood = (x, y) => !!raw(x, y) && !isCrown(x, y);
    for (let y = 0; y < cut; y++) for (let x = 0; x < s.w; x++) if (crown[y][x] && (wood(x, y + 1) || wood(x - 1, y) || wood(x + 1, y) || (!raw(x, y + 1) && y > cut * .35))) cells[y][x] = DEEP;
    // No cell alone in its tone: take the tone most of its crown neighbours have.
    for (let pass = 0; pass < 3; pass++) for (let y = 0; y < cut; y++) for (let x = 0; x < s.w; x++) { if (!crown[y][x]) continue;
      const nb = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dy]) => isCrown(x + dx, y + dy) ? cells[y + dy][x + dx] : null).filter(Boolean);
      if (!nb.length) { cells[y][x] = null; crown[y][x] = false; continue; }   // a speck on its own goes
      if (nb.includes(cells[y][x])) continue;
      const count = {}; nb.forEach(t => { count[t] = (count[t] || 0) + 1; }); cells[y][x] = Object.entries(count).sort((p, r) => r[1] - p[1])[0][0]; }
    const at = (x, y) => cells[y][flip ? s.w - 1 - x : x];
    return { w: s.w, h: cut, at }; };
  const big = prepClean(2048, 58, false);
  // The story along the stream: the first sprout by the snow, a grown tree further
  // down, the sakura where the snow has gone. Game tiles in their own colours, the
  // soil mound and rock base cut off so they too stand in the meadow.
  const prepPlant = (v, N, keep) => { const s = pixelize(v, N, 12), cut = Math.floor(s.h * keep);
    const cells = Array.from({ length: cut }, (_, y) => Array.from({ length: s.w }, (_, x) => s.at(x, y) || null));
    const inP = (x, y) => x >= 0 && y >= 0 && x < s.w && y < cut && cells[y][x];
    for (let pass = 0; pass < 2; pass++) for (let y = 0; y < cut; y++) for (let x = 0; x < s.w; x++) { if (!cells[y][x]) continue;
      const nb = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dy]) => inP(x + dx, y + dy) ? cells[y + dy][x + dx] : null).filter(Boolean);
      if (!nb.length) { cells[y][x] = null; continue; }
      if (nb.includes(cells[y][x])) continue;
      const count = {}; nb.forEach(t => { count[t] = (count[t] || 0) + 1; }); cells[y][x] = Object.entries(count).sort((p, r) => r[1] - p[1])[0][0]; }
    return { w: s.w, h: cut, at: (x, y) => cells[y][x] }; };
  const sprout = prepPlant(4, 24, .74), grown = prepPlant(256, 31, .84);
  const nextDark = c => { const i = GR.indexOf(c); return i > 0 ? GR[i - 1] : c; };
  const dropShadow = (cx, fy, rx, ry) => { for (let y = fy - ry - 1; y <= fy + ry + 1; y++) for (let x = cx - rx - 1; x <= cx + rx + 1; x++) { if (inWater(x, y) || !isG(x, y)) continue;
      const e = ((x - cx) / rx) ** 2 + ((y - fy) / ry) ** 2; if (e > 1.05) continue; let c = P.get(x, y);
      if (e < .45) c = nextDark(nextDark(c)); else if (e < .8) c = chk(x, y) ? nextDark(nextDark(c)) : nextDark(c); else if (hash(x, y, 130) < .5) c = nextDark(c); P.put(x, y, c); } };
  const plant = (t, cx, fy, tuftN) => {
    for (let y = 0; y < t.h; y++) for (let x = 0; x < t.w; x++) { const c = t.at(x, y); if (c) P.put(cx - Math.floor(t.w / 2) + x, fy - t.h + 1 + y, c); }
    const cols = []; for (let x = 0; x < t.w; x++) if (t.at(x, t.h - 1)) cols.push(cx - Math.floor(t.w / 2) + x);
    const x0 = Math.min(...cols), x1 = Math.max(...cols);
    for (let x = x0 - 1; x <= x1 + 1; x++) P.put(x, fy + 1, hash(x, 1, 140) < .3 ? "#5a3a36" : "#4a2e32");
    for (let x = x0 - 3; x <= x1 + 3; x++) if (hash(x, 2, 141) < .7) P.put(x, fy + 2, x < x0 || x > x1 ? "#4a2e32" : "#8a6038");
    P.put(x0 - 4, fy + 2, "#4a2e32"); P.put(x1 + 4, fy + 3, "#4a2e32"); P.put(x0 - 2, fy + 3, "#5a3a36");
    for (let k = 0; k < tuftN; k++) { const x = x0 - 5 + Math.floor(hash(k, 1, 142) * (x1 - x0 + 11)), y = fy + 1 + Math.floor(hash(k, 2, 142) * 3), h = 2 + Math.floor(hash(k, 3, 142) * 3);
      for (let j = 0; j < h; j++) { P.put(x, y - j, j === h - 1 ? GR[5] : j > 0 ? GR[3] : GR[1]); if (hash(k, 4, 142) < .5) P.put(x + 1, y - j + 1, j === h - 1 ? GR[4] : GR[2]); } }
  };
  const FP = ["#efc9d0", "#e3a9bb", "#f7e4e3", "#cf8aa3"];
  const fallen = (cx, fy, rx, ry, n, seed) => { for (let k = 0; k < n; k++) { const a = hash(k, 1, seed) * 6.283, r = Math.pow(hash(k, 2, seed), 1.7) * 1.15, x = Math.round(cx + Math.cos(a) * r * rx), y = Math.round(fy + Math.sin(a) * r * ry);
      if (inWater(x, y) || !isG(x, y)) continue; const c = FP[Math.floor(hash(k, 3, seed) * 4)]; P.put(x, y, c); if (hash(k, 4, seed) < .35 && isG(x + 1, y)) P.put(x + 1, y, FP[(Math.floor(hash(k, 3, seed) * 4) + 1) % 4]); } };
  dropShadow(142, 76, 8, 2); plant(sprout, 141, 75, 6);
  dropShadow(143, 115, 15, 3); plant(grown, 140, 114, 9);
  const TX = 128, TF = 181;
  dropShadow(TX + 5, TF - 1, 25, 6); plant(big, TX, TF, 12);
  fallen(TX + 2, TF + 2, 30, 8, 150, 152);
  // --- the crown's pink on the water by the bank: dithered, wavering a cell
  // every few rows, thinning away from the shore; only on water cells.
  const reflect = (tree, cx, fy) => {
    const x0 = cx - Math.floor(tree.w / 2), x1 = x0 + tree.w - 1;
    for (let y = fy - 24; y <= fy + 6; y++) {
      const band = Math.floor((y - fy + 24) / 3), wave = band % 4 === 1 ? 1 : band % 4 === 3 ? -1 : 0;
      for (let x = x0; x <= x1; x++) {
        if (!inWater(x, y) || (x + y + wave) % 2 || [...TONES, DEEP].includes(P.get(x, y))) continue;   // water only, never the overhanging crown
        let d = 0; while (d < 12 && inWater(x + d + 1, y)) d++;      // water cells between here and the tree's bank
        if (d > 7 || (d > 3 && (x + y + wave) % 4)) continue;
        P.put(x, y, L.mix(P.get(x, y), band % 3 === 0 ? LT : MAIN, .55));
      }
    }
  };
  reflect(big, TX, TF);
  const petal = (x, y, o) => { const a = "#efc9d0", b = "#cf8aa3"; if (!inWater(x, y) || !inWater(x + 1, y + 1)) return; if (o === 0) { P.put(x, y, a); P.put(x + 1, y, b); } else if (o === 1) { P.put(x, y, a); P.put(x + 1, y + 1, b); } else { P.put(x, y, b); P.put(x, y + 1, a); } };
  for (let k = 0; k < 26; k++) { const y = 148 + Math.floor(hash(k, 1, 160) * 56), x = Math.round(xc(y) + (hash(k, 2, 160) - .5) * hw(y) * 1.7); petal(x, y, k % 3); }
  return P.G;
};
