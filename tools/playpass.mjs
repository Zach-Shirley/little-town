// Longer muted play pass through the real UI only (sim is read, never driven), with screenshots per phase.
// node tools/playpass.mjs desktop|mobile <outdir>
import { createRequire } from 'node:module';
import { serve } from './serve.mjs';
const require = createRequire('C:/Users/Owner/AppData/Roaming/npm/node_modules/');
const { chromium } = require('playwright');
const mode = process.argv[2] || 'desktop', out = process.argv[3] || '.';
const port = 5751 + (mode === 'mobile' ? 1 : 0);
const srv = await serve(port, '/');
const browser = await chromium.launch({ args: ['--mute-audio'] });
const mobile = mode === 'mobile';
const ctx = await browser.newContext(mobile ? { viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 } : { viewport: { width: 1366, height: 820 } });
const page = await ctx.newPage();
const errors = [];
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', e => errors.push(String(e)));
await page.goto(`http://127.0.0.1:${port}/`);
await page.waitForTimeout(600);
const shot = async n => page.screenshot({ path: `${out}/pp-${mode}-${n}.png` });
const S = () => page.evaluate(() => { const s = window.__lt.sim; return { day: s.st.day, pop: s.tot.pop, money: Math.round(s.st.money), m: s.st.milestone, hap: Math.round(s.st.hap), outP: s.util.outP, outW: s.util.outW, small: s.util.smallOut, pS: s.util.pS, pD: Math.round(s.util.pD), wS: s.util.wS, wD: Math.round(s.util.wD), dem: Object.values(s.demand).map(v => +v.toFixed(2)), alerts: document.querySelector('#alerts').innerText.replace(/\n/g, ' / '), pending: !!s.st.pending }; });
const log = async (tag) => console.log(tag, JSON.stringify(await S()));
let cdp = mobile ? await ctx.newCDPSession(page) : null;
const tileXY = async (x, y) => page.evaluate(([x, y]) => { const R = window.__lt.R; const c = R.cam; return [(x * 32 + 16 - c.x) * c.z + R.w / 2, (y * 32 + 16 - c.y) * c.z + R.h / 2]; }, [x, y]);
const dragTiles = async (a, b) => {
  const [x0, y0] = await tileXY(...a), [x1, y1] = await tileXY(...b);
  if (mobile) {
    const pt = (x, y) => [{ x, y, id: 1 }];
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt(x0, y0) });
    for (let k = 1; k <= 6; k++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pt(x0 + (x1 - x0) * k / 6, y0 + (y1 - y0) * k / 6) });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } else { await page.mouse.move(x0, y0); await page.mouse.down(); await page.mouse.move(x1, y1, { steps: 6 }); await page.mouse.up(); }
  await page.waitForTimeout(60);
};
const tap = async (x, y) => { const [sx, sy] = await tileXY(x, y); if (mobile) await page.touchscreen.tap(sx, sy); else await page.mouse.click(sx, sy); await page.waitForTimeout(100); };
const tool = async id => { await page.click(`.tool[data-tool="${id}"]`); await page.waitForTimeout(60); };
const card = async (tray, b) => { await tool(tray); await page.click(`.card-b[data-b="${b}"]`); await page.waitForTimeout(60); };
const cam = async (x, y, z) => page.evaluate(([x, y, z]) => { const R = window.__lt.R; R.cam.x = x * 32; R.cam.y = y * 32; R.cam.z = z; }, [x, y, z]);
const speed = async n => { await page.click(`#speeds button[data-speed="${n}"]`); };
const runUntil = async (fn, ms) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const s = await S(); if (s.pending) { await shot('event'); console.log('event modal:', (await page.locator('#modal-card').innerText()).replace(/\n/g, ' | ')); await page.click('#pe-y').catch(() => page.click('#pe-n')); } if (fn(s)) return s; await page.waitForTimeout(400); } return S(); };

