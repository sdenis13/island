// Building piece types: shape, size, geometry.
//
// Structures are built on a 3 m grid (src/building.js): floors and roofs fill a square, walls (and doorways,
// windows, half walls, roof ends) stand on a square's edge, stairs fill half a square. `grid` says which: 'cell' or
// 'edge'. Furniture and machines (`fixed`) are placed freely; planks, beams and free-standing doors are from the
// old free building and only stay so that worlds built with them still load (`legacy`).
//
// Local axes: length runs along +X (poles: +Y). Length l is cut in 0.25 m steps.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const LEN_MIN = 0.5, LEN_MAX = 6, LEN_STEP = 0.25;
// The building grid: walls are GRID tall and floors GRID deep; every board (floors, walls, planks) is T thick and
// BOARD wide; a beam is T x T, so it lines up with the end of a plank like the plank carrying on.
export const GRID = 3, T = 0.1, BOARD = 0.25, STAIR_STEPS = 10;
// Stairs climb `r` metres (a storey unless the piece says otherwise) over a run of the same length, in steps of about
// 0.3 m: plank treads between two side beams, open underneath. stairTop: the top of the tread over local x;
// stairUnder: the underside of the flight there.
export const STAIR_MIN = 0.3, STAIR_MAX = 9;
export const stairSteps = (r = GRID) => Math.max(1, Math.ceil(r / (GRID / STAIR_STEPS) - 0.08)); // (no step much over 0.3 m)
export const stairTop = (x, r = GRID) => { const s = r / stairSteps(r); return Math.min(r, (Math.floor(Math.max(0, x) / s) + 1) * s); };
export const stairUnder = (x) => Math.max(0, x - 0.25);
// Each material comes from a different resource (res), holds a different amount of weight (lower loss = stronger)
// and takes a different beating from raids (hp).
export const MATERIALS = {
  wood: { name: 'Palm wood', color: [0.66, 0.46, 0.28], res: 'palm', loss: 1, hp: 120 },
  drift: { name: 'Driftwood', color: [0.7, 0.66, 0.58], res: 'drift', loss: 1.15, hp: 80 },
  dark: { name: 'Hardwood', color: [0.38, 0.25, 0.16], res: 'hard', loss: 0.75, hp: 180 },
  stone: { name: 'Stone', color: [0.6, 0.59, 0.56], res: 'stone', loss: 1.1, hp: 300 },
  metal: { name: 'Metal', color: [0.42, 0.45, 0.5], res: 'iron', loss: 0.55, hp: 500 },
};
export const maxHp = (t, m) => (PIECES[t]?.hp ?? MATERIALS[m]?.hp ?? 100);
export const MATERIAL_KEYS = Object.keys(MATERIALS);

const quarters = (l) => [0, l / 4, l / 2, (3 * l) / 4, l];
const box = (x0, y0, z0, x1, y1, z1) => ({ min: new THREE.Vector3(x0, y0, z0), max: new THREE.Vector3(x1, y1, z1) });
// Openings in a wall: a doorway (with a door hung in it) and a window.
export const DOOR_W = 1.25, DOOR_H = 2.4, DOOR_X = (GRID - DOOR_W) / 2;
const WIN = { x0: 1.1, x1: GRID - 1.1, y0: 1.25, y1: 2.05 }; // small, at eye height
// The hole itself, for the preview when one is cut into a wall that's already there.
export const OPENING = { window: WIN, doorway: { x0: DOOR_X, x1: GRID - DOOR_X, y0: 0, y1: DOOR_H + 0.05 } };
// A roof board climbs one storey over one square: 45 degrees, 3 * sqrt(2) long (rounded up to the 0.25 m length steps).
export const ROOF_L = 4.25;
// Hotbar slots for building and the pieces each one offers (the mouse wheel picks one).
export const BUILD_GROUPS = { floor: ['floor'], wall: ['wall', 'doorway', 'window', 'halfwall'], stairs: ['stairs'], roof: ['roof', 'triangle'] };
export const groupOf = (t) => Object.keys(BUILD_GROUPS).find((g) => BUILD_GROUPS[g].includes(t)) || null;
const v = (x, y, z) => new THREE.Vector3(x, y, z);

// Panel helper: snap points and lines of a rectangle in a plane, given its 4 corners (in order).
function rectFeatures(c) {
  const points = [...c], lines = [];
  for (let i = 0; i < 4; i++) {
    const a = c[i], b = c[(i + 1) % 4];
    points.push(a.clone().add(b).multiplyScalar(0.5));
    lines.push([a, b]);
  }
  // The centre point and centre lines are "interior": a plank or floor snapped to them sits on top of the panel
  // instead of inside it (walls and poles still stand in the middle of a floor).
  const center = c[0].clone().add(c[2]).multiplyScalar(0.5);
  center.interior = true;
  points.push(center);
  const l1 = [c[0].clone().add(c[1]).multiplyScalar(0.5), c[3].clone().add(c[2]).multiplyScalar(0.5)];
  const l2 = [c[0].clone().add(c[3]).multiplyScalar(0.5), c[1].clone().add(c[2]).multiplyScalar(0.5)];
  l1.interior = l2.interior = true;
  lines.push(l1, l2);
  return { points, lines };
}

