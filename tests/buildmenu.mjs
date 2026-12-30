// The Building section of the Tab menu (Dec 24, 2026): all eight pieces with their cost, Door and Window among them;
// picking one puts it in your hand; doors and windows built and cut into walls from there; a new door hung in a doorway
// whose door was broken. Needs the game on :8787.
const { chromium } = await import(process.env.PW || 'playwright');
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
const errors = [];
const open = async (url) => {
  const p = await (await browser.newContext({ viewport: { width: 900, height: 560 } })).newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(url);
  await p.waitForFunction(() => window.__game && window.__game.running, null, { timeout: 120000 });
  await p.evaluate(() => {
    const g = window.__game;
    g.post.render = () => {}; g.renderer.render = () => {};
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    window.H = {
      wait,
      look(x, y, z) { const c = g.camera.position, dx = x - c.x, dy = y - c.y, dz = z - c.z; g.player.yaw = Math.atan2(-dx, -dz); g.player.pitch = Math.atan2(dy, Math.hypot(dx, dz)); window.__step(2); },
      at(x, y, z) { g.player.pos.set(x, y, z); g.player.vel.set(0, 0, 0); window.__step(3); },
      async go(x, z) { // stand there once the ground is loaded
        g.player.pos.set(x, g.gen.height(x, z) + 1, z);
        for (let k = 0; k < 80 && !g.terrain.isLoaded(x, z); k++) { await wait(100); window.__step(1); }
        await wait(300); window.__step(3);
        g.player.pos.y = g.terrain.groundAt(x, g.gen.height(x, z) + 6, z, 20) ?? g.gen.height(x, z); g.player.vel.set(0, 0, 0); window.__step(2);
      },
      ground(x, z) { return g.terrain.groundAt(x, g.gen.height(x, z) + 8, z, 30) ?? g.gen.height(x, z); },
      key(code) { g.input.pressedSet.add(code); window.__step(1); },
      wheel(n) { g.input.wheel = n; window.__step(1); g.input.wheel = 0; },
      async click() { window.__step(2); const p = g.tool.plan, r = { t: p?.t, valid: !!p?.valid, why: p?.why || '', cut: p?.cut || null }; g.input.mousePressed[0] = true; g.input.mouseDown[0] = true; window.__step(1); g.input.mouseDown[0] = false; await wait(120); window.__step(1); return r; },
      plan() { window.__step(2); const p = g.tool.plan; return { t: p?.t, valid: !!p?.valid, why: p?.why || '', cut: p?.cut || null, pos: p?.pos?.toArray().map((v) => +v.toFixed(2)) }; },
      all(t) { return [...g.build.pieces.values()].filter((p) => !t || p.t === t); },
      flat(n = 1, minH = 2.2) {
        for (const isl of g.gen.islands) for (let r = 10; r < 140; r += 3) for (let a = 0; a < 6.28; a += 0.2) {
          const x = Math.floor((isl.x + Math.cos(a) * r) / 3) * 3, z = Math.floor((isl.z + Math.sin(a) * r) / 3) * 3, h = g.gen.height(x, z);
          if (h < minH) continue;
          let lo = 1e9, hi = -1e9; for (let i = -3; i <= n * 3 + 3; i += 1.5) for (let j = -3; j <= n * 3 + 3; j += 1.5) { const y = g.gen.height(x + i, z + j); lo = Math.min(lo, y); hi = Math.max(hi, y); }
          if (hi - lo < 0.6 && !H.all().some((p) => Math.hypot(p.p.x - x, p.p.z - z) < n * 3 + 14)) return { x, z, h: hi };
        }
      },
      // a square whose ground falls away toward +x, rising toward -x (uphill next door)
      slope() {
        const isl = g.gen.islands[0];
        for (let r = 8; r < 160; r += 2) for (let a = 0; a < 6.28; a += 0.13) {
          const x = Math.floor((isl.x + Math.cos(a) * r) / 3) * 3, z = Math.floor((isl.z + Math.sin(a) * r) / 3) * 3;
          if (g.gen.height(x, z) < 3) continue;
          const up = g.gen.height(x - 1.5, z + 1.5) - g.gen.height(x + 1.5, z + 1.5), up2 = g.gen.height(x - 4.5, z + 1.5) - g.gen.height(x - 1.5, z + 1.5);
          const side = Math.abs(g.gen.height(x - 1.5, z) - g.gen.height(x - 1.5, z + 3));
          if (up > 0.5 && up < 1.2 && up2 > 0.4 && up2 < 1.2 && side < 0.5 && !H.all().some((p) => Math.hypot(p.p.x - x, p.p.z - z) < 25)) return { x, z };
        }
      },
    };
  });
  return p;
};


