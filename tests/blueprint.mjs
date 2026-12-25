// Blueprints and rafts you carry: a raft is put down see-through, filled with materials (hold E) and then floats; Shift+E
// picks it up, a click puts it down on land or water; a sail goes onto a raft you have; machines are blueprints too.
// Furniture stands along the grid, R switches between its two directions. Online: friends fill a blueprint together, see
// who carries a raft, can't board it meanwhile, and it's all saved. Needs the game on :8787 and Playwright.
const { chromium } = await import(process.env.PW || 'playwright');
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
const errors = [];
async function open(query, name = 'Tester') {
  const page = await browser.newPage({ viewport: { width: 480, height: 270 } });
  page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
  await page.goto(`http://localhost:8787/?debug&noloop&time=0.32&name=${name}&${query}`);
  await page.waitForFunction(() => window.__game && window.__game.running, null, { timeout: 120000 });
  await page.evaluate(() => {
    const g = window.__game;
    if (g.post) g.post.render = () => {}; g.renderer.render = () => {};
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    window.H = {
      wait, step: (n = 2) => window.__step(n),
      async ready() { for (let i = 0; i < 200 && !g.terrain.isLoaded(g.player.pos.x, g.player.pos.z); i++) { window.__step(1); await wait(30); } await wait(200); window.__step(2); },
      async at(x, z, y) { g.player.pos.set(x, y ?? Math.max(g.gen.height(x, z), -1.4), z); g.player.vel.set(0, 0, 0); g.player.setCamera(0); await H.ready(); g.player.pos.set(x, y ?? g.player.pos.y, z); g.player.setCamera(0); g.camera.updateMatrixWorld(); },
      look(x, y, z) { const c = g.camera.position, dx = x - c.x, dy = y - c.y, dz = z - c.z; g.player.yaw = Math.atan2(-dx, -dz); g.player.pitch = Math.atan2(dy, Math.hypot(dx, dz)); g.player.setCamera(0); g.camera.updateMatrixWorld(); },
      async key(c, shift) { if (shift) g.input.down.add('ShiftLeft'); g.input.pressedSet.add(c); window.__step(1); g.input.down.delete('ShiftLeft'); await wait(H.lag); window.__step(1); },
      async click() { window.__step(12); g.input.mousePressed[0] = true; window.__step(1); await wait(H.lag); window.__step(2); },
      async holdE(s) { g.input.pressedSet.add('KeyE'); g.input.down.add('KeyE'); for (let i = 0; i < s * 10; i++) { window.__step(6); await wait(H.lag / 4); } g.input.down.delete('KeyE'); window.__step(1); await wait(H.lag); window.__step(1); },
      lag: 25,
      craft(id) { g.toggleCraft(true); const b = document.querySelector(`#craft [data-recipe="${id}"]`), o = { label: b.textContent, disabled: b.disabled }; b.click(); if (g.craftMenu.open) g.toggleCraft(false); window.__step(12); return o; },
      raft: () => [...g.vehicles.list.values()][0],
      ghostParts: (v) => v.mesh.userData.parts.filter((p) => { let s = false; p.o.traverse((o) => { if (o.material?.transparent) s = true; }); return s; }).length,
      // the edge of the home island: { dry: on the beach, wet: where a raft floats, out: the way out to sea }
      shore() {
        const home = g.gen.islands[0];
        for (let k = 0; k < 48; k++) {
          const a = (k / 48) * Math.PI * 2, dx = Math.cos(a), dz = Math.sin(a);
          let d = 0; while (d < home.r * 2 && g.gen.height(home.x + dx * d, home.z + dz * d) > 0.5) d += 0.5;
          const x = home.x + dx * d, z = home.z + dz * d;
          if (g.gen.height(x + dx * 8, z + dz * 8) < -1 && g.gen.height(x - dx * 8, z - dz * 8) > 1 && g.gen.height(x - dx * 8, z - dz * 8) < 2.6) return { x, z, dx, dz };
        }
        return null;
      },
    };
  });
  await page.evaluate(() => H.ready());
  return page;
}

