// Items, recipes and the crafting menu (Tab).
import { PIECES, MATERIALS, pieceCost, groupOf } from './pieces.js';
import { RAFT_COST } from './vehicles.js';
// The hotbar: what you can hold (keys 1-8), then eating (9) and drinking (0), which just happen. The hand picks things
// up, uses them and does the crafting (1 again opens the menu). Slot 3 holds whichever weapon you picked: spear, bow or
// speargun (3 again cycles). 5-8 build on the grid (src/pieces.js BUILD_GROUPS).
export const SLOTS = ['hand', 'axe', 'spear', 'rod', 'floor', 'wall', 'stairs', 'roof'];
export const EAT_KEY = 'Digit9', DRINK_KEY = 'Digit0';
export const slotKeyName = (t) => String((SLOTS.indexOf(t) + 1) % 10);
export const ITEMS = {
  palm: 'Palm wood', hard: 'Hardwood', drift: 'Driftwood', stone: 'Stone', soil: 'Soil', leaves: 'Leaves', compost: 'Compost',
  fiber: 'Fibre', rope: 'Rope', iron: 'Iron', cloth: 'Cloth', resin: 'Resin', obsidian: 'Obsidian',
  torch: 'Torch', raft: 'Raft', sailraft: 'Sail raft', ironAxe: 'Iron axe', ironShovel: 'Iron shovel',
  spear: 'Spear', spearObs: 'Obsidian spear', bandage: 'Bandage',
  coconut: 'Coconut', fishRaw: 'Raw fish', fishCooked: 'Cooked fish', crabRaw: 'Raw crab', crabCooked: 'Cooked crab',
  banana: 'Banana', rafflesia: 'Rafflesia', orchid: 'Orchid',
  // gardening: seeds and cuttings, flowers and produce
  seedTree: 'Tree seed', propagule: 'Mangrove seedling', cutting: 'Bush cutting', sucker: 'Banana sucker',
  hibiscus: 'Hibiscus', frangipani: 'Frangipani', wildflower: 'Wildflowers', morningglory: 'Morning glory',
  fern: 'Fern', mushroom: 'Mushroom', berries: 'Berries', tea: 'Hibiscus tea', salve: 'Herbal salve',
  // the story's six specimens (src/story.js)
  specRafflesia: 'Rafflesia bloom', specGhost: 'Ghost orchid', specSilver: 'Silversword rosette', specBrighamia: 'Brighamia seed pod',
  specMoon: 'Moonflower', specCamellia: "Middlemist's Red cutting",
  // fishing, birds and fire
  rod: 'Fishing rod', birdRaw: 'Raw bird', birdCooked: 'Roast bird', feather: 'Feathers',
  meatRaw: 'Raw meat', meatCooked: 'Roast meat',
  // diving, salvage and electricity
  scuba: 'Dive set', bow: 'Bow', arrow: 'Arrows', speargun: 'Speargun', bolt: 'Spear bolts', copper: 'Copper wire', parts: 'Machine parts', cable: 'Cable', tinned: 'Tinned food',
  // water
  cocoShell: 'Coconut shell', freshwater: 'Fresh water',
};
// Food: how much hunger each fills (9 eats the best you have; drinks are in src/survival.js DRINK).
export const FOOD = { meatCooked: 45, tinned: 30, fishCooked: 35, birdCooked: 32, crabCooked: 30, banana: 12, berries: 8, fishRaw: 8, meatRaw: 8, birdRaw: 6, mushroom: 6, crabRaw: 6 };
// Shown in the inventory panel even when you have none.
export const ALWAYS_SHOWN = ['palm', 'hard', 'drift', 'stone'];
export const newInventory = () => Object.fromEntries(Object.keys(ITEMS).map((k) => [k, 0]));