export const PIECES = {
  // A plank: one board, as thick as a floor. Snap lines one board-width to each side (and one thickness above and
  // below) lay the next plank right against it, with no gap.
  plank: {
    name: 'Plank', len: GRID, legacy: true,
    box: (l) => ({ min: v(0, -T / 2, -BOARD / 2), max: v(l, T / 2, BOARD / 2) }),
    features: (l) => ({ points: quarters(l).map((x) => v(x, 0, 0)), lines: [[v(0, 0, 0), v(l, 0, 0)], ...[-1, 1].map((sd) => [v(0, 0, sd * BOARD), v(l, 0, sd * BOARD)]), ...[-1, 1].map((sd) => [v(0, sd * T, 0), v(l, sd * T, 0)])] }),
    anchors: (l) => [{ name: 'end', p: v(0, 0, 0) }, { name: 'middle', p: v(l / 2, 0, 0) }, { name: 'other end', p: v(l, 0, 0) }],
    rest: T / 2,
  },
  // A beam: square, as thick as a plank (stand it up with E for a post).
  beam: {
    name: 'Beam', len: GRID, legacy: true,
    box: (l) => ({ min: v(0, -T / 2, -T / 2), max: v(l, T / 2, T / 2) }),
    features: (l) => ({ points: quarters(l).map((x) => v(x, 0, 0)), lines: [[v(0, 0, 0), v(l, 0, 0)], ...[-1, 1].map((sd) => [v(0, 0, sd * T), v(l, 0, sd * T)])] }),
    anchors: (l) => [{ name: 'end', p: v(0, 0, 0) }, { name: 'middle', p: v(l / 2, 0, 0) }, { name: 'other end', p: v(l, 0, 0) }],
    rest: T / 2,
  },
  // A round post: floors laid over falling ground get these as legs (old worlds' poles are the same piece).
  pole: {
    name: 'Leg', len: 2, axisY: true, legacy: true,
    box: (l) => ({ min: v(-0.1, 0, -0.1), max: v(0.1, l, 0.1) }),
    features: (l) => ({ points: quarters(l).map((y) => v(0, y, 0)), lines: [[v(0, 0, 0), v(0, l, 0)]] }),
    anchors: (l) => [{ name: 'bottom', p: v(0, 0, 0) }, { name: 'middle', p: v(0, l / 2, 0) }, { name: 'top', p: v(0, l, 0) }],
    rest: 0,
  },
  floor: {
    name: 'Floor', len: GRID, grid: 'cell',
    box: (l) => ({ min: v(0, -T / 2, 0), max: v(l, T / 2, GRID) }),
    features: (l) => rectFeatures([v(0, 0, 0), v(l, 0, 0), v(l, 0, GRID), v(0, 0, GRID)]),
    anchors: (l) => [{ name: 'corner', p: v(0, 0, 0) }, { name: 'edge middle', p: v(l / 2, 0, 0) }, { name: 'centre', p: v(l / 2, 0, GRID / 2) }, { name: 'side middle', p: v(0, 0, GRID / 2) }],
    rest: T / 2,
  },
  wall: {
    name: 'Wall', len: GRID, grid: 'edge', upright: true,
    box: (l) => ({ min: v(0, 0, -T / 2), max: v(l, GRID, T / 2) }),
    features: (l) => rectFeatures([v(0, 0, 0), v(l, 0, 0), v(l, GRID, 0), v(0, GRID, 0)]),
    anchors: (l) => [{ name: 'bottom middle', p: v(l / 2, 0, 0) }, { name: 'bottom corner', p: v(0, 0, 0) }, { name: 'side middle', p: v(0, GRID / 2, 0) }, { name: 'top middle', p: v(l / 2, GRID, 0) }],
    rest: 0,
  },
  // A roof end (gable): fills the triangle under a roof's slope, standing on a wall.
  triangle: {
    name: 'Roof end', len: GRID, tri: true, grid: 'edge', upright: true,
    box: (l) => ({ min: v(0, 0, -T / 2), max: v(l, GRID, T / 2) }),
    features: (l) => {
      const c = [v(0, 0, 0), v(l, 0, 0), v(0, GRID, 0)];
      const points = [...c], lines = [];
      for (let i = 0; i < 3; i++) { const a = c[i], b = c[(i + 1) % 3]; points.push(a.clone().add(b).multiplyScalar(0.5)); lines.push([a, b]); }
      return { points, lines };
    },
    anchors: (l) => [{ name: 'bottom corner', p: v(0, 0, 0) }, { name: 'bottom middle', p: v(l / 2, 0, 0) }, { name: 'far corner', p: v(l, 0, 0) }, { name: 'top', p: v(0, GRID, 0) }],
    rest: 0,
  },
  // Stairs: planks held between two side beams. They climb r (a storey, or whatever it takes to reach a floor) over a
  // run of r; the length is their width: half a square, so two flights side by side make a wide staircase.
  stairs: {
    name: 'Stairs', len: GRID / 2, axisZ: true, stairs: true, grid: 'cell',
    box: (l, r = GRID) => ({ min: v(0, 0, 0), max: v(r, r, l) }),
    features: (l, r = GRID) => ({ points: [v(0, 0, 0), v(0, 0, l), v(0, 0, l / 2), v(r, r, 0), v(r, r, l), v(r, r, l / 2)], lines: [[v(0, 0, 0), v(0, 0, l)], [v(r, r, 0), v(r, r, l)]] }),
    anchors: (l) => [{ name: 'top edge middle', p: v(GRID, GRID, l / 2) }, { name: 'bottom edge middle', p: v(0, 0, l / 2) }, { name: 'top corner', p: v(GRID, GRID, 0) }, { name: 'bottom corner', p: v(0, 0, 0) }],
    rest: 0,
  },
  // Furniture: made in the crafting menu, placed like a piece (nothing snaps to it).
  bench: {
    name: 'Workbench', len: 1, fixed: true, craft: { palm: 2, stone: 3 },
    box: () => ({ min: v(-0.7, 0, -0.4), max: v(0.7, 0.92, 0.4) }),
    features: () => ({ points: [], lines: [] }),
    anchors: () => [{ name: 'bottom', p: v(0, 0, 0) }],
    rest: 0,
  },
  campfire: {
    name: 'Campfire', len: 1, fixed: true, craft: { stone: 5, drift: 3 },
    box: () => ({ min: v(-0.5, 0, -0.5), max: v(0.5, 0.35, 0.5) }),
    features: () => ({ points: [], lines: [] }),
    anchors: () => [{ name: 'bottom', p: v(0, 0, 0) }],
    rest: 0,
  },
  // Door: hinged on its left edge, opened and closed with E. Hung in a doorway when the doorway is built.
  door: {
    name: 'Door', len: DOOR_W,
    box: (l) => ({ min: v(0, 0, -0.04), max: v(l, 2.4, 0.04) }),
    features: (l) => rectFeatures([v(0, 0, 0), v(l, 0, 0), v(l, 2.4, 0), v(0, 2.4, 0)]),
    anchors: (l) => [{ name: 'hinge corner', p: v(0, 0, 0) }, { name: 'bottom middle', p: v(l / 2, 0, 0) }],
    rest: 0,
  },
  // A wall with a door-sized opening; building one hangs a door in it.
  doorway: {
    name: 'Doorway', len: GRID, grid: 'edge', upright: true,
    box: (l) => box(0, 0, -T / 2, l, GRID, T / 2),
    parts: () => [box(0, 0, -T / 2, DOOR_X, GRID, T / 2), box(GRID - DOOR_X, 0, -T / 2, GRID, GRID, T / 2), box(DOOR_X, DOOR_H + 0.05, -T / 2, GRID - DOOR_X, GRID, T / 2)],
    features: (l) => rectFeatures([v(0, 0, 0), v(l, 0, 0), v(l, GRID, 0), v(0, GRID, 0)]),
    anchors: () => [{ name: 'bottom corner', p: v(0, 0, 0) }],
    rest: 0,
  },
  window: {
    name: 'Window wall', len: GRID, grid: 'edge', upright: true,
    box: (l) => box(0, 0, -T / 2, l, GRID, T / 2),
    parts: () => [box(0, 0, -T / 2, WIN.x0, GRID, T / 2), box(WIN.x1, 0, -T / 2, GRID, GRID, T / 2), box(WIN.x0, 0, -T / 2, WIN.x1, WIN.y0, T / 2), box(WIN.x0, WIN.y1, -T / 2, WIN.x1, GRID, T / 2)],
    features: (l) => rectFeatures([v(0, 0, 0), v(l, 0, 0), v(l, GRID, 0), v(0, GRID, 0)]),
    anchors: () => [{ name: 'bottom corner', p: v(0, 0, 0) }],
    rest: 0,
  },
  halfwall: {
    name: 'Half wall', len: GRID, grid: 'edge', upright: true,
    box: (l) => box(0, 0, -T / 2, l, GRID / 2, T / 2),
    features: (l) => rectFeatures([v(0, 0, 0), v(l, 0, 0), v(l, GRID / 2, 0), v(0, GRID / 2, 0)]),
    anchors: () => [{ name: 'bottom corner', p: v(0, 0, 0) }],
    rest: 0,
  },
  // A roof: a floor-like board laid at 45 degrees over one square, from a wall's top up to the ridge.
  roof: {
    name: 'Roof', len: ROOF_L, grid: 'cell',
    box: (l) => box(0, -T / 2, 0, l, T / 2, GRID),
    features: (l) => rectFeatures([v(0, 0, 0), v(l, 0, 0), v(l, 0, GRID), v(0, 0, GRID)]),
    anchors: () => [{ name: 'low edge', p: v(0, 0, 0) }],
    rest: 0,
  },
  spikes: {
    name: 'Spike trap', len: 1, fixed: true, trap: 25, hp: 150, craft: { palm: 1, stone: 1 },
    box: () => ({ min: v(-0.5, 0, -0.5), max: v(0.5, 0.12, 0.5) }),
    features: () => ({ points: [], lines: [] }),
    anchors: () => [{ name: 'bottom', p: v(0, 0, 0) }],
    rest: 0, walkable: true,
  },
  firetrap: {
    name: 'Fire trap', len: 1, fixed: true, trap: 45, hp: 250, craft: { stone: 4, resin: 2 },
    box: () => ({ min: v(-0.55, 0, -0.55), max: v(0.55, 0.12, 0.55) }),
    features: () => ({ points: [], lines: [] }),
    anchors: () => [{ name: 'bottom', p: v(0, 0, 0) }],
    rest: 0, walkable: true,
  },
  // Garden bed: a raised 2 m x 2 m box of soil with four planting spots (see src/garden.js).
  garden: {
    name: 'Garden bed', len: 1, fixed: true, craft: { palm: 1, compost: 2 },
    box: () => ({ min: v(-1, 0, -1), max: v(1, 0.32, 1) }),
    features: () => ({ points: [], lines: [] }),
    anchors: () => [{ name: 'bottom', p: v(0, 0, 0) }],
    rest: 0,
  },
  bed: {
    name: 'Bed', len: 1, fixed: true, craft: { palm: 1, fiber: 6 },
    box: () => ({ min: v(-0.5, 0, -1.05), max: v(0.5, 0.45, 1.05) }),
    features: () => ({ points: [], lines: [] }),
    anchors: () => [{ name: 'bottom', p: v(0, 0, 0) }],
    rest: 0,
  },
  // A shared chest: everyone in the world can put things in and take them out (E).
  chest: {
    name: 'Chest', len: 1, fixed: true, craft: { palm: 2, rope: 1 },
    box: () => ({ min: v(-0.5, 0, -0.32), max: v(0.5, 0.62, 0.32) }),
    features: () => ({ points: [], lines: [] }),
    anchors: () => [{ name: 'bottom', p: v(0, 0, 0) }],
    rest: 0,
  },
  // A woven fish trap: set it on the sea floor in shallow water; fish swim in and can't find the way out.
  fishtrap: {
    name: 'Fish trap', len: 1, fixed: true, craft: { palm: 1, fiber: 4, rope: 1 }, water: true,
    box: () => ({ min: v(-0.45, 0, -0.3), max: v(0.45, 0.55, 0.3) }),
    features: () => ({ points: [], lines: [] }),
    anchors: () => [{ name: 'bottom', p: v(0, 0, 0) }],
    rest: 0, walkable: true,
  },
  // A compost heap: a slatted bin of rotting leaves (src/camp.js).
  compost: {
    name: 'Compost heap', len: 1, fixed: true, craft: { palm: 1 },
    box: () => ({ min: v(-0.5, 0, -0.5), max: v(0.5, 0.6, 0.5) }),
    features: () => ({ points: [], lines: [] }),
    anchors: () => [{ name: 'bottom', p: v(0, 0, 0) }],
    rest: 0,
  },
  // ---- electricity (src/power.js): pieces that touch are wired together; cables carry it between them ----
  // Each machine has a terminal (a copper stud low on its +x side) for cables to snap onto.
  windmill: {
    name: 'Windmill', len: 1, fixed: true, elec: 'source', mat: 'metal', craft: { hard: 6, iron: 4, cloth: 3, parts: 2, copper: 2 },
    box: () => ({ min: v(-0.55, 0, -0.55), max: v(0.55, 6.2, 0.55) }),
    features: () => ({ points: [v(0.55, 0.12, 0)], lines: [] }),
    anchors: () => [{ name: 'bottom', p: v(0, 0, 0) }],
    rest: 0,
  },
  cable: {
    name: 'Cable', len: 2, elec: 'cable', mat: 'metal', craft: { cable: 1 }, repeat: true,
    box: (l) => ({ min: v(0, -0.03, -0.03), max: v(l, 0.03, 0.03) }),
    features: (l) => ({ points: [v(0, 0, 0), v(l, 0, 0)], lines: [] }),
    anchors: (l) => [{ name: 'end', p: v(0, 0, 0) }, { name: 'other end', p: v(l, 0, 0) }],
    rest: 0.03, walkable: true,
  },
  battery: {
    name: 'Battery', len: 1, fixed: true, elec: 'store', mat: 'metal', craft: { iron: 3, copper: 2, resin: 2, parts: 1 },
    box: () => ({ min: v(-0.45, 0, -0.3), max: v(0.45, 0.62, 0.3) }),
    features: () => ({ points: [v(0.45, 0.12, 0)], lines: [] }),
    anchors: () => [{ name: 'bottom', p: v(0, 0, 0) }],
    rest: 0,
  },
  compressor: {
    name: 'Air compressor', len: 1, fixed: true, elec: 'use', mat: 'metal', craft: { iron: 6, copper: 3, parts: 3, rope: 1 },
    box: () => ({ min: v(-0.6, 0, -0.35), max: v(0.6, 0.85, 0.35) }),
    features: () => ({ points: [v(0.6, 0.12, 0)], lines: [] }),
    anchors: () => [{ name: 'bottom', p: v(0, 0, 0) }],
    rest: 0,
  },
  lamp: {
    name: 'Electric lamp', len: 1, fixed: true, elec: 'light', mat: 'metal', craft: { iron: 1, copper: 1, resin: 1 },
    box: () => ({ min: v(-0.15, 0, -0.15), max: v(0.15, 2.45, 0.15) }),
    features: () => ({ points: [v(0.15, 0.12, 0)], lines: [] }),
    anchors: () => [{ name: 'bottom', p: v(0, 0, 0) }],
    rest: 0,
  },
  // A bird trap: a stick cage propped up over a little bait; a bird walks in, the stick falls.
  birdtrap: {
    name: 'Bird trap', len: 1, fixed: true, craft: { palm: 1, fiber: 4, berries: 1 }, land: true,
    box: () => ({ min: v(-0.35, 0, -0.35), max: v(0.35, 0.45, 0.35) }),
    features: () => ({ points: [], lines: [] }),
    anchors: () => [{ name: 'bottom', p: v(0, 0, 0) }],
    rest: 0, walkable: true,
  },
};
export const PIECE_KEYS = Object.keys(PIECES);
// Machines go down as a see-through blueprint, and materials are added to it where it stands (src/blueprint.js). Must match relay/worker.js.
export const BLUEPRINTS = ['windmill', 'battery', 'compressor', 'lamp'];

