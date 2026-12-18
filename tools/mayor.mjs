// Headless simulated mayor. Plays Little Town by checking in once a month like a steady player,
// and logs when each milestone lands. Usage: node tools/mayor.mjs [seed] [years] [--quiet]
import { Sim } from '../src/sim.js';
import * as DATA from '../src/data.js';
import { DAY_MS_1X, MAP_W, MAP_H, PLOT, PLOTS_X, K, Z, T, BUILDINGS, MILESTONES, ACHIEVEMENTS, plotPrice } from '../src/data.js';

const SP = 5; // road grid spacing: every lot is within 2 tiles of a road

export class Mayor {
  constructor(sim) { this.s = sim; this.done = new Set(); }
  isGridRoad(x, y) { return x % SP === 2 || y % SP === 2; }
  developPlots() {
    const s = this.s;
    for (let p = 0; p < 16; p++) {
      if (!s.st.plots[p] || this.done.has(p)) continue;
      const px = (p % PLOTS_X) * PLOT, py = Math.floor(p / PLOTS_X) * PLOT;
      const tiles = [];
      for (let y = py; y < py + PLOT; y++) for (let x = px; x < px + PLOT; x++) if (this.isGridRoad(x, y) && s.roadCost(x, y) > 0) tiles.push([x, y]);
      const c = s.buildRoads(tiles, true);
      if (c.cost <= s.st.money - 500 || c.n === 0) { if (c.n) s.buildRoads(tiles); this.done.add(p); }
    }
  }
  freeTiles(fn) { // owned, empty, buildable non-road tiles
    const s = this.s, out = [];
    for (let y = 0; y < MAP_H; y++) for (let x = 0; x < MAP_W; x++) {
      if (!s.owned(x, y) || this.isGridRoad(x, y)) continue;
      const i = s.idx(x, y); if (s.kind[i] !== K.EMPTY || s.terrain[i] === T.WATER) continue;
      if (s.acc[i] < 0 && !this.nearRoad(x, y)) continue;
      if (!fn || fn(x, y, i)) out.push([x, y, i]);
    }
    return out;
  }
  nearRoad(x, y) { const s = this.s; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [2, 0], [-2, 0], [0, 2], [0, -2]]) { const xx = x + dx, yy = y + dy; if (s.inb(xx, yy) && s.kind[s.idx(xx, yy)] === K.ROAD) return true; } return false; }
  zoneSome(z, count) {
    const s = this.s;
    let free = this.freeTiles();
    if (!free.length) return 0;
    // score tiles: homes like land value and dislike workshops; workshops cluster far from homes
    const rTiles = [], iTiles = [];
    for (const i of s.zoneList) { if (s.zone[i] === Z.R) rTiles.push(i); if (s.zone[i] === Z.I) iTiles.push(i); }
    const near = (x, y, list, r) => { let n = 0; for (const j of list) { const dx = (j % MAP_W) - x, dy = ((j / MAP_W) | 0) - y; if (dx * dx + dy * dy <= r * r) n++; } return n; };
    const score = ([x, y, i]) => {
      if (z === Z.I) return -near(x, y, rTiles, 6) * 3 + near(x, y, iTiles, 4) * 2 + (y > 40 ? 3 : 0) - Math.abs(x - 50) * 0.05;
      if (z === Z.R) return s.lv[i] - near(x, y, iTiles, 6) * 4 + near(x, y, rTiles, 3);
      return s.lv[i] * 0.5 + near(x, y, rTiles, 5) - near(x, y, iTiles, 3);
    };
    free = free.map(t => [t, score(t)]).sort((a, b) => b[1] - a[1]).slice(0, count).map(a => a[0]);
    const res = s.zoneRect(free.map(([x, y]) => [x, y]), z);
    return res.ok ? res.n : 0;
  }
  place(type, pref, minScore = -1e9) {
    const s = this.s, d = BUILDINGS[type];
    if (!s.unlocked(type) || s.st.money < d.cost + 300) return false;
    let best = null, bs = -1e9;
    for (let y = 0; y < MAP_H; y++) for (let x = 0; x < MAP_W; x++) {
      if (!s.owned(x, y)) continue;
      const c = s.canPlace(type, x, y); if (!c.ok) continue;
      // must touch a road
      let road = false;
      for (let dy = -1; dy <= d.size && !road; dy++) for (let dx = -1; dx <= d.size; dx++) {
        if ((dx < 0 || dx >= d.size) && (dy < 0 || dy >= d.size)) continue;
        const xx = x + dx, yy = y + dy; if (s.inb(xx, yy) && s.kind[s.idx(xx, yy)] === K.ROAD) { road = true; break; }
      }
      if (!road) continue;
      const sc = pref(x, y);
      if (sc < minScore) continue;
      if (sc > bs) { bs = sc; best = [x, y]; }
    }
    if (!best) return false;
    return s.placeBuilding(type, best[0], best[1]).ok;
  }
  uncoveredCentroid(cov) {
    const s = this.s; let sx = 0, sy = 0, n = 0, list = [];
    for (const i of s.zoneList) if (s.zone[i] === Z.R && s.lvl[i] > 0 && !s.cov[cov][i]) list.push(i);
    if (list.length < 6) return null;
    // densest uncovered spot: pick a random sample and the tile with most uncovered neighbours
    let best = null, bn = -1;
    for (let k = 0; k < Math.min(40, list.length); k++) {
      const i = list[(k * 7919) % list.length], x = i % MAP_W, y = (i / MAP_W) | 0;
      let c = 0; for (const j of list) { const dx = (j % MAP_W) - x, dy = ((j / MAP_W) | 0) - y; if (dx * dx + dy * dy < 49) c++; }
      if (c > bn) { bn = c; best = [x, y]; }
    }
    return best;
  }
  buyLand(force) {
    const s = this.s, st = s.st;

    if (st.plotAllow > 0) {
      const freeLand = this.freeTiles().length;
      const price = plotPrice(st.plots.reduce((a, b) => a + b, 0));
      if (force || st.money > price + 2000 && (freeLand < 60 || (TRADE && (st.linked || []).some(l => !l)))) {
        // TRADE=1 (or a scenario that needs links): prefer plots on a map edge whose town is not linked yet
        const edgesOf = p => { const px = p % PLOTS_X, py = Math.floor(p / PLOTS_X), e = []; if (py === 0) e.push(0); if (px === PLOTS_X - 1) e.push(1); if (py === PLOTS_X - 1) e.push(2); if (px === 0) e.push(3); return e; };
        const held = new Set(); for (let q = 0; q < 16; q++) if (st.plots[q]) edgesOf(q).forEach(e => held.add(e));
        const want = p => !TRADE ? 0 : edgesOf(p).some(e => !(st.linked || [])[e] && !held.has(e)) ? 2 : 0;
        const opts = []; for (let p = 0; p < 16; p++) if (s.plotBuyable(p).ok) opts.push(p);
        opts.sort((a, b) => want(b) - want(a) || a - b);
        if (TRADE && !opts.some(want) && opts.length) { // step toward the south edge through the middle row
          const mid = opts.find(p => Math.floor(p / PLOTS_X) === 2); if (mid != null) opts.unshift(mid);
        }
        if (opts.length) s.buyPlot(opts[0]);
      }
    }
  }
  month() {
    const s = this.s, st = s.st;
    if (st.pending) s.resolvePending(st.money > st.pending.cost * 4);
    this.developPlots();
    // TRADE: save up for an edge plot whose town is not linked yet, before other spending (utilities still go first)
    let saving = false;
    if (TRADE && st.plotAllow > 0 && (st.linked || []).some(l => !l)) {
      const price = plotPrice(st.plots.reduce((a, b) => a + b, 0));
      if (st.money > price + 800) this.buyLand(true); else saving = st.day > 360;
    }
    const u = s.util;
    // like a player: borrow for a power plant when short and broke, repay when comfortable
    if (u.pS < u.pD && st.money < BUILDINGS.wind.cost + 600) s.borrow(BUILDINGS.wind.cost + 600 - Math.max(0, Math.floor(st.money)));
    if (st.loan > 0 && st.money > 20000) s.repay(st.money - 15000);
    // utilities
    if (u.pS < u.pD * 1.2 + 8) {
      const t = ['fusion', 'solar', 'coal', 'wind'].find(t => s.unlocked(t) && st.money > BUILDINGS[t].cost + 500 && (t !== 'wind' || !s.unlocked('coal') || st.money < 4000));
      if (t && !this.place(t, (x, y) => (t === 'coal' ? y : 0) - Math.abs(x - 32) * 0.01)) this.place('wind', () => 0);
    }
    if (u.wS < u.wD * 1.2 + 8) {
      for (const t of ['treatment', 'pump', 'tower']) if (s.unlocked(t) && st.money > BUILDINGS[t].cost + 300 && this.place(t, (x, y) => -s.lv[s.idx(x, y)])) break;
    }
    // zoning on demand
    const free = z => s.zoneList.filter(i => s.zone[i] === z && s.lvl[i] === 0 && s.acc[i] >= 0 && !s.burn[i]).length;
    const dm = s.demand;
    if (dm.r > 0.02 && free(Z.R) < 12) this.zoneSome(Z.R, 16);
    if (dm.c > 0.02 && free(Z.C) < 6) this.zoneSome(Z.C, 8);
    if (dm.i > 0.02 && free(Z.I) < 8) this.zoneSome(Z.I, 12);
    if (saving) return; // zoning is cheap and keeps the town growing; everything else waits for the plot
    // services where homes lack coverage
    const svc = [['park', 'plaza'], ['school', 'highschool', 'university'], ['clinic', 'hospital'], ['fire', 'firehq'], ['police', 'policehq'], ['bus', 'metro']];
    const covOf = { park: 'park', school: 'edu', clinic: 'health', fire: 'fire', police: 'police', bus: 'transit' };
    for (const group of svc) {
      const cov = covOf[group[0]];
      if (!s.unlocked(group[0])) continue;
      const c = this.uncoveredCentroid(cov); if (!c) continue;
      const t = [...group].reverse().find(t => s.unlocked(t) && st.money > BUILDINGS[t].cost * 2.5 + 1000) || (st.money > BUILDINGS[group[0]].cost + 800 ? group[0] : null);
      if (!t) continue;
      const rr = BUILDINGS[t].r * 0.6;
      if (this.place(t, (x, y) => -((x - c[0]) ** 2 + (y - c[1]) ** 2), -rr * rr)) { s.recalc(); }
    }
    // land
    this.buyLand(false);
    // traffic: widen jammed roads into avenues
    if (s.avenueUnlocked() && st.money > 3000) {
      const jam = []; for (let i = 0; i < MAP_W * MAP_H; i++) if (s.kind[i] === K.ROAD && !s.rlv[i] && s.cong[i] > 1.1) jam.push([i % MAP_W, (i / MAP_W) | 0]);
      if (jam.length) { const c = s.buildRoads(jam, true, 1); if (c.cost < st.money - 2000) s.buildRoads(jam, false, 1); }
    }
    // transit: a train station once a neighbour is linked (a second from Large City)
    const trains = st.blds.filter(b => b.t === 'train').length;
    if (s.unlocked('train') && s.trade.links.some(l => l >= 0) && trains < (st.milestone >= 6 ? 2 : 1) && st.money > BUILDINGS.train.cost * 2) { if (this.place('train', (x, y) => s.lv[s.idx(x, y)])) s.recalc(); }
    // landmarks
    for (const t of ['stadium', 'airport', 'monument', 'cityhall']) if (s.unlocked(t) && !st.blds.some(b => b.t === t) && st.money > BUILDINGS[t].cost * 1.5) this.place(t, (x, y) => s.lv[s.idx(x, y)]);
    // tax: keep the books healthy
    if (st.money < 0 && st.tax.r < 12) { s.setTax('r', st.tax.r + 1); s.setTax('c', st.tax.c + 1); s.setTax('i', st.tax.i + 1); }
    else if (st.money > 30000 && st.tax.r > 9) { s.setTax('r', st.tax.r - 1); s.setTax('c', st.tax.c - 1); s.setTax('i', st.tax.i - 1); }
  }
}

