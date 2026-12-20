// QA round 2 (Dec 2026): fixes from the deep QA pass.
// - two different players who both kept the default name are both kept (the rejoin clean-up now needs the same
//   browser too, not just the same name)
// - a tall tower that loses its base falls down completely on every screen, and leaves one pile of half its wood
//   (removals are sent a few at a time, so the server's rate limit doesn't swallow any)
// - chopping lots of things quickly: every one is cut and drops its wood (gathers have their own rate budget)
// - the dive tank bar only shows underwater; the axe outlines the piece it would hit
// Needs the game on :8787. Rendering is switched off where the test only checks the game state (software GL can't
// keep up with fast-stepped frames).
const { chromium } = await import(process.env.PW || 'playwright');
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
const errors = [];
async function open(query, name, ctx) {
  ctx ||= await browser.newContext();
  const page = await ctx.newPage({ viewport: { width: 900, height: 560 } });
  page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
  await page.goto(`http://localhost:8787/?debug&noloop${name ? `&name=${name}` : ''}&${query}`);
  await page.waitForFunction(() => window.__game && window.__game.running, null, { timeout: 120000 });
  await page.evaluate(() => {
    const g = window.__game, V = g.camera.position.constructor;
    g.post.render = () => {}; g.renderer.render = () => {};
    window.H = {
      put(t, x, y, z, yaw = 0, tilt = 0, l) { g.tool.type = t; l = l ?? g.tool.len[t]; g.tool.len[t] = l; g.tool.yaw = yaw; g.tool.tilt = tilt; g.tool.twist = 0; g.tool.plan = { t, l, m: 'wood', pos: new V(x, y, z), q: g.tool.orientation(), attach: ['t'] }; const r = g.tool.newRecord(); g.net.sendBuild({ op: 'add', pc: r }); return r.id; },
      look(x, y, z) { const c = g.camera.position, dx = x - c.x, dy = y - c.y, dz = z - c.z; g.player.yaw = Math.atan2(-dx, -dz); g.player.pitch = Math.atan2(dy, Math.hypot(dx, dz)); window.__step(2); },
      at(x, y, z) { g.player.pos.set(x, y, z); g.player.vel.set(0, 0, 0); window.__step(2); },
      flat(size = 10) {
        const isl = g.gen.islands[0];
        let best = null;
        for (let r = 10; r < 150; r += 3) for (let a = 0; a < 6.28; a += 0.2) {
          const x = isl.x + Math.cos(a) * r, z = isl.z + Math.sin(a) * r, h = g.gen.height(x, z);
          if (h < 3) continue;
          let lo = h, hi = h;
          for (let dx = -1; dx <= size; dx += 2) for (let dz = -1; dz <= size; dz += 2) { const y = g.gen.height(x + dx, z + dz); lo = Math.min(lo, y); hi = Math.max(hi, y); }
          if (!best || hi - lo < best.d) best = { x, z, h: hi + 0.05, d: hi - lo };
          if (hi - lo < 0.8) return best;
        }
        return best;
      },
    };
    window.__step(3);
  });
  await page.waitForTimeout(800);
  await page.evaluate(() => window.__step(3));
  return page;
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- two strangers, both called "Castaway" ----------
const code = 'Q' + Math.random().toString(36).slice(2, 7).toUpperCase();
const A = await open(`autostart=${code}&time=0.3`, 'Castaway');
const B = await open(`autostart=${code}&time=0.3`, 'Castaway');
await wait(1500);
const seesA = await A.evaluate(() => { window.__step(3); return { open: window.__game.net.ws?.readyState, others: window.__game.avatars.list.size }; });
const seesB = await B.evaluate(() => { window.__step(3); return { open: window.__game.net.ws?.readyState, others: window.__game.avatars.list.size }; });
ok(seesA.open === 1 && seesB.open === 1 && seesA.others === 1 && seesB.others === 1, `two different players with the same name both stay in (A ${JSON.stringify(seesA)}, B ${JSON.stringify(seesB)})`);

// ---------- a tower loses its base ----------
const tower = await A.evaluate(async () => {
  const g = window.__game, S = H.flat(6);
  for (const k of Object.keys(g.inv)) g.inv[k] = 0;
  H.at(S.x + 12, S.h + 1, S.z + 12);
  const ids = [];
  for (let i = 0; i < 30; i++) { ids.push(H.put('wall', S.x, S.h + i * 3, S.z, 0, 0, 3)); if (i % 10 === 9) { await new Promise((r) => setTimeout(r, 400)); window.__step(1); } }
  await new Promise((r) => setTimeout(r, 1200)); window.__step(2);
  const before = ids.filter((id) => g.build.pieces.has(id)).length;
  const drops0 = g.drops.list.size;
  g.net.sendBuild({ op: 'del', id: ids[0], broke: 1 });
  for (let i = 0; i < 40; i++) { await new Promise((r) => setTimeout(r, 60)); window.__step(1, 0.05); }
  await new Promise((r) => setTimeout(r, 600)); window.__step(3);
  const piles = [...g.drops.list.values()].slice(drops0).map((d) => d.items);
  return { S, ids, before, left: ids.filter((id) => g.build.pieces.has(id)).length, piles };
});
await wait(500);
const towerB = await B.evaluate((ids) => { window.__step(2); return ids.filter((id) => window.__game.build.pieces.has(id)).length; }, tower.ids);
const pile = tower.piles.find((it) => (it.palm || 0) >= 10);
ok(tower.before === 30 && tower.left === 0 && towerB === 0, `a 30-wall tower falls down completely when its base goes, on both screens (built ${tower.before}, left A ${tower.left} / B ${towerB})`);
ok(tower.piles.length <= 2 && pile && pile.palm === Math.floor(29 * 0.5), `what fell lands as one pile of half its wood (${JSON.stringify(tower.piles)})`);

// ---------- chopping fast ----------
const chop = await A.evaluate(async () => {
  const g = window.__game, FELL = ['palm', 'jungle', 'mangrove', 'rock', 'bush', 'banana'];
  const isl = g.gen.islands[0];
  H.at(isl.x, g.gen.height(isl.x, isl.z) + 1, isl.z); window.__step(5);
  const items = g.veg.nearItems.filter((i) => FELL.includes(i.kind)).slice(0, 24);
  const d0 = g.drops.list.size;
  for (const it of items) g.net.sendGather(it.id);
  await new Promise((r) => setTimeout(r, 1500)); window.__step(3);
  return { n: items.length, ids: items.map((i) => i.id), drops: g.drops.list.size - d0 };
});
await wait(400);
const chopB = await B.evaluate((ids) => {
  const g = window.__game, isl = g.gen.islands[0];
  g.player.pos.set(isl.x, g.gen.height(isl.x, isl.z) + 1, isl.z); g.player.vel.set(0, 0, 0); window.__step(5);
  const near = new Set(g.veg.nearItems.map((i) => i.id));
  return ids.filter((id) => !near.has(id)).length;
}, chop.ids);
ok(chop.n >= 15 && chop.drops === chop.n, `chopping ${chop.n} things in one go: every one drops its haul (${chop.drops} piles)`);
ok(chopB === chop.n, `…and they're gone for the other player too (${chopB}/${chop.n})`);
await A.close(); await B.close();

// ---------- offline: tank bar and axe outline ----------
const P = await open('autostart=offline&time=0.3', 'Solo');
const ui = await P.evaluate(async () => {
  const g = window.__game, S = H.flat(6), row = document.getElementById('bar-tank-row');
  g.inv.scuba = 1; g.diving.tank = g.diving.tank * 0.5 || 60;
  H.at(S.x + 5, S.h + 1, S.z + 5); window.__step(3);
  const onLand = getComputedStyle(row).display !== 'none' && !row.hidden && !row.classList.contains('hidden');
  const id = H.put('wall', S.x, S.h, S.z, 0, 0, 3);
  await new Promise((r) => setTimeout(r, 300)); window.__step(2);
  H.at(S.x + 1.5, S.h, S.z + 2.2); g.selectSlot(1); H.look(S.x + 1.5, S.h + 1.5, S.z);
  const axeOn = !!g.axeBox?.visible && g.axePiece?.id === id;
  g.selectSlot(0); window.__step(2);
  const axeOff = !g.axeBox?.visible;
  return { onLand, axeOn, axeOff };
});
ok(!ui.onLand, 'the dive tank bar stays hidden on land, even with a half-empty tank');
ok(ui.axeOn && ui.axeOff, `the axe outlines the piece it would hit, and the outline goes when you put the axe away (${JSON.stringify(ui)})`);
await P.close();

ok(!errors.length, `no page errors ${errors.slice(0, 3).join(' | ')}`);
await browser.close();

// A browser without 3D graphics says so on the menu (it used to hang on "Washing ashore…")
const flat = await chromium.launch({ args: ['--disable-gpu', '--disable-3d-apis'] });
const no3d = await flat.newPage();
await no3d.goto('http://localhost:8787/');
await no3d.click('#btn-offline');
await no3d.waitForFunction(() => document.getElementById('menu-error').textContent, null, { timeout: 15000 }).catch(() => {});
const told = await no3d.evaluate(() => ({ msg: document.getElementById('menu-error').textContent, menu: !document.getElementById('menu').classList.contains('hidden') }));
ok(told.menu && /3D graphics/.test(told.msg), `without WebGL you're back at the menu with a reason ("${told.msg}")`);
// With "How to play" open the panel is taller than the window: you can still scroll up to the buttons
await no3d.setViewportSize({ width: 1000, height: 600 });
await no3d.evaluate(() => { document.querySelector('#menu details').open = true; document.getElementById('menu').scrollTop = 0; });
const top = await no3d.evaluate(() => { const m = document.getElementById('menu'); return { y: m.querySelector('.panel').getBoundingClientRect().top, more: m.scrollHeight > m.clientHeight }; });
ok(top.y >= 0 && top.more, `the menu scrolls to its top with How to play open (top edge at ${Math.round(top.y)} px)`);
await flat.close();
