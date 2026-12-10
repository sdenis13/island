// The running game: renderer, world systems, the frame loop, digging/filling and multiplayer wiring.
import * as THREE from 'three';
import { createWorldGen, SEA, HARD } from './gen.js';
import { Terrain } from './terrain.js';
import { createSky, DAY_LENGTH, clockText } from './sky.js';
import { createWater } from './water.js';
import { createVegetation } from './vegetation.js';
import { Player, RADIUS, HEIGHT } from './player.js';
import { Avatars } from './avatars.js';
import { Hud } from './hud.js';
import { createPost } from './post.js';
import { shared } from './shaders.js';
import { settings, quality } from './settings.js';
import { hashString } from './noise.js';
import { BuildWorld, BuildTool } from './building.js';
import { PIECES } from './pieces.js';

export const SLOTS = ['shovel', 'plank', 'beam', 'pole', 'floor', 'wall', 'triangle'];

const REACH = 5.5;
const SHIRT_CSS = ['#e0663a', '#3a8fe0', '#e0c43a', '#6bc04a', '#b35ad6', '#3ac2b8', '#e05a8a', '#f0f0f0'];

export class Game {
  constructor({ canvas, input, audio, net, code, debug }) {
    this.canvas = canvas; this.input = input; this.audio = audio; this.net = net; this.code = code;
    this.debug = debug;
    this.params = new URLSearchParams(location.search);
    this.q = quality();
    this.running = false; this.time = 0; this.digCooldown = 0; this.sendTimer = 0; this.swing = 0;
    this.lastIsland = undefined;
  }