export const RECIPES = [
  { id: 'rope', name: 'Rope', needs: { fiber: 3 }, gives: { rope: 1 }, desc: 'Fibre comes from bushes and jungle vines.' },
  { id: 'torch', name: 'Torch', needs: { drift: 1, fiber: 2 }, gives: { torch: 1 }, max: 1, desc: 'Light it at a burning campfire (L); it burns about 10 minutes while it\'s on. Friends see it too.' },
  { id: 'bench', name: 'Workbench', needs: { palm: 2, stone: 3 }, place: 'bench', desc: 'Place it, then make building materials and iron tools next to it: cable, bolts, an iron axe, a speargun.' },
  { id: 'spear', name: 'Spear', needs: { palm: 1, fiber: 2 }, gives: { spear: 1 }, max: 1, desc: 'Slot 3. Fights conch maidens (hit them while they sing), catches fish and crabs.' },
  { id: 'bow', name: 'Bow', needs: { hard: 2, rope: 2 }, gives: { bow: 1 }, max: 1, desc: 'Slot 3 (press 3 again to switch weapons). Hold left click to draw, let go to shoot: further and harder the fuller the draw. Works on animals and conch maidens.' },
  { id: 'arrow', name: 'Arrows', needs: { palm: 1, stone: 1, feather: 1 }, gives: { arrow: 4 }, desc: 'Four arrows: a palm shaft, a stone head, feather fletching (birds give feathers). Walk over a shot arrow to get it back.' },
  { id: 'campfire', name: 'Campfire', needs: { stone: 5, drift: 3 }, place: 'campfire', desc: 'E to light it (fibre for tinder, then the bow drill), E with wood to keep it going. Lit, it cooks, gives light and keeps the sea-folk away.' },
  { id: 'rod', name: 'Fishing rod', needs: { palm: 1, fiber: 3 }, gives: { rod: 1 }, max: 1, desc: 'Slot 4. Cast into the sea, strike when the float goes under, then reel in.' },
  { id: 'fishtrap', name: 'Fish trap', needs: { palm: 1, fiber: 4, rope: 1 }, place: 'fishtrap', desc: 'Set it on the sea floor in shallow water. Catches a fish every few minutes (holds 3); E empties it.' },
  { id: 'birdtrap', name: 'Bird trap', needs: { palm: 1, fiber: 4, berries: 1 }, place: 'birdtrap', desc: 'Set it on land, baited with berries. Catches a bird now and then; E takes it out.' },
  { id: 'chest', name: 'Chest', needs: { palm: 2, rope: 1 }, place: 'chest', desc: 'Shared storage: everyone in this world can use it (E).' },
  { id: 'bed', name: 'Bed', needs: { palm: 1, fiber: 6 }, place: 'bed', desc: 'Press E on it to wake up there after you die.' },
  { id: 'spikes', name: 'Spike trap', needs: { palm: 1, stone: 1 }, place: 'spikes', desc: 'Hurts sea-folk that step on it, shell or no shell. Wears out.' },
  { id: 'firetrap', name: 'Fire trap', needs: { stone: 4, resin: 2 }, place: 'firetrap', desc: 'Burns sea-folk badly. Lasts longer than spikes.' },
  { id: 'compost', name: 'Compost heap', needs: { palm: 1 }, place: 'compost', desc: 'E puts your leaves in. They rot down: 3 leaves make 1 compost every 2 minutes. E takes the compost out.' },
  { id: 'garden', name: 'Garden bed', needs: { palm: 1, compost: 2 }, place: 'garden', desc: 'Four planting spots. E on a spot to plant seeds or cuttings. Needs compost from a compost heap.' },
  { id: 'salve', name: 'Herbal salve', needs: { fern: 2, frangipani: 1, resin: 1 }, gives: { salve: 1 }, desc: 'F heals 60 health and cures venom (used before bandages). Grow the fern and frangipani.' },
  { id: 'bandage', name: 'Bandage', needs: { fiber: 2, resin: 1 }, gives: { bandage: 1 }, desc: 'F heals 35 health. Resin is in the Mangrove Swamp.' },
  { id: 'fishCooked', name: 'Cook fish', needs: { fishRaw: 1 }, gives: { fishCooked: 1 }, fire: true, desc: 'Cooked fish fills 35 hunger (raw: 8).' },
  { id: 'draught', name: 'The draught', needs: { specRafflesia: 1, specGhost: 1, specSilver: 1, specBrighamia: 1, specMoon: 1, specCamellia: 1 }, gives: {}, fire: true, story: true,
    desc: 'Brew all six rare plants over a fire, then choose: pour it into the sea (the Accord) or burn it (the Bane). It decides for the whole world.' },
  { id: 'tea', name: 'Hibiscus tea', needs: { hibiscus: 2 }, gives: { tea: 1 }, fire: true, desc: 'A drink (0): 25 water, 14 food and 10 health, and it cures venom.' },
  { id: 'freshwater', name: 'Boil water', needs: { cocoShell: 1 }, gives: { freshwater: 1 }, fire: true, desc: 'Scoop seawater into a coconut shell and boil it at a fire: fresh water (0 drinks it: +40 water). Drinking it gives the shell back.' },
  { id: 'meatCooked', name: 'Roast meat', needs: { meatRaw: 1 }, gives: { meatCooked: 1 }, fire: true, desc: 'From boar, Komodo, crocodile, cassowary. Fills 45 hunger (raw: 8).' },
  { id: 'birdCooked', name: 'Roast bird', needs: { birdRaw: 1 }, gives: { birdCooked: 1 }, fire: true, desc: 'Roast bird fills 32 hunger (raw: 6).' },
  { id: 'crabCooked', name: 'Cook crab', needs: { crabRaw: 1 }, gives: { crabCooked: 1 }, fire: true, desc: 'Cooked crab fills 30 hunger (raw: 6).' },
  { id: 'raft', name: 'Raft', needs: { ...RAFT_COST.raft }, blueprint: true, desc: 'Paddle between islands. Put the blueprint down on the beach or the water and hold E to add materials. Shift+E picks a raft up to move it.' },
  { id: 'sailraft', name: 'Sail raft', needs: { ...RAFT_COST.sail }, blueprint: true, desc: 'Nearly twice as fast. Put the blueprint on a raft you already have and it only needs the sail. Cloth is salvaged at the Wreck Islets.' },
  { id: 'ironAxe', name: 'Iron axe', needs: { iron: 4, hard: 2 }, gives: { ironAxe: 1 }, bench: true, max: 1, desc: 'Chops and breaks in half the hits. Iron ore is on Rocky Isle.' },
  { id: 'speargun', name: 'Speargun', needs: { hard: 2, rope: 2, iron: 2 }, gives: { speargun: 1, bolt: 2 }, bench: true, max: 1, desc: 'Press 3 again to swap the spear for it. Left click shoots a bolt (best underwater, about 15 m); swim or walk over a bolt to get it back.' },
  { id: 'bolt', name: 'Spear bolts', needs: { iron: 1, hard: 1 }, gives: { bolt: 4 }, bench: true, desc: 'Four bolts for the speargun.' },
  { id: 'cable', name: 'Cable', needs: { copper: 1, resin: 1 }, gives: { cable: 3 }, bench: true, desc: 'Three lengths of cable (up to 4 m each): copper wire, insulated with resin.' },
  { id: 'laycable', name: 'Lay cable', needs: { cable: 1 }, place: 'cable', desc: 'Run it from a windmill to the things it powers. Ends snap together and onto the terminals (the copper studs); Shift+wheel sets the length. Keeps going while you have cable.' },
  { id: 'windmill', name: 'Windmill', needs: { hard: 6, iron: 4, cloth: 3, parts: 2, copper: 2 }, place: 'windmill', blueprint: true, desc: 'Makes electricity when the wind blows (more up high). Machine parts and copper are salvaged from wrecks and sunken chests.' },
  { id: 'battery', name: 'Battery', needs: { iron: 3, copper: 2, resin: 2, parts: 1 }, place: 'battery', blueprint: true, desc: 'Stores 200 units of power from the windmill for calm days and nights.' },
  { id: 'compressor', name: 'Air compressor', needs: { iron: 6, copper: 3, parts: 3, rope: 1 }, place: 'compressor', blueprint: true, desc: 'Fills your dive tank (E) using electricity: about 90 units for a full 3 minutes of air.' },
  { id: 'lamp', name: 'Electric lamp', needs: { iron: 1, copper: 1, resin: 1 }, place: 'lamp', blueprint: true, desc: 'Comes on at dusk when it has power (a little from the battery all night).' },
  { id: 'spearObs', name: 'Obsidian spear', needs: { spear: 1, obsidian: 2, hard: 1 }, gives: { spearObs: 1 }, bench: true, max: 1, desc: 'Nearly twice the damage. Obsidian is on Volcano Island.' },
];
// Something you craft and place is paid for when it's placed, at the piece's own price (PIECES[..].craft), so the
// menu shows that same price: one list, so the two can't drift apart (the garden bed once still wanted soil).
for (const r of RECIPES) if (r.place && PIECES[r.place]?.craft) r.needs = { ...PIECES[r.place].craft };

