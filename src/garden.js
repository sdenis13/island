// Gardening: plants that players grow from seeds and cuttings.
// Plants live on the server (like building pieces) as { id, k, p, b?, s?, at }:
// k = what grows, p = where, b/s = the garden bed piece and its planting spot (0..3), at = when it was planted
// (world clock, ms). How far a plant has grown is worked out from the clock, so nothing has to be sent as it grows.
import * as THREE from 'three';

// grow: minutes to ripen. seed: the item you plant. give: what one harvest gives.
// perennial: harvesting doesn't remove it; it fruits again in half the time.
// ground: can be planted straight into the ground (everything else needs a garden bed).
// Must match relay/worker.js (CROP_GROW, CROP_PERENNIAL, CROP_GROUND).
export const CROPS = {
  palm: { name: 'Palm tree', seed: 'coconut', grow: 20, ground: true, tree: true, give: { palm: 8, coconut: 3 } },
  jungle: { name: 'Hardwood tree', seed: 'seedTree', grow: 30, ground: true, tree: true, give: { hard: 5, seedTree: 2 } },
  mangrove: { name: 'Mangrove', seed: 'propagule', grow: 25, ground: true, tree: true, shore: true, give: { resin: 2, hard: 2, propagule: 2 } },
  banana: { name: 'Banana plant', seed: 'sucker', grow: 12, ground: true, perennial: true, give: { banana: 4, fiber: 1, sucker: 1 } },
  bush: { name: 'Berry bush', seed: 'cutting', grow: 8, ground: true, perennial: true, give: { berries: 3, fiber: 2 } },
  rafflesia: { name: 'Rafflesia', seed: 'rafflesia', grow: 40, ground: true, host: true, give: { rafflesia: 2 } },
  hibiscus: { name: 'Hibiscus', seed: 'hibiscus', grow: 6, perennial: true, give: { hibiscus: 2 } },
  frangipani: { name: 'Frangipani', seed: 'frangipani', grow: 6, perennial: true, give: { frangipani: 2 } },
  fern: { name: 'Fern', seed: 'fern', grow: 5, perennial: true, give: { fern: 2 } },
  mushroom: { name: 'Glow mushrooms', seed: 'mushroom', grow: 6, give: { mushroom: 3 } },
  wildflower: { name: 'Wildflowers', seed: 'wildflower', grow: 4, give: { wildflower: 3 } },
  morningglory: { name: 'Morning glory', seed: 'morningglory', grow: 5, give: { morningglory: 3 } },
  orchid: { name: 'Orchid', seed: 'orchid', grow: 20, perennial: true, give: { orchid: 1 } },
};
export const CROP_KEYS = Object.keys(CROPS);
export const growMs = (k) => CROPS[k].grow * 60000;
// Planting spots on a garden bed, in the bed's own coordinates.
export const BED_SLOTS = [[-0.5, -0.5], [0.5, -0.5], [-0.5, 0.5], [0.5, 0.5]];
export const BED_TOP = 0.27;
const HOST_RANGE = 4;   // a Rafflesia lives on the roots of a hardwood tree this close
const GROUND_GAP = 1.4; // plants in the ground need this much room

// Where to aim a ray at each kind of plant (fraction of its size): centre height and radius.
const PICK = { palm: [1.2, 0.7], jungle: [1.4, 0.8], mangrove: [1.4, 0.8], banana: [0.9, 0.6], bush: [0.45, 0.7], rafflesia: [0.15, 0.6] };

function hash(id) { let h = 2166136261; for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619); return (h >>> 0) / 4294967296; }

export class Garden {
  // veg: vegetation (for the plant models), build: building world (for beds), now(): world clock in ms.
  constructor(scene, veg, build, now) {
    this.scene = scene; this.veg = veg; this.build = build; this.now = now;
    this.plants = new Map();
    this.meshes = {};
    this.colliders = [];
    this.dirty = true; this.t = 0;
  }
  // ---- records ----
  add(rec) {
    if (!CROPS[rec.k] || this.plants.has(rec.id)) return null;
    const pl = { id: rec.id, k: rec.k, p: new THREE.Vector3(...rec.p), b: rec.b || null, s: rec.s ?? -1, at: rec.at, rot: hash(rec.id) * Math.PI * 2 };
    this.plants.set(pl.id, pl); this.dirty = true;
    return pl;
  }
  remove(id) { const pl = this.plants.get(id); if (pl) { this.plants.delete(id); this.dirty = true; } return pl || null; }
  setAt(id, at) { const pl = this.plants.get(id); if (pl) { pl.at = at; this.dirty = true; } return pl; }
  onBed(bedId) { return [...this.plants.values()].filter((pl) => pl.b === bedId); }
  // 0..1: how far it has grown
  frac(pl) { return Math.max(0, Math.min(1, (this.now() - pl.at) / growMs(pl.k))); }
  ripe(pl) { return this.frac(pl) >= 1; }
  scaleOf(pl) { const f = this.frac(pl); return 0.22 + 0.78 * (f * f * (3 - 2 * f)); }
  minutesLeft(pl) { return Math.max(0, Math.ceil((growMs(pl.k) - (this.now() - pl.at)) / 60000)); }

