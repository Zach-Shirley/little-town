// Little Town renderer: top-down map with soft oblique buildings, cached in 16x16 chunks.
import { MAP_W, MAP_H, PLOT, PLOTS_X, PLOTS_Y, T, K, Z, BUILDINGS, plotPrice } from './data.js';

export const TILE = 32;
const CH = 16; // chunk size in tiles
const PAD = 1.5; // chunk top padding in tiles, for tall buildings; 1.5 keeps PAD*TILE*scale whole at every bucket, or tile rows seam
const NCX = MAP_W / CH, NCY = MAP_H / CH;

// a canvas stand-in that ignores everything: used to replay drawing code for its window positions
const NOOP = new Proxy({}, { get: () => () => {}, set: () => true });
function hash(i, s = 0) { let h = (i * 374761393 + s * 668265263) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
function shade(hex, f) { // f<0 darker, f>0 lighter
  const n = parseInt(hex.slice(1), 16); let r = n >> 16, g = (n >> 8) & 255, b = n & 255;
  if (f < 0) { r *= 1 + f; g *= 1 + f; b *= 1 + f; } else { r += (255 - r) * f; g += (255 - g) * f; b += (255 - b) * f; }
  return `rgb(${r | 0},${g | 0},${b | 0})`;
}
const GRASS = ['#8fcf6e', '#8ccc6b', '#91d170', '#8dcd6c'];
// ground by season: winter snow, spring fresh, summer, autumn gold
const GRASS_S = [['#e3eaee', '#e0e8ec', '#e5ecef', '#dee6ea'], ['#93d573', '#90d270', '#96d775', '#8fd36f'], GRASS, ['#acc56c', '#a6c168', '#b1c971', '#a2bd64']];
const LAWN_S = ['#dfe8ec', '#a3dc89', '#9fd685', '#b3cd7c'], PARK_S = ['#d5e2e6', '#82d06e', '#7cc96a', '#9cc264'];
const OFFMAP_S = ['#7d8a91', '#2d4a3a', '#2d4a3a', '#3e4a2d']; // the ground beyond the map edge, by season
const ROOF_R = ['#d4604a', '#b8553f', '#5d6f8a', '#8a5a44', '#c97b3c', '#6b8f5e'];
const WALL_R = ['#f4ead8', '#efe2cc', '#e9eef2', '#f6dfc9', '#e8e0d0'];
const AWN = ['#e05a4f', '#3f9be0', '#f2b13a', '#5cbf7a', '#a974d6'];
const ZCOL = { 1: '#6fcf78', 2: '#5fa8f0', 3: '#f2b45a' };

export class Renderer {
  constructor(canvas, sim) {
    this.cv = canvas; this.ctx = canvas.getContext('2d');
    this.sim = sim;
    this.cam = { x: MAP_W * TILE / 2, y: MAP_H * TILE * 0.37, z: 1 };
    this.chunks = new Array(NCX * NCY).fill(null);
    this.sigs = new Array(NCX * NCY).fill('');
    this.lastVersion = -1; this.bucket = 0;
    this.cars = []; this.smoke = []; this.rain = []; this.confetti = [];
    this.overlay = null; this.preview = null; this.hover = null;
    this.t = 0;
    this.resize();
  }
  setSim(sim) { this.sim = sim; this.chunks.fill(null); this.sigs.fill(''); this.lastVersion = -1; this.cars = []; }
  resize() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.dpr = dpr;
    this.cv.width = Math.round(innerWidth * dpr); this.cv.height = Math.round(innerHeight * dpr);
    this.w = innerWidth; this.h = innerHeight;
  }
  // world <-> screen
  toWorld(sx, sy) { const c = this.cam; return { x: (sx - this.w / 2) / c.z + c.x, y: (sy - this.h / 2) / c.z + c.y }; }
  toTile(sx, sy) { const p = this.toWorld(sx, sy); return { x: Math.floor(p.x / TILE), y: Math.floor(p.y / TILE) }; }
  clampCam() {
    const c = this.cam;
    c.z = Math.max(0.35, Math.min(3, c.z));
    c.x = Math.max(0, Math.min(MAP_W * TILE, c.x)); c.y = Math.max(0, Math.min(MAP_H * TILE, c.y));
  }
  zoomAt(sx, sy, f) {
    const before = this.toWorld(sx, sy); this.cam.z *= f; this.clampCam();
    const after = this.toWorld(sx, sy); this.cam.x += before.x - after.x; this.cam.y += before.y - after.y; this.clampCam();
  }

  // ---------- chunk cache ----------
  tileSig(i) {
    const s = this.sim;
    const k = s.kind[i];
    let v = s.terrain[i] | (k << 3) | (s.zone[i] << 6) | (s.lvl[i] << 8) | ((s.burn[i] ? 1 : 0) << 11) | (s.vari[i] << 12) | (s.pow[i] << 20);
    if (k === K.ROAD) { const x = i % MAP_W, y = (i / MAP_W) | 0; let m = 0;
      if (x > 0 && s.kind[i - 1] === K.ROAD) m |= 1; if (x < MAP_W - 1 && s.kind[i + 1] === K.ROAD) m |= 2;
      if (y > 0 && s.kind[i - MAP_W] === K.ROAD) m |= 4; if (y < MAP_H - 1 && s.kind[i + MAP_W] === K.ROAD) m |= 8; v = v * 32 + m * 2 + s.rlv[i]; }
    if (k === K.BLD) v = v * 64 + s.bidx[i];
    return v;
  }
  refreshSigs() {
    const s = this.sim; this.sea = this.seasons === false ? 2 : s.seasonIdx;
    for (let cy = 0; cy < NCY; cy++) for (let cx = 0; cx < NCX; cx++) {
      let h = 0;
      for (let y = cy * CH; y < cy * CH + CH; y++) for (let x = cx * CH; x < cx * CH + CH; x++) {
        const i = y * MAP_W + x; h = (Math.imul(h, 31) + this.tileSig(i)) | 0;
      }
      h = (Math.imul(h, 31) + s.st.plots[Math.floor(cy * CH / PLOT) * PLOTS_X + Math.floor(cx * CH / PLOT)]) | 0;
      const sig = h + ':' + this.bucket + ':' + this.sea;
      const n = cy * NCX + cx;
      if (sig !== this.sigs[n]) { this.sigs[n] = sig; this.chunks[n] = null; if (this.lights) this.lights[n] = null; }
    }
  }
  drawChunk(n) {
    const cx = n % NCX, cy = Math.floor(n / NCX);
    const sc = this.bucket, S = TILE * sc;
    this.pool = this.pool || [];
    let c = this.pool[n];
    if (!c) { c = this.pool[n] = document.createElement('canvas'); }
    c.width = Math.ceil(CH * S); c.height = Math.ceil((CH + PAD) * S);
    const g = c.getContext('2d');
    g.setTransform(sc, 0, 0, sc, 0, PAD * S);
    const s = this.sim;
    // pass 1: ground
    for (let y = cy * CH; y < cy * CH + CH; y++) for (let x = cx * CH; x < cx * CH + CH; x++) this.drawGround(g, x, y, (x - cx * CH) * TILE, (y - cy * CH) * TILE);
    // pass 2: buildings, back to front
    for (let y = cy * CH; y < cy * CH + CH; y++) for (let x = cx * CH; x < cx * CH + CH; x++) {
      const i = y * MAP_W + x, k = s.kind[i], px = (x - cx * CH) * TILE, py = (y - cy * CH) * TILE;
      if (k === K.ZONE && s.lvl[i] > 0) this.drawZoneBuilding(g, i, px, py);
      else if (k === K.BLD) this.drawService(g, i, px, py);
      else if (k === K.EMPTY && s.terrain[i] === T.FOREST) this.drawTrees(g, i, px, py);
    }
    // locked land
    for (let py = 0; py < CH; py += PLOT) for (let px = 0; px < CH; px += PLOT) {
      const p = Math.floor((cy * CH + py) / PLOT) * PLOTS_X + Math.floor((cx * CH + px) / PLOT);
      // darken locked land, but not the padding above it, which overlaps the row of tiles above
      if (!s.st.plots[p]) { g.fillStyle = 'rgba(30,38,52,0.42)'; g.fillRect(px * TILE, py * TILE, Math.min(PLOT, CH) * TILE, Math.min(PLOT, CH) * TILE); }
    }
    this.chunks[n] = c;
  }
  drawGround(g, x, y, px, py) {
    const s = this.sim, i = y * MAP_W + x, t = s.terrain[i], k = s.kind[i];
    const h = hash(i);
    if (t === T.WATER) {
      g.fillStyle = '#4fa3d9'; g.fillRect(px, py, TILE, TILE);
      g.fillStyle = 'rgba(255,255,255,0.13)'; g.fillRect(px + 4 + h * 14, py + 8 + hash(i, 2) * 14, 8, 2);
      // shoreline
      g.fillStyle = 'rgba(255,255,255,0.22)';
      if (x > 0 && s.terrain[i - 1] !== T.WATER) g.fillRect(px, py, 2, TILE);
      if (x < MAP_W - 1 && s.terrain[i + 1] !== T.WATER) g.fillRect(px + TILE - 2, py, 2, TILE);
      if (y > 0 && s.terrain[i - MAP_W] !== T.WATER) g.fillRect(px, py, TILE, 2);
      if (y < MAP_H - 1 && s.terrain[i + MAP_W] !== T.WATER) g.fillRect(px, py + TILE - 2, TILE, 2);
    } else {
      g.fillStyle = t === T.SAND ? (this.sea === 0 ? (h < 0.5 ? '#e8e6df' : '#e2e0d8') : h < 0.5 ? '#e9d9a6' : '#e4d39e') : GRASS_S[this.sea ?? 2][(h * 4) | 0];
      g.fillRect(px, py, TILE, TILE);
      if (t !== T.SAND && h > 0.6) { g.fillStyle = this.sea === 0 ? 'rgba(150,170,185,0.25)' : 'rgba(60,120,50,0.25)'; g.fillRect(px + hash(i, 3) * 26, py + hash(i, 4) * 26, 3, 3); }
      if (t === T.GRASS && k === K.EMPTY && this.sea !== 0 && h > (this.sea === 1 ? 0.9 : 0.955)) { g.fillStyle = this.sea === 1 ? (h > 0.95 ? '#f4a6c8' : '#fff1f6') : this.sea === 3 ? (h > 0.98 ? '#e0703a' : '#f2b04a') : h > 0.98 ? '#f2c94c' : '#f3f0e6'; for (let q = 0; q < 3; q++) g.fillRect(px + 6 + hash(i, q + 50) * 20, py + 6 + hash(i, q + 60) * 20, 2, 2); }
    }
    if (k === K.ROAD) this.drawRoad(g, i, x, y, px, py, t === T.WATER);
    else if (k === K.ZONE) {
      const z = s.zone[i], L = s.lvl[i];
      if (s.burn[i]) {
        g.fillStyle = '#6b5f55'; g.fillRect(px + 2, py + 2, TILE - 4, TILE - 4);
        g.fillStyle = '#3d3732'; for (let q = 0; q < 5; q++) g.fillRect(px + 4 + hash(i, q) * 20, py + 4 + hash(i, q + 9) * 20, 6, 4);
      } else if (L === 0) {
        g.fillStyle = ZCOL[z] + '40'; g.fillRect(px + 1, py + 1, TILE - 2, TILE - 2);
        g.strokeStyle = ZCOL[z] + 'cc'; g.lineWidth = 1.5; g.setLineDash([4, 3]); g.strokeRect(px + 3, py + 3, TILE - 6, TILE - 6); g.setLineDash([]);
      } else {
        // lot ground
        g.fillStyle = z === Z.R ? (L >= 4 ? '#c9cfc9' : LAWN_S[this.sea ?? 2]) : z === Z.C ? '#cfd3d8' : '#b9b2a4';
        g.fillRect(px + 1, py + 1, TILE - 2, TILE - 2);
      }
    } else if (k === K.BLD || k === K.PART) {
      const b = s.st.blds[s.bidx[i]]; if (b) { const d = BUILDINGS[b.t]; g.fillStyle = d.cat === 'service' && d.cov === 'park' ? PARK_S[this.sea ?? 2] : '#c8ccd1'; g.fillRect(px, py, TILE, TILE); }
    }
  }
  drawRoad(g, i, x, y, px, py, bridge) {
    const s = this.sim;
    const n = y > 0 && s.kind[i - MAP_W] === K.ROAD, so = y < MAP_H - 1 && s.kind[i + MAP_W] === K.ROAD;
    const w = x > 0 && s.kind[i - 1] === K.ROAD, e = x < MAP_W - 1 && s.kind[i + 1] === K.ROAD;
    const av = s.rlv[i] === 1, a = av ? 3 : 6, half = TILE / 2;
    if (bridge) { g.fillStyle = '#8a7b6b'; g.fillRect(px + (w ? 0 : a - 3), py + (n ? 0 : a - 3), TILE - (w ? 0 : a - 3) - (e ? 0 : a - 3), TILE - (n ? 0 : a - 3) - (so ? 0 : a - 3)); }
    // sidewalk
    g.fillStyle = bridge ? '#9c8e7e' : '#d9d6cf';
    g.fillRect(px + a - 3, py + a - 3, TILE - 2 * a + 6, TILE - 2 * a + 6);
    if (n) g.fillRect(px + a - 3, py, TILE - 2 * a + 6, a); if (so) g.fillRect(px + a - 3, py + TILE - a, TILE - 2 * a + 6, a);
    if (w) g.fillRect(px, py + a - 3, a, TILE - 2 * a + 6); if (e) g.fillRect(px + TILE - a, py + a - 3, a, TILE - 2 * a + 6);
    // asphalt
    g.fillStyle = '#545a63';
    g.fillRect(px + a, py + a, TILE - 2 * a, TILE - 2 * a);
    if (n) g.fillRect(px + a, py, TILE - 2 * a, a); if (so) g.fillRect(px + a, py + TILE - a, TILE - 2 * a, a);
    if (w) g.fillRect(px, py + a, a, TILE - 2 * a); if (e) g.fillRect(px + TILE - a, py + a, a, TILE - 2 * a);
    if (av) { // median: double yellow line along the avenue
      g.fillStyle = '#f2c94c';
      if (n || so || (!w && !e)) { g.fillRect(px + half - 2, py + (n ? 0 : a), 1.3, TILE - (n ? 0 : a) - (so ? 0 : a)); g.fillRect(px + half + 0.7, py + (n ? 0 : a), 1.3, TILE - (n ? 0 : a) - (so ? 0 : a)); }
      if (w || e) { g.fillRect(px + (w ? 0 : a), py + half - 2, TILE - (w ? 0 : a) - (e ? 0 : a), 1.3); g.fillRect(px + (w ? 0 : a), py + half + 0.7, TILE - (w ? 0 : a) - (e ? 0 : a), 1.3); }
      g.fillStyle = 'rgba(255,255,255,0.45)';
      if (n || so) { g.fillRect(px + 8, py + 4, 1, 6); g.fillRect(px + TILE - 9, py + 4, 1, 6); g.fillRect(px + 8, py + 20, 1, 6); g.fillRect(px + TILE - 9, py + 20, 1, 6); }
      if (w || e) { g.fillRect(px + 4, py + 8, 6, 1); g.fillRect(px + 4, py + TILE - 9, 6, 1); g.fillRect(px + 20, py + 8, 6, 1); g.fillRect(px + 20, py + TILE - 9, 6, 1); }
      return;
    }
    // lane marks
    g.fillStyle = 'rgba(255,240,200,0.75)';
    const cnt = (n ? 1 : 0) + (so ? 1 : 0) + (w ? 1 : 0) + (e ? 1 : 0);
    if (cnt <= 2) {
      if (n || so) { if (n) g.fillRect(px + half - 1, py + 1, 2, 6); if (so) g.fillRect(px + half - 1, py + TILE - 7, 2, 6); }
      if (w || e) { if (w) g.fillRect(px + 1, py + half - 1, 6, 2); if (e) g.fillRect(px + TILE - 7, py + half - 1, 6, 2); }
      if ((n && so) && !w && !e) g.fillRect(px + half - 1, py + half - 4, 2, 8);
      if ((w && e) && !n && !so) g.fillRect(px + half - 4, py + half - 1, 8, 2);
    } else { g.fillStyle = 'rgba(255,255,255,0.5)'; if (n) g.fillRect(px + a + 1, py + a - 1, TILE - 2 * a - 2, 2); if (so) g.fillRect(px + a + 1, py + TILE - a - 1, TILE - 2 * a - 2, 2); }
    if (bridge) { g.fillStyle = '#5c4e40'; if (w || e) { g.fillRect(px, py + a - 4, TILE, 2); g.fillRect(px, py + TILE - a + 2, TILE, 2); } if (n || so) { g.fillRect(px + a - 4, py, 2, TILE); g.fillRect(px + TILE - a + 2, py, 2, TILE); } }
  }
  box(g, x, y, w, d, h, wall, roof, opts = {}) {
    // footprint (x,y,w,d); h = height. Draw shadow, south face, roof.
    g.fillStyle = 'rgba(0,0,0,0.18)'; g.fillRect(x + 3, y + 3, w, d);
    g.fillStyle = wall; g.fillRect(x, y + d - h, w, h);
    if (opts.windows && h >= 8) {
      g.fillStyle = opts.windows; const rows = Math.floor((h - 3) / 5), cols = Math.max(1, Math.floor((w - 2) / 5));
      for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) { const wx = x + 2 + c * ((w - 2) / cols), wy = y + d - h + 2 + r * 5; g.fillRect(wx, wy, 2.5, 2.5); if (this.sink) this.sink.push(wx, wy, 2.5, 2.5); }
    }
    g.fillStyle = roof; g.fillRect(x, y - h, w, d);
    if (opts.ridge) { g.fillStyle = 'rgba(0,0,0,0.18)'; g.fillRect(x, y - h + d / 2, w, d / 2); g.fillStyle = 'rgba(255,255,255,0.18)'; g.fillRect(x, y - h + d / 2 - 1, w, 1.5); }
    if (opts.flat) { g.strokeStyle = 'rgba(0,0,0,0.15)'; g.lineWidth = 1; g.strokeRect(x + 1.5, y - h + 1.5, w - 3, d - 3); }
  }
  // Each zone and level has a few looks, picked from the tile's variety byte, so streets do not repeat.
  lit(x, y, w, h) { if (this.sink) this.sink.push(x, y, w, h); } // a window that glows at night (drawn by drawLightChunk)
  drawZoneBuilding(g, i, px, py) {
    const s = this.sim, z = s.zone[i], L = s.lvl[i], v = s.vari[i], h1 = (v % 7) / 7, kind = (v >> 4) % 4;
    const wallR = WALL_R[v % 5], roofR = ROOF_R[(v >> 2) % 6];
    if (z === Z.R) {
      if (L === 1) {
        g.fillStyle = '#6dbb55'; g.fillRect(px + 3, py + TILE - 7, 5, 4); // hedge
        if (kind === 0) { // two cottages
          this.box(g, px + 3, py + 10, 11, 11, 6, wallR, roofR, { ridge: true });
          this.box(g, px + 17, py + 13, 12, 11, 6, WALL_R[(v + 2) % 5], ROOF_R[((v >> 2) + 3) % 6], { ridge: true });
          this.lit(px + 7.5, py + 16.5, 2.5, 2.5); this.lit(px + 22, py + 19.5, 2.5, 2.5);
          return;
        }
        const x = px + 8 + (h1 - 0.5) * 4, y = py + 11;
        this.box(g, x, y, 16, 13, 6, wallR, roofR, { ridge: true });
        g.fillStyle = '#5a4636'; g.fillRect(x + 6, y + 8, 4, 5);
        this.lit(x + 2, y + 8.5, 2.5, 2.5); this.lit(x + 11.5, y + 8.5, 2.5, 2.5);
        if (kind === 1) this.tree(g, px + 26, py + 7, 4, (v >> 1) % 4);
        if (kind === 2) { g.fillStyle = 'rgba(255,255,255,0.7)'; g.fillRect(px + 2, py + TILE - 3, TILE - 4, 1.5); for (let q = 2; q < TILE - 2; q += 4) g.fillRect(px + q, py + TILE - 5, 1, 3.5); }
        if (kind === 3) { g.fillStyle = '#e9d27a'; g.fillRect(px + 24, py + 22, 2, 2); g.fillStyle = '#e07a8a'; g.fillRect(px + 26, py + 25, 2, 2); g.fillRect(px + 22, py + 26, 2, 2); }
      } else if (L === 2) {
        const x = px + 3, y = py + 8;
        if (kind === 1) { g.fillStyle = '#5ec2e8'; g.fillRect(px + 20, py + 21, 9, 7); g.fillStyle = 'rgba(255,255,255,0.5)'; g.fillRect(px + 21, py + 22, 7, 1.5); } // pool
        this.box(g, x, y, kind === 1 ? 17 : 20, 15, 9, wallR, roofR, { ridge: true });
        if (kind === 0) this.box(g, px + 23, py + 15, 7, 9, 5, shade(wallR, -0.08), '#8f969e', { flat: true }); // garage
        else if (kind === 2) this.tree(g, px + 26, py + 22, 4.5, (v >> 1) % 4);
        else if (kind === 3) this.box(g, px + 18, py + 17, 10, 9, 6, wallR, roofR, { ridge: true }); // L-shaped wing
        g.fillStyle = '#5a4636'; g.fillRect(x + 7, y + 10, 4, 5);
        this.lit(x + 2.5, y + 9, 2.5, 2.5); this.lit(x + 12.5, y + 9, 2.5, 2.5);
      } else if (L === 3) {
        if (kind <= 1) { // row houses with their own roofs
          for (let q = 0; q < 3; q++) this.box(g, px + 3 + q * 8.7, py + 8 + (q % 2), 8.7, 18, 13, WALL_R[(v + q) % 5], ROOF_R[((v >> 2) + q * 2) % 6], { ridge: true, windows: 'rgba(80,110,150,0.6)' });
        } else {
          this.box(g, px + 4, py + 6, 24, 20, 14, wallR, shade(roofR, 0.1), { flat: true, windows: 'rgba(80,110,150,0.6)' });
          g.fillStyle = 'rgba(255,255,255,0.55)'; for (let q = 0; q < 3; q++) g.fillRect(px + 4, py + 26 - 14 + q * 4.5, 24, 1); // balconies
        }
      } else {
        const col = ['#e6dccb', '#d5dde6', '#e9d3c3', '#cfd9cf'][v % 4], win = 'rgba(90,130,180,0.75)';
        if (L === 4) {
          if (kind === 1) { // two slim blocks
            this.box(g, px + 3, py + 5, 12, 22, 22, shade(col, -0.12), col, { flat: true, windows: win });
            this.box(g, px + 17, py + 7, 12, 21, 18, shade(col, -0.18), shade(col, -0.05), { flat: true, windows: win });
          } else {
            this.box(g, px + 3, py + 4, 26, 24, 22, shade(col, -0.12), col, { flat: true, windows: win });
            if (kind === 0) { g.fillStyle = '#7cbf68'; g.fillRect(px + 6, py - 15, 20, 16); g.fillStyle = '#5aa05a'; g.fillRect(px + 8, py - 13, 4, 4); g.fillRect(px + 19, py - 9, 4, 4); } // roof garden
            else { g.fillStyle = '#9aa3ad'; g.fillRect(px + 8, py - 14, 6, 5); g.fillRect(px + 18, py - 10, 5, 4); } // plant room
          }
        } else if (kind === 0) { // stepped tower
          this.box(g, px + 3, py + 6, 26, 22, 16, shade(col, -0.12), col, { flat: true, windows: win });
          this.box(g, px + 7, py + 4, 18, 16, 32, shade(col, -0.2), shade(col, 0.06), { flat: true, windows: win });
          g.fillStyle = '#c9a54a'; g.fillRect(px + 14, py - 32, 4, 4);
        } else if (kind === 1) { // slim tower and helipad
          this.box(g, px + 5, py + 4, 22, 23, 36, shade(col, -0.15), '#7d848c', { flat: true, windows: win });
          g.strokeStyle = '#f2f2f2'; g.lineWidth = 1.2; g.beginPath(); g.arc(px + 16, py - 20, 6.5, 0, 7); g.stroke();
          g.fillStyle = '#f2f2f2'; g.fillRect(px + 13.5, py - 23, 1.2, 6); g.fillRect(px + 17.5, py - 23, 1.2, 6); g.fillRect(px + 13.5, py - 20.6, 5, 1.2);
        } else {
          this.box(g, px + 3, py + 4, 26, 24, 34, shade(col, -0.12), col, { flat: true, windows: win });
          g.fillStyle = '#8a6b4f'; g.fillRect(px + 7, py - 27, 6, 6); g.fillStyle = '#6b513b'; g.fillRect(px + 7, py - 27, 6, 1.5); // water tank
        }
      }
    } else if (z === Z.C) {
      if (L <= 2) {
        const w = L === 1 ? 20 : 26, d = L === 1 ? 14 : 18, hh = L === 1 ? 7 : 10;
        const x = px + (TILE - w) / 2, y = py + (TILE - d) / 2 - (kind === 3 ? 3 : -1);
        this.box(g, x, y, w, d, hh, '#eef0f2', ['#d9dde3', '#e8e1d5', '#d3dbe6'][v % 3], { flat: true });
        g.fillStyle = AWN[v % 5]; g.fillRect(x - 1, y + d - hh, w + 2, 3);
        g.fillStyle = 'rgba(255,255,255,0.5)'; for (let q = 0; q < w; q += 6) g.fillRect(x + q, y + d - hh, 3, 3);
        g.fillStyle = 'rgba(90,140,190,0.8)'; g.fillRect(x + 3, y + d - hh + 4, w - 6, Math.max(2, hh - 5));
        this.lit(x + 3, y + d - hh + 4, w - 6, Math.max(2, hh - 5));
        if (kind === 3) for (let q = 0; q < 3; q++) { g.fillStyle = AWN[(v + q + 1) % 5]; g.beginPath(); g.arc(px + 8 + q * 8, py + TILE - 4, 3, 0, 7); g.fill(); } // café umbrellas
        else if (L === 2 && kind === 1) { g.fillStyle = AWN[(v + 2) % 5]; g.fillRect(x + w / 2 - 6, y - hh + 3, 12, 5); g.fillStyle = '#fff'; g.fillRect(x + w / 2 - 4, y - hh + 5, 8, 1); } // roof sign
      } else if (L === 3) {
        const col = ['#c9b8a0', '#b8c2cc', '#d0c0b0', '#a9b8c6'][v % 4];
        this.box(g, px + 4, py + 4, 24, 24, 16, shade(col, -0.2), col, { flat: true });
        g.fillStyle = 'rgba(120,170,220,0.85)'; for (let r = 0; r < 3; r++) { g.fillRect(px + 5, py + 28 - 16 + 2 + r * 4.6, 22, 2.4); this.lit(px + 5 + (r % 2) * 11, py + 28 - 16 + 2 + r * 4.6, 11, 2.4); } // ribbon windows
        if (kind === 2) { g.fillStyle = AWN[v % 5]; g.fillRect(px + 4, py + 25, 24, 3); }
      } else {
        const hh = L === 4 ? 26 : 38, glass = ['#6fa3d8', '#7cc0c9', '#8296d6', '#5f8fbf'][v % 4];
        if (kind === 0) { // setback tower
          this.box(g, px + 3, py + 5, 26, 23, Math.round(hh * 0.45), shade(glass, -0.25), shade(glass, 0.2), { flat: true, windows: 'rgba(220,240,255,0.55)' });
          this.box(g, px + 8, py + 4, 16, 18, hh, shade(glass, -0.3), shade(glass, 0.3), { flat: true, windows: 'rgba(220,240,255,0.55)' });
        } else if (kind === 1) { // twin glass towers
          this.box(g, px + 3, py + 4, 12, 23, hh, shade(glass, -0.25), shade(glass, 0.25), { flat: true, windows: 'rgba(220,240,255,0.55)' });
          this.box(g, px + 17, py + 6, 12, 22, Math.round(hh * 0.8), shade(glass, -0.32), shade(glass, 0.15), { flat: true, windows: 'rgba(220,240,255,0.55)' });
        } else {
          this.box(g, px + 4, py + 4, 24, 24, hh, shade(glass, -0.25), shade(glass, 0.25), { flat: true, windows: 'rgba(220,240,255,0.55)' });
          if (kind === 2) { g.fillStyle = '#b9c2cc'; g.fillRect(px + 15, py + 4 - hh - 8, 2, 9); g.fillStyle = '#e05a4f'; g.fillRect(px + 15, py + 4 - hh - 9, 2, 2); } // spire
          else { g.fillStyle = '#e05a4f'; g.fillRect(px + 9, py + 8 - hh, 14, 4); g.fillStyle = '#fff'; g.fillRect(px + 11, py + 9.5 - hh, 10, 1); } // rooftop logo
        }
      }
    } else {
      const hh = [0, 7, 10, 13, 16, 20][L];
      g.fillStyle = '#8c7b62'; g.fillRect(px + 3, py + TILE - 8, 6, 5); // crates
      if (L <= 3 && kind === 1) { // silos and a shed
        this.box(g, px + 3, py + 12, 15, 14, hh, shade('#b5a28a', -0.18), '#b5a28a', {});
        this.lit(px + 6, py + 26 - hh + 2.5, 3, 2); this.lit(px + 12, py + 26 - hh + 2.5, 3, 2);
        for (const [sx, sy] of [[23, 12], [23, 23]]) { g.fillStyle = 'rgba(0,0,0,0.18)'; g.beginPath(); g.arc(px + sx + 2, py + sy + 2, 5, 0, 7); g.fill(); g.fillStyle = '#c9ced3'; g.fillRect(px + sx - 5, py + sy - hh, 10, hh); g.beginPath(); g.arc(px + sx, py + sy - hh, 5, 0, 7); g.fillStyle = '#e3e7ea'; g.fill(); }
        g.fillStyle = '#7a6f66'; g.fillRect(px + 12, py + 6 - hh, 3, 7);
        return;
      }
      const w = L <= 2 ? 22 : 26, d = L <= 2 ? 18 : 22;
      const x = px + (TILE - w) / 2, y = py + (TILE - d) / 2 + 1;
      const wall = L >= 4 ? '#c7ccd3' : ['#b5a28a', '#a7a39c', '#b79a7f'][v % 3];
      this.box(g, x, y, w, d, hh, shade(wall, -0.18), wall, {});
      for (let q = 3; q < w - 4; q += 6) this.lit(x + q, y + d - hh + 2.5, 3, 2);
      if (L >= 4 && kind % 2 === 0) { // clean tech: solar roof
        for (let q = 0; q < w - 4; q += 7) for (let r = 0; r < d - 4; r += 6) { g.fillStyle = '#2b3e66'; g.fillRect(x + 2 + q, y - hh + 2 + r, 6, 5); g.fillStyle = 'rgba(160,200,255,0.4)'; g.fillRect(x + 2 + q, y - hh + 2 + r, 6, 1.5); }
      } else {
        g.fillStyle = L >= 4 ? 'rgba(120,180,220,0.7)' : 'rgba(0,0,0,0.16)';
        for (let q = 0; q < w - 2; q += 6) g.fillRect(x + q + 1, y - hh + 2, 3, d - 4);
      }
      if (L === 3 && kind >= 2) { g.fillStyle = '#5b6470'; for (let q = 0; q < 3; q++) g.fillRect(x + 3 + q * 8, y + d - 5, 5, 5); } // loading bays
      if (L < 4) { g.fillStyle = '#7a6f66'; g.fillRect(x + w - 6, y - hh - 6, 4, 8); } // chimney
    }
  }
  drawService(g, i, px, py) {
    const s = this.sim, b = s.st.blds[s.bidx[i]]; if (!b) return;
    const d = BUILDINGS[b.t], S = d.size * TILE;
    if (b.t === 'park' || b.t === 'plaza') {
      g.fillStyle = '#7cc96a'; g.fillRect(px + 1, py + 1, S - 2, S - 2);
      const pv = b.t === 'park' ? ((hash(b.x * 64 + b.y, 11) * 4) | 0) : -1;
      if (pv === 1) { // pond park
        g.fillStyle = '#e4dcc4'; g.beginPath(); g.arc(px + 16, py + 16, 11, 0, 7); g.fill();
        g.fillStyle = '#5db3e8'; g.beginPath(); g.ellipse(px + 16, py + 16, 8, 6, 0, 0, 7); g.fill();
        g.fillStyle = 'rgba(255,255,255,0.4)'; g.fillRect(px + 12, py + 14, 5, 1.5);
        this.tree(g, px + 5, py + 6, 4.5, 1); this.tree(g, px + 27, py + 26, 4.5, 0);
      } else if (pv === 2) { // playground
        g.fillStyle = '#ead9a0'; g.fillRect(px + 4, py + 15, 14, 13);
        g.fillStyle = '#e05a4f'; g.fillRect(px + 7, py + 18, 3, 8); g.fillStyle = '#f2b13a'; g.fillRect(px + 10, py + 18, 6, 2);
        g.fillStyle = '#3f9be0'; g.fillRect(px + 12, py + 22, 4, 4);
        g.fillStyle = '#e4dcc4'; g.fillRect(px + 2, py + 11, S - 4, 3);
        this.tree(g, px + 24, py + 6, 5, 2); this.tree(g, px + 25, py + 22, 5, 0); this.tree(g, px + 7, py + 5, 4, 0);
      } else if (pv === 3) { // flower garden
        g.fillStyle = '#e4dcc4'; g.fillRect(px + 2, py + 14, S - 4, 4); g.fillRect(px + 14, py + 2, 4, S - 4);
        const fl = ['#e07a8a', '#f2c94c', '#a974d6', '#ffffff'];
        for (const [fx, fy] of [[3, 3], [20, 3], [3, 20], [20, 20]]) { g.fillStyle = '#5fa652'; g.fillRect(px + fx, py + fy, 9, 9); for (let q = 0; q < 6; q++) { g.fillStyle = fl[(q + fx) % 4]; g.fillRect(px + fx + 1 + hash(b.x * 64 + b.y, q + fx) * 6, py + fy + 1 + hash(b.x * 64 + b.y, q + fy + 20) * 6, 2, 2); } }
        g.fillStyle = '#5db3e8'; g.beginPath(); g.arc(px + 16, py + 16, 3, 0, 7); g.fill();
      } else {
        g.fillStyle = '#e4dcc4'; g.fillRect(px + S / 2 - 2, py + 2, 4, S - 4); g.fillRect(px + 2, py + S / 2 - 2, S - 4, 4);
        if (b.t === 'plaza') { g.fillStyle = '#d8d0b8'; g.beginPath(); g.arc(px + S / 2, py + S / 2, 10, 0, 7); g.fill(); g.fillStyle = '#5db3e8'; g.beginPath(); g.arc(px + S / 2, py + S / 2, 6, 0, 7); g.fill();
          g.fillStyle = '#8a6b4f'; for (const [bx, by] of [[22, 30], [38, 30], [30, 22], [30, 38]]) g.fillRect(px + bx - 2, py + by - 1, 4, 2); } // benches
        const trees = b.t === 'park' ? [[8, 8], [24, 22], [23, 8], [8, 24]] : [[10, 10], [54, 10], [10, 54], [54, 54], [32, 12], [12, 34], [52, 32], [34, 52]];
        trees.forEach(([tx, ty], q) => this.tree(g, px + tx, py + ty, 5.5, (q + b.x) % 3 === 0 ? 1 : (q % 2 ? 2 : 0)));
      }
      return;
    }
    if (b.t === 'wind') {
      g.fillStyle = 'rgba(0,0,0,0.15)'; g.beginPath(); g.ellipse(px + 18, py + 26, 6, 3, 0, 0, 7); g.fill();
      g.fillStyle = '#e8eef2'; g.fillRect(px + 15, py + 4, 3, 22);
      return; // blades are animated in the overlay
    }
    if (b.t === 'solar') {
      g.fillStyle = '#c4cbb8'; g.fillRect(px + 1, py + 1, S - 2, S - 2);
      for (let yy = 4; yy < S - 4; yy += 9) for (let xx = 4; xx < S - 4; xx += 14) { g.fillStyle = '#2b3e66'; g.fillRect(px + xx, py + yy, 12, 7); g.fillStyle = 'rgba(160,200,255,0.4)'; g.fillRect(px + xx, py + yy, 12, 2); }
      return;
    }
    const tall = { coal: 16, highschool: 14, hospital: 22, stadium: 10, university: 18, airport: 6, fusion: 14, monument: 50, cityhall: 20, treatment: 6, firehq: 14, policehq: 14 }[b.t] || (d.size === 1 ? 10 : 12);
    const inset = d.size === 1 ? 4 : 5;
    let roof = d.color;
    if (b.t === 'monument') {
      g.fillStyle = 'rgba(0,0,0,0.2)'; g.fillRect(px + 30, py + 30, 30, 26);
      g.fillStyle = '#cfd6de'; g.fillRect(px + 16, py + 16, 32, 32);
      g.fillStyle = '#b8a45a'; g.fillRect(px + 26, py + 40 - tall, 12, tall);
      g.fillStyle = '#e6d27a'; g.fillRect(px + 28, py + 26 - tall, 8, 16); g.fillRect(px + 31, py + 14 - tall, 2, 14);
      return;
    }
    if (b.t === 'stadium') {
      g.fillStyle = 'rgba(0,0,0,0.2)'; g.beginPath(); g.ellipse(px + S / 2 + 3, py + S / 2 + 3, S / 2 - 3, S / 2 - 6, 0, 0, 7); g.fill();
      g.fillStyle = '#d9d9d9'; g.beginPath(); g.ellipse(px + S / 2, py + S / 2 - 4, S / 2 - 3, S / 2 - 6, 0, 0, 7); g.fill();
      g.fillStyle = '#5fbf5a'; g.beginPath(); g.ellipse(px + S / 2, py + S / 2 - 4, S / 2 - 12, S / 2 - 15, 0, 0, 7); g.fill();
      g.strokeStyle = '#fff'; g.lineWidth = 1; g.strokeRect(px + 20, py + 18, S - 40, S - 44);
      return;
    }
    if (b.t === 'train') { // brick station house with a canopy, platform, two tracks and a train waiting
      g.fillStyle = '#cfc6b4'; g.fillRect(px + 1, py + 1, S - 2, S - 2); // forecourt paving
      g.fillStyle = '#b9b2a4'; g.fillRect(px + 1, py + S - 25, S - 2, 7); // platform
      g.fillStyle = '#f2d24b'; g.fillRect(px + 1, py + S - 19, S - 2, 1.5); // safety line
      for (const ty of [py + S - 13, py + S - 5]) {
        g.fillStyle = '#6e5644'; for (let xx = px + 1; xx < px + S - 1; xx += 4) g.fillRect(xx, ty - 3, 2.5, 7);
        g.fillStyle = '#aab3bd'; g.fillRect(px, ty - 2, S, 1.5); g.fillRect(px, ty + 2, S, 1.5);
      }
      // train on the front track: red engine and cream cars
      g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(px + 6, py + S - 15, S - 10, 8);
      g.fillStyle = '#c8392e'; g.beginPath(); g.roundRect(px + S - 22, py + S - 17, 19, 8, [1, 4, 4, 1]); g.fill();
      g.fillStyle = '#f1e7cf'; g.fillRect(px + 4, py + S - 17, 17, 8); g.fillRect(px + 23, py + S - 17, 16, 8);
      g.fillStyle = '#2d4a6b'; for (let xx = px + 6; xx < px + S - 26; xx += 4) g.fillRect(xx, py + S - 15.5, 2.5, 2.5);
      g.fillStyle = '#ffe9a0'; g.fillRect(px + S - 5, py + S - 15, 1.5, 4);
      if (this.sink) this.sink.push(px + 6, py + S - 15.5, S - 32, 2.5);
      // station house: brick walls, slate roof, clock
      this.box(g, px + 7, py + 5, S - 14, S - 34, 16, '#9a5a3e', '#5b6470', { flat: false, windows: 'rgba(255,236,170,0.6)' });
      g.fillStyle = '#e9e2d0'; g.fillRect(px + 4, py + S - 29, S - 8, 4); // canopy over the platform edge
      g.fillStyle = '#7a8088'; for (let xx = px + 8; xx < px + S - 6; xx += 12) g.fillRect(xx, py + S - 26, 1.5, 4);
      const cx = px + S / 2, cy = py + 5 - 16 + (S - 34) / 2 + 2;
      g.fillStyle = '#fff'; g.beginPath(); g.arc(cx, cy, 6, 0, 7); g.fill(); g.strokeStyle = '#333'; g.lineWidth = 1; g.stroke();
      g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx, cy - 4); g.moveTo(cx, cy); g.lineTo(cx + 3, cy); g.stroke();
      return;
    }
    this.box(g, px + inset, py + inset + 2, S - inset * 2, S - inset * 2 - 2, tall, shade(roof, -0.22), roof, { flat: true, windows: d.cat === 'service' ? 'rgba(80,110,150,0.55)' : null });
    if (b.t === 'coal') { g.fillStyle = '#5a5a5a'; g.fillRect(px + S - 18, py + 2 - tall - 10, 8, 22); g.fillRect(px + S - 30, py + 4 - tall - 6, 7, 16); }
    if (b.t === 'tower') { g.fillStyle = '#7fb8e6'; g.beginPath(); g.arc(px + 16, py + 6 - tall, 9, 0, 7); g.fill(); }
    // icon on the roof
    const cx = px + S / 2, cy = py + inset + 2 - tall + (S - inset * 2 - 2) / 2;
    g.fillStyle = 'rgba(255,255,255,0.85)'; g.beginPath(); g.arc(cx, cy, d.size === 1 ? 8 : 11, 0, 7); g.fill();
    g.font = `${d.size === 1 ? 11 : 15}px "Segoe UI Emoji","Apple Color Emoji","Noto Color Emoji",sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(d.icon, cx, cy + 1);
  }
  // type: 0 round, 1 conifer, 2 light round, 3 autumn
  tree(g, x, y, r, type = 0) {
    g.fillStyle = 'rgba(0,0,0,0.18)'; g.beginPath(); g.arc(x + 2, y + 2, r, 0, 7); g.fill();
    if (type === 1) {
      g.fillStyle = '#2f7240'; g.beginPath(); g.moveTo(x, y - r * 1.5); g.lineTo(x + r, y + r * 0.8); g.lineTo(x - r, y + r * 0.8); g.fill();
      g.fillStyle = '#3d8a4d'; g.beginPath(); g.moveTo(x, y - r * 1.5); g.lineTo(x + r * 0.45, y + r * 0.1); g.lineTo(x - r * 0.6, y + r * 0.2); g.fill();
      if (this.sea === 0) { g.fillStyle = 'rgba(245,248,250,0.9)'; g.beginPath(); g.moveTo(x, y - r * 1.5); g.lineTo(x + r * 0.45, y - r * 0.6); g.lineTo(x - r * 0.45, y - r * 0.6); g.fill(); }
      return;
    }
    const sea = this.sea ?? 2;
    if (sea === 0) { // bare winter branches with snow
      g.strokeStyle = '#6b5544'; g.lineWidth = 1.4; g.beginPath();
      g.moveTo(x, y + r * 0.6); g.lineTo(x, y - r * 0.7); g.moveTo(x, y - r * 0.1); g.lineTo(x - r * 0.7, y - r * 0.7); g.moveTo(x, y); g.lineTo(x + r * 0.7, y - r * 0.6); g.stroke();
      g.fillStyle = 'rgba(245,248,250,0.85)'; g.beginPath(); g.arc(x, y - r * 0.2, r * 0.45, 0, 7); g.fill();
      return;
    }
    let col = [['#3f8f45', '#5aad55'], null, ['#5ea845', '#86c55e'], ['#d9822b', '#f0b04a']][type];
    if (sea === 3 && type !== 3) col = [['#c9682a', '#e8a03c'], null, ['#d9a13a', '#f0c75a'], ['#b8452e', '#e0703a']][type === 0 && x % 3 < 1 ? 3 : type];
    g.fillStyle = col[0]; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
    g.fillStyle = col[1]; g.beginPath(); g.arc(x - r * 0.3, y - r * 0.3, r * 0.55, 0, 7); g.fill();
    if (sea === 1 && type === 2) { g.fillStyle = '#f7c1d9'; g.beginPath(); g.arc(x + r * 0.3, y - r * 0.1, r * 0.35, 0, 7); g.fill(); }
  }
  drawTrees(g, i, px, py) {
    const n = 2 + ((hash(i, 7) * 3) | 0), dark = hash(i, 13) < 0.45;
    for (let q = 0; q < n; q++) {
      const hq = hash(i, q + 30), type = dark ? (hq < 0.7 ? 1 : 0) : hq < 0.15 ? 1 : hq < 0.3 ? 2 : hq < 0.36 ? 3 : 0;
      this.tree(g, px + 6 + hash(i, q * 3 + 1) * 20, py + 6 + hash(i, q * 3 + 2) * 20, 5 + hash(i, q) * 3, type);
    }
  }

  // ---------- frame ----------
  frame(dt, speed) {
    this.t += dt;
    const s = this.sim, ctx = this.ctx, c = this.cam, dpr = this.dpr;
    const want = c.z * dpr > 1.4 ? 2 : c.z * dpr > 0.7 ? 1 : 0.5;
    if (want !== this.bucket) { this.bucket = want; this.lastVersion = -1; }
    const ps = s.st.plots.join('');
    const sea = this.seasons === false ? 2 : s.seasonIdx; if (sea !== this.sea) this.lastVersion = -1;
    if ((s.version !== this.lastVersion && (this.t - (this._lastRef || 0) > 0.12 || this.forceRefresh || this.lastVersion < 0)) || this._plotsSig !== ps) {
      this.refreshSigs(); this.lastVersion = s.version; this._plotsSig = ps; this._lastRef = this.t; this.forceRefresh = false;
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = OFFMAP_S[this.sea ?? 2]; ctx.fillRect(0, 0, this.cv.width, this.cv.height);
    ctx.setTransform(c.z * dpr, 0, 0, c.z * dpr, (this.w / 2 - c.x * c.z) * dpr, (this.h / 2 - c.y * c.z) * dpr);
    ctx.imageSmoothingEnabled = true;
    const v0 = this.toWorld(0, 0), v1 = this.toWorld(this.w, this.h);
    const cx0 = Math.max(0, Math.floor(v0.x / (CH * TILE))), cx1 = Math.min(NCX - 1, Math.floor(v1.x / (CH * TILE)));
    const cy0 = Math.max(0, Math.floor(v0.y / (CH * TILE))), cy1 = Math.min(NCY - 1, Math.floor((v1.y + PAD * TILE) / (CH * TILE)));
    let drawn = 0; const bleed = 1 / (c.z * dpr); // a screen pixel of overlap hides seams between chunks
    for (let cy = cy0; cy <= cy1; cy++) for (let cx = cx0; cx <= cx1; cx++) {
      const n = cy * NCX + cx;
      if (!this.chunks[n] && drawn < 6) { this.drawChunk(n); drawn++; }
      const ch = this.chunks[n]; if (!ch) continue;
      ctx.drawImage(ch, cx * CH * TILE, cy * CH * TILE - PAD * TILE, CH * TILE + bleed, (CH + PAD) * TILE + bleed);
    }
    if (this.bucket >= 2) { // keep memory low when zoomed in: drop far chunks
      for (let n = 0; n < this.chunks.length; n++) { const cx = n % NCX, cy = Math.floor(n / NCX); if (this.chunks[n] && (cx < cx0 - 1 || cx > cx1 + 1 || cy < cy0 - 1 || cy > cy1 + 1)) { this.chunks[n] = null; this.pool[n] = null; } }
    }
    const tx0 = Math.max(0, Math.floor(v0.x / TILE) - 1), tx1 = Math.min(MAP_W - 1, Math.ceil(v1.x / TILE));
    const ty0 = Math.max(0, Math.floor(v0.y / TILE) - 1), ty1 = Math.min(MAP_H - 1, Math.ceil(v1.y / TILE) + 1);
    this.view = { tx0, tx1, ty0, ty1 };
    this.drawNight(ctx);
    this.drawPlotBorders(ctx);
    this.drawNeighbours(ctx);
    if (this.overlay) this.drawOverlay(ctx);
    this.drawDisasters(ctx, dt, speed);
    this.drawLife(ctx, dt, speed);
    this.drawStatus(ctx);
    this.drawPreview(ctx);
    this.drawWeather(ctx, dt, speed);
  }
  // ---------- day and night ----------
  // One cycle per game month. dark: 0 at noon, 1 at midnight.
  nightLevel() {
    if (this.dayNight === false) return 0;
    const p = ((this.sim.st.day + (this.dayFrac || 0)) % 30) / 30; // 0 = midnight
    return Math.max(0, Math.min(1, (Math.cos(p * Math.PI * 2) - 0.3) / 0.55));
  }
  makeGlow() {
    const c = document.createElement('canvas'); c.width = c.height = 32;
    const g = c.getContext('2d'), gr = g.createRadialGradient(16, 16, 0, 16, 16, 16);
    gr.addColorStop(0, 'rgba(255,220,150,0.95)'); gr.addColorStop(0.35, 'rgba(255,190,110,0.45)'); gr.addColorStop(1, 'rgba(255,170,80,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 32, 32); return c;
  }
  drawNight(ctx) {
    const dark = this.nightLevel(); this.dark = dark;
    if (!this.glow) this.glow = this.makeGlow();
    if (dark <= 0.02) return;
    const s = this.sim, { tx0, tx1, ty0, ty1 } = this.view;
    // sky tint over the world: warm at dusk, deep blue at night
    // in winter the snow takes a cool moonlit blue and stays brighter than the roads
    const wint = this.sea === 0;
    ctx.fillStyle = wint
      ? `rgba(${Math.round(20 + 60 * (1 - dark))},${Math.round(38 + 12 * (1 - dark))},${Math.round(110 - 20 * (1 - dark))},${(dark * 0.5).toFixed(3)})`
      : `rgba(${Math.round(40 + 60 * (1 - dark))},${Math.round(40 + 10 * (1 - dark))},${Math.round(90 - 10 * (1 - dark))},${(dark * 0.55).toFixed(3)})`;
    const v0 = this.toWorld(0, 0), v1 = this.toWorld(this.w, this.h); // the whole screen, off-map edges too
    ctx.fillRect(v0.x - TILE, v0.y - TILE, v1.x - v0.x + TILE * 2, v1.y - v0.y + TILE * 2);
    if (dark < 0.3) return;
    const a = Math.min(1, (dark - 0.3) * 2.2);
    this.lights = this.lights || new Array(NCX * NCY).fill(null);
    ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = a;
    const cx0 = Math.max(0, Math.floor(tx0 / CH)), cx1 = Math.min(NCX - 1, Math.floor(tx1 / CH));
    const cy0 = Math.max(0, Math.floor(ty0 / CH)), cy1 = Math.min(NCY - 1, Math.floor(ty1 / CH));
    let made = 0;
    for (let cy = cy0; cy <= cy1; cy++) for (let cx = cx0; cx <= cx1; cx++) {
      const n = cy * NCX + cx;
      if (!this.lights[n] && made < 4) { this.lights[n] = this.drawLightChunk(n); made++; }
      if (this.lights[n]) ctx.drawImage(this.lights[n], cx * CH * TILE, cy * CH * TILE - PAD * TILE, CH * TILE, (CH + PAD) * TILE);
    }
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  }
  // lit windows, shop glow and streetlights for one chunk, drawn once and reused every night
  drawLightChunk(n) {
    const cx = n % NCX, cy = Math.floor(n / NCX), sc = Math.min(1, this.bucket), S = TILE * sc;
    const c = document.createElement('canvas'); c.width = Math.ceil(CH * S); c.height = Math.ceil((CH + PAD) * S);
    const g = c.getContext('2d'); g.setTransform(sc, 0, 0, sc, -cx * CH * TILE * sc, (PAD - cy * CH) * TILE * sc);
    g.globalCompositeOperation = 'lighter';
    const s = this.sim;
    for (let y = cy * CH; y < cy * CH + CH; y++) for (let x = cx * CH; x < cx * CH + CH; x++) {
      const i = y * MAP_W + x, k = s.kind[i];
      if (k === K.ROAD) {
        if ((x + y) % 2) continue; // streetlights on every other tile, alternating sides
        g.globalAlpha = 0.55; g.drawImage(this.glow, x * TILE + ((x + y) % 4 ? 2 : 18), y * TILE + ((x + y) % 4 ? 2 : 18), 14, 14);
      } else if (k === K.ZONE && s.lvl[i] > 0 && s.pow[i] && !s.burn[i]) {
        // replay the building's drawing with a no-op canvas to collect exactly where its windows are
        const z = s.zone[i], v = s.vari[i];
        this.sink = []; this.drawZoneBuilding(NOOP, i, x * TILE, y * TILE); const w = this.sink; this.sink = null;
        g.globalAlpha = 0.95; g.fillStyle = z === 2 ? '#bfe4ff' : z === 3 ? '#ffd27a' : '#ffd98a';
        for (let q = 0; q < w.length; q += 4) if (hash(i, q + 40) > 0.32) { g.globalAlpha = w[q + 2] > 4 ? 0.6 : 0.95; g.fillRect(w[q], w[q + 1], w[q + 2], w[q + 3]); } // wide panes (shop fronts, ribbons) glow softer
        if (v % 3 === 0 || z === 2) { g.globalAlpha = z === 2 ? 0.45 : 0.25; g.drawImage(this.glow, x * TILE + 4, y * TILE + 6, 24, 24); }
      } else if (k === K.BLD && s.pow[i]) {
        const b = s.st.blds[s.bidx[i]]; const sz = b ? BUILDINGS[b.t].size : 1;
        g.globalAlpha = 0.6; g.drawImage(this.glow, x * TILE, y * TILE, sz * TILE, sz * TILE);
      }
    }
    return c;
  }
  drawPlotBorders(ctx) {
    const s = this.sim;
    ctx.lineWidth = 2 / this.cam.z;
    for (let p = 0; p < PLOTS_X * PLOTS_Y; p++) {
      const px = (p % PLOTS_X) * PLOT * TILE, py = Math.floor(p / PLOTS_X) * PLOT * TILE;
      if (s.st.plots[p]) continue;
      const showBuy = this.landMode;
      const c = showBuy ? s.plotBuyable(p) : null;
      ctx.strokeStyle = showBuy && c.ok ? 'rgba(255,200,87,0.95)' : 'rgba(255,255,255,0.18)';
      ctx.setLineDash(showBuy && c.ok ? [] : [10, 8]);
      ctx.strokeRect(px + 2, py + 2, PLOT * TILE - 4, PLOT * TILE - 4);
      ctx.setLineDash([]);
      if (showBuy) {
        const adj = c.msg !== 'Buy land next to your town.';
        if (!adj) continue;
        const price = plotPrice(s.st.plots.reduce((a, b) => a + b, 0));
        const label = c.ok ? `Buy $${price.toLocaleString()}` : s.st.plotAllow <= 0 ? '🔒 Next milestone' : `$${price.toLocaleString()}`;
        const fs = 18 / Math.max(0.6, this.cam.z);
        ctx.font = `700 ${fs}px system-ui, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        const w = ctx.measureText(label).width + fs;
        ctx.fillStyle = c.ok ? 'rgba(255,107,87,0.95)' : 'rgba(20,26,36,0.85)';
        const mx = px + PLOT * TILE / 2, my = py + PLOT * TILE / 2;
        ctx.beginPath(); ctx.roundRect(mx - w / 2, my - fs * 0.9, w, fs * 1.8, fs * 0.5); ctx.fill();
        ctx.fillStyle = '#fff'; ctx.fillText(label, mx, my + 1);
      }
    }
  }
  // Neighbour towns: a sign where a road links one, a faint name at the edge middle until then.
  drawNeighbours(ctx) {
    const s = this.sim, tr = s.trade; if (!tr) return;
    const fs = 13 / Math.max(0.55, this.cam.z);
    ctx.font = `700 ${fs}px system-ui, sans-serif`; ctx.textBaseline = 'middle';
    const arrows = ['↑', '→', '↓', '←'];
    for (const n of s.neighbours) {
      const e = n.edge, at = tr.linkAt[e], on = tr.links[e] >= 0;
      let tx, ty;
      if (on) { tx = at % MAP_W; ty = (at / MAP_W) | 0; } else { tx = e === 1 ? MAP_W - 1 : e === 3 ? 0 : MAP_W / 2; ty = e === 2 ? MAP_H - 1 : e === 0 ? 0 : MAP_H / 2; }
      const label = `${n.icon} ${n.name} ${arrows[e]}`;
      const w = ctx.measureText(label).width + fs, h = fs * 1.7;
      let x = tx * TILE + TILE / 2, y = ty * TILE + TILE / 2;
      // keep the sign inside the map, just off the road end
      x = Math.max(w / 2 + 4, Math.min(MAP_W * TILE - w / 2 - 4, x + (e === 1 ? -w / 2 - TILE * 0.7 : e === 3 ? w / 2 + TILE * 0.7 : 0)));
      y = Math.max(h / 2 + 4, Math.min(MAP_H * TILE - h / 2 - 4, y + (e === 0 ? h / 2 + TILE * 0.7 : e === 2 ? -h / 2 - TILE * 0.7 : 0)));
      ctx.globalAlpha = on ? 1 : 0.55;
      ctx.fillStyle = on ? 'rgba(30,110,70,0.92)' : 'rgba(20,26,36,0.7)';
      ctx.beginPath(); ctx.roundRect(x - w / 2, y - h / 2, w, h, fs * 0.45); ctx.fill();
      if (on) { ctx.strokeStyle = 'rgba(160,240,190,0.9)'; ctx.lineWidth = Math.max(1, 1.5 / this.cam.z); ctx.stroke(); }
      ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.fillText(label, x, y + 1);
      ctx.globalAlpha = 1;
    }
  }
  drawOverlay(ctx) {
    const s = this.sim, o = this.overlay, { tx0, tx1, ty0, ty1 } = this.view;
    for (let y = ty0; y <= ty1; y++) for (let x = tx0; x <= tx1; x++) {
      const i = y * MAP_W + x; let col = null;
      if (o === 'power' || o === 'water') {
        const arr = o === 'power' ? s.pow : s.wat;
        if ((s.kind[i] === K.ZONE && s.lvl[i] > 0) || s.kind[i] === K.BLD || s.kind[i] === K.PART) col = arr[i] ? (o === 'power' ? 'rgba(255,214,70,0.55)' : 'rgba(70,170,255,0.55)') : 'rgba(255,60,60,0.6)';
        else if (s.kind[i] === K.ROAD && s.comp[i] >= 0) col = 'rgba(255,255,255,0.12)';
      } else if (o === 'lv') { if (s.terrain[i] !== T.WATER) { const v = s.lv[i] / 100; col = `hsla(${v * 130},80%,50%,0.5)`; } }
      else if (o === 'traffic') { if (s.kind[i] === K.ROAD) { const c = s.cong[i]; col = c > 1.5 ? 'rgba(200,20,20,0.85)' : c > 1 ? 'rgba(255,90,40,0.8)' : c > 0.6 ? 'rgba(255,200,40,0.7)' : 'rgba(60,200,90,0.6)'; } }
      else if (o === 'pol') { const p = s.pol[i]; if (p > 1) col = `rgba(120,70,20,${Math.min(0.75, p / 50)})`; }
      else if (s.cov[o]) { if (s.cov[o][i]) col = 'rgba(80,220,140,0.38)'; else if (s.kind[i] === K.ZONE && s.zone[i] === Z.R) col = 'rgba(255,80,80,0.35)'; }
      if (col) { ctx.fillStyle = col; ctx.fillRect(x * TILE, y * TILE, TILE, TILE); }
    }
  }
  drawStatus(ctx) {
    const s = this.sim, { tx0, tx1, ty0, ty1 } = this.view;
    if (this.cam.z < 0.55) return;
    const blink = (this.t % 1.4) < 0.9;
    if (!blink) return;
    ctx.font = '13px "Segoe UI Emoji","Apple Color Emoji","Noto Color Emoji",sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (let y = ty0; y <= ty1; y++) for (let x = tx0; x <= tx1; x++) {
      const i = y * MAP_W + x;
      const k = s.kind[i];
      if (!((k === K.ZONE && s.lvl[i] > 0) || k === K.BLD)) continue;
      const small = k === K.ZONE && s.lvl[i] === 1;
      if (small && !(this.overlay === 'power' || this.overlay === 'water') && s.acc[i] >= 0) continue; // level 1 grows without utilities: stay quiet
      let ic = null;
      if (s.acc[i] < 0) ic = '🚧'; else if (!s.pow[i]) ic = '⚡'; else if (!s.wat[i]) ic = '💧';
      if (!ic) continue;
      const bx = x * TILE + TILE - 7, by = y * TILE + 4;
      ctx.fillStyle = 'rgba(200,40,40,0.9)'; ctx.beginPath(); ctx.arc(bx, by, 7, 0, 7); ctx.fill();
      ctx.fillText(ic, bx, by + 1);
    }
  }
  // live fires, flood water, damaged facilities: few tiles, drawn each frame
  drawDisasters(ctx, dt, speed) {
    const s = this.sim, st = s.st, { tx0, tx1, ty0, ty1 } = this.view;
    const inView = i => { const x = i % MAP_W, y = (i / MAP_W) | 0; return x >= tx0 - 1 && x <= tx1 + 1 && y >= ty0 - 1 && y <= ty1 + 1; };
    if (st.flood) {
      ctx.fillStyle = `rgba(80,155,235,${0.58 + Math.sin(this.t * 2) * 0.06})`;
      for (const i of st.flood.t) if (inView(i)) ctx.fillRect((i % MAP_W) * TILE, ((i / MAP_W) | 0) * TILE, TILE, TILE);
    }
    for (const b of st.blds) {
      if (!b.broken) continue;
      const sz = BUILDINGS[b.t].size * TILE, x = b.x * TILE, y = b.y * TILE;
      ctx.fillStyle = 'rgba(30,25,20,0.45)'; ctx.fillRect(x, y, sz, sz);
      ctx.strokeStyle = 'rgba(255,190,60,0.9)'; ctx.lineWidth = 2; ctx.setLineDash([5, 4]); ctx.strokeRect(x + 1, y + 1, sz - 2, sz - 2); ctx.setLineDash([]);
      ctx.font = '16px "Segoe UI Emoji","Apple Color Emoji","Noto Color Emoji",sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('🔧', x + sz / 2, y + sz / 2 + Math.sin(this.t * 3) * 2);
    }
    if (!st.fires.length) return;
    const run = speed > 0 ? dt : dt * 0.3;
    for (const f of st.fires) {
      if (!inView(f.i)) continue;
      const x = (f.i % MAP_W) * TILE, y = ((f.i / MAP_W) | 0) * TILE, L = s.lvl[f.i], h = 8 + L * 3;
      ctx.fillStyle = 'rgba(40,20,10,0.35)'; ctx.fillRect(x + 3, y + 3, TILE - 6, TILE - 6);
      for (let k = 0; k < 4; k++) { // flickering tongues of flame
        const fx = x + 7 + k * 6, ph = this.t * 9 + k * 1.7 + f.i, fh = h * (0.7 + 0.3 * Math.sin(ph)) * (k === 1 || k === 2 ? 1.2 : 0.85);
        ctx.fillStyle = '#ff6a1f'; ctx.beginPath(); ctx.moveTo(fx - 4, y + 22); ctx.quadraticCurveTo(fx - 3, y + 22 - fh * 0.6, fx + Math.sin(ph) * 2, y + 22 - fh); ctx.quadraticCurveTo(fx + 3, y + 22 - fh * 0.6, fx + 4, y + 22); ctx.fill();
        ctx.fillStyle = '#ffd34a'; ctx.beginPath(); ctx.moveTo(fx - 2, y + 22); ctx.quadraticCurveTo(fx, y + 22 - fh * 0.55, fx + 2, y + 22); ctx.fill();
      }
      if (Math.random() < run * 8) this.smoke.push({ x: x + 8 + Math.random() * 16, y: y + 22 - h, a: 0.9, r: 3, dark: 1 });
      ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.35 + this.dark * 0.5;
      ctx.drawImage(this.glow, x - 16, y - 18, TILE + 32, TILE + 32);
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    }
  }
  // cars, smoke, turbines
  drawLife(ctx, dt, speed) {
    const s = this.sim, { tx0, tx1, ty0, ty1 } = this.view;
    const run = speed > 0 ? dt * (0.6 + speed * 0.4) : 0;
    // turbines
    for (const b of s.st.blds) {
      if (b.t !== 'wind' || b.x < tx0 - 1 || b.x > tx1 + 1 || b.y < ty0 - 1 || b.y > ty1 + 1) continue;
      const cx = b.x * TILE + 16.5, cy = b.y * TILE + 4;
      b._a = (b._a || hash(b.x * 99 + b.y) * 6) + run * 3;
      ctx.strokeStyle = '#f4f7fa'; ctx.lineWidth = 2.5; ctx.lineCap = 'round';
      for (let k = 0; k < 3; k++) { const a = b._a + k * 2.094; ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(a) * 12, cy + Math.sin(a) * 12); ctx.stroke(); }
      ctx.fillStyle = '#cfd6dc'; ctx.beginPath(); ctx.arc(cx, cy, 2.5, 0, 7); ctx.fill();
    }
    // cars on roads
    const want = Math.min(180, Math.floor(s.tot.pop / 12) + Math.floor((s.jams || 0) * 0.5) + (s.st.blds.length ? 2 : 0));
    for (let k = 0; k < 3 && this.cars.length < want && speed > 0; k++) {
      const i = this.randomRoad(); if (i >= 0 && Math.random() < 0.25 + s.cong[i]) this.cars.push({ a: i, b: i, t: 1, col: ['#e94f4f', '#f6f6f6', '#4f8de9', '#f2c14e', '#4fd18b', '#333a44'][(Math.random() * 6) | 0], life: 40 + Math.random() * 60 });
    }
    if (this.cars.length > want + 5) this.cars.length = want;
    const heads = [];
    for (let k = this.cars.length - 1; k >= 0; k--) {
      const car = this.cars[k];
      car.t += run * 2.2 / (1 + Math.max(0, s.cong[car.b] - 0.5) * 2); car.life -= run;
      if (s.kind[car.b] !== K.ROAD || s.kind[car.a] !== K.ROAD || car.life < 0) { this.cars.splice(k, 1); continue; }
      if (car.t >= 1) {
        car.t = 0; const prev = car.a; car.a = car.b;
        const opts = this.roadNbrs(car.a).filter(j => j !== prev);
        car.b = opts.length ? opts[(Math.random() * opts.length) | 0] : prev;
      }
      const ax = car.a % MAP_W, ay = (car.a / MAP_W) | 0, bx = car.b % MAP_W, by = (car.b / MAP_W) | 0;
      if (ax < tx0 - 1 || ax > tx1 + 1 || ay < ty0 - 1 || ay > ty1 + 1) continue;
      const dx = bx - ax, dy = by - ay;
      const x = (ax + dx * car.t) * TILE + TILE / 2 - dy * 4, y = (ay + dy * car.t) * TILE + TILE / 2 + dx * 4;
      ctx.fillStyle = car.col;
      if (dx) ctx.fillRect(x - 4, y - 2, 8, 4.5); else ctx.fillRect(x - 2.2, y - 4, 4.5, 8);
      if (this.dark > 0.35) heads.push(x + dx * 7 - 6, y + dy * 7 - 6);
    }
    if (heads.length) { // headlights, one blend pass
      ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = Math.min(1, (this.dark - 0.35) * 2.5) * 0.8;
      for (let k = 0; k < heads.length; k += 2) ctx.drawImage(this.glow, heads[k], heads[k + 1], 12, 12);
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    }
    // smoke
    if (speed > 0 && Math.random() < 0.5) {
      for (let q = 0; q < 3; q++) {
        const x = tx0 + ((Math.random() * (tx1 - tx0 + 1)) | 0), y = ty0 + ((Math.random() * (ty1 - ty0 + 1)) | 0);
        if (!s.inb(x, y)) continue;
        const i = y * MAP_W + x;
        if (s.kind[i] === K.ZONE && s.zone[i] === Z.I && s.lvl[i] > 0 && s.lvl[i] < 4 && s.pow[i]) {
          const L = s.lvl[i], hh = [0, 7, 10, 13, 16, 20][L], w = L <= 2 ? 22 : 26, d = L <= 2 ? 18 : 22;
          this.smoke.push({ x: x * TILE + (TILE - w) / 2 + w - 4, y: y * TILE + (TILE - d) / 2 + 1 - hh - 6, a: 1, r: 2 });
        }
      }
      for (const b of s.st.blds) if (b.t === 'coal' && Math.random() < 0.3) this.smoke.push({ x: b.x * TILE + 64 - 14, y: b.y * TILE - 20, a: 1, r: 4 });
    }
    for (let k = this.smoke.length - 1; k >= 0; k--) {
      const p = this.smoke[k]; p.y -= run * 9; p.x += run * 4; p.r += run * 3; p.a -= run * 0.45;
      if (p.a <= 0) { this.smoke.splice(k, 1); continue; }
      ctx.fillStyle = p.dark ? `rgba(70,64,60,${p.a * 0.6})` : `rgba(200,200,205,${p.a * 0.5})`; ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 7); ctx.fill();
    }
    if (this.smoke.length > 200) this.smoke.splice(0, this.smoke.length - 200);
  }
  randomRoad() { const s = this.sim; for (let t = 0; t < 40; t++) { const i = (Math.random() * MAP_W * MAP_H) | 0; if (s.kind[i] === K.ROAD) return i; } return -1; }
  roadNbrs(i) {
    const s = this.sim, x = i % MAP_W, y = (i / MAP_W) | 0, out = [];
    if (x > 0 && s.kind[i - 1] === K.ROAD) out.push(i - 1); if (x < MAP_W - 1 && s.kind[i + 1] === K.ROAD) out.push(i + 1);
    if (y > 0 && s.kind[i - MAP_W] === K.ROAD) out.push(i - MAP_W); if (y < MAP_H - 1 && s.kind[i + MAP_W] === K.ROAD) out.push(i + MAP_W);
    return out;
  }
  drawPreview(ctx) {
    const p = this.preview;
    if (this.hover && (!p || !p.tiles)) {
      ctx.strokeStyle = 'rgba(255,255,255,0.8)'; ctx.lineWidth = 2 / this.cam.z;
      const sz = this.hover.size || 1;
      ctx.strokeRect(this.hover.x * TILE, this.hover.y * TILE, TILE * sz, TILE * sz);
    }
    if (!p) return;
    if (p.radius) {
      ctx.fillStyle = 'rgba(120,220,160,0.12)'; ctx.strokeStyle = 'rgba(120,220,160,0.8)'; ctx.lineWidth = 2 / this.cam.z;
      ctx.beginPath(); ctx.arc(p.cx * TILE, p.cy * TILE, p.radius * TILE, 0, 7); ctx.fill(); ctx.stroke();
    }
    if (p.tiles) {
      ctx.fillStyle = !p.ok ? 'rgba(255,70,70,0.4)' : p.warn ? 'rgba(245,170,50,0.55)' : (p.color || 'rgba(255,255,255,0.35)');
      for (const [x, y] of p.tiles) ctx.fillRect(x * TILE + 1, y * TILE + 1, TILE - 2, TILE - 2);
      if (p.bad) { ctx.fillStyle = 'rgba(255,60,60,0.55)'; for (const [x, y] of p.bad) ctx.fillRect(x * TILE + 1, y * TILE + 1, TILE - 2, TILE - 2); }
    }
    if (p.label) {
      const [lx, ly] = p.labelAt;
      const fs = 14 / Math.max(0.6, this.cam.z);
      ctx.font = `700 ${fs}px system-ui, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      const w = ctx.measureText(p.label).width + fs;
      ctx.fillStyle = !p.ok ? 'rgba(150,30,30,0.92)' : p.warn ? 'rgba(170,110,20,0.95)' : 'rgba(20,26,36,0.9)';
      ctx.beginPath(); ctx.roundRect(lx * TILE + TILE / 2 - w / 2, ly * TILE - fs * 1.6, w, fs * 1.5, fs * 0.4); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.fillText(p.label, lx * TILE + TILE / 2, ly * TILE - fs * 0.85);
    }
  }
  drawWeather(ctx, dt, speed) {
    const s = this.sim;
    const storm = s.effect('storm'), fest = s.effect('festival') || s.effect('fireworks');
    if (!storm && !fest && !this.rain.length && !this.confetti.length) return;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    const run = speed > 0 ? dt : dt * 0.15;
    if (storm) {
      ctx.fillStyle = 'rgba(20,30,50,0.25)'; ctx.fillRect(0, 0, this.w, this.h);
      while (this.rain.length < 160) this.rain.push({ x: Math.random() * this.w, y: Math.random() * this.h, v: 500 + Math.random() * 300 });
    }
    ctx.strokeStyle = 'rgba(190,210,240,0.5)'; ctx.lineWidth = 1;
    ctx.beginPath();
    for (let k = this.rain.length - 1; k >= 0; k--) {
      const r = this.rain[k]; r.y += r.v * run; r.x -= r.v * run * 0.25;
      if (r.y > this.h || r.x < 0) { if (storm) { r.y = -10; r.x = Math.random() * this.w * 1.2; } else { this.rain.splice(k, 1); continue; } }
      ctx.moveTo(r.x, r.y); ctx.lineTo(r.x - 3, r.y + 11);
    }
    ctx.stroke();
    if (fest && this.confetti.length < 60 && Math.random() < 0.5) this.confetti.push({ x: Math.random() * this.w, y: -10, v: 40 + Math.random() * 60, c: AWN[(Math.random() * 5) | 0], a: Math.random() * 6 });
    for (let k = this.confetti.length - 1; k >= 0; k--) {
      const p = this.confetti[k]; p.y += p.v * run; p.a += run * 4; p.x += Math.sin(p.a) * 20 * run;
      if (p.y > this.h) { this.confetti.splice(k, 1); continue; }
      ctx.fillStyle = p.c; ctx.fillRect(p.x, p.y, 5, 3 + Math.sin(p.a) * 2);
    }
  }
}