// ---------- offline: a raft, from blueprint to water ----------
const A = await open('autostart=offline');
const r1 = await A.evaluate(async () => {
  const g = window.__game, S = H.shore(), out = { S: !!S };
  for (const k of Object.keys(g.inv)) g.inv[k] = 0;
  await H.at(S.x - S.dx * 9, S.z - S.dz * 9);
  H.look(S.x - S.dx * 4, g.gen.height(S.x - S.dx * 4, S.z - S.dz * 4), S.z - S.dz * 4);
  out.menu = H.craft('raft'); // with nothing in the pack
  out.info = document.querySelector('#build-info')?.textContent || '';
  out.carry = !!g.bp.carry;
  await H.click();
  const v = H.raft(); out.down = !!v; if (!v) return { ...out, why: g.bp.carry?.spot?.why };
  out.land = v.land; out.bp = JSON.stringify(v.rec.bp); out.ghost = H.ghostParts(v); out.parts = v.mesh.userData.parts.length;
  H.look(v.pos.x, v.pos.y, v.pos.z); window.__step(1); out.hint0 = g.raftHint;
  await H.key('KeyE'); out.still = H.raft().rec.bp && Object.keys(H.raft().rec.bp).length === 0 && !g.ride;
  g.inv.palm = 2; g.inv.rope = 1;
  await H.holdE(2); out.after1 = JSON.stringify(H.raft().rec.bp); out.left1 = [g.inv.palm, g.inv.rope]; out.ghost1 = H.ghostParts(H.raft());
  window.__step(1); out.hint1 = g.raftHint;
  g.inv.palm = 5; g.inv.rope = 5;
  await H.holdE(2.5); out.done = !H.raft().rec.bp; out.left2 = [g.inv.palm, g.inv.rope]; out.ghost2 = H.ghostParts(H.raft());
  H.look(H.raft().pos.x, H.raft().pos.y, H.raft().pos.z); window.__step(1); out.hint2 = g.raftHint;
  return out;
});
ok(r1.menu && !r1.menu.disabled && /blueprint/i.test(r1.menu.label) && r1.carry, `the raft is a blueprint: no workbench and nothing in the pack needed ("${r1.menu?.label}")`);
ok(r1.down && r1.land && r1.bp === '{}' && r1.ghost === r1.parts, `put down on the beach, all ${r1.parts} parts see-through (${r1.ghost})`);
ok(/still needs 3 palm wood, 4 rope/.test(r1.hint0) && r1.still, `looking at it says what it needs; E with empty hands adds nothing ("${r1.hint0}")`);
ok(r1.after1 === '{"palm":2,"rope":1}' && r1.left1.join() === '0,0' && r1.ghost1 > 0 && r1.ghost1 < r1.ghost, `holding E puts in what you have: ${r1.after1}, ${r1.ghost - r1.ghost1} parts now solid`);
ok(r1.done && r1.left2.join() === '4,2' && r1.ghost2 === 0, `the rest finishes it and takes no more than it needs (palm, rope left ${r1.left2.join(', ')})`);
ok(/pick up the raft and carry it to the water/.test(r1.hint2), `on land it says to carry it to the water ("${r1.hint2}")`);