  init() {
    const q = this.q;
    const r = this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: !q.post, powerPreference: 'high-performance' });
    r.setPixelRatio(q.pixelRatio);
    r.setSize(innerWidth, innerHeight);
    r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.0;
    r.info.autoReset = false;
    r.shadowMap.enabled = q.shadows > 0; r.shadowMap.type = THREE.PCFShadowMap;

    const scene = this.scene = new THREE.Scene();
    scene.fog = new THREE.Fog(0x9fc4dd, 80, 900);
    const camera = this.camera = new THREE.PerspectiveCamera(settings.fov, innerWidth / innerHeight, 0.05, 3000);
    scene.add(camera);

    this.gen = createWorldGen(this.code);
    this.terrain = new Terrain(scene, this.gen, this.code, q);
    this.sky = createSky(scene);
    const d = this.sky.dir;
    if (q.shadows) {
      d.castShadow = true;
      d.shadow.mapSize.set(q.shadows, q.shadows);
      const c = d.shadow.camera; c.left = -55; c.right = 55; c.top = 55; c.bottom = -55; c.near = 1; c.far = 400;
      d.shadow.bias = -0.0004; d.shadow.normalBias = 0.05;
    }
    this.water = createWater(scene, this.terrain.heightTex, this.terrain.grid.half);
    this.veg = createVegetation(scene, this.gen, this.terrain, q);
    this.player = new Player(camera, this.terrain, this.input);
    this.player.debug = this.debug;
    this.player.onStep = () => this.audio.play('step', null, { sand: this.player.pos.y < 2.4 });
    this.player.onLand = () => this.audio.play('land');
    this.build = new BuildWorld(scene);
    this.tool = new BuildTool(scene, this.build);
    this.player.build = this.build;
    this.slot = 0;
    this.avatars = new Avatars(scene);
    this.hud = new Hud(this.terrain, this.gen);
    this.post = createPost(r, scene, camera, q);

    // dig target outline
    const box = new THREE.EdgesGeometry(new THREE.BoxGeometry(1.02, 1.02, 1.02));
    this.highlight = new THREE.LineSegments(box, new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55, depthWrite: false }));
    this.highlight.visible = false; scene.add(this.highlight);
    this.buildShovel();
    this.buildHammer();

    // spawn
    const sp = this.gen.spawnPoint();
    const ov = this.debug && this.params.get('pos');
    if (ov) { const [x, z, yaw] = ov.split(',').map(Number); sp.x = x; sp.z = z; sp.y = this.gen.height(x, z); if (!isNaN(yaw)) sp.yaw = yaw; }
    if (!ov) { // spread friends out a little along the beach
      const a = Math.random() * Math.PI * 2, r = 1 + Math.random() * 3;
      const x = sp.x + Math.cos(a) * r, z = sp.z + Math.sin(a) * r;
      if (this.gen.height(x, z) > 0.8) { sp.x = x; sp.z = z; sp.y = this.gen.height(x, z); }
    }
    this.player.spawn(sp);
    this.player.setCamera(0);

    this.onResize = () => {
      camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
      r.setSize(innerWidth, innerHeight);
    };
    addEventListener('resize', this.onResize);
    this.wireNet();
  }

  wireNet() {
    const net = this.net;
    net.on('edits', (flat, initial, from) => {
      const changed = this.terrain.applyEdits(flat);
      if (changed && !initial && from !== net.id && flat.length) {
        const p = new THREE.Vector3(flat[0], flat[1], flat[2]);
        if (p.distanceTo(this.camera.position) < 40) this.audio.play(flat[3] > 0 ? 'place' : 'dig', p);
      }
    });
    net.on('build', (op, initial, from) => {
      let pc = null;
      if (op.op === 'add' && op.pc) pc = this.build.add(op.pc);
      else if (op.op === 'del') pc = this.build.remove(op.id);
      if (pc && !initial && pc.p.distanceTo(this.camera.position) < 40) this.audio.play(op.op === 'add' ? 'build' : 'unbuild', pc.p.clone());
    });
    net.on('notice', (text) => this.hud.toast(text, 4));
    net.on('msg', (msg, from) => {
      if (msg.t === 'p' && Array.isArray(msg.p) && msg.p.length === 3) this.avatars.push(from, net.peers.get(from), msg);
    });
    net.on('join', (id, name) => { this.hud.toast(`${name} joined the island`); this.audio.play('join'); this.sendState(); });
    net.on('leave', (id, name) => { this.avatars.remove(id); if (name) this.hud.toast(`${name} left`); });
    net.on('disconnect', () => this.onDisconnect?.());
  }

  buildShovel() {
    const g = new THREE.Group();
    const wood = new THREE.MeshLambertMaterial({ color: 0x8a5a32 }), metal = new THREE.MeshLambertMaterial({ color: 0x9aa0a6 });
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.022, 0.8, 6), wood);
    handle.position.y = 0.25; g.add(handle);
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.03, 0.03), wood); grip.position.y = 0.65; g.add(grip);
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.22, 0.015), metal); blade.position.y = -0.24; g.add(blade);
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.085, 0.07, 4, 1).rotateY(Math.PI / 4).scale(1, 1, 0.18).rotateX(Math.PI), metal);
    tip.position.y = -0.38; g.add(tip);
    // Held diagonally: blade ahead and low, handle running down to the bottom right of the screen.
    const dir = new THREE.Vector3(0.32, -0.38, 0.55).normalize();
    this.shovelBase = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir)
      .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), 0.6));
    this.shovelPos = new THREE.Vector3(0.2, -0.24, -0.82).addScaledVector(dir, 0.24);
    this.swingQ = new THREE.Quaternion(); this.swingAxis = new THREE.Vector3(1, 0, 0);
    g.position.copy(this.shovelPos); g.quaternion.copy(this.shovelBase);
    for (const m of g.children) m.renderOrder = 5;
    this.shovel = g; this.camera.add(g);
  }

  buildHammer() {
    const g = new THREE.Group();
    const wood = new THREE.MeshLambertMaterial({ color: 0x9a6a3a }), metal = new THREE.MeshLambertMaterial({ color: 0x70767c });
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.024, 0.45, 6), wood);
    g.add(handle);
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.06, 0.06), metal); head.position.y = 0.22; g.add(head);
    const claw = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.05, 0.05), metal); claw.position.set(-0.1, 0.24, 0); claw.rotation.z = 0.5; g.add(claw);
    g.position.set(0.36, -0.36, -0.7); g.rotation.set(-0.35, 0.2, -0.25); g.scale.setScalar(0.8);
    for (const m of g.children) m.renderOrder = 5;
    g.visible = false;
    this.hammer = g; this.camera.add(g);
  }
  selectSlot(i, keepRotation = false) {
    if (i === this.slot && !keepRotation) return;
    this.slot = i;
    const type = SLOTS[i];
    this.tool.setActive(i > 0, i > 0 ? type : undefined);
    if (i > 0 && !keepRotation) this.tool.resetRotation(this.player.yaw);
    this.hud.setSlot(i);
  }

  // Wait until the ground around the spawn point is meshed.
  async waitForWorld(onProgress) {
    const p = this.player.pos, start = performance.now();
    while (performance.now() - start < 25000) {
      this.terrain.lastStream = -1;
      this.terrain.update(p.x, p.z);
      const near = this.terrain.meshesNear(p.x - 40, p.z - 40, p.x + 40, p.z + 40).length;
      const total = this.terrain.chunks.size, done = total - this.terrain.pendingCount;
      onProgress?.(done / Math.max(1, total));
      if (this.terrain.isLoaded(p.x, p.z) && near >= 9 && done / total > 0.6) break;
      await new Promise((res) => setTimeout(res, 80));
    }
    this.veg.update(p.x, p.z);
  }

  start() {
    this.running = true;
    this.hud.show(true);
    this.hud.toast(this.net.offline ? 'Exploring offline: nothing is saved' : `World ${this.code}: your digging is saved`, 4);
    this.last = performance.now();
    window.__game = this;
    window.__step = (n = 1, dt = 1 / 60) => { for (let i = 0; i < n; i++) this.frame(dt); };
    if (!this.params.has('noloop')) {
      const loop = () => {
        if (!this.running) return;
        requestAnimationFrame(loop);
        const now = performance.now(), dt = Math.min(0.05, (now - this.last) / 1000);
        this.last = now;
        this.frame(dt);
      };
      requestAnimationFrame(loop);
    }
  }

  dayPhase() {
    const t = this.debug && this.params.get('time');
    if (t !== null && t !== false && t !== undefined && t !== '') return ((parseFloat(t) + (this.timeSkip || 0)) % 1 + 1) % 1;
    return ((this.net.now() / 1000 / DAY_LENGTH + 0.05 + (this.timeSkip || 0)) % 1 + 1) % 1;
  }

  // Which solid sample to dig / which air sample to fill, from a terrain hit.
  pickCells(hit) {
    const t = this.terrain, best = { dig: null, fill: null };
    const qd = hit.point.clone().addScaledVector(hit.normal, -0.5), qf = hit.point.clone().addScaledVector(hit.normal, 0.5);
    let bd = Infinity, bf = Infinity;
    const cx = Math.round(hit.point.x), cy = Math.round(hit.point.y), cz = Math.round(hit.point.z);
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
      const x = cx + dx, y = cy + dy, z = cz + dz;
      const solid = t.solid(x, y, z);
      const dd = (x - qd.x) ** 2 + (y - qd.y) ** 2 + (z - qd.z) ** 2;
      const df = (x - qf.x) ** 2 + (y - qf.y) ** 2 + (z - qf.z) ** 2;
      if (solid && dd < bd) { bd = dd; best.dig = [x, y, z]; }
      if (!solid && df < bf) { bf = df; best.fill = [x, y, z]; }
    }
    return best;
  }
  cellBlockedByPlayer(c) {
    if (this.player.overlapsCell(c[0], c[1], c[2])) return true;
    for (const a of this.avatars.list.values()) if (a.root.visible && this.player.overlapsCell(c[0], c[1], c[2], a.pos)) return true;
    return false;
  }
  editCell(c, fill) {
    const flat = this.terrain.planCell(c[0], c[1], c[2], fill);
    if (!flat) return false;
    this.terrain.applyEdits(flat);
    this.net.sendEdit(flat);
    const p = new THREE.Vector3(c[0], c[1], c[2]);
    this.audio.play(fill ? 'place' : 'dig', p, { rock: !fill && c[1] < this.gen.height(c[0], c[2]) - 3 });
    return true;
  }

  frame(dt) {
    this.renderer.info.reset();
    this.time += dt;
    shared.uTime.value = this.time;
    const inp = this.input, p = this.player, cam = this.camera;
    const playing = inp.locked || this.debug;

    if (inp.pressed('KeyM')) this.hud.toggleMap(!this.hud.mapOpen);
    if (this.debug && inp.pressed('KeyN')) this.timeSkip = (this.timeSkip || 0) + 0.05;
    if (playing) p.update(dt, settings.sensitivity); else p.setCamera(dt);
    const wasSwim = this.wasSwim;
    this.wasSwim = p.swimming;
    if (p.swimming && !wasSwim) this.audio.play('splash', p.pos);
    if (p.swimming && p.speed > 1) { this.strokeT = (this.strokeT || 0) + dt; if (this.strokeT > 0.9) { this.strokeT = 0; this.audio.play('stroke'); } }

    this.terrain.update(p.pos.x, p.pos.z);
    this.veg.update(p.pos.x, p.pos.z);
    p.colliders = this.veg.colliders;

    // sky, light, water, fog
    const phase = this.dayPhase();
    this.sky.update(phase, cam);
    const d = this.sky.dir;
    if (d.castShadow) { // keep the shadow area centred on the player
      const L = this.sky.state.lightDir;
      d.target.position.set(p.pos.x, p.pos.y, p.pos.z);
      d.position.set(p.pos.x + L.x * 150, p.pos.y + L.y * 150, p.pos.z + L.z * 150);
    }
    this.water.update(cam, this.sky);
    const under = p.underwater;
    this.sky.group.visible = !under;
    const fog = this.scene.fog;
    if (under) { fog.color.setRGB(0.02, 0.16, 0.2).multiplyScalar(0.4 + (1 - this.sky.state.night) * 0.6); fog.near = 0.5; fog.far = 30; }
    else { fog.color.copy(this.sky.state.fogColor); fog.near = 90; fog.far = this.sky.state.night > 0.5 ? 600 : 950; }
    this.renderer.setClearColor(fog.color);

    // hotbar
    for (let i = 0; i < SLOTS.length; i++) if (inp.pressed(`Digit${i + 1}`)) this.selectSlot(i);
    const dir = p.lookDir();
    const building = this.slot > 0 && playing;
    if (building) this.updateBuilding(dt, dir);
    else this.tool.show(null);
    if (this.slot > 0 && this.tool.type !== SLOTS[this.slot]) this.selectSlot(SLOTS.indexOf(this.tool.type), true); // after a middle-click copy

    // dig / fill targeting (shovel)
    const hit = playing && !p.fly && this.slot === 0 ? this.terrain.raycast(cam.position, dir, REACH) : null;
    const cells = hit ? this.pickCells(hit) : null;
    if (cells?.dig) { this.highlight.visible = true; this.highlight.position.set(cells.dig[0], cells.dig[1], cells.dig[2]); }
    else this.highlight.visible = false;
    this.digCooldown -= dt;
    if (cells && this.digCooldown <= 0) {
      if (inp.mouseDown[0] && cells.dig) { if (this.editCell(cells.dig, false)) { this.digCooldown = 0.25; this.swing = 1; } }
      else if (inp.mouseDown[2] && cells.fill && !this.cellBlockedByPlayer(cells.fill)) { if (this.editCell(cells.fill, true)) { this.digCooldown = 0.25; this.swing = 1; } }
    }
    this.swing = Math.max(0, this.swing - dt * 4);
    const s = Math.sin(this.swing * Math.PI);
    const walk = p.onGround ? Math.sin(p.bob) * Math.min(1, p.speed / 4) : 0;
    this.shovel.position.copy(this.shovelPos);
    this.shovel.position.x += walk * 0.012; this.shovel.position.y += Math.abs(walk) * 0.012 - s * 0.12; this.shovel.position.z -= s * 0.12;
    this.swingQ.setFromAxisAngle(this.swingAxis, -s * 0.7);
    this.shovel.quaternion.copy(this.shovelBase).premultiply(this.swingQ);
    this.shovel.visible = !p.swimming && this.slot === 0;
    this.hammer.visible = !p.swimming && this.slot > 0;
    this.hammer.rotation.set(-0.35 - s * 1.1, 0.2, -0.25);

    // network: our position 10x a second
    this.sendTimer -= dt;
    if (this.sendTimer <= 0) { this.sendTimer = 0.1; this.sendState(); }
    this.avatars.update(dt);

    // HUD
    const isl = this.gen.islandAt(p.pos.x, p.pos.z);
    const name = isl ? isl.name : 'Open sea';
    if (name !== this.lastIsland) { if (this.lastIsland !== undefined) this.hud.toast(name, 2.5); this.lastIsland = name; }
    this.hud.setPlace(name);
    this.hud.setClock(clockText(phase));
    if (this.slot === 0) this.hud.setTargetHint(hit ? 'Left click: dig  ·  Right click: place soil' : '');
    this.hud.update(dt);
    if (this.hud.mapOpen) {
      const others = [];
      for (const [id, a] of this.avatars.list) others.push({ x: a.pos.x, z: a.pos.z, name: a.name, color: SHIRT_CSS[hashString(a.name || 'Player') % SHIRT_CSS.length] });
      this.hud.drawMap({ x: p.pos.x, z: p.pos.z, yaw: p.yaw }, others);
      this.hud.setPlayers([...this.net.peers.values()]);
    }

    // audio
    this.audio.setListener(cam);
    const gh = this.terrain.gridHeight(p.pos.x, p.pos.z);
    this.audio.setAmbient(Math.max(0, 1 - Math.abs(gh) / 10), p.pos.y, under);

    if (this.post) this.post.render(dt, { time: this.time, water: under ? 1 : 0 });
    else this.renderer.render(this.scene, cam);
    inp.endFrame();
  }

  updateBuilding(dt, dir) {
    const inp = this.input, tool = this.tool, cam = this.camera;
    tool.handleKeys(inp, this.player.yaw);
    const plan = tool.aim(cam.position, dir, this.terrain, this.player.bodyPoints());
    const target = plan.hitPiece && plan.hitPiece.p.distanceTo(cam.position) < 8 ? plan.hitPiece : null;
    tool.show(target);
    tool.cooldown -= dt;
    if (inp.mousePressed[0] && tool.cooldown <= 0) {
      if (plan.valid) {
        this.net.sendBuild({ op: 'add', pc: tool.newRecord() });
        tool.cooldown = 0.12; this.swing = 1;
      } else this.hud.toast(plan.why, 1.2);
    }
    if (inp.mousePressed[2] && target) { this.net.sendBuild({ op: 'del', id: target.id }); this.swing = 1; }
    if (inp.mousePressed[1] && target) tool.copyFrom(target);
    this.hud.setBuildInfo(tool.describe(), plan.valid ? '' : plan.why);
    this.hud.setTargetHint(target ? `Left click: build  ·  Right click: remove ${PIECES[target.t].name.toLowerCase()}  ·  Middle click: copy it` : 'Left click: build');
  }

  sendState() {
    const p = this.player;
    this.net.send({ t: 'p', p: [+p.pos.x.toFixed(2), +p.pos.y.toFixed(2), +p.pos.z.toFixed(2)], y: +p.yaw.toFixed(3), s: p.swimming ? 1 : 0 });
  }

  stats() {
    const i = this.renderer.info;
    return { calls: i.render.calls, tris: i.render.triangles, chunks: this.terrain.chunks.size, pending: this.terrain.pendingCount, edits: this.terrain.edits.size, pieces: this.build.pieces.size };
  }

  dispose() {
    this.running = false;
    removeEventListener('resize', this.onResize);
    this.terrain.dispose();
    this.build.dispose();
    this.post?.dispose();
    this.renderer.dispose();
  }
}

export { RADIUS, HEIGHT, SEA, HARD };