  // ---- where things can go ----
  // The world position of a spot on a bed piece.
  slotPos(bed, s, out = new THREE.Vector3()) {
    const [x, z] = BED_SLOTS[s];
    return out.set(x, BED_TOP, z).applyQuaternion(bed.q).add(bed.p);
  }
  // The spot on a bed nearest to a point on it.
  nearestSlot(bed, point) {
    let best = 0, bd = Infinity;
    const v = new THREE.Vector3();
    for (let s = 0; s < 4; s++) { const d = this.slotPos(bed, s, v).distanceToSquared(point); if (d < bd) { bd = d; best = s; } }
    return best;
  }
  slotTaken(bedId, s) { for (const pl of this.plants.values()) if (pl.b === bedId && pl.s === s) return pl; return null; }
  // Why a crop can't go here ('' if it can). spot: { bed, s, pos } or { ground: true, pos, normalY, height }.
  // trees: [{x, z}] of grown hardwood trees nearby (wild ones and garden ones), for the Rafflesia.
  canPlant(k, spot, trees = []) {
    const c = CROPS[k];
    if (spot.bed) {
      if (c.shore) return 'Mangroves grow on the shore, in the mud at the water\'s edge';
      if (this.slotTaken(spot.bed.id, spot.s)) return 'Something is already growing there';
    } else {
      if (!c.ground) return 'Needs a garden bed (Tab: Garden bed)';
      if (spot.normalY < 0.55) return 'Too steep';
      if (c.shore) { if (spot.pos.y > 1.8 || spot.pos.y < -0.9) return 'Mangroves need the shore, right at the water\'s edge'; }
      else if (spot.pos.y < 0.6) return 'Too close to the sea: plant it higher up';
      for (const pl of this.plants.values()) if (!pl.b && Math.hypot(pl.p.x - spot.pos.x, pl.p.z - spot.pos.z) < GROUND_GAP) return 'Too close to another plant';
    }
    if (c.host && !trees.some((t) => Math.hypot(t.x - spot.pos.x, t.z - spot.pos.z) < HOST_RANGE)) return 'A Rafflesia only grows on the roots of a hardwood tree: plant it right next to one';
    return '';
  }
  grownTrees(kind) { return [...this.plants.values()].filter((pl) => pl.k === kind && this.ripe(pl)).map((pl) => ({ x: pl.p.x, z: pl.p.z })); }

  // ---- looking at plants ----
  pick(origin, dir, far) {
    let best = null;
    const c = new THREE.Vector3();
    for (const pl of this.plants.values()) {
      if (pl.p.distanceToSquared(origin) > (far + 4) ** 2) continue;
      const s = this.scaleOf(pl), [h, r0] = PICK[pl.k] || [0.25, 0.45];
      const r = Math.max(0.3, r0 * s);
      c.set(pl.p.x, pl.p.y + h * s, pl.p.z).sub(origin);
      const tc = c.dot(dir), d2 = c.lengthSq() - tc * tc;
      if (tc <= 0 || d2 > r * r) continue;
      const t = tc - Math.sqrt(r * r - d2);
      if (t < far && (!best || t < best.distance)) best = { plant: pl, distance: t };
    }
    return best;
  }

  // ---- drawing: one InstancedMesh per kind, reusing the wild plants' models ----
  meshFor(k, need) {
    let m = this.meshes[k];
    if (m && m.instanceMatrix.count >= need) return m;
    const cap = Math.max(32, 2 ** Math.ceil(Math.log2(need)));
    if (m) { this.scene.remove(m); m.dispose(); }
    const kind = this.veg.kinds[k];
    m = new THREE.InstancedMesh(kind.geo, kind.mat, cap);
    m.frustumCulled = false; m.receiveShadow = true; m.castShadow = !!kind.shadow; m.count = 0;
    this.scene.add(m);
    this.meshes[k] = m;
    return m;
  }
  update(dt, px, pz) {
    this.t -= dt;
    if (!this.dirty && this.t > 0) return;
    this.t = 2; this.dirty = false; // growing is slow: redraw every 2 s
    const byKind = {};
    for (const pl of this.plants.values()) if (Math.hypot(pl.p.x - px, pl.p.z - pz) < 260) (byKind[pl.k] ||= []).push(pl);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), sc = new THREE.Vector3(), pos = new THREE.Vector3();
    this.colliders.length = 0;
    for (const k of CROP_KEYS) {
      const list = byKind[k] || [];
      if (!list.length && !this.meshes[k]) continue;
      const mesh = this.meshFor(k, list.length);
      mesh.count = list.length;
      list.forEach((pl, i) => {
        const s = this.scaleOf(pl);
        q.setFromAxisAngle(up, pl.rot);
        mesh.setMatrixAt(i, m4.compose(pos.set(pl.p.x, pl.p.y - (pl.b ? 0.04 : 0.12), pl.p.z), q, sc.setScalar(s)));
        if (CROPS[k].tree && s > 0.5) this.colliders.push({ x: pl.p.x, z: pl.p.z, r: 0.3 * s, y: pl.p.y, h: 8 });
      });
      mesh.instanceMatrix.needsUpdate = true;
    }
  }
  dispose() { for (const m of Object.values(this.meshes)) { this.scene.remove(m); m.dispose(); } }
}

// The little seed picker that opens when you press E on a free spot (or P anywhere).
export class SeedPicker {
  constructor(el) { this.el = el; this.open = false; this.options = []; }
  show(options, title) {
    this.options = options; this.open = true;
    this.el.innerHTML = `<div class="sp-title">${title}</div>` + (options.length ? options.map((o, i) =>
      `<div class="sp-row ${o.why ? 'no' : ''}"><b>${i + 1}</b> ${o.label}${o.why ? `<span class="sp-why">${o.why}</span>` : ''}</div>`).join('') : '<div class="sp-row no">You have nothing to plant here. Gather seeds and cuttings from wild plants (see the Helper, H).</div>')
      + '<div class="sp-foot">Number key: plant · E or Esc: close</div>';
    this.el.classList.remove('hidden');
  }
  hide() { this.open = false; this.el.classList.add('hidden'); }
}
