// Screenshot helper: node tests/shot.mjs "<query>" out.png [frames]
// Needs Playwright (set PW to its index.mjs if it isn't installed locally) and the game running on :8787 (npm run preview).
const { chromium } = await import(process.env.PW || 'playwright');
const [query = 'debug&noloop&autostart=offline', out = 'tests/out/shot.png', frames = '20', setup = ''] = process.argv.slice(2);
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(m.text()); });
await page.goto(`http://localhost:8787/?${query}`);
await page.waitForFunction(() => window.__game && window.__game.running, null, { timeout: 90000 });
const t0 = Date.now();
// frames -> wait for workers -> setup code -> AFTER frames -> wait -> 3 frames -> screenshot
await page.evaluate((n) => window.__step(n), +frames);
await page.waitForTimeout(+(process.env.WAIT || 1500));
if (setup) await page.evaluate(setup);
if (process.env.AFTER) await page.evaluate((n) => window.__step(n), +process.env.AFTER);
await page.waitForTimeout(+(process.env.WAIT || 1500));
await page.evaluate(() => window.__step(3));
const stats = await page.evaluate(() => ({ ...window.__game.stats(), pos: window.__game.player.pos.toArray().map((v) => +v.toFixed(2)), swim: window.__game.player.swimming }));
console.log('steps ms', Date.now() - t0, JSON.stringify(stats));
await page.screenshot({ path: out });
if (errors.length) console.log('ERRORS:\n' + [...new Set(errors)].slice(0, 15).join('\n'));
await browser.close();
