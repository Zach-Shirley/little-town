// Muted headless play-test: boots the game, builds a starter town through real input, screenshots.
// node tools/play.mjs [mobile|desktop] [outdir] [prefix]
import { createRequire } from 'node:module';
import { serve } from './serve.mjs';
const require = createRequire('C:/Users/Owner/AppData/Roaming/npm/node_modules/');
const { chromium } = require('playwright');
const mode = process.argv[2] || 'desktop', out = process.argv[3] || '.', prefix = process.argv[4] || '/';
const port = 5741 + (mode === 'mobile' ? 1 : 0);
const live = prefix.startsWith('http');
const srv = live ? { close() {} } : await serve(port, prefix);
const browser = await chromium.launch({ args: ['--mute-audio'] });
const ctx = await browser.newContext(mode === 'mobile' ? { viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 } : { viewport: { width: 1366, height: 820 } });
const page = await ctx.newPage();
const errors = [];
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', e => errors.push(String(e)));
await page.goto(live ? prefix : `http://127.0.0.1:${port}${prefix}`);
await page.waitForTimeout(800);
await page.screenshot({ path: `${out}/${mode}-0-welcome.png` });
await page.click('#wl-go');
await page.waitForTimeout(300);
// screen coords of a tile
const tileXY = async (x, y) => page.evaluate(([x, y]) => { const R = window.__lt.R; const c = R.cam; return [(x * 32 + 16 - c.x) * c.z + R.w / 2, (y * 32 + 16 - c.y) * c.z + R.h / 2]; }, [x, y]);
const dragTiles = async (a, b) => {
  const [x0, y0] = await tileXY(...a), [x1, y1] = await tileXY(...b);
  if (mode === 'mobile') {
    const cdp = await ctx.newCDPSession(page);
    const pt = (x, y) => [{ x, y, id: 1 }];
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt(x0, y0) });
    for (let k = 1; k <= 8; k++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pt(x0 + (x1 - x0) * k / 8, y0 + (y1 - y0) * k / 8) });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } else {
    await page.mouse.move(x0, y0); await page.mouse.down();
    await page.mouse.move(x1, y1, { steps: 8 }); await page.mouse.up();
  }
  await page.waitForTimeout(80);
};
const tool = async id => { await page.click(`.tool[data-tool="${id}"]`); await page.waitForTimeout(80); };
// camera: center on start area
await page.evaluate(() => { const R = window.__lt.R; R.cam.x = 32 * 32; R.cam.y = 24 * 32; R.cam.z = window.innerWidth < 500 ? 0.42 : 1.1; });
const cy = 24;
await tool('road'); // tool may already be road
await dragTiles([20, cy], [44, cy]);
await dragTiles([32, 18], [32, 30]);
await tool('zR'); await dragTiles([22, cy - 2], [30, cy - 1]); await dragTiles([22, cy + 1], [30, cy + 2]);
await tool('zC'); await dragTiles([34, cy - 2], [38, cy - 1]);
await tool('zI'); await dragTiles([39, cy + 1], [44, cy + 2]);
await tool('power'); await page.click('.card-b[data-b="wind"]'); await dragTiles([34, cy + 1], [34, cy + 1]);
await tool('water'); await page.click('.card-b[data-b="tower"]'); await dragTiles([35, cy + 1], [35, cy + 1]);
await tool('service'); await page.click('.card-b[data-b="park"]'); await dragTiles([36, cy + 1], [36, cy + 1]);
const s1 = await page.evaluate(() => { const s = window.__lt.sim; return { money: Math.round(s.st.money), roads: s.st.stats.roadsBuilt, zones: s.zoneList.length, blds: s.st.blds.map(b => b.t), pS: s.util.pS, wS: s.util.wS }; });
console.log('built', JSON.stringify(s1));
await page.evaluate(() => window.__lt.setSpeed(3));
await page.waitForTimeout(9000);
await page.screenshot({ path: `${out}/${mode}-1-town.png` });
const s2 = await page.evaluate(() => { const s = window.__lt.sim; return { day: s.st.day, pop: s.tot.pop, jobs: s.tot.jc + s.tot.ji, money: Math.round(s.st.money), m: s.st.milestone, dem: s.demand, outP: s.util.outP, outW: s.util.outW, tut: document.querySelector('#tutorial').innerText.slice(0, 200) }; });
console.log('after', JSON.stringify(s2));
// inspect a house
await tool('inspect');
const [hx, hy] = await tileXY(24, cy - 1);
if (mode === 'mobile') await page.tap('#map', { position: { x: hx, y: hy } }); else await page.mouse.click(hx, hy);
await page.waitForTimeout(200);
console.log('info:', (await page.locator('#info').innerText()).replace(/\n/g, ' | ').slice(0, 300));
await page.screenshot({ path: `${out}/${mode}-2-inspect.png` });
// panels
for (const p of ['budget', 'goals']) { await tool(p); await page.waitForTimeout(200); await page.screenshot({ path: `${out}/${mode}-3-${p}.png` }); await page.click('#m-x'); }
await page.evaluate(() => { const x = document.querySelector('#i-x'); if (x) x.click(); });
await tool('view'); await page.click('.ov-b[data-ov="lv"]'); await page.waitForTimeout(200); await page.screenshot({ path: `${out}/${mode}-4-overlay.png` });
// reload: save must survive
await page.evaluate(() => window.__lt.save());
const before = await page.evaluate(() => ({ day: window.__lt.sim.st.day, pop: window.__lt.sim.tot.pop }));
await page.reload(); await page.waitForTimeout(800);
const after = await page.evaluate(() => ({ day: window.__lt.sim.st.day, pop: window.__lt.sim.tot.pop, modal: !document.querySelector('#modal').hidden }));
console.log('reload', JSON.stringify(before), '->', JSON.stringify(after));
const fps = await page.evaluate(() => new Promise(r => { let n = 0; const t0 = performance.now(); const f = () => { n++; if (performance.now() - t0 < 2000) requestAnimationFrame(f); else r(n / 2); }; requestAnimationFrame(f); }));
console.log('fps', fps);
console.log('errors', errors.length ? errors : 'none');
await browser.close(); srv.close();