// Wood needed per metre of length.
const COST_PER_M = { plank: 0.5, beam: 0.5, pole: 0.5, floor: 8 / 3, wall: 8 / 3, doorway: 8 / 3, window: 8 / 3, halfwall: 4 / 3, roof: 8 / 3, triangle: 4 / 3, door: 2, stairs: 4 }; // a 3 m floor or wall: 8 wood
// Palm wood is the cheap everyday wood: an eighth of that (a 3 m floor or wall: 1 palm wood).
const CHEAP = { wood: 8 };
export const pieceCost = (t, l, m, r) => Math.max(1, Math.ceil((l * COST_PER_M[t] * (t === 'stairs' && r ? r / GRID : 1)) / (CHEAP[m] || 1) - 1e-6));
// Everything a piece costs, as [{ res, n }] (wood pieces cost their wood; furniture has its own recipe).
export function pieceCosts(t, l, m, r) { // r: how high a flight of stairs climbs
  if (PIECES[t].craft) return Object.entries(PIECES[t].craft).map(([res, n]) => ({ res, n }));
  return [{ res: MATERIALS[m].res, n: pieceCost(t, l, m, r) }];
}
// How much support a piece loses (0..1). Upright pieces (poles, walls) carry weight well; horizontal spans don't.
// q: world rotation. Beams are the strongest horizontal piece, planks the weakest.
const _ax = new THREE.Vector3();
export function supportLoss(t, m, q) {
  if (PIECES[t].fixed) return 0.1;
  const yUp = t === 'pole' || PIECES[t].upright || t === 'floor' || t === 'roof';
  _ax.set(yUp ? 0 : 1, yUp ? 1 : 0, 0).applyQuaternion(q);
  let upright = Math.abs(_ax.y);                       // length axis (or wall height) pointing up
  if (t === 'floor' || t === 'roof') upright = Math.sqrt(Math.max(0, 1 - _ax.y * _ax.y)); // a floor's local Y is its normal
  if (t === 'stairs') upright = 0.5; // a flight of stairs leans on what's at each end
  const k = t === 'beam' ? 0.75 : t === 'plank' ? 1.1 : 1;
  return (0.3 - 0.22 * upright) * k * (MATERIALS[m]?.loss ?? 1);
}

