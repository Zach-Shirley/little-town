// Little Town: game shell, input and UI.
import { Sim } from './sim.js';
import { Renderer, TILE } from './render.js';
import { sfx, setMuted, isMuted, unlockAudio } from './audio.js';
import {
  SAVE_KEY, SETTINGS_KEY, DAY_MS_1X, DAYS_PER_MONTH, MONTHS, MAP_W, MAP_H, PLOT, PLOTS_X, K, Z, T, ZNAME, ZCAP,
  BUILDINGS, BUILDING_ORDER, MILESTONES, ACHIEVEMENTS, COV, SCENARIOS, TRADE, INC, plotPrice,
} from './data.js';

const $ = id => document.getElementById(id);
const OFFLINE_CAP_MONTHS = 12;

// ---------- formatting ----------
export function fmt(n) {
  const a = Math.abs(n), sg = n < 0 ? '-' : '';
  if (a < 10000) return sg + Math.round(a).toLocaleString('en-US');
  const units = [[1e12, 'T'], [1e9, 'B'], [1e6, 'M'], [1e3, 'K']];
  for (const [v, u] of units) if (a >= v) { const x = a / v; return sg + (x >= 100 ? x.toFixed(0) : x >= 10 ? x.toFixed(1) : x.toFixed(2)) + u; }
  return sg + a;
}
const money = n => (n < 0 ? '-$' : '$') + fmt(Math.abs(n));
function townName() {
  const a = ['Maple', 'Willow', 'Brook', 'Stone', 'Fern', 'Elm', 'Clover', 'Amber', 'Cedar', 'Harbor', 'Juniper', 'Meadow', 'Pebble', 'Sunny', 'Robin', 'Hazel'];
  const b = ['field', 'ton', 'haven', 'ford', 'dale', 'wick', 'bury', 'port', 'vale', 'ridge', 'brook', 'stead'];
  return a[(Math.random() * a.length) | 0] + b[(Math.random() * b.length) | 0];
}

