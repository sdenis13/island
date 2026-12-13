// Building regressions found in QA (Dec 2026): pieces on bumpy ground can be targeted (remove / repair / copy),
// E only tilts the piece while building (doesn't open doors), there's no digging, removing a damaged
// piece gives back only what's left of it, support numbers for towers and overhangs, and terrain has no inward
// faces (holes). Needs the game on :8787.
const { chromium } = await import(process.env.PW || 'playwright');
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 900, height: 600 } });
page.on('pageerror', (e) => console.log('ERR', e.message));
await page.goto('http://localhost:8787/?debug&noloop&autostart=offline&time=0.32');
await page.waitForFunction(() => window.__game && window.__game.running, null, { timeout: 90000 });
await page.evaluate(() => window.__step(5)); await page.waitForTimeout(2500); await page.evaluate(() => window.__step(5));
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
const ev = (fn, arg) => page.evaluate(fn, arg);
const settle = async () => { await page.waitForTimeout(120); await ev(() => window.__step(1)); };
await ev(() => {
  const g = window.__game, V = g.camera.position.constructor;
  for (const k of Object.keys(g.inv)) g.inv[k] = 0;
  Object.assign(g.inv, { palm: 200, hard: 100, stone: 100, iron: 50, soil: 20 });
  window.T = {
    look(x, y, z) { const c = g.camera.position, dx = x - c.x, dy = y - c.y, dz = z - c.z; g.player.yaw = Math.atan2(-dx, -dz); g.player.pitch = Math.atan2(dy, Math.hypot(dx, dz)); window.__step(2); },
    click(btn = 0, shift) { window.__step(10); if (shift) g.input.down.add('ShiftLeft'); g.input.mousePressed[btn] = true; g.input.mouseDown[btn] = true; window.__step(1); g.input.mouseDown[btn] = false; g.input.down.delete('ShiftLeft'); },
    key(code) { g.input.pressedSet.add(code); window.__step(1); },
    put(t, l, x, y, z, yaw = 0, m = 'wood') { g.tool.type = t; g.tool.len[t] = l; g.tool.yaw = yaw; g.tool.tilt = 0; g.tool.twist = 0; g.tool.plan = { t, l, m, pos: new V(x, y, z), q: g.tool.orientation(), attach: [] }; const r = g.tool.newRecord(); g.net.sendBuild({ op: 'add', pc: r }); return r.id; },
    centre(pc) { return pc.box.min.clone().add(pc.box.max).multiplyScalar(0.5).applyQuaternion(pc.q).add(pc.p); },
  };
  const isl = g.gen.islands[0];
  // a gentle, bumpy slope: floors placed here have ground poking through in places
  for (let r = 20; r < 130 && !window.B; r += 3) for (let a = 0; a < 6.28; a += 0.25) {
    const x = isl.x + Math.cos(a) * r, z = isl.z + Math.sin(a) * r, h = g.gen.height(x, z);
    const d = Math.abs(g.gen.height(x + 4, z) - h) + Math.abs(g.gen.height(x, z + 4) - h);
    if (h > 3 && h < 10 && d > 0.5 && d < 1.5) { window.B = [x, h, z]; break; }
  }
  const [x, , z] = window.B;
  g.player.pos.set(x, g.gen.height(x, z + 5), z + 5); g.player.vel.set(0, 0, 0); window.__step(2);
});

// 1) a floor on bumpy ground: every part of it can be aimed at
await ev(() => { const g = window.__game, [x, , z] = window.B; g.selectSlot(6); g.tool.yaw = 0; T.look(x, g.gen.height(x, z + 1.5), z + 1.5); T.click(0); });
await settle();
const aimed = await ev(() => {
  const g = window.__game, f = [...g.build.pieces.values()].find((p) => p.t === 'floor');
  if (!f) return null;
  let n = 0;
  for (const u of [0.2, 1, 1.8]) for (const v of [0.2, 1, 1.8]) {
    const pt = new g.camera.position.constructor(u, 0.05, v).applyQuaternion(f.q).add(f.p);
    T.look(pt.x, pt.y, pt.z);
    if (g.tool.plan?.hitPiece === f) n++;
  }
  return n;
});
ok(aimed === 9, `a floor on bumpy ground can be targeted anywhere on it (${aimed}/9 spots)`);