// ---------- 1) the menu ----------
const page = await open('http://localhost:8787/?debug&noloop&autostart=offline&time=0.4');
const menu = await page.evaluate(async () => {
  const g = window.__game, out = { picks: {} }; g.mobs.spawnAround = () => {};
  const T = (id) => document.querySelector(`#craft [data-build="${id}"]`);
  Object.keys(g.inv).forEach((k) => { g.inv[k] = 0; }); g.inv.palm = 1;
  H.key('Tab'); out.open = g.craftMenu.open;
  out.first = document.querySelector('#craft-list h3').textContent; out.names = [...document.querySelectorAll('#craft [data-build]')].map((b) => b.closest('.recipe').querySelector('b').textContent);
  out.recipes = document.querySelectorAll('#craft [data-recipe]').length;
  const card = (id) => { const c = T(id).closest('.recipe'); return { need: c.querySelector('.need').textContent, can: c.classList.contains('can') }; };
  out.wall1 = card('wall'); out.door1 = card('doorway');
  for (const id of ['floor', 'wall', 'doorway', 'window', 'halfwall', 'stairs', 'roof', 'triangle']) {
    if (!g.craftMenu.open) g.toggleCraft(true);
    T(id).click(); window.__step(2);
    out.picks[id] = { type: g.tool.type, slot: g.slot + 1, open: g.craftMenu.open, active: g.tool.active, label: document.querySelectorAll('#hotbar .slot')[g.slot].textContent };
  }
  return out;
});
ok(menu.open && /^Building/.test(menu.first), `Tab opens with the building pieces at the top (${menu.first})`);
ok(menu.names.join() === 'Floor,Wall,Door,Window,Half wall,Stairs,Roof,Roof end' && menu.recipes > 30, `all eight pieces, Door and Window among them; the ${menu.recipes} recipes are still there`);
ok(menu.wall1.need === '1 palm wood' && menu.wall1.can && menu.door1.need === '2 palm wood' && !menu.door1.can, `each shows what it costs and whether you have it (wall ${menu.wall1.need}, door ${menu.door1.need})`);
const want = { floor: 5, wall: 6, doorway: 6, window: 6, halfwall: 6, stairs: 7, roof: 8, triangle: 8 };
ok(Object.entries(want).every(([t, s]) => menu.picks[t].type === t && menu.picks[t].slot === s && !menu.picks[t].open && menu.picks[t].active), `Build closes the menu with that piece in your hand, on its slot (${Object.entries(menu.picks).map(([t, p]) => `${t}:${p.slot}`).join(' ')})`);

