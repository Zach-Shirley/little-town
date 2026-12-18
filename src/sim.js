// Little Town simulation. Pure logic, no DOM: the game and the headless mayor both use it.
import {
  MAP_W, MAP_H, PLOT, PLOTS_X, PLOTS_Y, DAYS_PER_MONTH, T, K, Z, ZCAP, LEVEL_REQ, IND_REQ,
  COST, ROAD_UPKEEP, INC, GROW, TRAFFIC, AVENUE_M, COV, BUILDINGS, MILESTONES, DISASTER, SCENARIOS, ACHIEVEMENTS, TRANSIT, TRADE, NEIGHBOUR_ROLES, NEIGHBOUR_NAMES, EDGE_NAMES, plotPrice, SEASONS, seasonOf, FROST_WINTER, frostSeasonOf, SAVE_VERSION, GAME_ID,
} from './data.js';

const N = MAP_W * MAP_H;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

function rngStep(s) { // mulberry32 step: returns [value, newState]
  s = (s + 0x6D2B79F5) | 0;
  let t = s;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return [((t ^ (t >>> 14)) >>> 0) / 4294967296, s];
}

function b64enc(u8) { let s = ''; for (let i = 0; i < u8.length; i += 4096) s += String.fromCharCode.apply(null, u8.subarray(i, i + 4096)); return btoa(s); }
function b64dec(str, len) { const s = atob(str); const u = new Uint8Array(len); for (let i = 0; i < len && i < s.length; i++) u[i] = s.charCodeAt(i); return u; }

// ---------- map generation ----------
function genMap(seed) {
  let st = seed | 0;
  const r = () => { const o = rngStep(st); st = o[1]; return o[0]; };
  const terrain = new Uint8Array(N);
  const g = 9, grid = [], grid2 = [];
  for (let i = 0; i < g * g; i++) { grid.push(r()); grid2.push(r()); }
  const vn = (gr, x, y) => {
    const fx = x / MAP_W * (g - 1), fy = y / MAP_H * (g - 1);
    const x0 = Math.floor(fx), y0 = Math.floor(fy), x1 = Math.min(g - 1, x0 + 1), y1 = Math.min(g - 1, y0 + 1);
    const tx = fx - x0, ty = fy - y0, sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
    const a = gr[y0 * g + x0], b = gr[y0 * g + x1], c = gr[y1 * g + x0], d = gr[y1 * g + x1];
    return (a + (b - a) * sx) * (1 - sy) + (c + (d - c) * sx) * sy;
  };
  // forest
  for (let y = 0; y < MAP_H; y++) for (let x = 0; x < MAP_W; x++) {
    const n = vn(grid, x, y) * 0.75 + r() * 0.25;
    const start = x >= 16 && x < 48 && y >= 16 && y < 32;
    if (n > (start ? 0.74 : 0.6)) terrain[y * MAP_W + x] = T.FOREST;
  }
  // river across the lower middle, west to east
  let ry = 37 + r() * 5, w = 2;
  for (let x = 0; x < MAP_W; x++) {
    ry += (r() - 0.5) * 1.3 + (40 - ry) * 0.05;
    w = clamp(w + (r() < 0.2 ? (r() < 0.5 ? -1 : 1) : 0), 2, 3);
    for (let k = 0; k < w; k++) { const y = Math.round(ry) + k; if (y >= 0 && y < MAP_H) terrain[y * MAP_W + x] = T.WATER; }
  }
  // a lake in a far corner and a pond in the starting land
  const ellipse = (cx, cy, rx, ry2) => {
    for (let y = Math.floor(cy - ry2 - 1); y <= cy + ry2 + 1; y++) for (let x = Math.floor(cx - rx - 1); x <= cx + rx + 1; x++) {
      if (x < 0 || y < 0 || x >= MAP_W || y >= MAP_H) continue;
      const d = ((x - cx) / rx) ** 2 + ((y - cy) / ry2) ** 2 + (vn(grid2, x, y) - 0.5) * 0.5;
      if (d < 1) terrain[y * MAP_W + x] = T.WATER;
    }
  };
  const corner = r() < 0.5;
  ellipse(corner ? 8 + r() * 4 : 54 - r() * 4, 6 + r() * 4, 4 + r() * 2, 3 + r() * 2);
  ellipse(20 + r() * 24, 19 + r() * 9, 1.6 + r(), 1.3 + r() * 0.8);
  // sand beside water
  for (let y = 0; y < MAP_H; y++) for (let x = 0; x < MAP_W; x++) {
    const i = y * MAP_W + x;
    if (terrain[i] === T.WATER) continue;
    let nearW = false;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const xx = x + dx, yy = y + dy;
      if (xx >= 0 && yy >= 0 && xx < MAP_W && yy < MAP_H && terrain[yy * MAP_W + xx] === T.WATER) nearW = true;
    }
    if (nearW && r() < 0.7) terrain[i] = T.SAND;
  }
  return { terrain, rng: st };
}

export function newState(seed, name, scenId) {
  const sc = SCENARIOS.find(x => x.id === scenId);
  seed = (seed >>> 0) || 1;
  const m = genMap(seed);
  const plots = new Array(PLOTS_X * PLOTS_Y).fill(0);
  plots[1 * PLOTS_X + 1] = 1; plots[1 * PLOTS_X + 2] = 1;
  return {
    v: SAVE_VERSION, id: GAME_ID, seed, rng: m.rng ^ 0x5bd1e995, name: name || 'Little Town',
    day: 0, m0: sc && sc.m0 != null ? sc.m0 : 2, money: sc && sc.money ? sc.money : 15000, scen: sc ? { id: sc.id, done: null, at: 0 } : null, tax: { r: 9, c: 9, i: 9 }, loan: 0,
    milestone: 0, plotAllow: sc && sc.plots ? sc.plots : 0, plots, hap: 60, imm: 150,
    blds: [], ach: {}, effects: [], pending: null, news: [], hist: [],
    stats: { firesOut: 0, roadsBuilt: 0, festivals: 0, storms: 0, peakPop: 0, crews: 0, repairs: 0, sandbags: 0, lost: 0 },
    last: null, tutorial: 0, fires: [], flood: null, disasters: true, trade: { p: true, w: true }, linked: [0, 0, 0, 0],
    tiles: { terrain: b64enc(m.terrain), kind: '', zone: '', lvl: '', burn: '', vari: '' },
  };
}

export class Sim {
  constructor(st) {
    this.st = st;
    this.msgs = []; // runtime UI messages
    this.offline = false;
    this.terrain = b64dec(st.tiles.terrain, N);
    this.kind = st.tiles.kind ? b64dec(st.tiles.kind, N) : new Uint8Array(N);
    this.zone = st.tiles.zone ? b64dec(st.tiles.zone, N) : new Uint8Array(N);
    this.lvl = st.tiles.lvl ? b64dec(st.tiles.lvl, N) : new Uint8Array(N);
    this.burn = st.tiles.burn ? b64dec(st.tiles.burn, N) : new Uint8Array(N);
    this.vari = st.tiles.vari ? b64dec(st.tiles.vari, N) : new Uint8Array(N);
    this.rlv = st.tiles.rlv ? b64dec(st.tiles.rlv, N) : new Uint8Array(N); // road level: 0 street, 1 avenue
    this.accRoad = new Int32Array(N); this.traffic = new Float32Array(N); this.cong = new Float32Array(N);
    this.bidx = new Int16Array(N).fill(-1);
    this.comp = new Int32Array(N);
    this.acc = new Int32Array(N);
    this.pow = new Uint8Array(N);
    this.wat = new Uint8Array(N);
    this.pol = new Float32Array(N);
    this.lv = new Uint8Array(N);
    this.cov = {}; for (const c of COV) this.cov[c] = new Uint8Array(N);
    this.waterNear = new Uint8Array(N); this.forestNear = new Uint8Array(N); this.riverside = new Uint8Array(N);
    this.onFire = new Uint8Array(N); this.wet = new Uint8Array(N);
    this.version = 0; // bumps on any visual change
    this.dirty = true;
    this.rebuildBidx();
    this.computeNear();
    this.syncFires(); this.syncFlood();
    this.recalc();
    this.demand = { r: 0, c: 0, i: 0 };
    this.computeDemand();
  }