const r2 = await A.evaluate(async () => {
  const g = window.__game, S = H.shore(), out = {}, v = H.raft(), from = v.pos.clone();
  await H.key('KeyE', true); out.up = !!g.bp.carry?.v; out.hidden = !H.raft().mesh.visible;
  // hotbar keys don't make you drop it
  await H.key('Digit2'); out.kept = !!g.bp.carry; window.__step(15);
  await H.key('KeyE', true); window.__step(20); out.back = !g.bp.carry && H.raft().pos.distanceTo(from) < 0.01 && H.raft().mesh.visible;
  H.look(from.x, from.y, from.z); window.__step(20);
  await H.key('KeyE', true); window.__step(20);
  await H.at(S.x, S.z); H.look(S.x + S.dx * 6, 0, S.z + S.dz * 6); window.__step(2);
  const yaw0 = g.bp.carry.spot.yaw; await H.key('KeyR'); const yaw1 = g.bp.carry.spot.yaw; await H.key('KeyR');
  out.turn = Math.abs(Math.round((yaw1 - yaw0) / (Math.PI / 2))) % 2 === 1 && Math.abs(g.bp.carry.spot.yaw - yaw0) < 1e-6;
  const steps = []; for (let d = 4; d <= 12; d++) { await H.at(S.x + S.dx * d, S.z + S.dz * d); H.look(S.x + S.dx * (d + 5), -0.5, S.z + S.dz * (d + 5)); window.__step(2); steps.push(g.bp.carry.spot.land); if (!g.bp.carry.spot.land) break; }
  out.why = g.bp.carry.spot.why; await H.click();
  const w = H.raft(); out.water = !w.land && !g.bp.carry && w.pos.distanceTo(from) > 4; out.n = g.vehicles.list.size;
  H.look(w.pos.x, w.pos.y, w.pos.z); window.__step(1); out.hint = g.raftHint;
  await H.key('KeyE'); out.ride = g.ride?.seat;
  const p0 = w.pos.clone(); g.input.down.add('KeyW'); window.__step(150); g.input.down.delete('KeyW'); out.went = g.ride ? g.ride.v.pos.distanceTo(p0) : 0;
  await H.key('KeyE'); out.off = !g.ride;
  return out;
});
ok(r2.up && r2.hidden && r2.kept, 'Shift+E picks the raft up; a hotbar key doesn\'t drop it');
ok(r2.back, 'Shift+E again puts it back where it was');
ok(r2.turn, 'R turns it between two directions');
ok(r2.water && r2.n === 1 && /sit down/.test(r2.hint), `carried to the sea and put down on the water (${r2.why || 'fits'}, "${r2.hint}")`);
ok(r2.ride === 0 && r2.went > 3 && r2.off, `E boards it and it paddles (${r2.went.toFixed(1)} m)`);

// ---------- a sail for a raft you have; taking one apart; a raft crafted before blueprints ----------
const r3 = await A.evaluate(async () => {
  const g = window.__game, out = {}, v = H.raft();
  await H.at(v.pos.x - 3.4, v.pos.z, -1.4); window.__step(30); H.look(v.pos.x, 0.1, v.pos.z); // (let the body settle in the water before aiming: it may have come off the deck)
  H.craft('sailraft'); window.__step(2); await H.click();
  out.up = !!H.raft().rec.up; out.n = g.vehicles.list.size; out.bp = JSON.stringify(H.raft().rec.bp);
  for (const k of Object.keys(g.inv)) g.inv[k] = 0;
  H.look(H.raft().pos.x, 0.1, H.raft().pos.z); window.__step(1); out.hint = g.raftHint;
  await H.key('KeyE'); out.boards = !!g.ride; if (g.ride) await H.key('KeyE'); // still usable while it waits for its sail
  await H.at(H.raft().pos.x - 3.2, H.raft().pos.z, -1.4); window.__step(30); H.look(H.raft().pos.x, 0.1, H.raft().pos.z);
  Object.assign(g.inv, { rope: 2, hard: 2, cloth: 3 }); await H.holdE(2.5);
  out.sail = H.raft().sail && !H.raft().rec.bp; out.left = g.inv.rope + g.inv.hard + g.inv.cloth;
  H.look(H.raft().pos.x, 0.1, H.raft().pos.z); await H.key('KeyE', true); window.__step(15); await H.key('KeyX');
  out.gone = g.vehicles.list.size === 0 && !g.bp.carry; out.got = [g.inv.palm, g.inv.rope, g.inv.hard, g.inv.cloth].join();
  g.inv.raft = 1; g.toggleCraft(true); const b = document.querySelector('[data-action="put-raft"]'); out.old = !!b; b?.click(); window.__step(15); await H.click();
  out.oldDown = g.vehicles.list.size === 1 && !H.raft().rec.bp && g.inv.raft === 0;
  return out;
});
ok(r3.up && r3.n === 1 && r3.bp === '{"palm":3,"rope":4}', `a sail raft blueprint put on a raft you have only needs the sail (${r3.bp})`);
ok(r3.boards, `it can still be boarded while it waits for its sail ("${r3.hint}")`);
ok(r3.sail && r3.left === 0, `rope, hardwood and cloth finish the sail raft`);
ok(r3.gone && r3.got === '3,6,2,3', `X takes a raft you're holding apart: everything comes back (${r3.got})`);
ok(r3.old && r3.oldDown, 'a raft crafted before blueprints can still be put down from the pack');