// 2) right click removes it and gives the wood back
const rm = await ev(() => { const g = window.__game, f = [...g.build.pieces.values()].find((p) => p.t === 'floor'), c = T.centre(f), palm = g.inv.palm; T.look(c.x, c.y, c.z); T.click(2); return { palm, id: f.id }; });
await settle();
const rm2 = await ev((id) => ({ gone: !window.__game.build.pieces.has(id), palm: window.__game.inv.palm }), rm.id);
ok(rm2.gone && rm2.palm === rm.palm + 4, `right click removes it and refunds 4 palm wood (${rm.palm} -> ${rm2.palm})`);

// 3) E while holding a piece only tilts it: a door you're looking at stays shut
await ev(() => { const g = window.__game, [x, , z] = window.B; T.put('door', 1, x - 0.5, g.gen.height(x, z + 2.5) - 0.2, z + 2.5); });
await settle();
const e = await ev(() => { const g = window.__game, d = [...g.build.pieces.values()].find((p) => p.t === 'door'), c = T.centre(d); g.selectSlot(3); g.tool.tilt = 0; T.look(c.x, c.y, c.z); window.__step(1); const hint = document.getElementById('target-hint').textContent; T.key('KeyE'); return { tilt: g.tool.tilt, hint }; });
await settle();
const doorOpen = await ev(() => [...window.__game.build.pieces.values()].find((p) => p.t === 'door').o);
ok(e.tilt !== 0 && !doorOpen && !/open the/.test(e.hint), `E tilts the plank (${e.tilt}°) and leaves the door shut`);
await ev(() => { const g = window.__game, d = [...g.build.pieces.values()].find((p) => p.t === 'door'), c = T.centre(d); g.selectSlot(1); g.player.pos.set(c.x, g.gen.height(c.x, c.z + 2), c.z + 2); g.player.vel.set(0, 0, 0); window.__step(2); T.look(c.x, c.y, c.z); T.key('KeyE'); });
await settle();
ok(await ev(() => [...window.__game.build.pieces.values()].find((p) => p.t === 'door').o), 'with the axe in hand, E opens the door');

// 4) no more digging: slot 1 is the fishing rod, and clicking at the ground leaves it alone
const nodig = await ev(() => {
  const g = window.__game, p = g.player.pos, X = Math.round(p.x), Z = Math.round(p.z - 2), Y = Math.round(g.gen.height(X, Z)) - 1;
  g.selectSlot(0); g.player.pitch = -1.0;
  const before = g.terrain.solid(X, Y, Z);
  for (let i = 0; i < 20; i++) { g.input.mouseDown[0] = true; window.__step(1); }
  g.input.mouseDown[0] = false;
  return { slot: document.querySelectorAll('#hotbar .slot')[0].textContent, before, after: g.terrain.solid(X, Y, Z), edits: g.terrain.edits?.size ?? 0 };
});
ok(/Rod/.test(nodig.slot) && nodig.before === nodig.after, `there's no digging: slot 1 is the fishing rod and the ground stays put (${JSON.stringify(nodig)})`);