// ---------- state ----------
let sim, R, speed = 1, prevSpeed = 1, acc = 0, lastT = performance.now();
let tool = { id: 'inspect' };
let trayOpen = null, overlay = null, infoTile = -1;
let settings = { muted: false, dayNight: true };
try { settings = Object.assign(settings, JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}')); } catch (e) { /* ignore */ }
setMuted(!!settings.muted);
function saveSettings() { try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch (e) { /* ignore */ } }

function save() {
  if (!sim) return;
  try { localStorage.setItem(SAVE_KEY, JSON.stringify({ ts: Date.now(), speed: speed || prevSpeed, paused: speed === 0, state: sim.toJSON() })); } catch (e) { console.warn('save failed', e); }
}
function load() {
  try {
    const raw = localStorage.getItem(SAVE_KEY); if (!raw) return null;
    const w = JSON.parse(raw); const s = Sim.fromJSON(w.state);
    return { sim: s, wrap: w };
  } catch (e) { console.warn('load failed', e); return null; }
}

// ---------- tools ----------
const TOOLS = [
  { id: 'inspect', e: '🔍', n: 'Look', key: 'Escape' },
  { id: 'road', e: '🛣️', n: 'Road', key: 'r' },
  { id: 'avenue', e: '🚦', n: 'Avenue', key: 'u' },
  { id: 'zR', e: '🏠', n: 'Homes', key: 'h', z: Z.R },
  { id: 'zC', e: '🏪', n: 'Shops', key: 's', z: Z.C },
  { id: 'zI', e: '🏭', n: 'Workshops', key: 'w', z: Z.I },
  { id: 'power', e: '⚡', n: 'Power', tray: 'power' },
  { id: 'water', e: '💧', n: 'Water', tray: 'water' },
  { id: 'service', e: '🏫', n: 'Services', tray: 'service' },
  { id: 'landmark', e: '🏛️', n: 'Landmarks', tray: 'landmark' },
  { id: 'bulldoze', e: '🧨', n: 'Clear', key: 'b' },
  { id: 'land', e: '🗺️', n: 'Land', key: 'l' },
  { id: 'view', e: '👁️', n: 'View', tray: 'view', key: 'v' },
  { id: 'budget', e: '💰', n: 'Budget', panel: 'budget' },
  { id: 'goals', e: '🏆', n: 'Goals', panel: 'goals' },
];
function buildToolbar() {
  $('tools').innerHTML = TOOLS.map(t => `<button class="tool" data-tool="${t.id}" title="${t.n}${t.key && t.key.length === 1 ? ` (${t.key.toUpperCase()})` : ''}"><span class="e">${t.e}</span>${t.n}</button>`).join('');
  $('tools').onclick = e => { const b = e.target.closest('.tool'); if (b) { sfx.click(); pickTool(b.dataset.tool); } };
}
function pickTool(id) {
  const t = TOOLS.find(x => x.id === id); if (!t) return;
  if (t.panel) { openPanel(t.panel); return; }
  if (t.tray) {
    if (trayOpen === t.tray) { closeTray(); setTool(t.tray === 'view' ? tool : { id: 'inspect' }); return; }
    openTray(t.tray); return;
  }
  closeTray();
  setTool({ id, z: t.z });
}
function setTool(t) {
  tool = t; R.preview = null; R.landMode = t.id === 'land';
  document.querySelectorAll('.tool').forEach(b => {
    const tb = TOOLS.find(x => x.id === b.dataset.tool);
    const on = (b.dataset.tool === t.id && !(t.id === 'inspect' && trayOpen && trayOpen !== 'view')) || (t.id === 'bld' && tb.tray === BUILDINGS[t.type].cat) || (tb.tray && trayOpen === tb.tray);
    b.classList.toggle('on', !!on);
  });
  if (t.id === 'bld') { const d = BUILDINGS[t.type]; if (d.cov && !overlay) R.overlay = d.cov; }
  else R.overlay = overlay;
  if (t.id !== 'inspect') hideInfo();
  updateTrayCards();
}
function openTray(cat) {
  hideInfo();
  trayOpen = cat; const tr = $('tray'); tr.hidden = false;
  if (cat === 'view') {
    const ovs = [[null, 'None'], ['power', '⚡ Power'], ['water', '💧 Water'], ['lv', '💎 Land value'], ['pol', '🌫️ Pollution'], ['park', '🌳 Parks'], ['edu', '🎒 Education'], ['health', '🩺 Health'], ['fire', '🚒 Fire'], ['police', '🚓 Police'], ['transit', '🚌 Transit'], ['traffic', '🚗 Traffic']];
    tr.innerHTML = ovs.map(([k, n]) => `<button class="ov-b${overlay === k ? ' on' : ''}" data-ov="${k}">${n}</button>`).join('');
    tr.onclick = e => { const b = e.target.closest('.ov-b'); if (!b) return; overlay = b.dataset.ov === 'null' ? null : b.dataset.ov; R.overlay = overlay; sfx.click(); openTray('view'); };
    setTool(tool.id === 'bld' ? { id: 'inspect' } : tool);
    return;
  }
  const list = BUILDING_ORDER.filter(k => BUILDINGS[k].cat === cat);
  const hint = { power: 'Power travels along roads. Place it touching a road.', water: 'Water travels along roads too.', service: 'Services cover the area in their circle.', landmark: 'Big projects with city-wide effects.' }[cat];
  tr.innerHTML = list.map(k => {
    const d = BUILDINGS[k], lock = d.m > sim.st.milestone;
    return `<button class="card-b${lock ? ' lock' : ''}" data-b="${k}" title="${d.desc}"><span class="sz">${d.size}×${d.size}</span><span class="e">${d.icon}</span><b>${d.name}</b><small>${lock ? '🔒 ' + MILESTONES[d.m].name : money(d.cost)}</small></button>`;
  }).join('') + `<div class="tray-hint">${hint}</div>`;
  R.preview = null; R.hover = null;
  tr.onclick = e => {
    const b = e.target.closest('.card-b'); if (!b) return;
    const k = b.dataset.b, d = BUILDINGS[k];
    if (d.m > sim.st.milestone) { toast(`${d.name} unlocks at ${MILESTONES[d.m].name} (${fmt(MILESTONES[d.m].pop)} people).`); sfx.error(); return; }
    sfx.click(); setTool({ id: 'bld', type: k }); showBuildingHelp(k);
  };
  // a building tray shows only its own picks: drop a zone/road tool or another tray's building (and its coverage tint)
  setTool(tool.id === 'bld' && BUILDINGS[tool.type].cat === cat ? tool : { id: 'inspect' });
}
function updateTrayCards() { document.querySelectorAll('.card-b').forEach(b => b.classList.toggle('on', tool.id === 'bld' && tool.type === b.dataset.b)); }
function closeTray() { trayOpen = null; $('tray').hidden = true; }
function showBuildingHelp(k) {
  const d = BUILDINGS[k];
  toast(`${d.icon} ${d.name}: ${d.desc} Upkeep ${money(d.upkeep)}/mo.`, 'info', 3500, 'help');
}

// ---------- input ----------
const pointers = new Map();
let drag = null, pinch = null, hoverTile = null;
function evPos(e) { const r = R.cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }
function setupInput() {
  const cv = R.cv;
  cv.addEventListener('pointerdown', e => {
    unlockAudio();
    cv.setPointerCapture(e.pointerId);
    const p = evPos(e); pointers.set(e.pointerId, p);
    if (pointers.size === 2) {
      drag = null; R.preview = null;
      const [a, b] = [...pointers.values()];
      pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
      return;
    }
    if (pointers.size > 2) return;
    const t = R.toTile(p.x, p.y);
    const pan = e.button === 1 || e.button === 2 || tool.id === 'inspect' || tool.id === 'land';
    drag = { sx: p.x, sy: p.y, lx: p.x, ly: p.y, start: t, cur: t, pan, moved: false, touch: e.pointerType === 'touch' };
    if (!pan) updatePreview();
  });
  cv.addEventListener('pointermove', e => {
    const p = evPos(e);
    if (pointers.has(e.pointerId)) pointers.set(e.pointerId, p);
    if (pinch && pointers.size >= 2) {
      const [a, b] = [...pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      R.cam.x -= (mx - pinch.mx) / R.cam.z; R.cam.y -= (my - pinch.my) / R.cam.z;
      if (pinch.d > 10) R.zoomAt(mx, my, d / pinch.d);
      R.clampCam(); pinch.d = d; pinch.mx = mx; pinch.my = my; return;
    }
    const t = R.toTile(p.x, p.y);
    if (drag) {
      if (Math.hypot(p.x - drag.sx, p.y - drag.sy) > (drag.touch ? 10 : 5)) drag.moved = true;
      if (drag.pan) {
        if (drag.moved) { R.cam.x -= (p.x - drag.lx) / R.cam.z; R.cam.y -= (p.y - drag.ly) / R.cam.z; R.clampCam(); }
      } else if (t.x !== drag.cur.x || t.y !== drag.cur.y) { drag.cur = t; updatePreview(); }
      drag.lx = p.x; drag.ly = p.y;
    } else if (e.pointerType === 'mouse') {
      hoverTile = t; updateHover();
    }
  });
  const end = e => {
    pointers.delete(e.pointerId);
    if (pinch) { if (pointers.size < 2) pinch = null; drag = null; return; }
    if (!drag) return;
    const d = drag; drag = null;
    if (e.type === 'pointercancel') { R.preview = null; return; }
    if (d.pan) {
      if (!d.moved && e.button !== 2 && e.button !== 1) {
        if (tool.id === 'land') clickLand(d.start); else inspect(d.start.x, d.start.y);
      }
      return;
    }
    commit(d);
  };
  cv.addEventListener('pointerup', end);
  cv.addEventListener('pointercancel', end);
  cv.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse' && !drag) { hoverTile = null; R.hover = null; if (tool.id !== 'inspect') R.preview = null; } });
  // a finger never hovers: drop any leftover price tag once the touch ends
  cv.addEventListener('pointerup', e => { if (e.pointerType !== 'mouse' && tool.id !== 'inspect' && pointers.size === 0) { R.preview = null; R.hover = null; } });
  cv.addEventListener('contextmenu', e => e.preventDefault());
  cv.addEventListener('wheel', e => { e.preventDefault(); const p = evPos(e); R.zoomAt(p.x, p.y, Math.exp(-e.deltaY * 0.0015)); }, { passive: false });
  const topH = () => document.documentElement.style.setProperty('--toph', $('top').offsetHeight + 'px');
  topH();
  addEventListener('resize', () => { R.resize(); topH(); });
  addEventListener('keydown', e => {
    if (e.target.tagName === 'INPUT') return;
    if (!$('modal').hidden) { if (e.key === 'Escape' && !blocking()) closeModal(); return; }
    const k = e.key.toLowerCase();
    if (k === ' ') { e.preventDefault(); setSpeed(speed === 0 ? (prevSpeed || 1) : 0); return; }
    if (k === '1' || k === '2' || k === '3') { setSpeed(+k); return; }
    if (k === 'm') { toggleMute(); return; }
    if (k === 'escape') { closeTray(); setTool({ id: 'inspect' }); hideInfo(); return; }
    if (k === '+' || k === '=') { R.zoomAt(R.w / 2, R.h / 2, 1.2); return; }
    if (k === '-') { R.zoomAt(R.w / 2, R.h / 2, 1 / 1.2); return; }
    const pan = 60 / R.cam.z;
    if (k === 'arrowleft' || k === 'a') { R.cam.x -= pan; R.clampCam(); return; }
    if (k === 'arrowright' || k === 'd') { R.cam.x += pan; R.clampCam(); return; }
    if (k === 'arrowup') { R.cam.y -= pan; R.clampCam(); return; }
    if (k === 'arrowdown') { R.cam.y += pan; R.clampCam(); return; }
    const t = TOOLS.find(x => x.key === k); if (t) pickTool(t.id);
  });
}
function updateHover() {
  if (!hoverTile) return;
  if (tool.id === 'bld') { R.hover = { x: hoverTile.x, y: hoverTile.y, size: BUILDINGS[tool.type].size }; drag = null; updatePreview(hoverTile); return; }
  R.hover = tool.id === 'land' ? null : { x: hoverTile.x, y: hoverTile.y, size: 1 };
  if (tool.id !== 'inspect' && tool.id !== 'land') { const pv = previewFor(hoverTile, hoverTile); R.preview = pv ? { ...pv, label: null } : null; }
}
function previewFor(a, b) {
  if (tool.id === 'road' || tool.id === 'avenue') {
    const lv = tool.id === 'avenue' ? 1 : 0;
    const path = sim.roadPath(a.x, a.y, b.x, b.y).filter(([x, y]) => sim.inb(x, y));
    const c = sim.buildRoads(path, true, lv);
    if (c.msg) return { tiles: path, ok: false, label: c.msg, labelAt: [b.x, b.y] };
    const tiles = path.filter(([x, y]) => sim.roadCost(x, y, lv) >= 0);
    const bad = path.filter(([x, y]) => sim.roadCost(x, y, lv) < 0);
    const label = c.n ? money(c.cost) + (bad.length ? ` · ${bad.length} blocked` : '') : (bad.length ? 'Blocked' : null);
    return { tiles, bad, ok: c.ok || (c.n === 0 && tiles.length > 0), label, labelAt: [b.x, b.y], color: 'rgba(90,100,115,0.6)' };
  }
  if (tool.z) {
    const rect = sim.rectTiles(a.x, a.y, b.x, b.y); const c = sim.zoneRect(rect, tool.z, true);
    const tiles = rect.filter(([x, y]) => sim.zoneCost(x, y, tool.z) >= 0);
    const col = { 1: 'rgba(111,207,120,0.45)', 2: 'rgba(95,168,240,0.45)', 3: 'rgba(242,180,90,0.5)' }[tool.z];
    return { tiles, ok: c.ok || c.n === 0, label: c.n ? `${c.n} lots · ${money(c.cost)}` : null, labelAt: [b.x, b.y], color: col };
  }
  if (tool.id === 'bulldoze') {
    const rect = sim.rectTiles(a.x, a.y, b.x, b.y); const c = sim.bulldozeTiles(rect, true);
    return { tiles: rect, ok: true, label: c.n ? (c.cost ? `Clear · ${money(c.cost)}` : 'Clear') : null, labelAt: [b.x, b.y], color: 'rgba(255,120,80,0.35)' };
  }
  if (tool.id === 'bld') {
    const d = BUILDINGS[tool.type], tiles = [];
    for (let dy = 0; dy < d.size; dy++) for (let dx = 0; dx < d.size; dx++) tiles.push([b.x + dx, b.y + dy]);
    const c = sim.canPlace(tool.type, b.x, b.y);
    let road = false;
    for (let dy = -1; dy <= d.size && !road; dy++) for (let dx = -1; dx <= d.size; dx++) {
      if ((dx < 0 || dx >= d.size) && (dy < 0 || dy >= d.size)) continue;
      const xx = b.x + dx, yy = b.y + dy; if (sim.inb(xx, yy) && sim.kind[sim.idx(xx, yy)] === K.ROAD) { road = true; break; }
    }
    let link = true;
    if (d.train && road) { if (sim.dirty) sim.recalc(); link = false; for (let dy = -1; dy <= d.size && !link; dy++) for (let dx = -1; dx <= d.size; dx++) { const xx = b.x + dx, yy = b.y + dy; if (sim.inb(xx, yy) && sim.kind[sim.idx(xx, yy)] === K.ROAD && sim.comp[sim.idx(xx, yy)] >= 0 && sim.trade.links.includes(sim.comp[sim.idx(xx, yy)])) { link = true; break; } } }
    return { tiles, ok: c.ok, warn: c.ok && (!road || !link), label: c.ok ? money(c.cost) + (road ? (link ? '' : ' · road not linked to a neighbour') : ' · needs a road!') : c.msg, labelAt: [b.x, b.y], color: 'rgba(120,230,160,0.5)', radius: d.r, cx: b.x + d.size / 2, cy: b.y + d.size / 2 };
  }
  return null;
}
function updatePreview(single) {
  if (single) { R.preview = previewFor(single, single); return; }
  if (!drag) return;
  R.preview = tool.id === 'bld' ? previewFor(drag.cur, drag.cur) : previewFor(drag.start, drag.cur);
}
function commit(d) {
  R.preview = null;
  let r = null;
  let gaps = 0;
  if (tool.id === 'road' || tool.id === 'avenue') {
    const lv = tool.id === 'avenue' ? 1 : 0;
    gaps = sim.roadPath(d.start.x, d.start.y, d.cur.x, d.cur.y).filter(([x, y]) => sim.inb(x, y) && sim.roadCost(x, y, lv) < 0).length;
  }
  if (tool.id === 'road' || tool.id === 'avenue') { r = sim.buildRoads(sim.roadPath(d.start.x, d.start.y, d.cur.x, d.cur.y).filter(([x, y]) => sim.inb(x, y)), false, tool.id === 'avenue' ? 1 : 0); if (r.ok) sfx.road(); }
  else if (tool.z) { r = sim.zoneRect(sim.rectTiles(d.start.x, d.start.y, d.cur.x, d.cur.y), tool.z); if (r.ok) sfx.zone(); }
  else if (tool.id === 'bulldoze') { r = sim.bulldozeTiles(sim.rectTiles(d.start.x, d.start.y, d.cur.x, d.cur.y)); if (r.ok) { sfx.bulldoze(); if (r.refund) toast(`↩️ Refunded ${money(r.refund)}: built this month.`, 'good', 2500, 'refund'); } }
  else if (tool.id === 'bld') {
    r = sim.placeBuilding(tool.type, d.cur.x, d.cur.y);
    if (r.ok) { sfx.build(); sim.recalc(); const n = sim.st.blds.length - 1; if (sim.bAcc[n] < 0) toast(`${BUILDINGS[tool.type].name} is not touching a road, so it does nothing. Clear it this month for a full refund, or run a road to it.`, 'bad', 5000, 'noroad'); }
  }
  if (r && !r.ok && r.msg) { toast(r.msg, 'bad', 1800, 'err'); sfx.error(); }
  if (r && r.ok && gaps) toast(`🚧 ${gaps} road tile${gaps > 1 ? 's were' : ' was'} skipped: a building, grown lot or land you don't own is in the way, so the road has a gap.`, 'bad', 4000, 'gap');
  if (r && r.ok) { R.forceRefresh = true; refreshTutorial(); }
  updateHover();
}
function clickLand(t) {
  if (!sim.inb(t.x, t.y)) return;
  const p = sim.plotOf(t.x, t.y);
  if (sim.st.plots[p]) { toast('You own this land.'); return; }
  const c = sim.plotBuyable(p);
  const poor = !c.ok && c.price && sim.st.plotAllow > 0 && c.price > sim.st.money;
  if (!c.ok && !poor) { toast(c.msg, 'bad'); sfx.error(); return; }
  const st = sim.st, owned = st.plots.reduce((a, b) => a + b, 0), left = st.money - c.price;
  let afford = 0, cash = st.money;
  for (let k = 0; k < st.plotAllow; k++) { const pr = plotPrice(owned + k); if (pr > cash) break; cash -= pr; afford++; }
  const allowTxt = `You may buy ${st.plotAllow} more plot${st.plotAllow > 1 ? 's' : ''} before the next milestone`;
  const nextTxt = st.plotAllow > 1 ? ` The one after costs ${money(plotPrice(owned + 1))}.` : '';
  const body = poor
    ? `<p>This 16×16 plot costs <b>${money(c.price)}</b>, but you have <b>${money(st.money)}</b>. You are <b class="neg">${money(c.price - st.money)}</b> short.</p><p class="dim">${allowTxt}. Save up, then tap the plot again.</p>`
    : `<p>Buy this 16×16 plot for <b>${money(c.price)}</b>? You have <b>${money(st.money)}</b>, so <b>${money(left)}</b> is left after buying.</p><p class="dim">${allowTxt}${st.plotAllow > 1 ? `; you can afford ${afford} of them now` : ''}.${nextTxt}</p>`;
  modal(`<h2>Buy land</h2>${body}
    <div class="btns">${poor ? '' : `<button class="btn pri" id="m-yes">Buy for ${money(c.price)}</button>`}<button class="btn" id="m-no">${poor ? 'OK' : 'Cancel'}</button></div>`);
  if (poor) sfx.error();
  else $('m-yes').onclick = () => { const r = sim.buyPlot(p); closeModal(); if (r.ok) sfx.land(); else toast(r.msg, 'bad'); };
  $('m-no').onclick = closeModal;
}

// ---------- inspector ----------
function inspect(x, y) {
  if (!sim.inb(x, y)) { hideInfo(); return; }
  infoTile = sim.idx(x, y); renderInfo(); sfx.click();
}
let lastAlerts = '';
// short of power (or paying a power town for it) and too broke to build a turbine: how much a loan should be
// the cheapest unlocked plant that covers the shortfall, if the town can pay for it (wind otherwise)
function plantFor(need) {
  const st = sim.st, w = BUILDINGS.wind;
  if (need <= 4 * w.power) return st.money >= w.cost ? 'wind' : null;
  const ok = ['coal', 'solar', 'fusion'].filter(t => st.milestone >= BUILDINGS[t].m && st.money >= BUILDINGS[t].cost);
  const covers = ok.find(t => BUILDINGS[t].power >= need); if (covers) return covers; // cheapest that covers it
  const big = ['fusion', 'solar', 'coal'].find(t => ok.includes(t)); if (big) return big; // else the strongest, clean first
  return st.money >= w.cost ? 'wind' : null;
}
// when the owned land is nearly built over and plots can be bought, say so up front
function landNudge() {
  const st = sim.st; if (st.plotAllow <= 0 || sim.tot.pop < 50) return '';
  let free = 0;
  for (let i = 0; i < MAP_W * MAP_H; i++) if (sim.kind[i] === K.EMPTY && sim.owned(i % MAP_W, (i / MAP_W) | 0)) free++;
  const emptyLots = sim.zoneList.some(i => sim.lvl[i] === 0 && sim.acc[i] >= 0 && !sim.burn[i]);
  if (free > 60 || emptyLots) return '';
  return `<button data-act="land">🗺️ Your land is nearly full (${free} free tiles) · Buy one of ${st.plotAllow} plot${st.plotAllow > 1 ? 's' : ''} to keep growing</button>`;
}
// few newcomers: say which lever fits. A lower home tax draws people but costs money (the simulated mayor grows slower
// with it when cash is tight), so it is suggested only with cash to spare; otherwise new jobs are the cheap lever.
function taxHint() {
  const st = sim.st, u = sim.util, tr = st.tax.r;
  if (sim.tot.pop < 80 || st.day < 60 || sim.demand.r >= 0.25 || sim.unemp > 0.1 || u.outP > 0 || u.outW > 0 || st.money < 0) return '';
  if (tr > 5 && st.money >= 8000 && st.last && st.last.net > 0) {
    const per = perHomeTax();
    return `<button class="hint" data-act="tax">🏠 Few people want to move in. With cash to spare, lower the home tax (now ${tr}%) to draw more. Each 1% costs about ${money(per)}/mo</button>`;
  }
  if (sim.demand.c > 0.15 || sim.demand.i > 0.15) return `🏠 Few people want to move in. New jobs draw them: zone ${sim.demand.c >= sim.demand.i ? '🏪 Shops' : '🏭 Workshops'}`;
  return '';
}
// what 1% of home tax brings in each month, from today's population (same formula as the monthly budget)
const perHomeTax = () => Math.max(1, Math.round(sim.tot.pop / 100 * INC.r * (1 + sim.landmarks().tax)));
// the free spot touching a road nearest the middle of the screen, for a building of type t
function spotFor(t) {
  const d = BUILDINGS[t], sz = d.size, cx = R.cam.x / TILE, cy = R.cam.y / TILE; let best = null, bd = 1e9;
  for (let y = 0; y <= MAP_H - sz; y++) for (let x = 0; x <= MAP_W - sz; x++) {
    const dd = (x + sz / 2 - cx) ** 2 + (y + sz / 2 - cy) ** 2; if (dd >= bd || !sim.canPlace(t, x, y).ok) continue;
    let road = false;
    for (let dy = -1; dy <= sz && !road; dy++) for (let dx = -1; dx <= sz; dx++) { if ((dx < 0 || dx >= sz) && (dy < 0 || dy >= sz)) continue; const xx = x + dx, yy = y + dy; if (sim.inb(xx, yy) && sim.kind[sim.idx(xx, yy)] === K.ROAD) { road = true; break; } }
    if (road) { best = [x, y]; bd = dd; }
  }
  return best;
}
let noRoadAt = 0;
function powerLoan() {
  const st = sim.st, u = sim.util, w = BUILDINGS.wind;
  const lackP = u.outP > 0 || u.pD > u.pS + 1 || (sim.trade && sim.trade.pBuy > 0) || (u.smallOut >= 6 && u.pS < u.pD + 1);
  if (!lackP || sim.tot.pop < 20) return null;
  const n = Math.min(4, Math.max(1, Math.ceil((u.pD - u.pS + 5) / w.power))), cost = n * w.cost + 400;
  if (st.money >= cost) return null;
  const want = Math.max(1000, Math.ceil((cost - st.money) / 500) * 500);
  return sim.maxLoan() - st.loan >= want ? { amt: want, n } : null;
}
function respond(kind) {
  if (kind === 'loan') {
    const pl = powerLoan(); if (!pl) return;
    const r = sim.borrow(pl.amt); if (!r.ok) { toast(r.msg, 'bad'); return; }
    sfx.coin(); setTool({ id: 'bld', type: 'wind' });
    toast(`Borrowed ${money(r.amount)}. Place ${pl.n > 1 ? pl.n + ' 🌬️ Wind Turbines' : 'the 🌬️ Wind Turbine'} touching a road; repay the loan in 💰 Budget when you can.`, 'good', 4500);
    lastAlerts = ''; return;
  }
  if (kind === 'power') { const need = Math.ceil(sim.util.pD - sim.util.pS), t = plantFor(need); if (t) { setTool({ id: 'bld', type: t }); const at = spotFor(t); if (at) { R.cam.x = (at[0] + BUILDINGS[t].size / 2) * TILE; R.cam.y = (at[1] + BUILDINGS[t].size / 2) * TILE; R.clampCam(); R.hover = { x: at[0], y: at[1], size: BUILDINGS[t].size }; } toast(`Place the ${BUILDINGS[t].icon} ${BUILDINGS[t].name} touching a road${at ? ': here is a free spot' : ''}.`, 'info', 3500); } return; }
  if (kind === 'fest-y' || kind === 'fest-n') { if (sim.st.pending && sim.st.pending.type === 'festival') { sim.resolvePending(kind === 'fest-y'); if (kind === 'fest-y') sfx.coin(); } lastAlerts = ''; drainMsgs(); return; }
  if (kind === 'tax') { openPanel('budget'); return; }
  if (kind === 'land') { if (trayOpen) closeTray(); setTool({ id: 'land' }); toast('Tap a plot next to your town to buy it.', 'info', 3000); return; }
  if (kind === 'noroad') {
    const list = sim.st.blds.filter((b, n) => sim.bAcc[n] < 0); if (!list.length) return;
    const b = list[noRoadAt++ % list.length], sz = BUILDINGS[b.t].size;
    R.cam.x = (b.x + sz / 2) * TILE; R.cam.y = (b.y + sz / 2) * TILE; R.clampCam(); inspect(b.x, b.y); return;
  }
  if (kind === 'fire') { if (sim.sendCrews()) sfx.build(); }
  else if (kind === 'fix') { if (sim.repairAll()) sfx.build(); }
  else if (kind === 'trade') { openPanel('budget'); const h = [...document.querySelectorAll('#modal h3')].find(x => x.textContent === 'Neighbours'); if (h) h.scrollIntoView({ block: 'start' }); return; }
  R.forceRefresh = true; drainMsgs(); if (infoTile >= 0) renderInfo();
}
$('alerts').addEventListener('click', e => { const b = e.target.closest('button[data-act]'); if (!b) return; respond(b.dataset.act); });
function hideInfo() { infoTile = -1; $('info').hidden = true; R.hover = null; if (tool.id === 'inspect') R.preview = null; }
function renderInfo() {
  const i = infoTile; if (i < 0) return;
  const x = i % MAP_W, y = Math.floor(i / MAP_W), k = sim.kind[i];
  const row = (a, b) => `<div class="row"><span>${a}</span><span>${b}</span></div>`;
  const yesno = v => v ? '✅' : '❌';
  let h = '', title = '', note = '', ok = false, act = '';
  const covs = COV.filter(c => sim.cov[c][i]).map(c => ({ park: '🌳', edu: '🎒', health: '🩺', fire: '🚒', police: '🚓', transit: '🚌' })[c]).join(' ') || '—';
  if (!sim.owned(x, y)) { title = 'Land for sale'; h = row('Plot', `#${sim.plotOf(x, y) + 1}`); note = 'Use the 🗺️ Land tool to buy plots next to your town.'; }
  else if (k === K.ZONE) {
    const z = sim.zone[i], L = sim.lvl[i];
    title = `${['', '🏠', '🏪', '🏭'][z]} ${L ? (sim.burn[i] ? 'Burned lot' : `${ZNAME[z]} · level ${L}`) : `Empty ${ZNAME[z].toLowerCase()} lot`}`;
    h += row(z === Z.R ? 'Residents' : 'Jobs', ZCAP[z][L]);
    if (L) h += row('Power / Water', `${yesno(sim.pow[i])} ${yesno(sim.wat[i])}`);
    h += row('Road access', yesno(sim.acc[i] >= 0)) + row('Land value', sim.lv[i]) + row('Pollution', Math.round(sim.pol[i])) + row('Covered by', covs);
    note = sim.growthBlocker(i); ok = note === 'Growing.' || note === 'Fully grown.';
    if (sim.onFire[i]) { title = '🔥 On fire!'; note = `Burning. It will be lost unless a crew puts it out. A fire station nearby does this for free.`; ok = false; act = `<div class="act"><button class="btn pri" id="i-crew">🚒 Send crews · ${money(sim.crewCost())}</button></div>`; }
    else if (sim.wet[i]) { note = 'Flooded. Nothing grows here until the water drains.'; ok = false; }
  } else if (k === K.BLD || k === K.PART) {
    const n = sim.bidx[i], b = sim.st.blds[n], d = BUILDINGS[b.t];
    title = `${d.icon} ${d.name}`;
    h += row('Upkeep', money(d.upkeep) + '/mo');
    if (d.power) h += row('Power made', d.power);
    if (d.water) h += row('Water made', d.water);
    if (d.cov) h += row('Coverage radius', d.r + ' tiles');
    if (d.hap) h += row('City happiness', '+' + d.hap);
    const conn = sim.bAcc[n] >= 0;
    h += row('Road connected', yesno(conn));
    if (!d.power && !d.water) h += row('Power / Water', `${yesno(sim.pow[i])} ${yesno(sim.wat[i])}`);
    note = conn ? d.desc : 'Needs to touch a road to work.'; ok = conn;
    if (d.train && conn) { const lk = sim.trade.links.includes(sim.bAcc[n]); h += row('Linked to a neighbour', yesno(lk)); if (!lk) { note = 'Run this road network to a map edge to link a neighbour town. Until then no commuters come.'; ok = false; } }
    act = `<div class="act"><button class="btn" id="i-del">Demolish</button></div>`;
    if (b.broken) { title = '🔧 ' + d.name + ' (damaged)'; note = 'Damaged in the earthquake. Out of service until repaired.'; ok = false; act = `<div class="act"><button class="btn pri" id="i-fix" ${sim.st.money < sim.repairCost(b) ? 'disabled' : ''}>🔧 Repair · ${money(sim.repairCost(b))}</button><button class="btn" id="i-del">Demolish</button></div>`; }
  } else if (k === K.ROAD) {
    const av = sim.rlv[i] === 1;
    title = (sim.terrain[i] === T.WATER ? '🌉 ' : av ? '🚦 ' : '🛣️ ') + (av ? 'Avenue' : 'Road') + (sim.terrain[i] === T.WATER ? ' bridge' : '');
    const cg = sim.cong[i];
    h += row('Traffic', `${Math.round(cg * 100)}% of capacity`) + row('Upkeep', (av ? '$0.60' : '$0.25') + '/mo');
    if (cg > 1.5) { note = 'Jammed! Nearby buildings cannot grow past level 3. Upgrade it with 🚦 Avenue or add transit.'; act = ''; }
    else if (cg > 1) { note = 'Busy. Upgrading to an Avenue triples capacity.'; }
    else { note = 'Roads carry power and water to buildings within 2 tiles.'; ok = true; }
  } else {
    title = ['🌱 Open grass', '🌊 Water', '🌲 Forest', '🏖️ Sand'][sim.terrain[i]];
    if (sim.terrain[i] !== T.WATER) h += row('Land value', sim.lv[i]) + row('Covered by', covs);
    if (sim.terrain[i] === T.FOREST) note = 'Trees raise nearby land value. Building here clears them for $5.';
    if (sim.terrain[i] === T.WATER) note = 'Roads can cross water as bridges ($60 a tile).';
  }
  $('info').innerHTML = `<h3><span>${title}</span><button class="x" id="i-x">×</button></h3>${h}${note ? `<div class="note${ok ? ' ok' : ''}">${note}</div>` : ''}${act}`;
  $('info').hidden = false;
  $('i-x').onclick = hideInfo;
  if ($('i-crew')) $('i-crew').onclick = () => { respond('fire'); };
  if ($('i-fix')) $('i-fix').onclick = () => { const b = sim.st.blds[sim.bidx[i]]; const c = sim.repairCost(b); if (sim.st.money >= c) { sim.st.money -= c; b.broken = false; sim.st.stats.repairs++; sim.changed(); if (!sim.broken().length && sim.st.quaked) { sim.unlockAch('quake'); sim.st.quaked = false; } sfx.build(); R.forceRefresh = true; renderInfo(); } };
  if ($('i-del')) $('i-del').onclick = () => { const r = sim.bulldozeTiles([[x, y]]); sfx.bulldoze(); if (r.refund) toast(`↩️ Refunded ${money(r.refund)}: built this month.`, 'good', 2500, 'refund'); hideInfo(); R.forceRefresh = true; };
  R.hover = { x, y, size: 1 };
  if (k === K.BLD || k === K.PART) { const b = sim.st.blds[sim.bidx[i]], d = BUILDINGS[b.t]; R.hover = { x: b.x, y: b.y, size: d.size }; R.preview = d.r ? { radius: d.r, cx: b.x + d.size / 2, cy: b.y + d.size / 2 } : null; }
  else R.preview = null;
}

// ---------- toasts, modals ----------
const toastKeys = new Map();
// Sim news goes through a queue: at most 2 on screen, important ones first, low-value ones dropped when it backs up.
const PRI = { milestone: 4, ach: 3, bad: 2, good: 1, info: 0 };
const tq = []; let tqNext = 0;
function queueToast(text, kind = 'info', ms) {
  if (tq.some(t => t.text === text)) return;
  tq.push({ text, kind, ms, pri: PRI[kind] || 0, t: performance.now() });
  tq.sort((a, b) => b.pri - a.pri || a.t - b.t);
  while (tq.length > 4) tq.splice(tq.findLastIndex(t => t.pri <= 1) >= 0 ? tq.findLastIndex(t => t.pri <= 1) : tq.length - 1, 1);
}
function pumpToasts(now) {
  // news that waited too long in the queue is out of date by now (the town has moved on); milestones and achievements always show
  for (let n = tq.length - 1; n >= 0; n--) if (tq[n].pri <= 2 && now - tq[n].t > (tq[n].pri === 2 ? 12000 : 7000)) tq.splice(n, 1);
  if (!tq.length || now < tqNext) return;
  const live = [...$('toasts').children].filter(e => !e.classList.contains('fade') && !e.dataset.key).length;
  if (live >= 2) return;
  const t = tq.shift(); toast(t.text, t.kind, t.ms); tqNext = now + 700;
}
function toast(text, kind = 'info', ms = 3200, key = null) {
  const box = $('toasts');
  if (key && toastKeys.has(key)) { toastKeys.get(key).remove(); }
  const el = document.createElement('div'); el.className = 'toast ' + kind; el.textContent = text; box.appendChild(el);
  if (key) { toastKeys.set(key, el); el.dataset.key = key; }
  while (box.children.length > 3) box.firstChild.remove();
  setTimeout(() => { el.classList.add('fade'); setTimeout(() => { el.remove(); if (key && toastKeys.get(key) === el) toastKeys.delete(key); }, 650); }, ms);
}
let modalPrevSpeed = null;
function modal(html, pause = true) {
  $('modal-card').innerHTML = html; $('modal').hidden = false;
  if (pause && modalPrevSpeed === null) { modalPrevSpeed = speed; setSpeed(0, true); }
}
function closeModal() {
  $('modal').hidden = true;
  if (modalPrevSpeed !== null) { const s = modalPrevSpeed; modalPrevSpeed = null; setSpeed(s, true); }
}
$('modal').addEventListener('pointerdown', e => { if (e.target.id === 'modal' && !blocking()) closeModal(); });

// ---------- panels ----------
function openPanel(name) {
  sfx.click();
  if (name === 'budget') return budgetPanel();
  if (name === 'goals') return goalsPanel();
  if (name === 'menu') return menuPanel();
  if (name === 'stats') return statsPanel();
}
function budgetPanel() {
  const st = sim.st, l = st.last;
  const slider = (k, n) => `<div class="slider"><span>${n}</span><input type="range" min="0" max="20" value="${st.tax[k]}" data-tax="${k}"><b id="tx-${k}">${st.tax[k]}%</b></div>`;
  modal(`<h2>💰 Budget <button class="x" id="m-x">×</button></h2>
    <p>Higher taxes bring in more money but slow growth and lower happiness. 9% is neutral.</p>
    ${slider('r', '🏠 Homes')}${slider('c', '🏪 Shops')}${slider('i', '🏭 Workshops')}
    <p class="dim" id="tx-note"></p>
    <h3>Last month</h3>
    ${l ? `<table class="tbl">
      <tr><td>Home taxes</td><td>${money(l.incR)}</td></tr><tr><td>Shop taxes</td><td>${money(l.incC)}</td></tr><tr><td>Workshop taxes</td><td>${money(l.incI)}</td></tr>
      ${l.fares ? `<tr><td>Transit fares (${fmt(l.riders)} riders)</td><td>${money(l.fares)}</td></tr>` : ''}
      ${l.tradeIn ? `<tr><td>Sold to neighbours</td><td>${money(l.tradeIn)}</td></tr>` : ''}${l.tradeOut ? `<tr><td>Bought from neighbours</td><td>-${money(l.tradeOut)}</td></tr>` : ''}
      <tr><td>Building upkeep</td><td>-${money(l.upkeep)}</td></tr><tr><td>Road upkeep (${l.roadTiles} tiles)</td><td>-${money(l.roads)}</td></tr>
      ${l.interest ? `<tr><td>Loan interest</td><td>-${money(l.interest)}</td></tr>` : ''}
      <tr><td><b>Net</b></td><td><b style="color:${l.net >= 0 ? 'var(--good)' : 'var(--bad)'}">${l.net >= 0 ? '+' : ''}${money(l.net)}</b></td></tr></table>` : '<p>Your first month is still running.</p>'}
    ${neighboursHtml()}
    <h3>Loan</h3>
    <p>Owed: <b>${money(st.loan)}</b> of ${money(sim.maxLoan())} limit. Interest is 0.6% a month.</p>
    <div class="btns"><button class="btn" id="ln-b">Borrow $5,000</button><button class="btn" id="ln-r" ${st.loan ? '' : 'disabled'}>Repay $5,000</button></div>`);
  $('m-x').onclick = closeModal;
  const note = () => { const d = sim.demand.r, tr = st.tax.r; $('tx-note').textContent = `🏠 Home demand ${d >= 0.5 ? 'is strong' : d >= 0.25 ? 'is fair' : d > 0 ? 'is weak' : 'is gone'}${d < 0.25 && tr > 5 ? `: a lower home tax draws more people in` : ''}.${sim.tot.pop ? ` Each 1% of home tax brings in about ${money(perHomeTax())}/mo.` : ''}`; };
  note();
  document.querySelectorAll('[data-tax]').forEach(inp => inp.oninput = () => { sim.setTax(inp.dataset.tax, +inp.value); $('tx-' + inp.dataset.tax).textContent = inp.value + '%'; note(); });
  document.querySelectorAll('[data-buy]').forEach(c => c.onchange = () => { sim.st.trade[c.dataset.buy] = c.checked; sim.recalc(); sim.changed(); sfx.click(); budgetPanel(); });
  $('ln-b').onclick = () => { const r = sim.borrow(5000); if (!r.ok) toast(r.msg, 'bad'); else sfx.coin(); budgetPanel(); };
  $('ln-r').onclick = () => { const r = sim.repay(5000); if (!r.ok) toast(r.msg, 'bad'); budgetPanel(); };
}
function neighboursHtml() {
  const tr = sim.trade, st = sim.st;
  const rows = sim.neighbours.map(n => {
    const on = tr.links[n.edge] >= 0;
    let deal = n.desc;
    if (on && n.role === 'power') deal = `Bought ${fmt(tr.pBuy)} · sold ${fmt(tr.pSell)} of ${fmt(tr.cap)} power. <label class="tg"><input type="checkbox" data-buy="p" ${st.trade.p ? 'checked' : ''}> Buy when short ($${TRADE.pBuy}/unit)</label>`;
    if (on && n.role === 'water') deal = `Bought ${fmt(tr.wBuy)} · sold ${fmt(tr.wSell)} of ${fmt(tr.cap)} water. <label class="tg"><input type="checkbox" data-buy="w" ${st.trade.w ? 'checked' : ''}> Buy when short ($${TRADE.wBuy}/unit)</label>`;
    return `<div class="nb${on ? ' on' : ''}"><span class="e">${n.icon}</span><div><b>${n.name}</b> <small>${n.what} · ${n.side} edge · ${on ? '<span class="ok">linked</span>' : 'not linked'}</small><div class="d">${deal}</div></div></div>`;
  }).join('');
  const cap = sim.commuterCap(), lc = st.last && st.last.comm;
  const train = cap ? `<p>🚉 Trains can bring up to <b>${fmt(cap)}</b> commuters to fill empty jobs${lc ? `; <b>${fmt(lc)}</b> came last month` : ''}.</p>` : sim.st.milestone >= BUILDINGS.train.m ? '<p>🚉 A Train Station on a road linked to a neighbour brings commuters to fill empty jobs.</p>' : '';
  return `<h3>Neighbours</h3><p>Run a road from your town to a map edge to link the town beyond it (buy edge land first if needed). The link counts once that road network reaches homes or jobs that have grown. Power and water towns trade up to <b>${fmt(tr.cap)}</b> units a month; the limit rises with each milestone.</p>${rows}${train}`;
}
function goalsPanel() {
  const st = sim.st;
  const unlocksAt = m => BUILDING_ORDER.filter(k => BUILDINGS[k].m === m).map(k => BUILDINGS[k].icon + ' ' + BUILDINGS[k].name);
  const lvlNote = { 2: 'Level 3 buildings', 4: 'Level 4 buildings', 6: 'Level 5 buildings' };
  const ms = MILESTONES.map((m, n) => {
    const done = st.milestone >= n, cur = st.milestone + 1 === n;
    const u = unlocksAt(n); if (lvlNote[n]) u.push('⬆️ ' + lvlNote[n]); if (n === 2) u.push('🚦 Avenues');
    const reward = n ? [m.grant ? money(m.grant) + ' grant' : '', m.plots ? `${m.plots} land plot${m.plots > 1 ? 's' : ''}` : ''].filter(Boolean).join(', ') : 'Your start';
    return `<div class="ms${done ? ' done' : ''}${cur ? ' cur' : ''}"><div class="dot">${done ? '✓' : n}</div><div>${m.name} · ${fmt(m.pop)} people<small>${reward}${u.length ? ' · ' + u.join(', ') : ''}</small></div></div>`;
  }).join('');
  const got = ACHIEVEMENTS.filter(a => st.ach[a.id]).length;
  const ach = ACHIEVEMENTS.map(a => `<div class="${st.ach[a.id] ? 'got' : ''}"><b>${st.ach[a.id] ? '🏆' : '🔒'} ${a.name}</b>${a.desc}</div>`).join('');
  modal(`<h2>🏆 Goals <button class="x" id="m-x">×</button></h2><h3>Milestones</h3>${ms}<h3>Achievements · ${got}/${ACHIEVEMENTS.length}</h3><div class="modal-ach">${ach}</div>`);
  $('m-x').onclick = closeModal;
}
function statsPanel(tab = 'overview') {
  const st = sim.st, t = sim.tot, u = sim.util, hp = sim.hapParts || {};
  const tabs = `<div class="tabs">${[['overview', 'Overview'], ['happy', 'Happiness'], ['chart', 'History'], ['news', 'News']].map(([k, n]) => `<button data-tab="${k}" class="${tab === k ? 'on' : ''}">${n}</button>`).join('')}</div>`;
  let body = '';
  if (tab === 'overview') {
    body = `<table class="tbl">
      <tr><td>Population</td><td>${fmt(t.pop)}</td></tr><tr><td>Workers / jobs</td><td>${fmt(Math.round(t.pop * 0.5))} / ${fmt(t.jc + t.ji)}</td></tr>
      <tr><td>Unemployment</td><td>${(sim.unemp * 100).toFixed(0)}%</td></tr>
      <tr><td>Power made / used</td><td>${fmt(u.pS)} / ${fmt(u.pD)}</td></tr><tr><td>Water made / used</td><td>${fmt(u.wS)} / ${fmt(u.wD)}</td></tr>
      <tr><td>Buildings without power / water</td><td>${u.outP} / ${u.outW}</td></tr>
      <tr><td>Jammed road tiles</td><td>${sim.jams || 0} of ${sim.roadCount || 0}</td></tr>
      <tr><td>Homes covered: parks / schools / health</td><td>${pc(t.rCov.park)} / ${pc(t.rCov.edu)} / ${pc(t.rCov.health)}</td></tr>
      <tr><td>Homes covered: fire / police / transit</td><td>${pc(t.rCov.fire)} / ${pc(t.rCov.police)} / ${pc(t.rCov.transit)}</td></tr>
      <tr><td>Years in office</td><td>${(st.day / 360).toFixed(1)}</td></tr><tr><td>Fires put out</td><td>${st.stats.firesOut}</td></tr></table>`;
  } else if (tab === 'happy') {
    const names = { park: '🌳 Parks', edu: '🎒 Education', health: '🩺 Health', fire: '🚒 Fire safety', police: '🚓 Safety', transit: '🚌 Transit', tax: '💰 Taxes', jobs: '💼 Jobs', pollution: '🌫️ Pollution', utilities: '⚡ Power & water', landmarks: '🏛️ Landmarks', traffic: '🚗 Traffic', events: '🎪 Events' };
    body = `<p>Happiness ${Math.round(st.hap)} (base 55). Services count by how many homes they cover.</p><table class="tbl">${Object.entries(hp).map(([k, v]) => `<tr><td>${names[k] || k}</td><td style="color:${v >= 0 ? 'var(--good)' : 'var(--bad)'}">${v >= 0 ? '+' : ''}${v.toFixed(1)}</td></tr>`).join('')}</table>`;
  } else if (tab === 'chart') {
    body = `<p>Population (orange) and money (blue), one point a month.</p><canvas class="chart" id="chart"></canvas>`;
  } else body = `<div class="news">${st.news.map(n => `<div><span>${dateStr(n.d)}</span>${n.t}</div>`).join('') || 'Nothing yet.'}</div>`;
  modal(`<h2>📈 ${st.name} <button class="x" id="m-x">×</button></h2>${tabs}${body}`);
  $('m-x').onclick = closeModal;
  document.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => { $('modal').hidden = true; statsPanel(b.dataset.tab); });
  if (tab === 'chart') drawChart($('chart'));
}
const pc = v => Math.round(v * 100) + '%';
function drawChart(cv) {
  const h = sim.st.hist; const dpr = devicePixelRatio || 1;
  cv.width = cv.clientWidth * dpr; cv.height = cv.clientHeight * dpr;
  const g = cv.getContext('2d'); g.scale(dpr, dpr);
  const W = cv.clientWidth, H = cv.clientHeight;
  if (h.length < 2) { g.fillStyle = '#9aa6b8'; g.fillText('Come back after a few months.', 10, 20); return; }
  const line = (k, col) => {
    const vals = h.map(r => r[k]); const mx = Math.max(...vals, 1), mn = Math.min(0, ...vals);
    g.strokeStyle = col; g.lineWidth = 2; g.beginPath();
    vals.forEach((v, n) => { const x = 6 + n / (vals.length - 1) * (W - 12), y = H - 8 - (v - mn) / (mx - mn || 1) * (H - 24); n ? g.lineTo(x, y) : g.moveTo(x, y); });
    g.stroke(); return mx;
  };
  const mp = line(1, '#ffb057'); const mm = line(2, '#5fa8f0');
  g.fillStyle = '#ffb057'; g.font = '11px system-ui'; g.fillText('pop ' + fmt(mp), 8, 12);
  g.fillStyle = '#5fa8f0'; g.fillText('money ' + money(mm), 90, 12);
}
function menuPanel() {
  const st = sim.st;
  modal(`<h2>☰ ${st.name} <button class="x" id="m-x">×</button></h2>
    <div class="btns"><button class="btn pri" id="mn-res">Resume</button><button class="btn" id="mn-stats">📈 Stats</button><button class="btn" id="mn-help">❓ How to play</button><button class="btn" id="mn-ren">✏️ Rename town</button><button class="btn" id="mn-dn">${settings.dayNight !== false ? '🌙 Day/night: on' : '☀️ Day/night: off'}</button><button class="btn" id="mn-dis">${st.disasters !== false ? '🔥 Disasters: on' : '🕊️ Disasters: off'}</button><button class="btn" id="mn-new">🆕 New town or challenge</button></div>
    ${sim.scen ? `<p style="margin-top:12px;font-size:13px">${sim.scen.icon} <b>${sim.scen.name}</b>: ${sim.scen.desc} ${st.scen.done === 'won' ? '✅ Completed in ' + yrs(st.scen.at) + '.' : st.scen.done === 'lost' ? '⏱️ Time ran out.' : ''}</p>` : ''}
    <p style="margin-top:14px;font-size:12px;color:var(--dim)">Saves automatically in this browser. Year ${sim.date.y}, ${fmt(sim.tot.pop)} people. Little Town v1.20.</p>`);
  $('m-x').onclick = closeModal; $('mn-res').onclick = closeModal;
  $('mn-dn').onclick = () => { settings.dayNight = settings.dayNight === false; saveSettings(); $('mn-dn').textContent = settings.dayNight ? '🌙 Day/night: on' : '☀️ Day/night: off'; };
  if (sim.scen && sim.scen.dis && !st.scen.done) { $('mn-dis').disabled = true; $('mn-dis').title = 'Disasters are part of this challenge'; }
  $('mn-dis').onclick = () => { st.disasters = st.disasters === false; if (!st.disasters) { sim.putOut(st.fires.length, false); } $('mn-dis').textContent = st.disasters ? '🔥 Disasters: on' : '🕊️ Disasters: off'; save(); };
  $('mn-stats').onclick = () => { $('modal').hidden = true; statsPanel(); };
  $('mn-help').onclick = () => { $('modal').hidden = true; helpPanel(); };
  $('mn-ren').onclick = () => {
    $('modal-card').innerHTML = `<h2>Rename town</h2><input id="rn" maxlength="24" value="${st.name.replace(/"/g, '')}" style="width:100%;padding:10px;border-radius:10px;border:1px solid var(--line);background:#141a26;color:#fff;font:inherit"><div class="btns"><button class="btn pri" id="rn-ok">Save</button></div>`;
    $('rn').focus();
    $('rn-ok').onclick = () => { const v = $('rn').value.trim(); if (v) st.name = v.replace(/[<>&]/g, ''); closeModal(); save(); };
  };
  $('mn-new').onclick = scenarioPicker;
}
function helpPanel() {
  modal(`<h2>❓ How to play <button class="x" id="m-x">×</button></h2>
    <p><b>1. Roads.</b> Drag with 🛣️ Road. Everything needs a road within 2 tiles.</p>
    <p><b>2. Zones.</b> Drag rectangles of 🏠 Homes, 🏪 Shops and 🏭 Workshops. Buildings grow on their own when there is demand (the H S W bars).</p>
    <p><b>3. Power and water.</b> Place a turbine and a water tower touching a road. They flow along connected roads. Small houses grow without them, but nothing grows past level 1.</p>
    <p><b>4. Services.</b> Parks, schools, clinics, fire and police cover a circle. They raise land value and happiness, and land value lets buildings grow taller.</p>
    <p><b>5. Grow.</b> Milestones unlock buildings, taller levels and land plots to buy with 🗺️ Land. Keep an eye on the 💰 Budget.</p>
    <p><b>Seasons.</b> ❄️ Winter (Dec–Feb): homes use 15% more power for heating and slightly fewer people move in. 🌸 Spring: slightly more people move in. ☀️ Summer: water use is up 15% and shops are busier. 🍂 Autumn: workshops are busier. Keep some spare power and water, and you'll get a warning a month ahead if you're short.</p>
    <p><b>Neighbours.</b> A town waits past each map edge. Run a road from your town to an edge to link it: power and water towns cover your shortages and buy your spare, a market town sends shoppers, a mill town buys your goods. A 🚉 Train Station on a linked road brings commuters to fill empty jobs, and riders on buses, metros and trains pay fares. See them in 💰 Budget.</p>
    <p><b>Traffic.</b> Busy roads jam as buildings grow. Jammed roads stop buildings near them growing past level 3 and annoy residents. Upgrade with 🚦 Avenue (unlocks at Town) or add bus and metro coverage.</p>
    <p><b>Disasters.</b> Fires spread unless a fire station covers them: tap the red 🔥 alert to send crews. Floods hit the waterfront: sandbag when warned. Earthquakes break facilities: tap 🔧 to repair. The game drops to 1× when one hits. You can turn disasters off in ☰ Menu.</p>
    <p><b>Controls.</b> Drag with 🔍 Look to move the map, scroll or pinch to zoom, two fingers to pan while building. Keys: Space pause, 1 2 3 speed, R road, U avenue, H S W zones, B clear, L land, V view, M mute.</p>`);
  $('m-x').onclick = closeModal;
}

// ---------- top bar, hud, tutorial ----------
const dateStr = d => { d += (sim.st.m0 || 0) * 30; return `${MONTHS[Math.floor(d / 30) % 12]} Y${Math.floor(d / 360) + 1}`; };
function setSpeed(s, silent) {
  if (s > 0) prevSpeed = s;
  speed = s;
  document.querySelectorAll('#speeds button').forEach(b => b.classList.toggle('on', +b.dataset.speed === s));
  if (!silent) sfx.click();
}
function toggleMute() { settings.muted = !isMuted(); setMuted(settings.muted); saveSettings(); $('btn-mute').textContent = settings.muted ? '🔇' : '🔊'; }
let lastHud = 0;
function updateHud(force) {
  const now = performance.now(); if (!force && now - lastHud < 200) return; lastHud = now;
  const st = sim.st, t = sim.tot;
  $('town-name').textContent = st.name; $('town-rank').textContent = MILESTONES[st.milestone].name; $('goal-town').textContent = `${sim.season.icon} ${st.name} · ${MILESTONES[st.milestone].name}`;
  $('money').textContent = money(st.money); $('s-money').classList.toggle('neg', st.money < 0);
  const md = $('money-d'); if (!st.last) md.textContent = ''; else { md.textContent = (st.last.net >= 0 ? '+' : '') + money(st.last.net); md.className = st.last.net >= 0 ? 'up' : 'down'; }
  $('pop').textContent = fmt(t.pop);
  const hap = Math.round(st.hap); $('hap').textContent = hap; $('hap-ico').textContent = hap >= 75 ? '😄' : hap >= 55 ? '🙂' : hap >= 40 ? '😐' : hap >= 25 ? '🙁' : '😠';
  const sea = sim.season; $('date').textContent = `${sea.icon} ${dateStr(st.day)}`; $('s-date').title = `${sea.name}: ${sea.desc}`;
  const bar = (id, v) => { const el = $(id); const hgt = Math.abs(v) * 20; el.style.height = hgt + 'px'; el.style.top = (v >= 0 ? 20 - hgt : 20) + 'px'; el.style.opacity = v >= 0 ? 1 : 0.55; };
  bar('d-r', sim.demand.r); bar('d-c', sim.demand.c); bar('d-i', sim.demand.i);
  const next = MILESTONES[st.milestone + 1];
  const sc = sim.scen;
  if (sc && !st.scen.done) {
    const left = sc.years * 360 - st.day, gp = MILESTONES[sc.goal].pop;
    $('goal-text').textContent = `${sc.icon} ${MILESTONES[sc.goal].name} · ${fmt(t.pop)}/${fmt(gp)}${sc.links ? ` · links ${sim.linkCount()}/${sc.links}` : ''} · ${left < 30 ? `${Math.max(0, Math.ceil(left))} day${Math.ceil(left) === 1 ? '' : 's'}` : `${Math.floor(left / 360)}y ${Math.floor(left % 360 / 30)}m`} left`;
    $('goal-fill').style.width = Math.min(100, t.pop / gp * 100) + '%';
  } else if (next) { const prev = MILESTONES[st.milestone].pop; $('goal-text').textContent = `Next: ${next.name} · ${fmt(t.pop)}/${fmt(next.pop)}`; $('goal-fill').style.width = Math.min(100, Math.max(0, (t.pop - prev) / (next.pop - prev) * 100)) + '%'; }
  else { $('goal-text').textContent = `${MILESTONES[st.milestone].name} · ${fmt(t.pop)} people`; $('goal-fill').style.width = '100%'; }
  // alerts
  const u = sim.util, al = [];
  if (st.fires.length) al.push(`<button data-act="fire">🔥 ${st.fires.length} on fire · 🚒 Send crews ${money(sim.crewCost())}</button>`);
  const noRoad = st.blds.filter((b, n) => sim.bAcc[n] < 0).length;
  if (noRoad) al.push(`<button data-act="noroad">🚧 ${noRoad} building${noRoad > 1 ? 's' : ''} not touching a road: ${noRoad > 1 ? 'they do' : 'it does'} nothing · Show</button>`);
  const fest = festivalAsk(); if (fest) al.push(fest);
  const land = landNudge(); if (land) al.push(land);
  const brk = sim.broken(); if (brk.length) al.push(`<button data-act="fix">🔧 ${brk.length} damaged · Repair ${money(brk.reduce((a, b) => a + sim.repairCost(b), 0))}</button>`);
  const pl = powerLoan();
  if (pl) al.push(`<button data-act="loan">⚡💸 Short of power and money · Borrow ${money(pl.amt)} for ${pl.n > 1 ? pl.n + ' 🌬️ Wind Turbines' : 'a 🌬️ Wind Turbine'}</button>`);
  if (u.outP > 0) {
    const need = Math.max(0, Math.ceil(u.pD - u.pS)), tw = Math.ceil((need + 5) / BUILDINGS.wind.power);
    const txt = `⚡ ${u.outP} building${u.outP > 1 ? 's' : ''} without power${need > 0 ? ` · short ${fmt(need)} power${tw <= 4 ? ` (about ${tw} 🌬️ turbine${tw > 1 ? 's' : ''})` : ': build a bigger power plant'}` : ''}`;
    const pp = !pl && need > 0 && plantFor(need);
    al.push(pp ? `<button data-act="power">${txt} · Place ${BUILDINGS[pp].icon} ${BUILDINGS[pp].name}</button>` : txt);
  }
  if (u.outW > 0) al.push(`💧 ${u.outW} building${u.outW > 1 ? 's' : ''} without water`);
  if (st.money < 0) al.push('💸 You are in debt. Raise taxes or cut costs.');
  if ((sim.jams || 0) >= 3) al.push(`🚗 ${sim.jams} road tiles jammed. Upgrade to 🚦 Avenues.`);
  if (t.pop > 200 && sim.unemp > 0.15) al.push(`💼 ${Math.round(sim.unemp * 100)}% unemployed. Zone shops or workshops.`);
  const hints = [];
  const th = taxHint(); if (th) hints.push(th);
  if (!al.length && u.smallOut >= 6 && (st.tutorial || st.day > 90)) {
    const lackP = u.pS < u.pD + 1, lackW = u.wS < u.wD + 1;
    hints.push(`🏠 ${u.smallOut} small buildings need ${lackP && !lackW ? '⚡ power' : lackW && !lackP ? '💧 water' : '⚡ and 💧'} to grow${!lackP && !lackW ? ' (connect them by road)' : ''}`);
  }
  if (!al.length) {
    const emptyLots = z => sim.zoneList.some(i => sim.zone[i] === z && sim.lvl[i] === 0 && sim.acc[i] >= 0 && !sim.burn[i]);
    const names = [['r', Z.R, '🏠 Homes'], ['c', Z.C, '🏪 Shops'], ['i', Z.I, '🏭 Workshops']];
    for (const [k, z, n] of names) if (sim.demand[k] > 0.25 && st.day > 20 && !emptyLots(z) && !(th && th.includes(n))) hints.push(`${n} are in demand: zone more`);
  }
  if (st.milestone >= 2 && !(st.linked || []).some(Boolean) && hints.length < 2) hints.push(`<button class="hint" data-act="trade">🛣️ Neighbours trade with you: run a road to a map edge</button>`);
  if (st.plotAllow > 0 && !land) hints.push(`<button class="hint" data-act="land">🗺️ ${st.plotAllow} land plot${st.plotAllow > 1 ? 's' : ''} ready to buy</button>`);
  const ah = al.slice(0, 3).map(a => a.startsWith('<button') || a.startsWith('<div') ? a : `<div>${a}</div>`).join('') + hints.slice(0, 3 - Math.min(3, al.length)).map(a => a.startsWith('<button') ? a : `<div class="hint">${a}</div>`).join('');
  if (ah !== lastAlerts) { lastAlerts = ah; $('alerts').innerHTML = ah; }
  if (infoTile >= 0 && now % 1000 < 220) renderInfo();
}
const TUT = [
  ['Drag a 🛣️ Road across your land', s => s.st.stats.roadsBuilt > 0],
  ['Drag 🏠 Homes along the road', s => s.zoneList.some(i => s.zone[i] === Z.R)],
  ['Add 🏪 Shops and 🏭 Workshops for jobs', s => s.zoneList.some(i => s.zone[i] === Z.C) && s.zoneList.some(i => s.zone[i] === Z.I)],
  ['⚡ Power: place a Wind Turbine touching a road', s => s.util.pS > 0],
  ['💧 Water: place a Water Tower touching a road', s => s.util.wS > 0],
  ['Grow to a Village (150 people)', s => s.st.milestone >= 1],
];
function refreshTutorial() {
  const el = $('tutorial');
  if (sim.st.tutorial) { el.hidden = true; return; }
  const done = TUT.map(([, f]) => f(sim));
  if (done.every(Boolean)) { sim.st.tutorial = 1; el.hidden = true; queueToast('Tutorial done. Your town is on its way!', 'info', 3500); return; }
  const cur = done.indexOf(false);
  el.innerHTML = `<h4>Getting started · ${cur + 1}/${TUT.length} <button id="tut-x">hide</button></h4><ol>${TUT.map(([t], n) => `<li class="${done[n] ? 'done' : n === cur ? 'now' : ''}">${t}</li>`).join('')}</ol>`;
  el.hidden = false;
  $('tut-x').onclick = () => { sim.st.tutorial = 1; el.hidden = true; };
}

// ---------- messages from the sim ----------
function drainMsgs() {
  const batch = sim.msgs.filter(m => m.kind !== 'quiet'); sim.msgs.length = 0;
  const ms = batch.find(m => m.kind === 'milestone');
  const achs = batch.filter(m => m.kind === 'ach').map(m => m.text.replace(/^🏆 /, '').split(':')[0]);
  if (ms) {
    // one card for the milestone, with any achievements from the same moment folded in
    queueToast(ms.text + (achs.length ? `  🏆 ${achs.join(', ')}` : ''), 'milestone', 6500);
    sfx.milestone(); if (trayOpen && trayOpen !== 'view') openTray(trayOpen);
  } else if (achs.length) {
    queueToast(achs.length === 1 ? batch.find(m => m.kind === 'ach').text : `🏆 ${achs.length} achievements: ${achs.join(', ')}`, 'ach', 4500); sfx.ach();
  }
  if (batch.some(m => m.kind === 'scen')) setTimeout(scenarioResult, ms ? 1200 : 0);
  for (const m of batch) {
    if (m.kind === 'milestone' || m.kind === 'ach' || m.kind === 'scen') continue;
    if (m.kind === 'alarm') { // a disaster: drop to normal speed so there is time to respond
      queueToast(m.text, 'bad', 6000); sfx.alert();
      if (speed > 1) { setSpeed(1); queueToast('Slowed to 1× so you can respond.', 'info', 2500); }
      continue;
    }
    queueToast(m.text, m.kind, 4200);
    if (m.kind === 'bad') sfx.alert();
  }
  if (blocking() && $('modal').hidden) showPending();
}
// a flood warning needs an answer now (the game waits); a festival request waits in the alerts while the town carries on
function blocking() { const p = sim.st.pending; return !!p && p.type !== 'festival'; }
function festivalAsk() {
  const p = sim.st.pending; if (!p || p.type !== 'festival') return '';
  if (p.seen == null) p.seen = sim.st.day;
  if (sim.st.day - p.seen > 30) { sim.resolvePending(false); drainMsgs(); return ''; } // left unanswered for a month: called off
  const can = sim.st.money >= p.cost;
  return `<div class="ask">🎪 The townsfolk want a festival: happier people and busier shops for two months.<span><button class="hint" data-act="fest-y" ${can ? '' : 'disabled'}>Fund it (${money(p.cost)})</button><button class="hint" data-act="fest-n">Not this year</button></span></div>`;
}
function showPending() {
  const p = sim.st.pending;
  modal(`<h2>${p.title}</h2><p>${p.text}</p><div class="btns"><button class="btn pri" id="pe-y" ${sim.st.money < (p.cost || 0) ? 'disabled' : ''}>${p.yes}</button><button class="btn" id="pe-n">${p.no}</button></div>`);
  $('pe-y').onclick = () => { sim.resolvePending(true); closeModal(); drainMsgs(); };
  $('pe-n').onclick = () => { sim.resolvePending(false); closeModal(); drainMsgs(); };
}

// ---------- loop ----------
let lastMonth = -1, lastSave = performance.now();
function loop(now) {
  const dt = Math.min(0.1, (now - lastT) / 1000); lastT = now;
  if (speed > 0 && !blocking()) {
    acc += dt * 1000 * speed;
    let n = 0;
    while (acc >= DAY_MS_1X && n < 6) { sim.tick(); acc -= DAY_MS_1X; n++; }
    if (n >= 6) acc = 0;
  }
  if (sim.msgs.length || (blocking() && $('modal').hidden)) drainMsgs();
  pumpToasts(now);
  const mo = Math.floor(sim.st.day / DAYS_PER_MONTH);
  if (mo !== lastMonth) { lastMonth = mo; refreshTutorial(); if (sim.st.last && sim.st.last.net > 0 && sim.st.day > 0) sfx.coin(); }
  if (now - lastSave > 15000) { save(); lastSave = now; }
  R.dayFrac = acc / DAY_MS_1X; R.dayNight = settings.dayNight !== false;
  R.frame(dt, speed);
  updateHud();
  requestAnimationFrame(loop);
}

// ---------- start ----------
// frame the starting land; on a wide screen keep it clear of the Getting started panel on the right
function startCam() {
  const side = !sim.st.tutorial && innerWidth > 640 ? 270 : 0, free = innerWidth - side;
  const z = Math.min(1.4, Math.max(0.6, free / (34 * TILE)));
  return { x: 32 * TILE + side / 2 / z, y: 24 * TILE, z };
}
function newTown(scenId) {
  const seed = (Math.random() * 2 ** 31) | 0;
  sim = Sim.create(seed, townName(), scenId);
  if (R) R.setSim(sim); else R = new Renderer($('map'), sim);
  R.cam = startCam();
  closeTray(); setTool({ id: 'inspect' }); hideInfo();
  refreshTutorial(); setSpeed(1, true); save();
  const sc = sim.scen;
  modal(sc ? `<h2>${sc.icon} ${sc.name}</h2><p>${sc.desc}</p><p style="color:var(--dim);font-size:13px">The goal bar at the top counts down. You can keep building after the challenge ends.</p><div class="btns"><button class="btn pri" id="wl-go">Start the clock</button></div>`
    : `<h2>Welcome, Mayor!</h2><p>The land of <b>${sim.st.name}</b> is yours to build. Lay roads, zone homes and jobs, and grow a hamlet into a grand capital.</p><div class="btns"><button class="btn pri" id="wl-go">Start building</button></div>`);
  $('wl-go').onclick = () => { unlockAudio(); closeModal(); pickTool('road'); };
}
const yrs = d => (d / 360).toFixed(1) + ' yr';
function bestLine(sc) { const b = (settings.best || {})[sc.id]; return b ? `🏅 Best: ${yrs(b)}` : 'Not yet completed'; }
function scenarioPicker() {
  const st = sim.st;
  $('modal-card').innerHTML = `<h2>🆕 New town <button class="x" id="m-x">×</button></h2>
    <p style="font-size:13px;color:var(--dim)">This replaces <b>${st.name}</b> (${fmt(sim.tot.pop)} people). It cannot be undone.</p>
    <div class="scen"><button data-sc=""><b>🏞️ Free build</b><span>No clock. Grow from a hamlet to a Grand Capital at your own pace.</span></button>
    ${SCENARIOS.map(sc => `<button data-sc="${sc.id}"><b>${sc.icon} ${sc.name}</b><span>${sc.desc}</span><i>${bestLine(sc)}</i></button>`).join('')}</div>`;
  $('modal').hidden = false;
  $('m-x').onclick = closeModal;
  document.querySelectorAll('[data-sc]').forEach(b => b.onclick = () => { modalPrevSpeed = null; $('modal').hidden = true; newTown(b.dataset.sc || undefined); });
}
function scenarioResult() {
  const sc = sim.scen, r = sim.st.scen; if (!sc || !r.done) return;
  let html;
  if (r.done === 'won') {
    settings.best = settings.best || {}; const prev = settings.best[sc.id];
    const record = !prev || r.at < prev; if (record) { settings.best[sc.id] = r.at; saveSettings(); }
    html = `<h2>🏁 ${sc.name} complete!</h2><p>${sim.st.name} reached <b>${MILESTONES[sc.goal].name}</b> in <b>${yrs(r.at)}</b>, with ${yrs(sc.years * 360 - r.at)} to spare.${record ? (prev ? ' A new best!' : '') : ` Your best is ${yrs(prev)}.`}</p>`;
    sfx.milestone();
  } else {
    html = `<h2>⏱️ Time is up</h2><p>${sim.st.name} needed ${MILESTONES[sc.goal].name} (${fmt(MILESTONES[sc.goal].pop)} people)${sc.links ? ` and ${sc.links} neighbour links` : ''} within ${sc.years} years and has ${fmt(sim.tot.pop)}${sc.links ? ` and ${sim.linkCount()} link${sim.linkCount() === 1 ? '' : 's'}` : ''}. You can keep building, or try again.</p>`;
  }
  modal(html + `<div class="btns"><button class="btn pri" id="sr-k">Keep building</button><button class="btn" id="sr-n">New town or challenge</button></div>`);
  $('sr-k').onclick = closeModal; $('sr-n').onclick = scenarioPicker;
}
function init() {
  buildToolbar();
  $('btn-menu').onclick = () => openPanel('menu');
  $('goal').onclick = () => openPanel('goals');
  $('s-money').onclick = () => openPanel('budget');
  $('s-pop').onclick = () => openPanel('stats');
  $('s-hap').onclick = () => statsPanel('happy');
  $('btn-mute').onclick = toggleMute; $('btn-mute').textContent = settings.muted ? '🔇' : '🔊';
  document.querySelectorAll('#speeds button').forEach(b => b.onclick = () => setSpeed(+b.dataset.speed));
  const loaded = load();
  if (loaded) {
    sim = loaded.sim; R = new Renderer($('map'), sim);
    R.cam = startCam();
    setTool({ id: 'inspect' });
    setSpeed(loaded.wrap.paused ? 0 : (loaded.wrap.speed || 1), true);
    prevSpeed = loaded.wrap.speed || 1;
    // offline progress, capped
    const away = Date.now() - (loaded.wrap.ts || Date.now());
    const months = Math.min(OFFLINE_CAP_MONTHS, Math.floor(away / (DAY_MS_1X * DAYS_PER_MONTH)));
    const liveChallenge = sim.st.scen && !sim.st.scen.done;
    if (!loaded.wrap.paused && months >= 1 && liveChallenge) {
      modal(`<h2>Welcome back</h2><p>The clock on ${sim.scen.icon} <b>${sim.scen.name}</b> stopped while you were away. It is paused until you are ready.</p><div class="btns"><button class="btn pri" id="aw-ok">Back to work</button></div>`);
      $('aw-ok').onclick = closeModal;
    } else if (!loaded.wrap.paused && months >= 1) {
      const r = sim.fastForward(months); sim.msgs.length = 0;
      const hrs = away / 3600000;
      modal(`<h2>While you were away</h2><p>You were gone ${hrs >= 1 ? hrs.toFixed(1) + ' hours' : Math.round(away / 60000) + ' minutes'}. ${sim.st.name} kept running for <b>${months} month${months > 1 ? 's' : ''}</b>${months === OFFLINE_CAP_MONTHS ? ' (the most it catches up)' : ''}.</p>
        <table class="tbl"><tr><td>Population</td><td>${r.pop >= 0 ? '+' : ''}${fmt(r.pop)}</td></tr><tr><td>Money</td><td>${r.money >= 0 ? '+' : ''}${money(r.money)}</td></tr>${r.milestones ? `<tr><td>Milestones</td><td>+${r.milestones}</td></tr>` : ''}</table>
        <div class="btns"><button class="btn pri" id="aw-ok">Back to work</button></div>`);
      $('aw-ok').onclick = closeModal;
    }
    refreshTutorial();
  } else newTown();
  setupInput();
  addEventListener('pagehide', save);
  document.addEventListener('visibilitychange', () => { if (document.hidden) save(); });
  window.__lt = { get sim() { return sim; }, get R() { return R; }, setSpeed, save, pickTool, setTool, fmt, get speed() { return speed; }, get tool() { return tool; } };
  requestAnimationFrame(loop);
}
init();
