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
import { PIECES, MATERIALS, pieceCost } from './pieces.js';

export const SLOTS = ['shovel', 'axe', 'plank', 'beam', 'pole', 'floor', 'wall', 'triangle'];
export const RESOURCES = { palm: 'Palm wood', hard: 'Hardwood', drift: 'Driftwood', stone: 'Stone', soil: 'Soil' };
// What gathering gives: hits needed and the reward.
const GATHER = { palm: { hits: 4, res: 'palm', n: 4, name: 'palm' }, jungle: { hits: 5, res: 'hard', n: 5, name: 'tree' }, rock: { hits: 5, res: 'stone', n: 3, name: 'rock' }, drift: { hits: 1, res: 'drift', n: 2, name: 'driftwood' } };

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
    this.creative = this.debug && this.params.has('creative');
    this.inv = { palm: 0, hard: 0, drift: 12, stone: 0, soil: 0 };
    if (this.creative) for (const k of Object.keys(this.inv)) this.inv[k] = 9999;
    this.hits = new Map(); this.debris = []; this.collapsing = new Set();
    this.saveTimer = 0; this.savedKey = '';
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
    this.veg = createVegetation(scene, this.gen, this.terrain, q, () => this.net.now());
    this.player = new Player(camera, this.terrain, this.input);
    this.player.debug = this.debug;
    this.player.onStep = () => this.audio.play('step', null, { sand: this.player.pos.y < 2.4 });
    this.player.onLand = () => this.audio.play('land');
    this.build = new BuildWorld(scene);
    this.tool = new BuildTool(scene, this.build);
    this.player.build = this.build;
    this.build.terrain = this.terrain;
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
    this.buildAxe();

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
      if (changed && !initial && this.build.pieces.size) {
        const comp = this.build.regroundNear(flat);
        if (from === net.id) this.collapse(comp); // we dug it: we tell everyone what falls down
      }
      if (changed && !initial && from !== net.id && flat.length) {
        const p = new THREE.Vector3(flat[0], flat[1], flat[2]);
        if (p.distanceTo(this.camera.position) < 40) this.audio.play(flat[3] > 0 ? 'place' : 'dig', p);
      }
    });
    net.on('build', (op, initial, from) => {
      let pc = null;
      if (op.op === 'add' && op.pc) pc = this.build.add(op.pc, initial);
      else if (op.op === 'del') {
        pc = this.build.remove(op.id);
        this.collapsing.delete(op.id);
        if (pc && op.c) this.spawnPieceDebris(pc);
        if (pc && from === net.id) this.collapse(pc.affected);
      }
      if (pc && !initial && pc.p.distanceTo(this.camera.position) < 40) this.audio.play(op.op === 'add' ? 'build' : op.c ? 'collapse' : 'unbuild', pc.p.clone());
    });
    net.on('gather', (id, at, from) => {
      this.veg.setCut(id, at);
      const it = this.veg.find(id);
      if (!it) return;
      if (Math.hypot(it.x - this.player.pos.x, it.z - this.player.pos.z) < 120) this.spawnGatherDebris(it);
      if (from === net.id) {
        const g = GATHER[it.kind];
        this.inv[g.res] += g.n; this.invChanged = true;
        this.hud.toast(`+${g.n} ${RESOURCES[g.res].toLowerCase()}`, 1.5);
      }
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
  buildAxe() {
    const g = new THREE.Group();
    const wood = new THREE.MeshLambertMaterial({ color: 0x8a5a32 }), metal = new THREE.MeshLambertMaterial({ color: 0x8d949a });
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.026, 0.6, 6), wood); g.add(handle);
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.13, 0.03), metal); head.position.set(0.06, 0.25, 0); g.add(head);
    const edge = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.17, 0.012), metal); edge.position.set(0.1, 0.25, 0); g.add(edge);
    g.position.set(0.36, -0.38, -0.68); g.rotation.set(-0.3, 0.3, -0.2); g.scale.setScalar(0.9);
    for (const m of g.children) m.renderOrder = 5;
    g.visible = false;
    this.axe = g; this.camera.add(g);
  }
  // After a change we made: everything in `pieces` with no support left falls down (we tell everyone).
  collapse(pieces) {
    if (!pieces || !pieces.length) return;
    let n = 0;
    for (const pc of pieces) {
      if (pc.support > 0 || this.collapsing.has(pc.id) || !this.build.pieces.has(pc.id)) continue;
      this.collapsing.add(pc.id);
      this.net.sendBuild({ op: 'del', id: pc.id, c: 1 });
      n++;
    }
    if (n) this.hud.toast(n === 1 ? 'A piece fell down' : `${n} pieces fell down`, 2);
  }
  debrisMaterial(m) {
    this.debrisMats ||= {};
    if (!this.debrisMats[m]) { const c = MATERIALS[m].color; this.debrisMats[m] = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, color: new THREE.Color().setRGB(c[0], c[1], c[2], THREE.SRGBColorSpace) }); }
    return this.debrisMats[m];
  }
  spawnPieceDebris(pc) {
    const mesh = new THREE.Mesh(this.build.geos[pc.t], this.debrisMaterial(pc.m));
    mesh.position.copy(pc.p); mesh.quaternion.copy(pc.q);
    if (PIECES[pc.t].axisY) mesh.scale.set(1, pc.l, 1); else mesh.scale.set(pc.l, 1, 1);
    mesh.castShadow = true;
    this.scene.add(mesh);
    const r = () => (Math.random() - 0.5);
    this.debris.push({ obj: mesh, vel: new THREE.Vector3(r() * 1.5, 0.5, r() * 1.5), spin: new THREE.Vector3(r() * 3, r() * 3, r() * 3), life: 2.2, fall: true });
  }
  spawnGatherDebris(it) {
    const k = this.veg.kinds[it.kind];
    const mesh = new THREE.Mesh(k.geo, k.mat);
    mesh.scale.setScalar(it.s); mesh.rotation.y = it.rot; mesh.castShadow = true;
    const pivot = new THREE.Group(); pivot.position.set(it.x, it.y - 0.15, it.z); pivot.add(mesh);
    this.scene.add(pivot);
    if (it.kind === 'palm' || it.kind === 'jungle') {
      // topple away from the player
      const away = new THREE.Vector3(it.x - this.player.pos.x, 0, it.z - this.player.pos.z).normalize();
      const axis = new THREE.Vector3(away.z, 0, -away.x);
      this.debris.push({ obj: pivot, axis, angle: 0, life: 2.6, tree: true });
      this.audio.play('treefall', pivot.position.clone());
    } else this.debris.push({ obj: pivot, life: 0.35, shrink: true });
  }
  updateDebris(dt) {
    for (let i = this.debris.length - 1; i >= 0; i--) {
      const d = this.debris[i];
      d.life -= dt;
      if (d.fall) {
        d.vel.y -= 14 * dt; d.obj.position.addScaledVector(d.vel, dt);
        d.obj.rotation.x += d.spin.x * dt; d.obj.rotation.y += d.spin.y * dt; d.obj.rotation.z += d.spin.z * dt;
      } else if (d.tree) {
        d.angle = Math.min(Math.PI / 2 - 0.05, d.angle + dt * (0.3 + d.angle * 2.2));
        d.obj.quaternion.setFromAxisAngle(d.axis, d.angle);
        if (d.life < 0.8) d.obj.position.y -= dt * 2;
      } else if (d.shrink) d.obj.scale.setScalar(Math.max(0.01, d.life / 0.35));
      if (d.life <= 0) { this.scene.remove(d.obj); this.debris.splice(i, 1); }
    }
  }
  // Saved position and inventory from the server (players are recognised by name).
  applySaved(saved) {
    if (!saved) return;
    if (Array.isArray(saved.p)) {
      this.player.pos.fromArray(saved.p); this.player.vel.set(0, 0, 0); this.player.yaw = saved.y || 0;
      this.player.waitingForGround = false; this.player.setCamera(0);
    }
    if (saved.inv && !this.creative) for (const k of Object.keys(this.inv)) if (Number.isInteger(saved.inv[k])) this.inv[k] = saved.inv[k];
    this.lastIsland = undefined;
  }
  // Called once the saved world has arrived: work out which buildings stand.
  afterSync() { this.build.recomputeAll(); }
  saveNow(force = false) {
    if (this.net.offline) return;
    const p = this.player.pos;
    const key = `${Math.round(p.x)},${Math.round(p.y)},${Math.round(p.z)}|${JSON.stringify(this.inv)}`;
    if (!force && key === this.savedKey) return;
    this.savedKey = key;
    this.net.send({ t: 'save', p: [p.x, p.y, p.z], y: this.player.yaw, inv: this.inv });
  }

  selectSlot(i, keepRotation = false) {
    if (i === this.slot && !keepRotation) return;
    this.slot = i;
    const type = SLOTS[i], piece = !!PIECES[type];
    this.tool.setActive(piece, piece ? type : undefined);
    if (piece && !keepRotation) this.tool.resetRotation(this.player.yaw);
    this.hud.setSlot(i, piece);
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
    const building = !!PIECES[SLOTS[this.slot]] && playing;
    if (building) this.updateBuilding(dt, dir);
    else this.tool.show(null);
    if (building && this.tool.type !== SLOTS[this.slot]) this.selectSlot(SLOTS.indexOf(this.tool.type), true); // after a middle-click copy
    if (SLOTS[this.slot] === 'axe' && playing) this.updateAxe(dt, dir);

    // dig / fill targeting (shovel)
    const hit = playing && !p.fly && this.slot === 0 ? this.terrain.raycast(cam.position, dir, REACH) : null;
    const cells = hit ? this.pickCells(hit) : null;
    if (cells?.dig) { this.highlight.visible = true; this.highlight.position.set(cells.dig[0], cells.dig[1], cells.dig[2]); }
    else this.highlight.visible = false;
    this.digCooldown -= dt;
    if (cells && this.digCooldown <= 0) {
      if (inp.mouseDown[0] && cells.dig) {
        if (this.editCell(cells.dig, false)) {
          this.digCooldown = 0.25; this.swing = 1;
          const res = cells.dig[1] < this.gen.height(cells.dig[0], cells.dig[2]) - 3 ? 'stone' : 'soil';
          this.inv[res]++; this.invChanged = true;
        }
      } else if (inp.mousePressed[2] && cells.fill && this.inv.soil < 1) this.hud.toast('No soil left: dig some first', 1.5);
      else if (inp.mouseDown[2] && cells.fill && this.inv.soil >= 1 && !this.cellBlockedByPlayer(cells.fill)) {
        if (this.editCell(cells.fill, true)) { this.digCooldown = 0.25; this.swing = 1; this.inv.soil--; this.invChanged = true; }
      }
    }
    this.swing = Math.max(0, this.swing - dt * 4);
    const s = Math.sin(this.swing * Math.PI);
    const walk = p.onGround ? Math.sin(p.bob) * Math.min(1, p.speed / 4) : 0;
    this.shovel.position.copy(this.shovelPos);
    this.shovel.position.x += walk * 0.012; this.shovel.position.y += Math.abs(walk) * 0.012 - s * 0.12; this.shovel.position.z -= s * 0.12;
    this.swingQ.setFromAxisAngle(this.swingAxis, -s * 0.7);
    this.shovel.quaternion.copy(this.shovelBase).premultiply(this.swingQ);
    this.shovel.visible = !p.swimming && this.slot === 0;
    this.hammer.visible = !p.swimming && !!PIECES[SLOTS[this.slot]];
    this.axe.visible = !p.swimming && SLOTS[this.slot] === 'axe';
    this.hammer.rotation.set(-0.35 - s * 1.1, 0.2, -0.25);
    this.axe.rotation.set(-0.3 - s * 1.3, 0.3, -0.2 - s * 0.3);
    this.updateDebris(dt);
    this.hud.setInventory(this.inv, RESOURCES);
    this.saveTimer -= dt;
    if (this.saveTimer <= 0) { this.saveTimer = 10; this.saveNow(); }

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
    const plan = tool.aim(cam.position, dir, this.terrain, this.player.bodyPoints(), this.creative ? null : this.inv);
    const target = plan.hitPiece && plan.hitPiece.p.distanceTo(cam.position) < 8 ? plan.hitPiece : null;
    tool.show(target);
    tool.cooldown -= dt;
    if (inp.mousePressed[0] && tool.cooldown <= 0) {
      if (plan.valid) {
        this.net.sendBuild({ op: 'add', pc: tool.newRecord() });
        if (!this.creative) { this.inv[plan.res] -= plan.cost; this.invChanged = true; }
        tool.cooldown = 0.12; this.swing = 1;
      } else this.hud.toast(plan.why, 1.2);
    }
    if (inp.mousePressed[2] && target) {
      this.net.sendBuild({ op: 'del', id: target.id }); this.swing = 1;
      if (!this.creative) { const res = MATERIALS[target.m].res; this.inv[res] += pieceCost(target.t, target.l); this.invChanged = true; } // you get the wood back
    }
    if (inp.mousePressed[1] && target) tool.copyFrom(target);
    this.hud.setBuildInfo(tool.describe(), plan.valid ? '' : plan.why);
    this.hud.setTargetHint(target ? `Left click: build  ·  Right click: remove ${PIECES[target.t].name.toLowerCase()}  ·  Middle click: copy it` : 'Left click: build');
  }

  updateAxe(dt, dir) {
    const cam = this.camera, inp = this.input;
    const hit = this.veg.pick(cam.position, dir, 3.4);
    const ground = this.terrain.raycast(cam.position, dir, 3.4);
    const target = hit && (!ground || hit.distance < ground.distance + 0.3) ? hit.item : null;
    this.axeCooldown = (this.axeCooldown || 0) - dt;
    if (target) {
      const g = GATHER[target.kind], done = this.hits.get(target.id) || 0;
      this.hud.setTargetHint(`Left click: ${target.kind === 'drift' ? 'pick up' : 'chop'} ${g.name}${g.hits > 1 ? ` (${done}/${g.hits})` : ''}`);
      if (inp.mouseDown[0] && this.axeCooldown <= 0) {
        this.axeCooldown = 0.45; this.swing = 1;
        this.audio.play(target.kind === 'rock' ? 'dig' : target.kind === 'drift' ? 'unbuild' : 'chop', new THREE.Vector3(target.x, target.y + 1, target.z), { rock: target.kind === 'rock' });
        const n = done + 1;
        if (n >= g.hits) { this.hits.delete(target.id); this.net.sendGather(target.id); }
        else this.hits.set(target.id, n);
      }
    } else this.hud.setTargetHint('Axe: chop palms and trees, break rocks, pick up driftwood');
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