// The crafting menu's sections.
const GROUPS = [
  ['Tools and basics', ['rope', 'torch', 'spear', 'bow', 'arrow', 'rod', 'bandage', 'salve']],
  ['Camp', ['campfire', 'bench', 'bed', 'chest', 'compost', 'garden']],
  ['Cooking (at a fire)', ['meatCooked', 'fishCooked', 'birdCooked', 'crabCooked', 'tea', 'freshwater']],
  ['Traps', ['fishtrap', 'birdtrap', 'spikes', 'firetrap']],
  ['Rafts (blueprints)', ['raft', 'sailraft']],
  ['At the workbench', ['ironAxe', 'spearObs', 'speargun', 'bolt', 'cable']],
  ['Electricity (blueprints)', ['windmill', 'laycable', 'battery', 'compressor', 'lamp']],
  ["Mara's draught", ['draught']],
];
const GROUP_OF = {};
GROUPS.forEach(([, ids], i) => ids.forEach((id) => { GROUP_OF[id] = i; }));
// The building pieces, at the top of the menu: picking one puts it in your hand on its hotbar slot (5-8), as the mouse
// wheel does there. `also`: the piece that comes with it.
export const BUILDS = [
  { t: 'floor', name: 'Floor', desc: 'Fills a 3 m square.' },
  { t: 'wall', name: 'Wall', desc: 'Stands on a square\'s edge.' },
  { t: 'doorway', name: 'Door', also: 'door', desc: 'A wall with a door in it (E opens). Aim at a wall you built to cut it in for free.' },
  { t: 'window', name: 'Window', desc: 'A small window in a solid wall. Aim at a wall you built to cut one in for free.' },
  { t: 'halfwall', name: 'Half wall', desc: 'A railing or low wall.' },
  { t: 'stairs', name: 'Stairs', desc: 'Fit themselves to the floor you aim at.' },
  { t: 'roof', name: 'Roof', desc: 'Aim at the top of a wall.' },
  { t: 'triangle', name: 'Roof end', desc: 'Closes the side under a roof.' },
];
export const buildCost = (b, m) => pieceCost(b.t, PIECES[b.t].len, m) + (b.also ? pieceCost(b.also, PIECES[b.also].len, m) : 0);
export function canCraft(r, inv, nearBench, nearFire) {
  if (r.blueprint) return ''; // putting a blueprint down costs nothing
  if (r.bench && !nearBench) return 'Needs a workbench nearby';
  if (r.fire && !nearFire) return 'Needs a lit campfire nearby';
  if (r.max && (inv[Object.keys(r.gives || {})[0]] || 0) >= r.max) return 'You already have one'; // (the main thing it makes: a speargun comes with bolts)
  for (const [k, n] of Object.entries(r.needs)) if ((inv[k] || 0) < n) return `Needs ${n} ${ITEMS[k].toLowerCase()}`;
  return '';
}

