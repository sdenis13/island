// Terrain seams: the coarse far-away terrain (8 m grid) must not show anywhere near the player, where real chunks
// are loaded. It used to show as a 1 m strip along every chunk edge, which floats over valleys as a see-through
// "grass bridge". And with it hidden, the chunks must still meet without holes. Needs the game on :8787.
const { chromium } = await import(process.env.PW || 'playwright');
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
const page = await browser.newPage({ viewport: { width: 600, height: 600 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.goto('http://localhost:8787/?debug&noloop&autostart=offline&time=0.4');
await page.waitForFunction(() => window.__game && window.__game.running, null, { timeout: 120000 });
const r = await page.evaluate(async () => {
  const g = window.__game, T = g.terrain, out = [];
  for (const isl of g.gen.islands.slice(0, 3)) {
    g.player.pos.set(isl.x, g.gen.height(isl.x, isl.z) + 1, isl.z); g.player.vel.set(0, 0, 0);
    for (let i = 0; i < 60; i++) { window.__step(1, 0.05); await new Promise((r) => setTimeout(r, 30)); }
    const shoot = (only, height, frac, count) => {
      const hidden = [];
      g.scene.traverse((o) => { if (o !== g.scene && o.visible && !only.has(o) && (o.isMesh || o.isPoints || o.isLine || o.isSprite)) { hidden.push(o); o.visible = false; } });
      const cam = new g.camera.constructor(40, 1, 1, 3000);
      cam.position.set(g.player.pos.x, height, g.player.pos.z + 0.01); cam.lookAt(g.player.pos.x, 0, g.player.pos.z); cam.updateMatrixWorld();
      const bg = g.scene.background, fog = g.scene.fog; g.scene.background = null; g.scene.fog = null;
      g.renderer.setClearColor(0x000000, 1); g.renderer.setRenderTarget(null); g.renderer.render(g.scene, cam);
      const gl = g.renderer.getContext(), W = gl.drawingBufferWidth, H = gl.drawingBufferHeight, px = new Uint8Array(W * H * 4);
      gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, px);
      let n = 0; const R = Math.min(W, H) * frac;
      for (let y = Math.floor(H / 2 - R); y < H / 2 + R; y++) for (let x = Math.floor(W / 2 - R); x < W / 2 + R; x++) { const o = (y * W + x) * 4; if (count(px[o] + px[o + 1] + px[o + 2])) n++; }
      for (const o of hidden) o.visible = true;
      g.scene.background = bg; g.scene.fog = fog;
      return n;
    };
    const chunks = [...T.chunks.values()].map((c) => c.mesh).filter(Boolean);
    out.push({ name: isl.name, far: shoot(new Set([T.far]), 260, 0.12, (v) => v > 30), holes: shoot(new Set([T.far, ...chunks]), 400, 0.45, (v) => v <= 3) });
  }
  return out;
});
ok(r.every((i) => i.far === 0), `no coarse far terrain shows where real ground is loaded (no grass "bridges"): ${r.map((i) => `${i.name} ${i.far} px`).join(', ')}`);
ok(r.every((i) => i.holes === 0), `the ground has no holes where chunks meet: ${r.map((i) => `${i.name} ${i.holes} px`).join(', ')}`);
ok(!errors.length, `no page errors ${errors.slice(0, 3).join(' | ')}`);
await browser.close();