// ---------- machines ----------
const r4 = await A.evaluate(async () => {
  const g = window.__game, out = {}, S = H.shore();
  for (const k of Object.keys(g.inv)) g.inv[k] = 0;
  const x = S.x - S.dx * 12, z = S.z - S.dz * 12; await H.at(x, z);
  const tx = x - S.dx * 2.6, tz = z - S.dz * 2.6; H.look(tx, g.gen.height(tx, tz), tz);
  out.menu = H.craft('windmill'); await H.click();
  const pc = () => [...g.build.pieces.values()].find((p) => p.t === 'windmill');
  out.down = !!pc()?.rec.bp; if (!pc()) return { ...out, why: g.tool.plan?.why };
  const c = pc().center; out.solid = g.build.pointInside(c.x, pc().p.y + 1, c.z); out.rotors0 = (g.power.fresh(), g.power.rotors.size);
  out.quest0 = [...g.build.pieces.values()].some((p) => p.t === 'windmill' && !p.rec.bp);
  H.look(c.x, pc().p.y + 1.2, c.z); window.__step(1); out.hint = g.raftHint;
  Object.assign(g.inv, { hard: 4 }); await H.holdE(1.5); out.part = JSON.stringify(pc().rec.bp);
  // the axe takes a blueprint down and gives back what's in it
  g.selectSlot(1); H.look(c.x, pc().p.y + 1.0, c.z); window.__step(2); g.input.mouseDown[0] = true; window.__step(2); g.input.mouseDown[0] = false; await H.wait(60); window.__step(2);
  out.gone = !pc(); out.drop = JSON.stringify([...g.drops.list.values()].map((d) => d.items));
  H.look(tx, g.gen.height(tx, tz), tz); H.craft('windmill'); await H.click();
  Object.assign(g.inv, { hard: 6, iron: 4, cloth: 3, parts: 2, copper: 2 }); H.look(c.x, pc().p.y + 1.2, c.z); await H.holdE(4);
  out.done = pc() && !pc().rec.bp; out.left = g.inv.iron + g.inv.cloth + g.inv.parts + g.inv.copper;
  window.__step(2); g.power.fresh(); out.rotors = g.power.rotors.size; out.solid2 = g.build.pointInside(c.x, pc().p.y + 1, c.z);
  return out;
});
ok(r4.menu && !r4.menu.disabled && r4.down && !r4.solid && r4.rotors0 === 0 && !r4.quest0, 'a windmill goes down as a blueprint too, away from any workbench: see-through, walk-through, not working yet');
ok(/still needs 6 hardwood/.test(r4.hint) && r4.part === '{"hard":4}', `…filled the same way ("${r4.hint}")`);
ok(r4.gone && /"hard":4/.test(r4.drop), `the axe takes a blueprint down in one hit and gives back what was in it (${r4.drop})`);
ok(r4.done && r4.left === 0 && r4.rotors === 1 && r4.solid2, 'finished, it is a real windmill with a turning rotor');