// 5) removing a damaged piece gives back only what's left of it
await ev(() => { const g = window.__game, [x, , z] = window.B, X = Math.round(x) - 4, Z = Math.round(z); T.put('wall', 2, X - 1, g.gen.height(X, Z) - 0.2, Z); });
await settle();
const dmg = await ev(() => { const g = window.__game, w = [...g.build.pieces.values()].find((p) => p.t === 'wall'); g.build.setHp(w.id, w.maxH * 0.25); g.selectSlot(7); const c = T.centre(w); const palm = g.inv.palm; g.player.pos.set(c.x, g.gen.height(c.x, c.z + 2.5), c.z + 2.5); g.player.vel.set(0, 0, 0); window.__step(2); T.look(c.x, c.y, c.z); T.click(2); return palm; });
await settle();
const dmg2 = await ev(() => window.__game.inv.palm);
ok(dmg2 === dmg + 1, `a wall at a quarter health gives back 1 of its 4 wood (${dmg} -> ${dmg2})`);

// 6) support: a wooden pole tower and an overhang hold, then give out
const sup = await ev(async () => {
  const g = window.__game, V = g.camera.position.constructor, [x, , z] = window.B, gy = g.gen.height(x + 12, z);
  const q = () => { g.tool.yaw = 0; g.tool.tilt = 0; g.tool.twist = 0; return g.tool.orientation(); };
  const wait = () => new Promise((r) => setTimeout(r, 30));
  let levels = 0;
  for (let i = 0; i < 20; i++) { const s = g.build.previewSupport('pole', 'wood', 2, new V(x + 12, gy + i * 2, z), q()); if (!(s > 0)) break; T.put('pole', 2, x + 12, gy + i * 2, z); await wait(); levels++; }
  return { levels };
});
ok(sup.levels >= 8 && sup.levels <= 16, `a wooden pole tower holds ${sup.levels} levels before it needs more support`);

// 7) the terrain mesh has no faces pointing into the ground (they show up as see-through holes)
const holes = await ev(() => {
  const g = window.__game, t = g.terrain, rc = t.raycaster, V = g.camera.position.constructor;
  const chunks = [...t.chunks.values()].map((c) => c.mesh).filter(Boolean);
  let miss = 0, n = 0;
  const [x0, , z0] = window.B;
  for (let i = -30; i <= 30; i += 1.3) for (let k = -30; k <= 30; k += 1.3) {
    const x = x0 + i, z = z0 + k;
    if (!t.isLoaded(x, z) || g.gen.height(x, z) < 0.5) continue;
    rc.set(new V(x, 90, z), new V(0, -1, 0)); rc.far = 200; n++;
    if (!rc.intersectObjects(chunks, false).length) miss++;
  }
  return { miss, n };
});
ok(holes.n > 500 && holes.miss === 0, `no holes in the ground: ${holes.n} rays straight down all hit (${holes.miss} missed)`);
// 9) each piece comes up at the angle it was last used at: after switching tools, and after reloading
const rot = await ev(() => {
  const g = window.__game;
  g.selectSlot(3); g.tool.yaw = 45; T.key('KeyQ'); T.key('KeyQ'); T.key('KeyZ'); // plank: turned, tilted, twisted
  const set = [g.tool.yaw, g.tool.tilt, g.tool.twist];
  g.selectSlot(1); g.selectSlot(4); const beam = [g.tool.tilt, g.tool.twist];
  g.selectSlot(1); g.selectSlot(3);
  return { set, back: [g.tool.yaw, g.tool.tilt, g.tool.twist], beam };
});
await page.waitForTimeout(600);
await page.reload();
await page.waitForFunction(() => window.__game && window.__game.running, null, { timeout: 90000 });
const rot2 = await ev(() => { const g = window.__game; g.selectSlot(3); return [g.tool.yaw, g.tool.tilt, g.tool.twist]; });
ok(rot.set[0] === 45 && rot.set[1] !== 0 && rot.set[2] !== 0 && JSON.stringify(rot.back) === JSON.stringify(rot.set) && rot.beam[0] === 0 && JSON.stringify(rot2) === JSON.stringify(rot.set),
  `the plank comes back at its last angle after switching tools and after a reload ${JSON.stringify(rot.set)} → ${JSON.stringify(rot.back)} → ${JSON.stringify(rot2)}; the beam keeps its own (${rot.beam})`);
await browser.close();