// Is a local point inside the piece's solid shape (with an optional margin)?
const inBox = (b, p, margin) => !(p.x < b.min.x - margin || p.x > b.max.x + margin || p.y < b.min.y - margin || p.y > b.max.y + margin || p.z < b.min.z - margin || p.z > b.max.z + margin);
export function insideLocal(type, l, p, margin = 0, r = undefined) {
  const b = PIECES[type].box(l, r);
  if (PIECES[type].parts) return PIECES[type].parts(l).some((pb) => inBox(pb, p, margin)); // walls with an opening
  if (p.x < b.min.x - margin || p.x > b.max.x + margin || p.y < b.min.y - margin || p.y > b.max.y + margin || p.z < b.min.z - margin || p.z > b.max.z + margin) return false;
  if (PIECES[type].tri && p.x / l + p.y / GRID > 1 + margin) return false;
  if (PIECES[type].stairs && (p.y > stairTop(p.x, r) + margin || p.y < stairUnder(p.x) - margin)) return false;
  return true;
}

// ---------- geometry (unit length; scaled along the length axis per instance) ----------
function colorize(geo, shade) {
  const n = geo.attributes.position.count, c = new Float32Array(n * 3);
  for (let i = 0; i < n * 3; i++) c[i] = shade;
  geo.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return geo;
}
// Colour a part outright (machines are metal pieces: the vertex colour is relative to the metal's grey).
function paint(geo, rgb) {
  const n = geo.attributes.position.count, c = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { c[i * 3] = rgb[0]; c[i * 3 + 1] = rgb[1]; c[i * 3 + 2] = rgb[2]; }
  geo.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return geo;
}
const COPPER = [1.9, 0.95, 0.42], RUBBER = [0.22, 0.22, 0.22], STEEL = [1.05, 1.05, 1.05], WHITE = [2.0, 1.95, 1.8], PAINT = [0.5, 1.1, 0.75];
function strip(geo) { for (const k of Object.keys(geo.attributes)) if (k !== 'position') geo.deleteAttribute(k); return geo.index ? geo.toNonIndexed() : geo; }
let solidBoards = false; // stone and metal pieces are one solid slab (no gaps between boards)
function boards(count, across, along, thick, axisAcross) {
  // `count` boards side by side with small gaps; boards run along X (length 1), stacked along `axisAcross`
  count = 1; // solid: no gaps between boards (the shader draws faint board lines on wood)
  const parts = [], w = across / count, gap = 0;
  for (let i = 0; i < count; i++) {
    const g = axisAcross === 'z' ? new THREE.BoxGeometry(1, thick, w - gap) : new THREE.BoxGeometry(1, w - gap, thick);
    if (axisAcross === 'z') g.translate(0.5, 0, w * (i + 0.5)); else g.translate(0.5, w * (i + 0.5), 0);
    parts.push(colorize(strip(g), solidBoards ? 0.95 : 0.86 + ((i * 37) % 7) * 0.035));
  }
  return mergeGeometries(parts);
}