  static create(seed, name, scenId) { return new Sim(newState(seed, name, scenId)); }
  // Neighbour towns come from the seed alone, so old saves get the same ones and the game RNG is untouched.
  get neighbours() {
    if (this._nb) return this._nb;
    let r = (this.st.seed ^ 0x2c1b3c6d) | 0; const rnd = () => { const o = rngStep(r); r = o[1]; return o[0]; };
    const roles = ['power', 'water', 'market', 'industry'], names = NEIGHBOUR_NAMES.slice();
    for (let i = roles.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [roles[i], roles[j]] = [roles[j], roles[i]]; }
    this._nb = roles.map((role, e) => ({ edge: e, side: EDGE_NAMES[e], role, ...NEIGHBOUR_ROLES[role], name: names.splice(Math.floor(rnd() * names.length), 1)[0] }));
    return this._nb;
  }
  commuterCap() { const tr = this.trade; if (!tr || !tr.stations) return 0; const L = tr.links.filter(l => l >= 0).length; return Math.min(tr.stations, TRANSIT.maxStations) * (TRANSIT.commute0 + TRANSIT.commuteL * L); }
  linkCount() { return (this.st.linked || []).filter(Boolean).length; }
  tradeCap() { return TRADE.cap0 + TRADE.capM * this.st.milestone; }
  linked(role) { const n = this.neighbours.find(x => x.role === role); return this.trade && this.trade.links[n.edge] >= 0; }
  get scen() { return this.st.scen ? SCENARIOS.find(x => x.id === this.st.scen.id) : null; }
  static fromJSON(obj) { return new Sim(migrate(obj)); }
  toJSON() {
    const st = this.st;
    st.tiles = { terrain: b64enc(this.terrain), kind: b64enc(this.kind), zone: b64enc(this.zone), lvl: b64enc(this.lvl), burn: b64enc(this.burn), vari: b64enc(this.vari), rlv: b64enc(this.rlv) };
    return st;
  }

  rand() { const o = rngStep(this.st.rng); this.st.rng = o[1]; return o[0]; }
  log(text, kind = 'info', at = -1) {
    this.msgs.push({ text, kind, at });
    if (kind !== 'quiet') { this.st.news.unshift({ d: this.st.day, t: text }); if (this.st.news.length > 30) this.st.news.length = 30; }
  }

  // ---------- geometry helpers ----------
  idx(x, y) { return y * MAP_W + x; }
  inb(x, y) { return x >= 0 && y >= 0 && x < MAP_W && y < MAP_H; }
  plotOf(x, y) { return Math.floor(y / PLOT) * PLOTS_X + Math.floor(x / PLOT); }
  owned(x, y) { return this.inb(x, y) && this.st.plots[this.plotOf(x, y)] === 1; }
  // calendar day: new games start in March (m0 = 2); saves from before v1.13 start in January
  get cal() { return this.st.day + (this.st.m0 || 0) * 30; }
  get seasonIdx() { const m = Math.floor(this.cal / 30) % 12, sc = this.scen; return sc && sc.frost ? frostSeasonOf(m) : seasonOf(m); }
  get season() { const k = this.seasonIdx, sc = this.scen; return k === 0 && sc && sc.frost ? FROST_WINTER : SEASONS[k]; }
  get date() { const d = this.cal; return { y: Math.floor(d / 360) + 1, m: Math.floor(d / 30) % 12, d: d % 30 + 1 }; }
  unlocked(type) { if (type === 'coal' && this.scen && this.scen.noCoal) return false; return BUILDINGS[type].m <= this.st.milestone; }