// TUNE='{"GROW":{"every":20},"MILESTONES":{"7":{"pop":20000}}}' patches data objects for experiments
if (process.env.TUNE) { const t = JSON.parse(process.env.TUNE); for (const [k, v] of Object.entries(t)) for (const [kk, vv] of Object.entries(v)) { if (typeof vv === 'object' && vv) Object.assign(DATA[k][kk], vv); else DATA[k][kk] = vv; } }
const RESPOND = process.env.RESPOND !== '0';
const TRADE = process.env.TRADE === '1' || !!(DATA.SCENARIOS.find(x => x.id === process.env.SCEN) || {}).links;
export function run(seed = 7, years = 120, quiet = false) {
  const s = Sim.create(seed, undefined, process.env.SCEN);
  const m = new Mayor(s);
  const rows = [];
  for (let mo = 0; mo < years * 12; mo++) {
    m.month();
    for (let d = 0; d < 30; d++) {
      s.tick();
      // a player who reacts within a few days of a fire alert (RESPOND=0 for one who never does)
      if (RESPOND && s.st.fires.some(f => f.t >= 3)) s.sendCrews();
    }
    if (RESPOND && s.broken().length) s.repairAll();
    s.msgs.length = 0;
    if (!quiet && mo % 24 === 23) {
      const u = s.util;
      console.log(`y${String(Math.floor(s.st.day / 360)).padStart(3)} pop ${String(s.tot.pop).padStart(6)} $${String(Math.round(s.st.money)).padStart(8)} net ${String(Math.round(s.st.last.net)).padStart(6)} hap ${s.st.hap.toFixed(0)} m${s.st.milestone} plots ${s.st.plots.reduce((a, b) => a + b, 0)} dem ${s.demand.r.toFixed(2)}/${s.demand.c.toFixed(2)}/${s.demand.i.toFixed(2)} unemp ${(s.unemp * 100).toFixed(0)}% jams ${s.jams}/${s.roadCount} av ${s.rlv.reduce((a, b) => a + b, 0)} trHap ${(s.hapParts.traffic || 0).toFixed(1)} pw ${u.pS | 0}/${u.pD | 0} wt ${u.wS | 0}/${u.wD | 0} out ${u.outP}/${u.outW} links ${s.trade.links.map(l => l >= 0 ? 1 : 0).join("")} trade +${Math.round(s.st.last.tradeIn || 0)}/-${Math.round(s.st.last.tradeOut || 0)} fares ${Math.round(s.st.last.fares || 0)} comm ${s.st.last.comm || 0}`);
    }
    if (s.st.milestone >= MILESTONES.length - 1 && rows.length === 0) rows.push(mo);
  }
  const times = Object.entries(s.st.mTimes || {}).map(([k, d]) => ({ m: MILESTONES[k].name, year: +(d / 360).toFixed(1), min1x: +(d * DAY_MS_1X / 60000).toFixed(0), min2x: +(d * DAY_MS_1X / 120000).toFixed(0), min3x: +(d * DAY_MS_1X / 180000).toFixed(0) }));
  return { s, times, ach: Object.keys(s.st.ach).length };
}

if (import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/')}` || process.argv[1].endsWith('mayor.mjs')) {
  const seed = +(process.argv[2] || 7), years = +(process.argv[3] || 120), quiet = process.argv.includes('--quiet');
  const t0 = Date.now();
  const r = run(seed, years, quiet);
  console.table(r.times);
  console.log(`achievements ${r.ach}/${ACHIEVEMENTS.length}: ${Object.keys(r.s.st.ach).join(', ')}`);
  const ss = r.s.st.stats; console.log(`disasters: fires out ${ss.firesOut}, crews ${ss.crews}, buildings lost to fire ${ss.lost}, repairs ${ss.repairs}, sandbags ${ss.sandbags}, storms ${ss.storms}`);
  if (r.s.st.scen) console.log(`scenario ${r.s.st.scen.id}: ${r.s.st.scen.done} at year ${(r.s.st.scen.at / 360).toFixed(1)}`);
  console.log(`sim ${years}y in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
}