// ---------- 2) building a door and a window from the menu, in survival ----------
const built = await page.evaluate(async () => {
  const g = window.__game, out = {}, s = H.flat(1), pick = (t) => { if (!g.craftMenu.open) g.toggleCraft(true); document.querySelector(`#craft [data-build="${t}"]`).click(); window.__step(20); };
  const n = (t) => H.all(t).length; g.inv.palm = 40; g.tool.material = 'wood';
  await H.go(s.x + 1.5, s.z - 2.5); pick('floor'); H.look(s.x + 1.5, H.ground(s.x + 1.5, s.z + 1.5), s.z + 1.5); out.floor = await H.click(); await H.wait(60); window.__step(20);
  const top = H.all('floor')[0].max.y; g.player.pos.set(s.x + 1.5, top + 0.01, s.z + 1.5); window.__step(5);
  let p0 = g.inv.palm; pick('doorway'); H.look(s.x + 1.5, top + 0.02, s.z + 2.95); out.door = await H.click(); await H.wait(60); window.__step(20); out.doorPaid = p0 - g.inv.palm; out.doors = [n('doorway'), n('door')];
  p0 = g.inv.palm; pick('window'); H.look(s.x + 2.95, top + 0.02, s.z + 1.5); out.win = await H.click(); await H.wait(60); window.__step(20); out.winPaid = p0 - g.inv.palm; out.wins = n('window');
  // a plain wall, then a window cut into it from the menu
  pick('wall'); H.look(s.x + 0.05, top + 0.02, s.z + 1.5); out.wall = await H.click(); await H.wait(60); window.__step(20);
  p0 = g.inv.palm; pick('window'); H.look(s.x, top + 1.5, s.z + 1.5); window.__step(2); { const T = g.tool, e = T.cutGhost.matrix.elements; out.mark = { hole: T.cutGhost.visible, whole: T.ghosts.window.visible, w: Math.hypot(e[0], e[1], e[2]), h: Math.hypot(e[4], e[5], e[6]) }; } out.cut = await H.click(); await H.wait(60); window.__step(20); out.cutPaid = p0 - g.inv.palm; out.after = [n('wall'), n('window')];
  { const w = H.all('window')[0], c = w.center, along = Math.abs(w.max.x - w.min.x) > 1, at = (a, y) => g.build.pointInside(c.x + (along ? a : 0), w.min.y + y, c.z + (along ? 0 : a)); out.solid = [at(0, 1.65), at(-0.55, 1.65), at(0.55, 1.65), at(0, 1.1), at(0, 2.2)]; }
  // E opens the door
  const d = H.all('door')[0]; g.selectSlot(0); H.look(s.x + 1.5, top + 1.2, s.z + 3); H.key('KeyE'); await H.wait(60); window.__step(2); out.opened = !!H.all('door')[0].o;
  g.selectSlot(5); pick('doorway'); H.look(s.x + 0.3, top + 1.2, s.z + 3); out.openDoor = H.plan(); g.selectSlot(0); H.look(s.x + 0.95, top + 1.2, s.z + 3.6); H.key('KeyE'); await H.wait(60); window.__step(2);
  // the door gets broken (the doorway stays): hang a new one
  g.net.sendBuild({ op: 'del', id: d.id }); await H.wait(60); window.__step(20); out.broken = [n('doorway'), n('door')];
  p0 = g.inv.palm; pick('doorway'); H.look(s.x + 0.3, top + 1.2, s.z + 3); out.info = document.getElementById('build-info').textContent; out.hang = await H.click(); await H.wait(60); window.__step(40);
  out.hangPaid = p0 - g.inv.palm; out.hung = [n('doorway'), n('door')];
  const nd = H.all('door')[0], dw = H.all('doorway')[0]; out.inHole = !!nd && Math.abs(nd.center.x - dw.center.x) < 0.1 && Math.abs(nd.center.z - dw.center.z) < 0.1 && nd.a[0] === dw.id;
  out.again = await H.click(); await H.wait(60); window.__step(20); out.stillOne = n('door');
  // through the empty opening it works too; without wood it says what's missing
  g.net.sendBuild({ op: 'del', id: nd.id }); await H.wait(60); window.__step(20); g.inv.palm = 0; H.look(s.x + 1.5, top + 0.4, s.z + 3.0); out.poor = H.plan();
  g.inv.palm = 3; H.look(s.x + 1.5, top + 0.03, s.z + 2.9); out.through = await H.click(); await H.wait(60); window.__step(40); out.hung2 = [n('doorway'), n('door')];
  const nd2 = H.all('door')[0]; g.selectSlot(0); H.look(s.x + 1.5, top + 1.2, s.z + 3); H.key('KeyE'); await H.wait(60); window.__step(2); out.opens2 = !!H.all('door')[0]?.o && nd2.id !== nd.id;
  return out;
});
ok(built.floor.valid && built.door.valid && built.doors.join() === '1,1' && built.doorPaid === 2, `Door from the menu: a doorway with its door, 2 palm wood (${built.door.why || 'ok'}, ${built.doors}, paid ${built.doorPaid})`);
ok(built.win.valid && built.wins === 1 && built.winPaid === 1, `Window from the menu: 1 palm wood (${built.win.why || 'ok'}, paid ${built.winPaid})`);
ok(built.wall.valid && built.cut.valid && built.cut.cut && built.cutPaid === 0 && built.after.join() === '0,2', `Window aimed at a wall cuts into it for free (${built.cut.why || 'ok'}, walls,windows ${built.after})`);
ok(built.mark.hole && !built.mark.whole && built.mark.w < 1 && built.mark.h < 1, `the preview marks only the small hole, not the whole wall (${built.mark.w.toFixed(1)} x ${built.mark.h.toFixed(1)} m of 3 x 3)`);
ok(built.solid.join() === 'false,true,true,true,true', `the window is a small opening with wall on all sides (inside, left, right, below, above: ${built.solid})`);
ok(built.opened, 'E opens the door');
ok(!built.openDoor.valid && built.openDoor.why === 'Already built', `a door standing open still counts as its doorway's door (${built.openDoor.why || 'would hang another'})`);
ok(built.broken.join() === '1,0' && built.hang.valid && built.hung.join() === '1,1' && built.inHole && built.hangPaid === 1, `a broken door can be replaced: the new one hangs in the old doorway for 1 palm wood ("${built.info}", paid ${built.hangPaid})`);
ok(!built.again.valid && built.stillOne === 1, `no second door in the same doorway (${built.again.why})`);
ok(!built.poor.valid && /Needs 1 palm wood/.test(built.poor.why), `without wood it says so (${built.poor.why})`);
ok(built.through.valid && built.hung2.join() === '1,1' && built.opens2, `aiming at the opening itself hangs one too, and it opens (${built.through.why || 'ok'}, ${built.hung2})`);