  rebuildBidx() {
    this.bidx.fill(-1);
    this.st.blds.forEach((b, n) => {
      const s = BUILDINGS[b.t].size;
      for (let dy = 0; dy < s; dy++) for (let dx = 0; dx < s; dx++) this.bidx[this.idx(b.x + dx, b.y + dy)] = n;
    });
  }
  computeNear() {
    // big water: river and lake (connected water of 30+ tiles); the small pond does not flood
    const big = new Uint8Array(N), seen = new Uint8Array(N);
    for (let s0 = 0; s0 < N; s0++) {
      if (seen[s0] || this.terrain[s0] !== T.WATER) continue;
      const comp = [s0]; seen[s0] = 1;
      for (let h = 0; h < comp.length; h++) {
        const j = comp[h], x = j % MAP_W, y = (j / MAP_W) | 0;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const xx = x + dx, yy = y + dy; if (!this.inb(xx, yy)) continue;
          const k = yy * MAP_W + xx; if (!seen[k] && this.terrain[k] === T.WATER) { seen[k] = 1; comp.push(k); }
        }
      }
      if (comp.length >= 30) for (const j of comp) big[j] = 1;
    }
    for (let y = 0; y < MAP_H; y++) for (let x = 0; x < MAP_W; x++) {
      let w = 0, f = 0, rs = 0;
      for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
        const xx = x + dx, yy = y + dy; if (!this.inb(xx, yy)) continue;
        const t = this.terrain[this.idx(xx, yy)];
        if (t === T.WATER) { w = 1; if (Math.abs(dx) <= 2 && Math.abs(dy) <= 2 && big[this.idx(xx, yy)]) rs = 1; } else if (t === T.FOREST && Math.abs(dx) + Math.abs(dy) <= 2) f = 1;
      }
      this.waterNear[this.idx(x, y)] = w; this.forestNear[this.idx(x, y)] = f; this.riverside[this.idx(x, y)] = rs;
    }
  }

  // ---------- player actions (dry = cost preview only) ----------
  roadPath(x0, y0, x1, y1) {
    const out = [];
    const horizFirst = Math.abs(x1 - x0) >= Math.abs(y1 - y0);
    const sx = Math.sign(x1 - x0), sy = Math.sign(y1 - y0);
    let x = x0, y = y0; out.push([x, y]);
    if (horizFirst) { while (x !== x1) { x += sx; out.push([x, y]); } while (y !== y1) { y += sy; out.push([x, y]); } }
    else { while (y !== y1) { y += sy; out.push([x, y]); } while (x !== x1) { x += sx; out.push([x, y]); } }
    return out;
  }
  roadCost(x, y, level = 0) {
    if (!this.owned(x, y)) return -1;
    const i = this.idx(x, y), k = this.kind[i], t = this.terrain[i];
    const mult = level ? COST.avenue / COST.road : 1;
    if (k === K.ROAD) return this.rlv[i] >= level ? 0 : Math.round((t === T.WATER ? COST.bridge : COST.road) * (mult - 1));
    if (k === K.BLD || k === K.PART) return -1;
    if (k === K.ZONE && this.lvl[i] > 0) return -1; // won't bulldoze homes by accident
    return Math.round((t === T.WATER ? COST.bridge : COST.road) * mult) + (t === T.FOREST ? COST.clear : 0);
  }
  avenueUnlocked() { return this.st.milestone >= AVENUE_M; }
  buildRoads(path, dry = false, level = 0) {
    if (level && !this.avenueUnlocked()) return { ok: false, cost: 0, n: 0, msg: `Avenues unlock at ${MILESTONES[AVENUE_M].name}.` };
    let cost = 0, n = 0, bridge = false;
    for (const [x, y] of path) { const c = this.roadCost(x, y, level); if (c > 0) { cost += c; n++; if (this.terrain[this.idx(x, y)] === T.WATER) bridge = true; } }
    if (dry) return { ok: n > 0 && cost <= this.st.money, cost, n };
    if (n === 0) return { ok: false, cost: 0, msg: 'Nothing to build there.' };
    if (cost > this.st.money) return { ok: false, cost, msg: 'Not enough money.' };
    for (const [x, y] of path) {
      const c = this.roadCost(x, y, level); if (c <= 0) continue;
      const i = this.idx(x, y);
      if (this.terrain[i] === T.FOREST) this.terrain[i] = T.GRASS;
      this.kind[i] = K.ROAD; this.zone[i] = 0; this.lvl[i] = 0; this.rlv[i] = level;
    }
    if (level) this.unlockAch('avenue');
    this.st.money -= cost; this.st.stats.roadsBuilt += n;
    if (bridge) this.unlockAch('bridge');
    this.unlockAch('road');
    this.changed();
    return { ok: true, cost, n };
  }
  rectTiles(x0, y0, x1, y1) {
    const out = [];
    for (let y = Math.min(y0, y1); y <= Math.max(y0, y1); y++) for (let x = Math.min(x0, x1); x <= Math.max(x0, x1); x++) if (this.inb(x, y)) out.push([x, y]);
    return out;
  }
  zoneCost(x, y, z) {
    if (!this.owned(x, y)) return -1;
    const i = this.idx(x, y), k = this.kind[i], t = this.terrain[i];
    if (t === T.WATER) return -1;
    if (k === K.ZONE) return this.zone[i] === z ? 0 : (this.lvl[i] > 0 ? -1 : COST.zone);
    if (k !== K.EMPTY) return -1;
    return COST.zone + (t === T.FOREST ? COST.clear : 0);
  }
  zoneRect(tiles, z, dry = false) {
    let cost = 0, n = 0;
    for (const [x, y] of tiles) { const c = this.zoneCost(x, y, z); if (c > 0) { cost += c; n++; } }
    if (dry) return { ok: n > 0 && cost <= this.st.money, cost, n };
    if (n === 0) return { ok: false, cost: 0, msg: 'Nothing to zone there.' };
    if (cost > this.st.money) return { ok: false, cost, msg: 'Not enough money.' };
    for (const [x, y] of tiles) {
      if (this.zoneCost(x, y, z) <= 0) continue;
      const i = this.idx(x, y);
      if (this.terrain[i] === T.FOREST) this.terrain[i] = T.GRASS;
      this.kind[i] = K.ZONE; this.zone[i] = z; this.lvl[i] = 0;
    }
    this.st.money -= cost; this.changed();
    return { ok: true, cost, n };
  }
  canPlace(type, x, y) {
    const b = BUILDINGS[type]; if (!b) return { ok: false, msg: 'Unknown building.' };
    if (!this.unlocked(type)) return { ok: false, msg: `Unlocks at ${MILESTONES[b.m].name}.` };
    let cost = b.cost, touchesWater = false;
    for (let dy = 0; dy < b.size; dy++) for (let dx = 0; dx < b.size; dx++) {
      const xx = x + dx, yy = y + dy;
      if (!this.owned(xx, yy)) return { ok: false, msg: 'You need to own this land.' };
      const i = this.idx(xx, yy), k = this.kind[i], t = this.terrain[i];
      if (t === T.WATER) return { ok: false, msg: 'Cannot build on water.' };
      if (!(k === K.EMPTY || (k === K.ZONE && this.lvl[i] === 0 && !this.burn[i]))) return { ok: false, msg: 'That spot is taken.' };
      if (t === T.FOREST) cost += COST.clear;
    }
    if (b.needsWater) {
      for (let dy = -1; dy <= b.size; dy++) for (let dx = -1; dx <= b.size; dx++) {
        const xx = x + dx, yy = y + dy; if (this.inb(xx, yy) && this.terrain[this.idx(xx, yy)] === T.WATER) touchesWater = true;
      }
      if (!touchesWater) return { ok: false, msg: 'Must touch water.' };
    }
    if (cost > this.st.money) return { ok: false, cost, msg: 'Not enough money.' };
    return { ok: true, cost };
  }
  placeBuilding(type, x, y) {
    const c = this.canPlace(type, x, y); if (!c.ok) return c;
    const b = BUILDINGS[type];
    for (let dy = 0; dy < b.size; dy++) for (let dx = 0; dx < b.size; dx++) {
      const i = this.idx(x + dx, y + dy);
      if (this.terrain[i] === T.FOREST) this.terrain[i] = T.GRASS;
      this.kind[i] = dx === 0 && dy === 0 ? K.BLD : K.PART; this.zone[i] = 0; this.lvl[i] = 0;
    }
    this.st.blds.push({ t: type, x, y, at: this.st.day, paid: c.cost });
    this.st.money -= c.cost;
    this.rebuildBidx();
    if (type === 'stadium') this.unlockAch('stadium');
    if (type === 'monument') this.unlockAch('spire');
    this.changed();
    return { ok: true, cost: c.cost };
  }
  bulldozeTiles(tiles, dry = false) {
    let cost = 0, n = 0; const seen = new Set();
    for (const [x, y] of tiles) {
      if (!this.owned(x, y)) continue;
      const i = this.idx(x, y), k = this.kind[i];
      if (k === K.EMPTY) { if (this.terrain[i] === T.FOREST) { cost += COST.clear; n++; } continue; }
      if (k === K.BLD || k === K.PART) { const b = this.bidx[i]; if (!seen.has(b)) { seen.add(b); n++; } continue; }
      n++;
      if (k === K.ZONE && this.lvl[i] > 0) cost += 2 * this.lvl[i];
    }
    if (dry) return { ok: n > 0 && cost <= this.st.money, cost, n };
    if (n === 0) return { ok: false, cost: 0, msg: 'Nothing to clear.' };
    if (cost > this.st.money) return { ok: false, cost, msg: 'Not enough money.' };
    const remove = [...seen].sort((a, b) => b - a);
    for (const [x, y] of tiles) {
      if (!this.owned(x, y)) continue;
      const i = this.idx(x, y), k = this.kind[i];
      if (k === K.ROAD || k === K.ZONE) { this.kind[i] = K.EMPTY; this.zone[i] = 0; this.lvl[i] = 0; this.burn[i] = 0; this.rlv[i] = 0; }
      else if (k === K.EMPTY && this.terrain[i] === T.FOREST) this.terrain[i] = T.GRASS;
    }
    let refund = 0;
    for (const n2 of remove) {
      const b = this.st.blds[n2], s = BUILDINGS[b.t].size;
      if (b.paid && b.at != null && this.st.day - b.at < 30) refund += b.paid; // a change of mind within the month costs nothing
      for (let dy = 0; dy < s; dy++) for (let dx = 0; dx < s; dx++) { const i = this.idx(b.x + dx, b.y + dy); this.kind[i] = K.EMPTY; }
      this.st.blds.splice(n2, 1);
    }
    this.rebuildBidx();
    this.st.money += refund - cost; this.changed();
    return { ok: true, cost, n, refund };
  }
  plotBuyable(p) {
    const st = this.st; if (st.plots[p]) return { ok: false, msg: 'Already yours.' };
    const px = p % PLOTS_X, py = Math.floor(p / PLOTS_X);
    const adj = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => { const x = px + dx, y = py + dy; return x >= 0 && y >= 0 && x < PLOTS_X && y < PLOTS_Y && st.plots[y * PLOTS_X + x]; });
    if (!adj) return { ok: false, msg: 'Buy land next to your town.' };
    const price = plotPrice(st.plots.reduce((a, b) => a + b, 0));
    if (st.plotAllow <= 0) return { ok: false, price, msg: 'Reach the next milestone to buy more land.' };
    if (price > st.money) return { ok: false, price, msg: 'Not enough money.' };
    return { ok: true, price };
  }
  buyPlot(p) {
    const c = this.plotBuyable(p); if (!c.ok) return c;
    this.st.plots[p] = 1; this.st.plotAllow--; this.st.money -= c.price;
    if (this.st.plots.every(v => v)) this.unlockAch('land');
    this.log('New land bought. Room to grow!', 'good');
    this.changed();
    return c;
  }
  setTax(k, v) { this.st.tax[k] = clamp(Math.round(v), 0, 20); this.computeDemand(); }
  maxLoan() { return 10000 * (this.st.milestone + 1); }
  borrow(amount) {
    const room = this.maxLoan() - this.st.loan; const a = Math.min(amount, room);
    if (a <= 0) return { ok: false, msg: 'Loan limit reached.' };
    this.st.loan += a; this.st.money += a; return { ok: true, amount: a };
  }
  repay(amount) {
    const a = Math.min(amount, this.st.loan, Math.max(0, Math.floor(this.st.money)));
    if (a <= 0) return { ok: false, msg: 'Nothing to repay.' };
    this.st.loan -= a; this.st.money -= a; return { ok: true, amount: a };
  }

  changed() { this.dirty = true; this.version++; }

  // ---------- derived state ----------
  recalc() {
    const { kind, zone, lvl, comp, acc, pow, wat } = this;
    const st = this.st;
    // road components
    comp.fill(-1);
    let nc = 0; const q = new Int32Array(N);
    for (let i = 0; i < N; i++) {
      if (kind[i] !== K.ROAD || comp[i] >= 0) continue;
      let h = 0, t = 0; q[t++] = i; comp[i] = nc;
      while (h < t) {
        const j = q[h++], x = j % MAP_W, y = (j / MAP_W) | 0;
        if (x > 0 && kind[j - 1] === K.ROAD && comp[j - 1] < 0) { comp[j - 1] = nc; q[t++] = j - 1; }
        if (x < MAP_W - 1 && kind[j + 1] === K.ROAD && comp[j + 1] < 0) { comp[j + 1] = nc; q[t++] = j + 1; }
        if (y > 0 && kind[j - MAP_W] === K.ROAD && comp[j - MAP_W] < 0) { comp[j - MAP_W] = nc; q[t++] = j - MAP_W; }
        if (y < MAP_H - 1 && kind[j + MAP_W] === K.ROAD && comp[j + MAP_W] < 0) { comp[j + MAP_W] = nc; q[t++] = j + MAP_W; }
      }
      nc++;
    }
    // neighbour links: a road tile on a map edge joins that edge's town to its road network
    const links = [-1, -1, -1, -1], linkAt = [-1, -1, -1, -1];
    for (let k = 0; k < MAP_W; k++) {
      const e = [k, (k + 1) * MAP_W - 1, (MAP_H - 1) * MAP_W + k, k * MAP_W];
      for (let s = 0; s < 4; s++) if (links[s] < 0 && kind[e[s]] === K.ROAD) { links[s] = comp[e[s]]; linkAt[s] = e[s]; }
    }
    // road access: zones reach a road within 2 tiles; buildings must touch one
    acc.fill(-1); this.accRoad.fill(-1);
    const offs = [[1, 0], [-1, 0], [0, 1], [0, -1], [2, 0], [-2, 0], [0, 2], [0, -2], [1, 1], [1, -1], [-1, 1], [-1, -1]];
    this.zoneList = [];
    for (let i = 0; i < N; i++) {
      if (kind[i] !== K.ZONE) continue;
      this.zoneList.push(i);
      const x = i % MAP_W, y = (i / MAP_W) | 0;
      for (const [dx, dy] of offs) { const xx = x + dx, yy = y + dy; if (this.inb(xx, yy) && kind[yy * MAP_W + xx] === K.ROAD) { acc[i] = comp[yy * MAP_W + xx]; this.accRoad[i] = yy * MAP_W + xx; break; } }
    }
    const bAcc = st.blds.map(b => {
      const s = BUILDINGS[b.t].size;
      for (let dy = -1; dy <= s; dy++) for (let dx = -1; dx <= s; dx++) {
        if ((dx < 0 || dx >= s) && (dy < 0 || dy >= s)) continue;
        const xx = b.x + dx, yy = b.y + dy;
        if (this.inb(xx, yy) && kind[yy * MAP_W + xx] === K.ROAD) return comp[yy * MAP_W + xx];
      }
      return -1;
    });
    st.blds.forEach((b, n) => { const s = BUILDINGS[b.t].size; for (let dy = 0; dy < s; dy++) for (let dx = 0; dx < s; dx++) acc[this.idx(b.x + dx, b.y + dy)] = bAcc[n]; });
    this.bAcc = bAcc;

    // utilities per road component
    const storm = this.effect('storm'), heat = this.effect('heat');
    const pS = new Float64Array(nc), wS = new Float64Array(nc);
    let totPS = 0, totWS = 0, coal = false;
    st.blds.forEach((b, n) => {
      const d = BUILDINGS[b.t]; const c = bAcc[n]; if (c < 0 || b.broken) return;
      if (d.power) { const p = d.power * (storm && b.t === 'wind' ? 0.5 : 1); pS[c] += p; totPS += p; if (b.t === 'coal') coal = true; }
      if (d.water) { wS[c] += d.water; totWS += d.water; }
    });
    // a link counts only when the edge road reaches lived-in or worked land
    const alive = new Uint8Array(nc); for (const i of this.zoneList) if (lvl[i] > 0 && acc[i] >= 0) alive[acc[i]] = 1;
    for (let e = 0; e < 4; e++) if (links[e] >= 0 && !alive[links[e]]) links[e] = -1;
    // utility neighbours: offer up to cap units on the linked network when buying is on
    const cap = this.tradeCap(), nb = this.neighbours, tbuy = st.trade || { p: true, w: true };
    const uLink = u => links[nb.find(x => x.role === u).edge];
    const lp = uLink('power'), lw = uLink('water');
    const impP = lp >= 0 && tbuy.p ? cap : 0, impW = lw >= 0 && tbuy.w ? cap : 0;
    if (impP) pS[lp] += impP; if (impW) wS[lw] += impW;
    const pD = new Float64Array(nc), wD = new Float64Array(nc);
    pow.fill(0); wat.fill(0);
    let totPD = 0, totWD = 0, outP = 0, outW = 0, served = 0;
    let outWeighted = 0, smallOut = 0;
    // outP/outW count buildings that need utilities (level 2+ and services); level 1 homes only want them to grow
    const consume = (i, c, pd, wd, wgt = 1) => {
      served++;
      let mp = 0, mw = 0;
      if (c < 0) { mp = mw = 1; } else {
        totPD += pd; totWD += wd;
        if (pD[c] + pd <= pS[c] + 1e-9) { pD[c] += pd; pow[i] = 1; } else mp = 1;
        if (wD[c] + wd <= wS[c] + 1e-9) { wD[c] += wd; wat[i] = 1; } else mw = 1;
      }
      if (wgt < 1) { if (mp || mw) smallOut++; } else { outP += mp; outW += mw; }
      outWeighted += (mp || mw) * wgt;
    };
    // services first so they stay on in a shortage
    st.blds.forEach((b, n) => {
      const d = BUILDINGS[b.t]; if (b.broken) return;
      if (d.power || d.water) { const s = d.size; for (let dy = 0; dy < s; dy++) for (let dx = 0; dx < s; dx++) { const i = this.idx(b.x + dx, b.y + dy); pow[i] = 1; wat[i] = 1; } return; }
      const i0 = this.idx(b.x, b.y);
      if (d.cov === 'park') { const s2 = d.size; for (let dy = 0; dy < s2; dy++) for (let dx = 0; dx < s2; dx++) { const i = this.idx(b.x + dx, b.y + dy); pow[i] = 1; wat[i] = 1; } return; }
      consume(i0, bAcc[n], d.size * d.size * 2, d.size * d.size * 1.5);
      const s = d.size; for (let dy = 0; dy < s; dy++) for (let dx = 0; dx < s; dx++) { const i = this.idx(b.x + dx, b.y + dy); pow[i] = pow[i0]; wat[i] = wat[i0]; }
    });
    const sea = this.season, wm = (heat ? 1.4 : 1) * sea.wm;
    for (const i of this.zoneList) {
      const L = lvl[i]; if (!L) continue;
      const z = zone[i];
      const pd = z === Z.R ? L * sea.pw : z === Z.C ? L * 1.5 : L * 3;
      const wd = (z === Z.R ? L * 1.2 : z === Z.C ? L : L * 2) * wm;
      consume(i, acc[i], pd, wd, L === 1 ? 0.15 : 1);
    }
    const used = (S, D, c, imp) => c < 0 ? [0, 0] : [Math.max(0, Math.min(imp, D[c] - (S[c] - imp))), Math.min(cap, Math.max(0, S[c] - imp - D[c]))];
    const [pBuy, pSell] = used(pS, pD, lp, impP), [wBuy, wSell] = used(wS, wD, lw, impW);
    const prevLinks = this.trade ? this.trade.links : null;
    let stations = 0; st.blds.forEach((b, n) => { if (BUILDINGS[b.t].train && !b.broken && bAcc[n] >= 0 && links.includes(bAcc[n])) stations++; });
    this.trade = { links, linkAt, cap, pBuy, pSell, wBuy, wSell, impP, impW, stations };
    totPS += impP; totWS += impW;
    if (!st.linked) st.linked = [0, 0, 0, 0];
    for (let e = 0; e < 4; e++) if (links[e] >= 0 && !st.linked[e]) { if (prevLinks) this.newLink(e); else st.linked[e] = 1; }
    this.util = { pS: totPS, pD: totPD, wS: totWS, wD: totWD, outP, outW, smallOut, outWeighted, served, coal, comps: nc };

    // coverage
    for (const c of COV) this.cov[c].fill(0);
    st.blds.forEach((b, n) => {
      const d = BUILDINGS[b.t]; if (!d.cov || bAcc[n] < 0 || b.broken) return;
      const cx = b.x + d.size / 2 - 0.5, cy = b.y + d.size / 2 - 0.5, r = d.r, arr = this.cov[d.cov];
      for (let y = Math.max(0, Math.floor(cy - r)); y <= Math.min(MAP_H - 1, Math.ceil(cy + r)); y++)
        for (let x = Math.max(0, Math.floor(cx - r)); x <= Math.min(MAP_W - 1, Math.ceil(cx + r)); x++)
          if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r) arr[y * MAP_W + x] = 1;
    });
    // traffic: trips load the access road, then spread along the network
    const tr = this.traffic, cong = this.cong; tr.fill(0); cong.fill(0);
    for (const i of this.zoneList) {
      const L = lvl[i], r = this.accRoad[i]; if (!L || r < 0) continue;
      const z = zone[i]; let trips = ZCAP[z][L] * TRAFFIC.trips[z];
      if (this.cov.transit[i]) trips *= TRAFFIC.transit;
      tr[r] += trips;
    }
    const roads = []; for (let i = 0; i < N; i++) if (kind[i] === K.ROAD) roads.push(i);
    const tmp = new Float32Array(N);
    for (let pass = 0; pass < 4; pass++) {
      for (const r of roads) tmp[r] = tr[r];
      for (const r of roads) {
        const x = r % MAP_W, y = (r / MAP_W) | 0; let sum = 0, c = 0;
        if (x > 0 && kind[r - 1] === K.ROAD) { sum += tmp[r - 1]; c++; } if (x < MAP_W - 1 && kind[r + 1] === K.ROAD) { sum += tmp[r + 1]; c++; }
        if (y > 0 && kind[r - MAP_W] === K.ROAD) { sum += tmp[r - MAP_W]; c++; } if (y < MAP_H - 1 && kind[r + MAP_W] === K.ROAD) { sum += tmp[r + MAP_W]; c++; }
        if (c) tr[r] = tmp[r] * 0.5 + (sum / c) * 0.5 + sum * TRAFFIC.through;
      }
    }
    let jams = 0;
    for (const r of roads) { cong[r] = tr[r] / TRAFFIC.cap[this.rlv[r]]; if (cong[r] > TRAFFIC.jam) jams++; }
    this.jams = jams; this.roadCount = roads.length;
    // pollution
    const pol = this.pol; pol.fill(0);
    const emit = (cx, cy, amt, r) => {
      for (let y = Math.max(0, Math.floor(cy - r)); y <= Math.min(MAP_H - 1, Math.ceil(cy + r)); y++)
        for (let x = Math.max(0, Math.floor(cx - r)); x <= Math.min(MAP_W - 1, Math.ceil(cx + r)); x++) {
          const d = Math.hypot(x - cx, y - cy); if (d <= r) pol[y * MAP_W + x] += amt * (1 - d / (r + 1));
        }
    };
    for (const i of this.zoneList) if (zone[i] === Z.I && lvl[i] > 0) emit(i % MAP_W, (i / MAP_W) | 0, (5 + 2.5 * lvl[i]) * (lvl[i] >= 4 ? 0.6 : 1), 3);
    st.blds.forEach(b => { const d = BUILDINGS[b.t]; if (d.pol) emit(b.x + 0.5, b.y + 0.5, d.pol, 6); });
    for (const r of roads) if (cong[r] > 0.7) emit(r % MAP_W, (r / MAP_W) | 0, Math.min(14, (cong[r] - 0.7) * 10), 2);
    for (let i = 0; i < N; i++) {
      let p = pol[i];
      if (this.cov.transit[i]) p *= 0.8;
      if (this.forestNear[i]) p *= 0.85;
      pol[i] = Math.min(100, p);
    }
    // land value
    const cv = this.cov;
    for (let i = 0; i < N; i++) {
      let v = 22 + cv.park[i] * 14 + cv.edu[i] * 10 + cv.health[i] * 6 + cv.police[i] * 8 + cv.fire[i] * 4 + cv.transit[i] * 10 + this.waterNear[i] * 8 + this.forestNear[i] * 4;
      v -= pol[i] * 0.9;
      this.lv[i] = clamp(Math.round(v), 0, 100);
    }
    this.recount();
    this.dirty = false;
  }
  recount() {
    let pop = 0, jc = 0, ji = 0, rTiles = 0, rCov = {}, resPol = 0, resTr = 0;
    for (const c of COV) rCov[c] = 0;
    for (const i of this.zoneList) {
      const L = this.lvl[i], z = this.zone[i];
      if (z === Z.R) { rTiles++; const p = ZCAP[1][L]; pop += p; for (const c of COV) if (this.cov[c][i]) rCov[c] += p; resPol += this.pol[i] * p; const r = this.accRoad[i]; if (r >= 0) resTr += Math.max(0, this.cong[r] - 0.8) * p; }
      else if (z === Z.C) jc += ZCAP[2][L]; else if (z === Z.I) ji += ZCAP[3][L];
    }
    for (const c of COV) rCov[c] = pop > 0 ? rCov[c] / pop : 0;
    this.tot = { pop, jc, ji, rTiles, rCov, resPol: pop > 0 ? resPol / pop : 0, resTr: pop > 0 ? resTr / pop : 0 };
  }
  newLink(e) {
    const st = this.st; st.linked = st.linked || [0, 0, 0, 0]; st.linked[e] = 1;
    const n = this.neighbours[e];
    this.log(`🛣️ Road link to ${n.name} (${n.what.toLowerCase()}, ${n.side})! ${n.desc}`, 'good', this.trade.linkAt[e]);
    this.unlockAch('neighbour'); if (st.linked.every(Boolean)) this.unlockAch('crossroads');
  }
  effect(type) { return this.st.effects.find(e => e.type === type && e.until > this.st.day); }
  landmarks() { let hap = 0, cdem = 0, idem = 0, tax = 0; for (const b of this.st.blds) { const d = BUILDINGS[b.t]; hap += d.hap || 0; cdem += d.cdem || 0; idem += d.idem || 0; tax += d.taxBoost || 0; } return { hap, cdem, idem, tax }; }

  computeDemand() {
    const { pop, jc, ji } = this.tot; const tax = this.st.tax; const lm = this.landmarks();
    const W = pop * 0.5, J = jc + ji;
    const dem = (target, have, floor) => clamp((target - have) / Math.max(floor, target * 0.5), -1, 1);
    const taxAdj = t => (t - 9) * 0.04;
    const sea = this.season, tour = this.effect('tourists') ? 0.3 : 0, inv = this.effect('investor') ? 0.4 : 0, fest = this.effect('festival') ? 0.1 : 0;
    const attract = (GROW.attract0 + GROW.attractM * this.st.milestone) * Math.pow(Math.max(0.2, this.st.hap) / 60, 2);
    this.attract = attract;
    this.demand.r = clamp(dem(J * 2 + attract, pop, 40) + Math.min(0, this.st.hap - 50) / 200 - taxAdj(tax.r), -1, 1);
    const mkt = this.linked('market') ? TRADE.mkt : 0, ind = this.linked('industry') ? TRADE.ind : 0;
    this.demand.c = clamp(dem(pop * 0.2 + 6, jc, 10) + tour + fest + lm.cdem + mkt + sea.c - taxAdj(tax.c), -1, 1);
    this.demand.i = clamp(dem(pop * 0.3 + 10, ji, 10) + inv + lm.idem + ind + sea.i - taxAdj(tax.i), -1, 1);
    this.unemp = W > 0 ? Math.max(0, (W - J) / W) : 0;
  }
  happinessTarget() {
    const t = this.tot, u = this.util, st = this.st;
    const parts = {};
    let h = 55;
    const kinds = { park: 'park', edu: 'school', health: 'clinic', fire: 'fire', police: 'police', transit: 'bus' };
    for (const c of COV) {
      const um = BUILDINGS[kinds[c]].m;
      if (um > st.milestone) continue;
      // newly unlocked services phase in over a year, and missing coverage hurts half as much as full coverage helps
      const since = um === 0 ? 1e9 : st.day - ((st.mTimes && st.mTimes[um]) || 0);
      const ramp = Math.min(1, since / 360);
      const w = c === 'transit' ? 8 : 12, d = t.rCov[c] - 0.5;
      const v = d >= 0 ? d * w : d * w * 0.5 * ramp; parts[c] = v; h += v;
    }
    const avgTax = (st.tax.r + st.tax.c + st.tax.i) / 3;
    parts.tax = -(avgTax - 9) * 2.5; h += parts.tax;
    parts.jobs = t.pop > 30 ? -Math.max(0, this.unemp - 0.06) * 60 : 0; h += parts.jobs;
    parts.pollution = -t.resPol * 0.5; h += parts.pollution;
    parts.traffic = -Math.min(10, (t.resTr || 0) * 12); h += parts.traffic;
    const out = u.outWeighted / Math.max(20, u.served);
    parts.utilities = -out * 35; h += parts.utilities;
    const lm = this.landmarks(); parts.landmarks = lm.hap; h += lm.hap;
    let ev = 0;
    if (this.effect('festival')) ev += 12; if (this.effect('fireworks')) ev += 4;
    if (this.effect('storm')) ev -= 5; if (this.effect('flu')) ev -= 8; if (this.effect('grumble')) ev -= 3;
    parts.events = ev; h += ev;
    this.hapParts = parts;
    return clamp(h, 0, 100);
  }
  jammed(i) { const r = this.accRoad[i]; return this.lvl[i] >= 3 && r >= 0 && this.cong[r] > TRAFFIC.jam; }
  maxLevel(i) {
    const z = this.zone[i], m = this.st.milestone;
    for (let L = 5; L >= 1; L--) {
      if (z === Z.I) { const r = IND_REQ[L]; if (m >= r.m && (!r.edu || this.cov.edu[i])) return L; }
      else { const r = LEVEL_REQ[L]; if (m >= r.m && this.lv[i] >= r.lv) return L; }
    }
    return 1;
  }
  // why a zone tile is not growing (for the inspector)
  growthBlocker(i) {
    if (this.kind[i] !== K.ZONE) return '';
    if (this.burn[i]) return 'Burned down. Will be cleared soon.';
    if (this.acc[i] < 0) return 'Needs a road within 2 tiles.';
    const L = this.lvl[i];
    if (L >= 1 && !this.pow[i]) return 'No power. Build power and connect it by road.';
    if (L >= 1 && !this.wat[i]) return 'No water. Build water and connect it by road.';
    const d = this.demand[['', 'r', 'c', 'i'][this.zone[i]]];
    if (d <= 0) return 'No demand right now.';
    if (this.jammed(i)) return 'Traffic jam on its road. Upgrade it to an Avenue or add transit.';
    if (L >= this.maxLevel(i)) {
      const z = this.zone[i], nL = L + 1; if (nL > 5) return 'Fully grown.';
      if (z === Z.I) { const r = IND_REQ[nL]; return this.st.milestone < r.m ? `Level ${nL} unlocks at ${MILESTONES[r.m].name}.` : 'Needs education coverage to grow.'; }
      const r = LEVEL_REQ[nL]; return this.st.milestone < r.m ? `Level ${nL} unlocks at ${MILESTONES[r.m].name}.` : `Needs land value ${r.lv} (now ${this.lv[i]}). Add parks, schools and services.`;
    }
    return 'Growing.';
  }

  // ---------- seasons ----------
  seasonTurn() {
    const m = Math.floor(this.cal / 30) % 12, sea = this.season;
    if (this._sea !== undefined && this._sea !== sea.id) { this.dirty = true; this.recalc(); this.log(`${sea.icon} ${sea.name} is here. ${sea.desc}`, 'info'); }
    this._sea = sea.id;
    // a month before winter or summer, warn if the supply is thin
    const u = this.util, pop = this.tot.pop; if (!u || pop < 60) return;
    if (m === (this.scen && this.scen.frost ? 9 : 10) && u.pS > 0 && u.pD * (this.scen && this.scen.frost ? 1.25 : 1.12) > u.pS) this.log('❄️ Winter starts next month and homes will need more power for heating. Your power supply is close to its limit.', 'bad');
    if (m === 4 && u.wS > 0 && u.wD * 1.15 > u.wS) this.log('☀️ Summer starts next month and water use will rise. Your water supply is close to its limit.', 'bad');
  }
  // ---------- time ----------
  tick() {
    const st = this.st;
    st.day++;
    if (this.dirty || st.day % 5 === 0) this.recalc();
    this.computeDemand();
    const ht = this.happinessTarget();
    st.hap += (ht - st.hap) * 0.08;
    this.growth();
    this.hazards();
    if (st.day % DAYS_PER_MONTH === 0) this.monthly();
  }
  setLevel(i, L) {
    const z = this.zone[i], old = this.lvl[i]; if (old === L) return;
    this.lvl[i] = L; this.version++;
    const d = ZCAP[z][L] - ZCAP[z][old];
    if (z === Z.R) this.tot.pop += d; else if (z === Z.C) this.tot.jc += d; else this.tot.ji += d;
    if (L > old) this.vari[i] = (this.rand() * 255) | 0;
    if (L === 5) this.unlockAch('lvl5');
  }
  growth() {
    const zl = this.zoneList; if (!zl.length) return;
    const n = Math.ceil(zl.length / GROW.every), dm = this.demand, hap = this.st.hap;
    for (let k = 0; k < n; k++) {
      const i = zl[(this.rand() * zl.length) | 0];
      if (this.kind[i] !== K.ZONE) continue;
      if (this.burn[i] || this.onFire[i] || this.wet[i]) { continue; }
      const z = this.zone[i], L = this.lvl[i], d = z === Z.R ? dm.r : z === Z.C ? dm.c : dm.i;
      if (this.acc[i] < 0) { if (L > 0 && this.rand() < 0.2) this.setLevel(i, L - 1); continue; }
      const cap = this.maxLevel(i);
      // decline
      let pd = 0;
      if (d < -0.25) pd += 0.25 * -d;
      if (L > cap) pd += 0.2;
      if (L >= 2 && !this.pow[i]) pd += 0.2;
      if (L >= 2 && !this.wat[i]) pd += 0.2;
      if (z === Z.R && hap < 25) pd += 0.1;
      if (L > 0 && pd > 0 && this.rand() < pd) { this.setLevel(i, L - 1); continue; }
      // growth
      if (d <= 0 || L >= cap) continue;
      if (this.jammed(i)) continue;
      // homes only fill as fast as newcomers arrive (the monthly pool)
      const need = z === Z.R ? ZCAP[1][L + 1] - ZCAP[1][L] : 0;
      if (need && this.st.imm < need) continue;
      if (L === 0) { if (this.rand() < 0.25 + 0.6 * d) { this.setLevel(i, 1); this.st.imm -= need; } continue; }
      if (!this.pow[i] || !this.wat[i]) continue;
      if (this.rand() < (0.1 + 0.5 * d) * (0.6 + hap / 125) * GROW.up / Math.pow(L, GROW.lvlExp)) { this.setLevel(i, L + 1); this.st.imm -= need; }
    }
  }
  hazards() {
    const st = this.st;
    // rubble clears itself
    if (st.day % 3 === 0) for (const i of this.zoneList) if (this.burn[i]) { this.burn[i] = Math.max(0, this.burn[i] - 3); if (!this.burn[i]) this.version++; }
    if (st.fires.length) this.tickFires();
    if (st.flood && st.flood.until <= st.day) { st.flood = null; this.syncFlood(); this.version++; }
    if (st.milestone < 1 || this.offline || st.disasters === false) return;
    const builtCount = this.zoneList.length;
    const perYear = (1 + builtCount / 160) * ((this.scen && this.scen.dis) || 1);
    if (this.rand() < perYear / 360) this.startFire();
    const storm = this.effect('storm');
    if (storm) for (let k = 0; k < 2; k++) this.stormHit();
  }
  randomBuilt() {
    const zl = this.zoneList; if (!zl.length) return -1;
    for (let t = 0; t < 20; t++) { const i = zl[(this.rand() * zl.length) | 0]; if (this.lvl[i] > 0 && !this.burn[i] && !this.onFire[i]) return i; }
    return -1;
  }
  // ---------- disasters ----------
  // Fires are live: they burn for FIRE.burn days, can spread, and a crew (station coverage or a dispatch) puts them out.
  syncFires() { this.onFire.fill(0); for (const f of this.st.fires || []) this.onFire[f.i] = 1; }
  syncFlood() { this.wet.fill(0); const f = this.st.flood; if (f) for (const i of f.t) this.wet[i] = 1; }
  startFire() {
    const i = this.randomBuilt(); if (i < 0) return;
    if (this.cov.fire[i]) {
      this.st.stats.firesOut++; if (this.st.stats.firesOut >= 10) this.unlockAch('fires');
      this.log('A fire broke out, but the fire crew put it out fast.', 'good', i); return;
    }
    this.igniteAt(i);
    this.log(`🔥 Fire! A building is burning with no fire station nearby. Send a crew ($${DISASTER.crew}) before it spreads.`, 'alarm', i);
  }
  igniteAt(i) { this.st.fires.push({ i, t: 0 }); this.onFire[i] = 1; this.version++; }
  tickFires() {
    const st = this.st;
    if (this.offline || st.disasters === false) { this.putOut(st.fires.length, false); return; }
    let lost = 0;
    for (let k = st.fires.length - 1; k >= 0; k--) {
      const f = st.fires[k], i = f.i;
      if (this.kind[i] !== K.ZONE || !this.lvl[i]) { st.fires.splice(k, 1); this.onFire[i] = 0; continue; }
      if (this.cov.fire[i]) { st.fires.splice(k, 1); this.onFire[i] = 0; st.stats.firesOut++; continue; } // a new station's crew reached it
      f.t++;
      if (f.t >= DISASTER.burn) {
        this.setLevel(i, 0); this.burn[i] = 24; st.fires.splice(k, 1); this.onFire[i] = 0; lost++; this.version++;
        continue;
      }
      if (st.fires.length < DISASTER.maxFires && this.rand() < DISASTER.spread) {
        const x = i % MAP_W, y = (i / MAP_W) | 0, [dx, dy] = [[1, 0], [-1, 0], [0, 1], [0, -1]][(this.rand() * 4) | 0];
        const j = (y + dy) * MAP_W + x + dx;
        if (this.inb(x + dx, y + dy) && this.kind[j] === K.ZONE && this.lvl[j] && !this.burn[j] && !this.onFire[j] && !this.cov.fire[j]) this.igniteAt(j);
      }
    }
    if (lost) { st.stats.lost += lost; this.log(`🔥 The fire destroyed ${lost} building${lost > 1 ? 's' : ''}.${st.fires.length ? ' It is still burning.' : ''}`, 'bad'); }
    if (!st.fires.length && st.stats.firesOut >= 10) this.unlockAch('fires');
  }
  crewCost() { return this.st.fires.length * DISASTER.crew; }
  putOut(n, paid) {
    const st = this.st; n = Math.min(n, st.fires.length);
    for (let k = 0; k < n; k++) { const f = st.fires.shift(); this.onFire[f.i] = 0; }
    if (paid && n) { st.money -= n * DISASTER.crew; st.stats.crews += n; st.stats.firesOut += n; if (st.stats.crews >= 5) this.unlockAch('crews'); if (st.stats.firesOut >= 10) this.unlockAch('fires'); }
    this.version++; return n;
  }
  sendCrews() {
    const st = this.st; if (!st.fires.length) return 0;
    const n = Math.min(st.fires.length, Math.max(0, Math.floor(st.money / DISASTER.crew)));
    if (!n) { this.log('Not enough money to send a fire crew.', 'bad'); return 0; }
    this.putOut(n, true);
    this.log(n === 1 && !st.fires.length ? '🚒 The crew put the fire out.' : `🚒 Crews put out ${n} fire${n > 1 ? 's' : ''}.${st.fires.length ? ` ${st.fires.length} still burning: you ran short of money.` : ''}`, 'good');
    return n;
  }
  broken() { return this.st.blds.filter(b => b.broken); }
  repairCost(b) { return Math.round(BUILDINGS[b.t].cost * DISASTER.repair / 10) * 10; }
  repairAll() {
    let spent = 0, n = 0;
    for (const b of this.broken()) { const c = this.repairCost(b); if (this.st.money < c) continue; this.st.money -= c; spent += c; b.broken = false; n++; }
    if (!n) { if (this.broken().length) this.log('Not enough money for repairs yet.', 'bad'); return 0; }
    this.st.stats.repairs += n; this.changed();
    const left = this.broken().length;
    this.log(`🔧 Repaired ${n} building${n > 1 ? 's' : ''} for $${spent.toLocaleString()}.${left ? ` ${left} still need repairs.` : ''}`, 'good');
    if (!left && this.st.quaked) { this.unlockAch('quake'); this.st.quaked = false; }
    return n;
  }
  stormHit() {
    if (this.st.disasters === false) return;
    const i = this.randomBuilt(); if (i < 0) return;
    if (this.cov.fire[i] && this.rand() < 0.6) return;
    this.setLevel(i, this.lvl[i] - 1);
  }
  riversideBuilt() { return this.zoneList.filter(i => this.riverside[i] && this.lvl[i] > 0); }
  flood() {
    const st = this.st, hit = [];
    for (const i of this.riversideBuilt()) {
      if (this.rand() < 0.5) { this.setLevel(i, this.lvl[i] - 1); if (this.lvl[i] && this.rand() < 0.3) this.setLevel(i, this.lvl[i] - 1); }
    }
    for (const i of this.zoneList) if (this.riverside[i]) hit.push(i);
    st.flood = { until: st.day + 20, t: hit }; this.syncFlood(); this.changed();
  }
  quake() {
    const st = this.st;
    const cand = st.blds.filter(b => { const d = BUILDINGS[b.t]; return !b.broken && (d.power || d.water || (d.cov && d.cov !== 'park')); });
    const nb = Math.min(cand.length, 1 + ((this.rand() * 3) | 0));
    for (let k = 0; k < nb; k++) { const j = (this.rand() * cand.length) | 0; cand[j].broken = true; cand.splice(j, 1); }
    let hit = 0; for (let k = 0; k < 14; k++) { const i = this.randomBuilt(); if (i >= 0) { this.setLevel(i, this.lvl[i] - 1); hit++; } }
    st.quaked = true; this.changed();
    const cost = this.broken().reduce((a, b) => a + this.repairCost(b), 0);
    this.log(`🫨 An earthquake shook ${st.name}! ${hit} buildings were damaged${nb ? ` and ${nb} facilit${nb > 1 ? 'ies are' : 'y is'} out of service. Repair ${nb > 1 ? 'them' : 'it'} for $${cost.toLocaleString()}` : ''}.`, 'alarm');
  }

  immRate() { const st = this.st; return (GROW.imm0 + GROW.immM * st.milestone) * clamp(st.hap / 65, 0.3, 1.4) * (this.effect('festival') ? 1.2 : 1) * this.season.imm; }
  monthly() {
    const st = this.st, t = this.tot;
    this.seasonTurn();
    const rate = this.immRate();
    st.imm = Math.min(st.imm + rate, rate * 3);
    // budget
    const lm = this.landmarks(); const mult = 1 + lm.tax;
    const W = t.pop * 0.5, J = t.jc + t.ji;
    const comm = Math.round(Math.min(Math.max(0, J - W), this.commuterCap()));
    const fill = J > 0 ? Math.min(1, (W + comm) / J) : 0;
    const riders = Math.round(t.pop * t.rCov.transit * TRANSIT.ride), fares = riders * TRANSIT.fare;
    if (comm >= 500) this.unlockAch('commuters');
    const incR = t.pop * st.tax.r / 100 * INC.r * mult;
    const incC = t.jc * fill * st.tax.c / 100 * INC.c * mult;
    const tr = this.trade, ind = this.linked('industry');
    const incI = t.ji * fill * st.tax.i / 100 * INC.i * mult * (ind ? 1 + TRADE.indTax : 1);
    const tradeIn = tr.pSell * TRADE.pSell + tr.wSell * TRADE.wSell, tradeOut = tr.pBuy * TRADE.pBuy + tr.wBuy * TRADE.wBuy;
    if (tradeIn >= 500) this.unlockAch('exporter');
    let upkeep = 0; for (const b of st.blds) upkeep += BUILDINGS[b.t].upkeep;
    let roads = 0, roadCost = 0; for (let i = 0; i < N; i++) if (this.kind[i] === K.ROAD) { roads++; roadCost += this.rlv[i] ? ROAD_UPKEEP * 2.4 : ROAD_UPKEEP; }
    const interest = st.loan * 0.006;
    const net = incR + incC + incI + fares + tradeIn - tradeOut - upkeep - roadCost - interest;
    st.money += net;
    st.last = { incR, incC, incI, fares, riders, comm, tradeIn, tradeOut, upkeep, roads: roadCost, interest, net, roadTiles: roads };
    if (roads >= 500) this.unlockAch('roads');
    // effects expire
    for (const e of st.effects) if (e.until <= st.day && !e.done) {
      e.done = true;
      if (e.type === 'storm') { st.stats.storms++; this.unlockAch('storm'); this.log('The storm has passed. Time to rebuild.', 'info'); }
    }
    st.effects = st.effects.filter(e => e.until > st.day);
    // milestones
    st.stats.peakPop = Math.max(st.stats.peakPop, t.pop);
    while (st.milestone + 1 < MILESTONES.length && t.pop >= MILESTONES[st.milestone + 1].pop) {
      st.milestone++;
      const m = MILESTONES[st.milestone];
      st.plotAllow += m.plots; st.money += m.grant;
      if (!st.mTimes) st.mTimes = {};
      st.mTimes[st.milestone] = st.day;
      this.log(`${st.name} is now a ${m.name}! +$${m.grant.toLocaleString()} grant${m.plots ? `, ${m.plots} new land plot${m.plots > 1 ? 's' : ''} to buy` : ''}. New buildings unlocked.`, 'milestone');
      this.changed();
    }
    // history
    st.hist.push([st.day, t.pop, Math.round(st.money), Math.round(st.hap)]);
    if (st.hist.length > 1500) st.hist.splice(0, st.hist.length - 1500);
    this.checkAch();
    this.checkScenario();
    if (!this.offline) this.rollEvent();
  }

  // ---------- events ----------
  addEffect(type, days) { this.st.effects.push({ type, until: this.st.day + days }); this.changed(); }
  rollEvent() {
    const st = this.st, pop = this.tot.pop;
    const dm = (this.scen && this.scen.dis) || 1;
    if (st.day < (dm > 1 ? 90 : 300) || st.pending || st.effects.some(e => e.until > st.day && e.type !== 'grumble')) return;
    if (this.rand() > 0.075 * (dm > 1 ? 2.5 : 1)) return;
    const opts = [];
    const dis = st.disasters !== false;
    if (pop > 40) opts.push(['storm', dis ? 3 * dm : 1]);
    if (dis && st.milestone >= (dm > 1 ? 1 : 2) && this.riversideBuilt().length >= 8) opts.push(['flood', 2 * dm]);
    if (dis && st.milestone >= (dm > 1 ? 2 : 4) && !this.broken().length) opts.push(['quake', dm]);
    if (pop > 100) opts.push(['festival', 3]);
    if (pop > 200) opts.push(['heat', 2]);
    if (pop > 300 && this.tot.rCov.park > 0.3) opts.push(['tourists', 2]);
    if (pop > 400) opts.push(['investor', 2]);
    opts.push(['grant', 2]);
    if (st.milestone >= 1) opts.push(['flu', 2]);
    if (pop > 1000) opts.push(['fireworks', 1]);
    let tw = opts.reduce((a, o) => a + o[1], 0), r = this.rand() * tw, pick = opts[0][0];
    for (const o of opts) { r -= o[1]; if (r <= 0) { pick = o[0]; break; } }
    this.fireEvent(pick);
  }
  fireEvent(type) {
    const st = this.st, pop = this.tot.pop;
    switch (type) {
      case 'storm': this.addEffect('storm', 4); this.log('⛈️ A storm is rolling through! Buildings may be damaged and wind turbines run at half power. Fire stations help crews respond.', 'bad'); break;
      case 'festival': {
        const cost = Math.round(Math.max(500, pop * 1.2) / 50) * 50;
        st.pending = { type: 'festival', cost, title: 'Festival request', text: `The townsfolk want a ${['winter', 'winter', 'spring', 'spring', 'spring', 'summer', 'summer', 'summer', 'harvest', 'harvest', 'harvest', 'winter'][this.date.m]} festival. It costs $${cost.toLocaleString()} and lifts happiness and shop demand for two months.`, yes: `Fund it ($${cost.toLocaleString()})`, no: 'Not this year' };
        this.log('🎪 The townsfolk are asking for a festival.', 'info'); break;
      }
      case 'heat': this.addEffect('heat', 30); this.log('🌡️ Heat wave! Water use is up 40% this month.', 'bad'); break;
      case 'tourists': this.addEffect('tourists', 60); this.log('📸 Tourists love your parks! Shop demand is up for two months.', 'good'); break;
      case 'investor': this.addEffect('investor', 90); this.log('🏗️ An investor wants to open workshops here. Workshop demand is up for three months.', 'good'); break;
      case 'grant': { const g = Math.round((1000 + pop * 2) / 100) * 100; st.money += g; this.log(`🏦 The region sent a $${g.toLocaleString()} grant for your town.`, 'good'); break; }
      case 'flu': {
        if (this.tot.rCov.health >= 0.6) this.log('🤧 Flu season came and went. Your clinics kept everyone healthy.', 'good');
        else { this.addEffect('flu', 45); this.log('🤧 Flu season hit hard. More clinics would help next time.', 'bad'); }
        break;
      }
      case 'flood': {
        const n = this.riversideBuilt().length, cost = Math.max(500, Math.round(n * 30 / 50) * 50);
        st.pending = { type: 'flood', cost, title: '🌧️ Flood warning', text: `Heavy rain is coming: the river and lakes will rise in a few days. ${n} buildings sit on the waterfront. Sandbagging costs $${cost.toLocaleString()}. Without it, about half of them will be damaged.`, yes: `Sandbag ($${cost.toLocaleString()})`, no: 'Take the risk' };
        this.log('🌧️ Flood warning for the waterfront.', 'info'); break;
      }
      case 'quake': this.quake(); break;
      case 'fireworks': this.addEffect('fireworks', 30); this.log('🎆 A fireworks show lit up the sky. Everyone is cheerful.', 'good'); break;
    }
  }
  resolvePending(yes) {
    const p = this.st.pending; if (!p) return;
    this.st.pending = null;
    if (p.type === 'festival') {
      if (yes && this.st.money >= p.cost) {
        this.st.money -= p.cost; this.addEffect('festival', 60); this.st.stats.festivals++; this.unlockAch('festival');
        this.log('🎉 The festival is on! Happiness is up.', 'good');
      } else { this.addEffect('grumble', 30); this.log('The festival was called off. A few people grumble.', 'info'); }
    } else if (p.type === 'flood') {
      if (yes && this.st.money >= p.cost) {
        this.st.money -= p.cost; this.st.stats.sandbags++; this.unlockAch('sandbag');
        this.log('🛟 The sandbags held. The river rose and fell without harm.', 'good');
      } else {
        const before = this.tot.pop; this.flood(); this.recount();
        this.log(`🌊 The water rose over its banks. ${Math.max(0, before - this.tot.pop).toLocaleString()} residents lost their homes. The water will drain in 20 days.`, 'bad');
      }
    }
  }

  checkScenario() {
    const st = this.st, sc = this.scen; if (!sc || st.scen.done) return;
    if (st.milestone >= sc.goal && this.linkCount() >= (sc.links || 0)) {
      st.scen.done = 'won'; st.scen.at = st.day; this.unlockAch('challenge'); if (sc.frost) this.unlockAch('thaw');
      this.msgs.push({ text: `🏁 Challenge complete: ${sc.name}!`, kind: 'scen', at: -1 });
    } else if (st.day >= sc.years * 360) {
      st.scen.done = 'lost'; st.scen.at = st.day;
      this.msgs.push({ text: `⏱️ Time is up on ${sc.name}.`, kind: 'scen', at: -1 });
    }
  }

  // ---------- achievements ----------
  unlockAch(id) {
    if (this.st.ach[id]) return;
    const a = ACHIEVEMENTS.find(x => x.id === id); if (!a) return;
    this.st.ach[id] = this.st.day || 1;
    this.msgs.push({ text: `🏆 ${a.name}: ${a.desc}`, kind: 'ach', at: -1 });
  }
  checkAch() {
    const st = this.st, t = this.tot;
    if (t.pop > 0) this.unlockAch('home');
    for (const m of [1, 2, 4, 5, 7, 9]) if (st.milestone >= m) this.unlockAch('m' + m);
    if (t.pop >= 500 && this.unemp < 0.03) this.unlockAch('employ');
    if (t.pop >= 1000 && st.hap >= 85) this.unlockAch('happy');
    if (st.money >= 100000) this.unlockAch('rich');
    const y = Math.floor(st.day / 360); if (y >= 10) this.unlockAch('decade'); if (y >= 50) this.unlockAch('fifty');
    if (this.util.pD >= 1000 && !this.util.coal) this.unlockAch('green');
    if (t.pop >= 2000) { const r = t.rCov; if (['park', 'edu', 'health', 'fire', 'police', 'transit'].every(c => r[c] >= 0.9)) this.unlockAch('served'); }
    if (t.pop >= 10000 && this.jams === 0) this.unlockAch('flow');
  }

  // ---------- offline catch-up ----------
  fastForward(months) {
    const st = this.st;
    const before = { pop: this.tot.pop, money: st.money, day: st.day, m: st.milestone };
    this.offline = true;
    if (st.fires.length) this.putOut(st.fires.length, false);
    const days = months * DAYS_PER_MONTH;
    for (let d = 0; d < days; d++) this.tick();
    this.offline = false;
    return { months, pop: this.tot.pop - before.pop, money: st.money - before.money, milestones: st.milestone - before.m };
  }
}

export function migrate(obj) {
  if (!obj || obj.id !== GAME_ID) throw new Error('Not a Little Town save');
  // v1 is the first format; later versions add fields here with defaults.
  obj.stats = Object.assign({ firesOut: 0, roadsBuilt: 0, festivals: 0, storms: 0, peakPop: 0, crews: 0, repairs: 0, sandbags: 0, lost: 0 }, obj.stats || {});
  if (obj.scen === undefined) obj.scen = null;
  obj.fires = obj.fires || []; if (obj.flood === undefined) obj.flood = null; if (obj.disasters == null) obj.disasters = true;
  obj.effects = obj.effects || []; obj.news = obj.news || []; obj.hist = obj.hist || []; obj.ach = obj.ach || {};
  obj.tax = Object.assign({ r: 9, c: 9, i: 9 }, obj.tax || {});
  if (obj.loan == null) obj.loan = 0;
  if (obj.imm == null) obj.imm = 150;
  if (!obj.trade) obj.trade = { p: true, w: true };
  return obj;
}