// ---------- furniture angles ----------
const r5 = await A.evaluate(async () => {
  const g = window.__game, out = { yaws: [] }, S = H.shore();
  Object.assign(g.inv, { palm: 90, stone: 90, fiber: 90, rope: 9, drift: 20 });
  await H.at(S.x - S.dx * 12, S.z - S.dz * 12);
  for (const cam of [0.3, 1.1, 2.0, -2.5]) { g.player.yaw = cam; H.craft('bench'); g.player.yaw = cam; g.player.pitch = -0.7; window.__step(2); out.yaws.push(Math.round(g.tool.yaw)); g.selectSlot(1); }
  const set = new Set(); H.craft('bench'); for (let i = 0; i < 4; i++) { set.add(Math.round(g.tool.yaw)); await H.key('KeyR'); } for (let i = 0; i < 3; i++) { g.input.wheel = 1; window.__step(1); set.add(Math.round(g.tool.yaw)); }
  out.set = [...set].sort(); out.keys = g.tool.keysHelp();
  if (g.tool.yaw !== 90) await H.key('KeyR');
  g.selectSlot(1); const rest = []; for (const id of ['bed', 'chest', 'campfire', 'garden', 'compost', 'spikes']) { H.craft(id); rest.push(Math.round(g.tool.yaw)); g.selectSlot(1); } out.rest = rest;
  return out;
});
ok(new Set(r5.yaws).size === 1 && r5.yaws[0] % 90 === 0, `a workbench always starts at the same angle, whichever way you face (${r5.yaws.join(', ')})`);
ok(r5.set.join() === '0,90', `R and the wheel switch between two angles (${r5.set.join(', ')})`);
ok(r5.rest.every((y) => y === 90), `the next things you place keep the angle you last used (${r5.rest.join(', ')})`);
await A.close();