// ---------- 3) online: a friend sees the new door ----------
const code = 'M' + Math.random().toString(36).slice(2, 7).toUpperCase();
const A = await open(`http://localhost:8787/?debug&noloop&autostart=${code}&time=0.4&creative&name=Ana`);
const B = await open(`http://localhost:8787/?debug&noloop&autostart=${code}&time=0.4&creative&name=Ben`);
const spot = await A.evaluate(async () => {
  const g = window.__game, s = H.flat(1), pick = (t) => { g.toggleCraft(true); document.querySelector(`#craft [data-build="${t}"]`).click(); window.__step(20); };
  await H.go(s.x + 1.5, s.z - 2.5); pick('floor'); H.look(s.x + 1.5, H.ground(s.x + 1.5, s.z + 1.5), s.z + 1.5); await H.click(); await H.wait(500); window.__step(20);
  const top = H.all('floor')[0].max.y; g.player.pos.set(s.x + 1.5, top + 0.01, s.z + 1.5); window.__step(5);
  pick('doorway'); H.look(s.x + 1.5, top + 0.02, s.z + 2.95); await H.click(); await H.wait(500); window.__step(20);
  const d = H.all('door')[0]; g.net.sendBuild({ op: 'del', id: d.id }); await H.wait(500); window.__step(20);
  const gone = H.all('door').length; H.look(s.x + 0.3, top + 1.5, s.z + 3); const r = await H.click(); await H.wait(600); window.__step(20);
  return { gone, r, doors: H.all('door').length, id: H.all('door')[0]?.id, old: d.id };
});
await B.waitForTimeout(500); await B.evaluate(() => window.__step(5));
const seen = await B.evaluate(() => H.all('door').map((d) => d.id));
ok(spot.gone === 0 && spot.r.valid && spot.doors === 1 && spot.id !== spot.old && seen.join() === spot.id, `online: the new door is saved by the server and a friend sees it (${JSON.stringify({ doors: spot.doors, seen: seen.length })})`);
ok(errors.length === 0, `no page errors (${errors.slice(0, 3).join(' | ')})`);
await browser.close();