export function pieceGeometry(type, solid = false, steps = STAIR_STEPS) { // steps: of a flight of stairs
  solidBoards = solid;
  try { return pieceGeometryInner(type, steps); } finally { solidBoards = false; }
}
// A window's frame: boards round the hole on both sides, and a deeper sill.
function windowFrame() {
  const w = 0.08, d = T + 0.06, { x0, x1, y0, y1 } = WIN, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  const b = (sx, sy, sz, x, y, tone) => colorize(strip(new THREE.BoxGeometry(sx, sy, sz).translate(x, y, 0)), tone);
  return [b(w, y1 - y0, d, x0 - w / 2, cy, 0.7), b(w, y1 - y0, d, x1 + w / 2, cy, 0.7), b(x1 - x0 + 2 * w, w, d, cx, y1 + w / 2, 0.7), b(x1 - x0 + 2 * w + 0.1, 0.07, T + 0.18, cx, y0 - 0.035, 0.78)];
}
function pieceGeometryInner(type, steps) {
  let g;
  switch (type) {
    case 'plank': g = colorize(strip(new THREE.BoxGeometry(1, T, BOARD).translate(0.5, 0, 0)), 0.95); break;
    case 'beam': g = colorize(strip(new THREE.BoxGeometry(1, T, T).translate(0.5, 0, 0)), 0.9); break;
    case 'stairs': { // plank treads between two side beams, unit width along z (scaled by the length)
      const parts = [], s = GRID / STAIR_STEPS, L = steps * s, beam = 0.05;
      for (let i = 0; i < steps; i++) parts.push(colorize(strip(new THREE.BoxGeometry(s + 0.03, 0.07, 1 - beam).translate(i * s + s / 2 - 0.015, (i + 1) * s - 0.035, 0.5)), i % 2 ? 0.96 : 1.04));
      // a beam's side view: along the slope, cut level at the foot and plumb at the top
      const side = new THREE.Shape([[0, 0], [0.25, 0], [L, L - 0.25], [L, L], [L - s * 0.6, L], [0, s * 0.6]].map(([x, y]) => new THREE.Vector2(x, y)));
      for (const z of [0, 1 - beam]) parts.push(colorize(strip(new THREE.ExtrudeGeometry(side, { depth: beam, bevelEnabled: false }).translate(0, 0, z)), 0.74));
      g = mergeGeometries(parts);
      break;
    }
    case 'pole': g = colorize(strip(new THREE.CylinderGeometry(0.1, 0.1, 1, 7).translate(0, 0.5, 0)), 0.9); break;
    case 'floor': case 'roof': g = boards(1, GRID, 1, T, 'z'); break;
    case 'wall': g = boards(1, GRID, 1, T, 'y'); break;
    case 'halfwall': g = boards(1, GRID / 2, 1, T, 'y'); break;
    case 'doorway': case 'window': { // the wall's solid parts, at unit length (scaled to GRID along x like a wall)
      g = mergeGeometries(PIECES[type].parts(GRID).map((b) => {
        const sz = b.max.clone().sub(b.min), c = b.min.clone().add(b.max).multiplyScalar(0.5);
        return colorize(strip(new THREE.BoxGeometry(sz.x, sz.y, sz.z).translate(c.x, c.y, c.z)), 0.93);
      }).concat(type === 'window' ? windowFrame() : [])).scale(1 / GRID, 1, 1);
      break;
    }
    case 'bench': {
      const parts = [colorize(strip(new THREE.BoxGeometry(1.4, 0.1, 0.8).translate(0, 0.87, 0)), 1)];
      for (const x of [-0.6, 0.6]) for (const z of [-0.32, 0.32]) parts.push(colorize(strip(new THREE.BoxGeometry(0.1, 0.82, 0.1).translate(x, 0.41, z)), 0.8));
      parts.push(colorize(strip(new THREE.BoxGeometry(1.2, 0.06, 0.06).translate(0, 0.25, -0.32)), 0.8));
      parts.push(colorize(strip(new THREE.BoxGeometry(0.18, 0.16, 0.24).translate(0.5, 1.0, 0.18)), 0.45)); // vise
      parts.push(colorize(strip(new THREE.BoxGeometry(0.5, 0.04, 0.06).translate(-0.25, 0.94, 0.15)), 0.35)); // saw
      g = mergeGeometries(parts);
      break;
    }
    case 'campfire': {
      const parts = [];
      for (let i = 0; i < 9; i++) { // ring of stones
        const a = (i / 9) * Math.PI * 2, st = new THREE.DodecahedronGeometry(0.11, 0);
        st.scale(1.2, 0.8, 1); st.translate(Math.cos(a) * 0.42, 0.07, Math.sin(a) * 0.42);
        parts.push(colorize(strip(st), 0.45));
      }
      for (let i = 0; i < 4; i++) { // logs leaning together
        const a = (i / 4) * Math.PI * 2 + 0.4, lg = new THREE.CylinderGeometry(0.04, 0.05, 0.6, 5);
        lg.translate(0, 0.3, 0); lg.rotateZ(0.6); lg.rotateY(a);
        parts.push(colorize(strip(lg), 0.7));
      }
      g = mergeGeometries(parts);
      break;
    }
    case 'door': {
      g = boards(4, 1, 1, 0.08, 'y');           // planks standing on end...
      g.rotateZ(Math.PI / 2); g.translate(1, 0, 0); g.scale(1, 2.4, 1);
      const parts = [g];
      for (const y of [0.35, 2.05]) parts.push(colorize(strip(new THREE.BoxGeometry(1, 0.12, 0.12).translate(0.5, y, 0)), 0.6)); // ...held by two cross battens
      parts.push(colorize(strip(new THREE.BoxGeometry(0.06, 0.06, 0.16).translate(0.85, 1.05, 0)), 0.3)); // handle
      g = mergeGeometries(parts);
      break;
    }
    case 'spikes': {
      const parts = [colorize(strip(new THREE.BoxGeometry(1, 0.06, 1).translate(0, 0.03, 0)), 0.7)];
      for (let i = 0; i < 4; i++) for (let k = 0; k < 4; k++) parts.push(colorize(strip(new THREE.ConeGeometry(0.05, 0.38, 4).translate(-0.375 + i * 0.25, 0.25, -0.375 + k * 0.25)), 1.1));
      g = mergeGeometries(parts);
      break;
    }
    case 'firetrap': {
      const parts = [];
      for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2, st = new THREE.DodecahedronGeometry(0.13, 0); st.scale(1.3, 0.7, 1); st.translate(Math.cos(a) * 0.48, 0.07, Math.sin(a) * 0.48); parts.push(colorize(strip(st), 0.42)); }
      parts.push(colorize(strip(new THREE.CylinderGeometry(0.42, 0.42, 0.05, 10).translate(0, 0.03, 0)), 0.12)); // coals
      g = mergeGeometries(parts);
      break;
    }
    case 'garden': {
      const parts = [];
      for (const [w, d, x, z] of [[2, 0.1, 0, -0.95], [2, 0.1, 0, 0.95], [0.1, 1.8, -0.95, 0], [0.1, 1.8, 0.95, 0]]) parts.push(colorize(strip(new THREE.BoxGeometry(w, 0.32, d).translate(x, 0.16, z)), 0.85));
      parts.push(colorize(strip(new THREE.BoxGeometry(1.8, 0.26, 1.8).translate(0, 0.13, 0)), 0.28)); // soil
      for (const x of [-0.5, 0.5]) for (const z of [-0.5, 0.5]) parts.push(colorize(strip(new THREE.CylinderGeometry(0.2, 0.24, 0.04, 8).translate(x, 0.27, z)), 0.2)); // dug planting spots
      g = mergeGeometries(parts);
      break;
    }
    case 'bed': {
      const parts = [colorize(strip(new THREE.BoxGeometry(1, 0.22, 2.1).translate(0, 0.16, 0)), 0.85)];
      parts.push(colorize(strip(new THREE.BoxGeometry(0.92, 0.1, 1.95).translate(0, 0.32, 0.02)), 1.6)); // woven mat (lighter)
      parts.push(colorize(strip(new THREE.BoxGeometry(0.6, 0.1, 0.3).translate(0, 0.42, -0.8)), 1.8));   // pillow
      g = mergeGeometries(parts);
      break;
    }
    case 'chest': {
      const parts = [colorize(strip(new THREE.BoxGeometry(1, 0.44, 0.64).translate(0, 0.22, 0)), 0.82)];
      parts.push(colorize(strip(new THREE.CylinderGeometry(0.32, 0.32, 1, 8, 1, false, 0, Math.PI).rotateZ(Math.PI / 2).rotateX(-Math.PI / 2).scale(1, 0.55, 1).translate(0, 0.44, 0)), 0.95)); // domed lid
      for (const x of [-0.36, 0.36]) parts.push(colorize(strip(new THREE.BoxGeometry(0.06, 0.62, 0.68).translate(x, 0.31, 0)), 0.32)); // dark bands
      parts.push(colorize(strip(new THREE.BoxGeometry(0.12, 0.14, 0.04).translate(0, 0.4, 0.33)), 0.25)); // clasp
      g = mergeGeometries(parts);
      break;
    }
    case 'fishtrap': {
      const parts = [];
      for (let i = 0; i < 10; i++) { // woven ribs of a basket lying on its side
        const a = (i / 10) * Math.PI * 2;
        parts.push(colorize(strip(new THREE.CylinderGeometry(0.018, 0.018, 0.86, 3).rotateZ(Math.PI / 2).translate(0, 0.26 + Math.sin(a) * 0.24, Math.cos(a) * 0.24)), 0.9));
      }
      for (const x of [-0.42, -0.14, 0.14, 0.42]) parts.push(colorize(strip(new THREE.TorusGeometry(0.25, 0.02, 3, 12).rotateY(Math.PI / 2).translate(x, 0.26, 0)), 0.75));
      parts.push(colorize(strip(new THREE.ConeGeometry(0.24, 0.35, 10, 1, true).rotateZ(Math.PI / 2).translate(-0.3, 0.26, 0)), 0.65)); // the funnel in
      g = mergeGeometries(parts);
      break;
    }
    case 'compost': {
      const parts = [];
      for (let i = 0; i < 4; i++) for (const [x, z, ry] of [[0, -0.47, 0], [0, 0.47, 0], [-0.47, 0, Math.PI / 2], [0.47, 0, Math.PI / 2]]) {
        const slat = strip(new THREE.BoxGeometry(1, 0.1, 0.05)); slat.rotateY(ry); slat.translate(x, 0.08 + i * 0.14, z);
        parts.push(colorize(slat, 0.75 + (i % 2) * 0.1));
      }
      for (const [x, z] of [[-0.47, -0.47], [0.47, -0.47], [-0.47, 0.47], [0.47, 0.47]]) parts.push(colorize(strip(new THREE.BoxGeometry(0.08, 0.64, 0.08).translate(x, 0.32, z)), 0.6));
      const heap = strip(new THREE.SphereGeometry(0.46, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2)); heap.scale(1, 0.75, 1).translate(0, 0.2, 0);
      parts.push(colorize(heap, 0.42)); // dark, rotting leaves (wood colour, darkened)
      g = mergeGeometries(parts);
      break;
    }
    case 'birdtrap': {
      const parts = [];
      for (let i = 0; i < 7; i++) for (const z of [-0.3, 0.3]) parts.push(colorize(strip(new THREE.CylinderGeometry(0.015, 0.015, 0.62, 3).rotateZ(Math.PI / 2).translate(0, 0.04 + i * 0.06, z)), 0.85)); // log-cabin sides
      for (let i = 0; i < 7; i++) for (const x of [-0.3, 0.3]) parts.push(colorize(strip(new THREE.CylinderGeometry(0.015, 0.015, 0.62, 3).rotateX(Math.PI / 2).translate(x, 0.07 + i * 0.06, 0)), 0.8));
      for (let i = 0; i < 6; i++) parts.push(colorize(strip(new THREE.CylinderGeometry(0.012, 0.012, 0.62, 3).rotateX(Math.PI / 2).translate(-0.25 + i * 0.1, 0.44, 0)), 0.9)); // roof sticks
      g = mergeGeometries(parts);
      break;
    }
    case 'windmill': { // a lattice tower with a nacelle and a tail vane (the rotor turns: src/power.js)
      const parts = [];
      for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { // four legs leaning in
        const leg = new THREE.CylinderGeometry(0.05, 0.06, 5.8, 6).translate(0, 2.9, 0);
        const tilt = Math.atan2(0.35, 5.8);
        leg.rotateZ(sx * tilt); leg.rotateX(-sz * tilt); leg.translate(sx * 0.48, 0, sz * 0.48);
        parts.push(paint(strip(leg), STEEL));
      }
      for (let i = 0; i < 5; i++) { // cross braces, smaller going up
        const y = 0.6 + i * 1.1, w = 0.96 - (y / 5.8) * 0.7;
        for (const [rx, rz, ry] of [[0, -w / 2, 0], [0, w / 2, 0], [-w / 2, 0, Math.PI / 2], [w / 2, 0, Math.PI / 2]]) parts.push(paint(strip(new THREE.BoxGeometry(w, 0.05, 0.05).rotateY(ry).translate(rx, y, rz)), STEEL));
      }
      parts.push(paint(strip(new THREE.BoxGeometry(0.7, 0.08, 0.7).translate(0, 5.75, 0)), STEEL)); // platform
      parts.push(paint(strip(new THREE.CylinderGeometry(0.22, 0.22, 1.0, 10).rotateX(Math.PI / 2).translate(0, 5.95, 0)), PAINT)); // nacelle
      parts.push(paint(strip(new THREE.BoxGeometry(0.04, 0.6, 0.9).translate(0, 6.0, 0.95)), WHITE)); // tail vane
      parts.push(paint(strip(new THREE.BoxGeometry(0.12, 0.12, 0.12).translate(0.5, 0.12, 0)), COPPER)); // terminal
      parts.push(paint(strip(new THREE.BoxGeometry(0.3, 0.4, 0.2).translate(0.38, 0.35, 0)), PAINT)); // junction box
      g = mergeGeometries(parts);
      break;
    }
    case 'cable': g = paint(strip(new THREE.CylinderGeometry(0.03, 0.03, 1, 6).rotateZ(Math.PI / 2).translate(0.5, 0, 0)), RUBBER); break;
    case 'battery': {
      const parts = [paint(strip(new THREE.BoxGeometry(0.9, 0.52, 0.6).translate(0, 0.26, 0)), [0.35, 0.37, 0.4])];
      parts.push(paint(strip(new THREE.BoxGeometry(0.92, 0.08, 0.62).translate(0, 0.56, 0)), PAINT)); // lid
      parts.push(paint(strip(new THREE.BoxGeometry(0.5, 0.18, 0.02).translate(0, 0.3, 0.31)), [2.1, 1.65, 0.2])); // label
      for (const x of [-0.25, 0.25]) parts.push(paint(strip(new THREE.CylinderGeometry(0.05, 0.05, 0.08, 8).translate(x, 0.64, 0)), COPPER)); // posts
      parts.push(paint(strip(new THREE.BoxGeometry(0.1, 0.1, 0.1).translate(0.43, 0.12, 0)), COPPER)); // terminal
      g = mergeGeometries(parts);
      break;
    }
    case 'compressor': {
      const parts = [paint(strip(new THREE.BoxGeometry(1.2, 0.08, 0.7).translate(0, 0.04, 0)), STEEL)]; // skid
      parts.push(paint(strip(new THREE.CylinderGeometry(0.26, 0.26, 1.0, 12).rotateZ(Math.PI / 2).translate(0, 0.34, 0.08)), [2.0, 0.5, 0.35])); // red air tank
      parts.push(paint(strip(new THREE.CylinderGeometry(0.17, 0.17, 0.4, 10).rotateZ(Math.PI / 2).translate(-0.2, 0.68, -0.1)), PAINT)); // motor
      parts.push(paint(strip(new THREE.BoxGeometry(0.3, 0.26, 0.3).translate(0.2, 0.7, -0.1)), STEEL)); // pump head
      parts.push(paint(strip(new THREE.CylinderGeometry(0.11, 0.11, 0.04, 12).rotateX(Math.PI / 2).translate(0.2, 0.7, 0.07)), [2.0, 1.95, 1.8])); // gauge
      parts.push(paint(strip(new THREE.TorusGeometry(0.16, 0.025, 5, 14).rotateY(Math.PI / 2).translate(-0.52, 0.4, 0.2)), RUBBER)); // coiled hose
      parts.push(paint(strip(new THREE.BoxGeometry(0.1, 0.1, 0.1).translate(0.57, 0.12, 0)), COPPER)); // terminal
      g = mergeGeometries(parts);
      break;
    }
    case 'lamp': {
      const parts = [paint(strip(new THREE.CylinderGeometry(0.2, 0.24, 0.1, 10).translate(0, 0.05, 0)), STEEL)];
      parts.push(paint(strip(new THREE.CylinderGeometry(0.04, 0.05, 2.2, 8).translate(0, 1.15, 0)), PAINT));
      parts.push(paint(strip(new THREE.CylinderGeometry(0.09, 0.2, 0.18, 12).translate(0, 2.32, 0)), PAINT)); // shade
      parts.push(paint(strip(new THREE.BoxGeometry(0.08, 0.08, 0.08).translate(0.13, 0.12, 0)), COPPER)); // terminal
      g = mergeGeometries(parts);
      break;
    }
    case 'triangle': {
      const s = new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(1, 0), new THREE.Vector2(0, GRID)]);
      g = new THREE.ExtrudeGeometry(s, { depth: T, bevelEnabled: false }).translate(0, 0, -T / 2);
      g = colorize(strip(g), 0.95);
      break;
    }
  }
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

// Instance matrix for a piece (length scales the unit geometry along its length axis).
const _s = new THREE.Vector3();
export function pieceMatrix(type, l, p, q, out = new THREE.Matrix4(), r = undefined) {
  if (type === 'stairs') { const k = (r || GRID) / (stairSteps(r) * (GRID / STAIR_STEPS)); return out.compose(p, q, _s.set(k, k, l)); } // (drawn with whole steps, stretched to the exact height)
  if (PIECES[type].axisY) _s.set(1, l, 1); else if (PIECES[type].axisZ) _s.set(1, 1, l); else _s.set(l, 1, 1);
  return out.compose(p, q, _s);
}