// ---------- online ----------
const code = 'P' + Math.floor(Math.random() * 1e5);
const B = await open(`autostart=${code}`, 'Ana'), C = await open(`autostart=${code}`, 'Ben');
for (const p of [B, C]) await p.evaluate(() => { H.lag = 160; });
const spot = await B.evaluate(async () => {
  const g = window.__game, S = H.shore(); for (const k of Object.keys(g.inv)) g.inv[k] = 0;
  await H.at(S.x - S.dx * 9, S.z - S.dz * 9); H.look(S.x - S.dx * 4, g.gen.height(S.x - S.dx * 4, S.z - S.dz * 4), S.z - S.dz * 4);
  H.craft('raft'); await H.click(); const v = H.raft(); g.inv.palm = 3; H.look(v.pos.x, v.pos.y, v.pos.z); await H.holdE(1.5); return v.pos.toArray();
});
const seen = await C.evaluate(async (p) => {
  const g = window.__game; window.__step(2); const v = H.raft(), out = { n: g.vehicles.list.size, bp: JSON.stringify(v?.rec.bp), d: v && Math.hypot(v.pos.x - p[0], v.pos.z - p[2]) };
  for (const k of Object.keys(g.inv)) g.inv[k] = 0;
  const S = H.shore(); await H.at(S.x - S.dx * 8.6, S.z - S.dz * 8.6); H.look(v.pos.x, v.pos.y, v.pos.z); g.inv.rope = 6; await H.holdE(2); out.done = !H.raft().rec.bp; out.rope = g.inv.rope; return out;
}, spot);
ok(seen.n === 1 && seen.bp === '{"palm":3}' && seen.d < 0.1, `a friend sees the blueprint and what's in it (${seen.bp})`);
ok(seen.done && seen.rope === 2, `…and finishes it: 4 of their 6 rope went in (${seen.rope} left)`);
const carried = await B.evaluate(async () => { const g = window.__game; window.__step(1); const v = H.raft(); H.look(v.pos.x, v.pos.y, v.pos.z); await H.key('KeyE', true); const S = H.shore(); await H.at(S.x - S.dx * 16, S.z - S.dz * 16); g.sendState(); await H.wait(200); g.sendState(); await H.wait(200); g.sendState(); return { carry: !!g.bp.carry?.v, done: !v.rec.bp, p: g.player.pos.toArray() }; });
const other = await C.evaluate(async (p) => {
  const g = window.__game; await H.wait(250); window.__step(2); await H.wait(50); window.__step(2); const v = H.raft(), m = v.mesh.position, out = { by: !!v.rec.by, over: Math.hypot(m.x - p[0], m.z - p[2]), up: m.y - p[1], aimed: !!g.vehicles.nearest(v.pos) };
  g.net.sendSeat(v.id, 0); g.net.sendVeh({ op: 'place', id: v.id, p: [0, 0, 0], yaw: 0, land: 0 }); g.net.sendVeh({ op: 'del', id: v.id }); await H.wait(300); window.__step(1); out.ride = !!g.ride; out.n = g.vehicles.list.size; return out;
}, carried.p);
ok(carried.carry && other.by && other.over < 1.5 && other.up > 1.5, `a friend sees you carry it over your head (${other.over.toFixed(1)} m off, ${other.up.toFixed(1)} m up)`);
ok(!other.aimed && !other.ride && other.n === 1, 'nobody else can board, move or take apart a raft in your hands');
const put = await B.evaluate(async () => { const g = window.__game; const S = H.shore(); H.look(S.x - S.dx * 24, g.gen.height(S.x - S.dx * 24, S.z - S.dz * 24), S.z - S.dz * 24); window.__step(2); const why = g.bp.carry.spot.why; await H.click(); const v = H.raft(); return { why, carry: !!g.bp.carry, p: v.pos.toArray(), land: v.land, by: !!v.rec.by }; });
await C.evaluate(async () => { await H.wait(200); window.__step(2); });
const putC = await C.evaluate(() => { const v = H.raft(); return { p: v.pos.toArray(), by: !!v.rec.by, vis: v.mesh.visible }; });
ok(!put.carry && put.land && !putC.by && putC.vis && Math.hypot(put.p[0] - putC.p[0], put.p[2] - putC.p[2]) < 0.05, `put down, everyone sees it in its new place (${put.why || 'fits'})`);
// leaving with it in hand: it's back where it was
// (step up to it first: from where it was put down it's right at the edge of your reach)
await B.evaluate(async () => { const g = window.__game, v = H.raft(), d = v.pos.clone().sub(g.player.pos).setY(0), k = 1 - 3.6 / d.length(); await H.at(g.player.pos.x + d.x * k, g.player.pos.z + d.z * k); H.look(v.pos.x, v.pos.y, v.pos.z); window.__step(1); await H.key('KeyE', true); });
const heldC = await C.evaluate(async () => { for (let i = 0; i < 40 && !H.raft().rec.by; i++) await H.wait(100); return !!H.raft().rec.by; });
await B.close();
const freed = await C.evaluate(async () => { for (let i = 0; i < 60 && H.raft().rec.by; i++) await H.wait(100); window.__step(2); const v = H.raft(); return { by: !!v.rec.by, p: v.pos.toArray(), vis: v.mesh.visible }; });
ok(heldC && !freed.by && freed.vis && Math.hypot(freed.p[0] - put.p[0], freed.p[2] - put.p[2]) < 0.05, `if you leave while carrying it, it lies where it was (held ${heldC}, ${JSON.stringify(freed)}, put at ${put.p.map((x) => x.toFixed(2))})`);
await C.close(); await new Promise((r) => setTimeout(r, 600));
const D = await open(`autostart=${code}`, 'Cat');
const saved = await D.evaluate(() => { const v = H.raft(); return v && { p: v.pos.toArray(), land: v.land, bp: !!v.rec.bp }; });
ok(saved && saved.land && !saved.bp && Math.hypot(saved.p[0] - put.p[0], saved.p[2] - put.p[2]) < 0.05, 'the finished raft is saved where it was put down');
ok(!errors.length, `no page errors ${errors.slice(0, 3).join(' | ')}`);
await browser.close();