// The menu. `game` supplies inv, nearBench(), craft(recipe) and craftAction().
export class CraftMenu {
  constructor(game) {
    this.game = game;
    this.el = document.getElementById('craft');
    this.list = document.getElementById('craft-list');
    this.actions = document.getElementById('craft-actions');
    this.el.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (b?.dataset.recipe) { this.game.craft(RECIPES.find((r) => r.id === b.dataset.recipe)); this.render(); return; }
      if (b?.dataset.build) { this.game.pickPiece(b.dataset.build); return; }
      if (b?.dataset.action) { this.game.craftAction(b.dataset.action); this.render(); return; }
      if (b || e.target.closest('.panel')) return;
      this.game.toggleCraft(false); // clicked outside the panel
    });
  }
  get open() { return !this.el.classList.contains('hidden'); }
  show(v) { this.el.classList.toggle('hidden', !v); if (v) this.render(); }
  render() {
    const g = this.game, inv = g.inv, bench = g.nearBench(), fire = g.nearFire();
    const chip = (k, n) => `<span class="need ${(inv[k] || 0) >= n ? 'ok' : 'no'}">${n} ${ITEMS[k].toLowerCase()}</span>`;
    // grouped, and within a group what you can make right now comes first
    const order = RECIPES.filter((r) => !(r.story && g.ending)).map((r, i) => ({ r, i, why: canCraft(r, inv, bench, fire), grp: GROUP_OF[r.id] ?? GROUPS.length - 1 }));
    order.sort((a, b) => a.grp - b.grp || (!a.why - !b.why) * -1 || a.i - b.i);
    const mat = g.tool.material, res = MATERIALS[mat].res;
    const builds = `<h3 class="r-group">Building <span>made of ${MATERIALS[mat].name.toLowerCase()} now: V changes it while you build</span></h3><div class="builds">${BUILDS.map((b) => {
      const n = buildCost(b, mat), can = g.creative || (inv[res] || 0) >= n;
      return `<div class="recipe${can ? ' can' : ''}"><div class="r-head"><b>${b.name}</b><span class="tag hot">${SLOTS.indexOf(groupOf(b.t)) + 1}</span></div><div class="r-needs">${chip(res, n)}</div><div class="r-desc">${b.desc}</div><button data-build="${b.t}">Build</button></div>`;
    }).join('')}</div>`;
    let last = -1;
    this.list.innerHTML = builds + order.map(({ r, why, grp }) => {
      const head = grp !== last ? `<h3 class="r-group">${GROUPS[grp][0]}</h3>` : '';
      last = grp;
      return `${head}<div class="recipe${why || (r.blueprint && Object.entries(r.needs).some(([k, n]) => (inv[k] || 0) < n)) ? '' : ' can'}"><div class="r-head"><b>${r.name}</b>${r.bench ? '<span class="tag">workbench</span>' : r.blueprint ? '<span class="tag plan">blueprint</span>' : r.fire ? '<span class="tag">campfire</span>' : ''}</div>
        <div class="r-needs">${Object.entries(r.needs).map(([k, n]) => chip(k, n)).join('')}</div>
        <div class="r-desc">${r.desc}</div>
        <button data-recipe="${r.id}" ${why ? 'disabled' : ''} title="${why}">${r.blueprint ? 'Place blueprint' : r.place ? 'Craft &amp; place' : 'Craft'}</button>${why ? `<span class="why">${why}</span>` : ''}</div>`;
    }).join('');
    const acts = []; // rafts made before blueprints are still in your pack
    if (inv.sailraft > 0 && !g.creative) acts.push('<button data-action="put-sailraft">Put down your sail raft</button>');
    if (inv.raft > 0 && !g.creative) acts.push('<button data-action="put-raft">Put down your raft</button>');
    this.actions.innerHTML = acts.join(' ');
  }
}