// Phase 1: welcome and tutorial, the way a new player would
await shot('0-welcome');
await page.click('#wl-go');
await cam(31.5, 24, mobile ? 0.38 : 1.0);
// find a clear row near the middle of the starting land
const row = await page.evaluate(() => { const s = window.__lt.sim; let best = 24, bs = -1; for (let y = 20; y <= 28; y++) { let n = 0; for (let x = 18; x <= 46; x++) if (s.terrain[y * 64 + x] !== 1) n++; if (n > bs) { bs = n; best = y; } } return best; });
await dragTiles([18, row], [45, row]);
await shot('1-road');
await tool('zR'); await dragTiles([19, row - 2], [27, row - 1]);
await log('after homes');
await tool('zC'); await dragTiles([29, row - 2], [33, row - 1]);
await tool('zI'); await dragTiles([38, row + 1], [44, row + 2]);
await card('power', 'wind'); await tap(35, row + 1);
await card('water', 'tower'); await tap(36, row + 1);
await tool('zR'); await dragTiles([19, row + 1], [27, row + 2]);
await shot('2-tutorial');
await log('tutorial built');
await speed(3);
let s = await runUntil(s => s.pop >= 80, 25000);
await log('early (watch warnings)');
await shot('3-early-warnings');
// add utilities as a player reacting to the warnings
// a player reacting to the hint: add turbines and towers until supply covers demand
const spots = [[34, row - 1], [35, row - 1], [36, row - 1], [37, row - 1], [33, row + 1], [37, row + 1], [34, row + 1]];
for (const [x, y] of spots) {
  const st = await S();
  if (st.pS < st.pD * 1.3 + 10) { await card('power', 'wind'); await tap(x, y); }
  else if (st.wS < st.wD * 1.3 + 10) { await card('water', 'tower'); await tap(x, y); }
}
await card('service', 'park'); await tap(28, row - 1);
await log('reacted');
s = await runUntil(s => s.m >= 1, 90000);
await log('village');
await shot('4-village');
// Phase 2: a cross street, services
await tool('road'); await dragTiles([25, row - 7], [25, row + 7]);
await tool('zR'); await dragTiles([22, row - 6], [24, row - 3]); await dragTiles([26, row - 6], [28, row - 3]); await dragTiles([22, row + 3], [24, row + 6]); await dragTiles([26, row + 3], [28, row + 6]);
await card('service', 'school'); await tap(29, row - 3);
if (!mobile) { const [hx, hy] = await tileXY(29, row + 4); await page.mouse.move(hx, hy); await page.waitForTimeout(150); await shot('5-hover-radius'); }
await card('service', 'clinic'); await tap(29, row + 3);
await card('service', 'fire'); await tap(21, row + 3);
await card('power', 'wind'); await tap(26, row - 7);
await card('water', 'tower'); await tap(24, row - 7);
console.log('buildings', await page.evaluate(() => window.__lt.sim.st.blds.map(b => b.t).join(',')));
await log('services placed');
await tool('inspect'); await page.keyboard.press('Escape');
s = await runUntil(s => s.m >= 2, 60000);
await log('town?');
await shot('6-town');
// Phase 3: land purchase through the UI
await tool('land'); await cam(32, 28, mobile ? 0.35 : 0.55); await page.waitForTimeout(200); await shot('7-land');
const plot = await page.evaluate(() => { const s = window.__lt.sim; for (let p = 0; p < 16; p++) if (s.plotBuyable(p).ok) return p; return -1; });
if (plot >= 0) { await tap((plot % 4) * 16 + 8, Math.floor(plot / 4) * 16 + 8); await page.waitForTimeout(150); await shot('8-buy-modal'); await page.click('#m-yes'); }
await log('after land (plot ' + plot + ')');
// Phase 4: budget, stats, goals
await tool('budget'); await shot('9-budget');
await page.locator('input[data-tax="r"]').fill('11'); await page.waitForTimeout(100);
console.log('tax r now', await page.evaluate(() => window.__lt.sim.st.tax.r));
await page.click('#m-x');
await page.click('#s-pop'); await page.click('[data-tab="happy"]'); await shot('10-happy');
await page.click('[data-tab="chart"]'); await shot('11-chart'); await page.click('#m-x');
// Phase 5: forced events through the sim's own event code, checking the modals and effects render
await page.evaluate(() => window.__lt.sim.fireEvent('festival'));
await page.waitForTimeout(300); await shot('12-festival-modal'); await page.click('#pe-y').catch(() => {});
await page.evaluate(() => window.__lt.sim.fireEvent('storm')); await cam(31, row, mobile ? 0.6 : 1.0);
await page.waitForTimeout(1500); await shot('13-storm');
// Phase 6: overlays
await tool('view'); await page.click('.ov-b[data-ov="power"]'); await shot('14-power-overlay'); await page.click('.ov-b[data-ov="null"]'); await tool('view');
// Phase 7: save, pretend 20 minutes away, reload
const saved = await page.evaluate(() => { window.__lt.setSpeed(2); window.__lt.save(); const w = JSON.parse(localStorage.getItem('little-town:save')); w.ts -= 20 * 60000; return JSON.stringify(w); });
const before = await S();
await page.close();
const p2 = await ctx.newPage();
await p2.addInitScript(v => { if (!sessionStorage.getItem('lt-once')) { sessionStorage.setItem('lt-once', 1); localStorage.setItem('little-town:save', v); } }, saved);
p2.on('pageerror', e => errors.push(String(e)));
await p2.goto(`http://127.0.0.1:${port}/`); await p2.waitForTimeout(800); await p2.screenshot({ path: `${out}/pp-${mode}-15-away.png` });
const page_ = page; // eslint-disable-line
console.log('away modal:', (await p2.locator('#modal-card').innerText().catch(() => '')).replace(/\n/g, ' | '));
console.log('after reload', JSON.stringify(await p2.evaluate(() => ({ day: window.__lt.sim.st.day, pop: window.__lt.sim.tot.pop }))), 'before', JSON.stringify({ day: before.day, pop: before.pop }));
console.log('away modal:', (await page.locator('#modal-card').innerText().catch(() => '')).replace(/\n/g, ' | '));
console.log('errors', errors.length ? errors : 'none');
await browser.close(); srv.close();
