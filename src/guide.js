// The Helper (H): Mara's diary: her letter, a page for each of the six rare plants (a clue until you find it, then her notes),
// the draught and the ending, and then her field notes on island life (the old survival guide). The tables are
// built from the game's own data, so the book can't drift out of date.
import { ITEMS, RECIPES, FOOD, SLOTS } from './crafting.js';
import { CROPS, CROP_KEYS } from './garden.js';
import { PIECES, MATERIALS, pieceCosts, GRID } from './pieces.js';
import { MOB, SHELL } from './mobs.js';
import { SPECIES, INTRO, ENDINGS } from './story.js';
import { QUESTS } from './quests.js';
import { TANK_MAX } from './diving.js';
import { BATTERY_CAP, AIR_PER_UNIT, LAMP_DRAW } from './power.js';

const ISLAND_NAMES = { jungle: 'Jungle Island', mangrove: 'Mangrove Swamp', volcano: 'Volcano Island', rocky: 'Rocky Isle', atoll: 'Coral Atoll', wreck: 'Wreck Islets' };
// Mara's ink sketches (simple line drawings)
const SKETCH = {
  rafflesia: '<circle cx="60" cy="60" r="12"/>' + [0, 72, 144, 216, 288].map((a) => `<ellipse cx="60" cy="33" rx="17" ry="22" transform="rotate(${a} 60 60)"/>`).join('') + [[40, 30], [78, 34], [86, 70], [50, 88], [30, 62], [62, 20], [90, 52]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="2.5" class="f"/>`).join(''),
  ghost: '<path d="M60 18 C58 40 62 52 60 60"/><path d="M60 60 C40 55 30 62 26 70 M60 60 C80 55 90 62 94 70"/><ellipse cx="60" cy="64" rx="14" ry="6"/><path d="M52 68 C46 86 40 98 34 110 M68 68 C74 86 80 98 86 110"/><path d="M20 30 C30 36 34 46 38 54 M100 26 C92 34 86 44 82 54"/>',
  silver: [...Array(16)].map((_, i) => { const a = (i / 16) * Math.PI * 2; return `<line x1="60" y1="90" x2="${60 + Math.cos(a) * 34}" y2="${90 + Math.sin(a) * 18 - 8}"/>`; }).join('') + '<line x1="60" y1="84" x2="60" y2="14"/>' + [20, 30, 40, 50, 60, 70].map((y) => `<circle cx="${y % 20 ? 55 : 65}" cy="${y}" r="3.5"/>`).join(''),
  brighamia: '<path d="M54 112 C50 90 52 70 56 46 L64 46 C68 70 70 90 66 112 Z"/>' + [-50, -25, 0, 25, 50].map((a) => `<ellipse cx="60" cy="32" rx="8" ry="20" transform="rotate(${a} 60 46)"/>`).join('') + '<path d="M60 40 L52 18 M60 40 L70 16"/><path d="M8 112 L40 70 L30 40 L48 8"/>',
  moon: '<circle cx="60" cy="56" r="30"/><polygon points="60,30 66,50 86,50 70,62 76,82 60,70 44,82 50,62 34,50 54,50" class="t"/><path d="M60 86 C58 98 50 104 40 108 M20 110 C40 100 80 100 100 110"/><path d="M84 92 C92 88 100 92 104 98 C98 102 90 100 84 92"/>',
  camellia: '<rect x="22" y="30" width="76" height="70" rx="2"/><path d="M22 30 L60 10 L98 30"/>' + [0, 60, 120, 180, 240, 300].map((a) => `<ellipse cx="60" cy="52" rx="9" ry="14" transform="rotate(${a} 60 64)"/>`).join('') + '<circle cx="60" cy="64" r="6"/><path d="M60 78 L60 96 M48 96 L72 96"/>',
};
const sketch = (id, faded) => `<svg class="sketch${faded ? ' faded' : ''}" viewBox="0 0 120 120">${SKETCH[id]}</svg>`;

const item = (k) => (ITEMS[k] || k).toLowerCase();
const list = (o) => Object.entries(o).map(([k, n]) => `${n} ${item(k)}`).join(', ');
const key = (k) => `<kbd>${k}</kbd>`;
const table = (head, rows) => `<table><thead><tr>${head.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table>`;

const ISLANDS = [
  ['Home Island', 'Where you wash up. Palms, hardwood trees, bushes, banana plants, cycads, flowers, rocks and a few big boulders; tree ferns and tall Cook pines up the hills. A good place for a first base and garden.'],
  ['Jungle Island', 'Dense hardwood forest full of tree ferns, cycads and ferns, with Cook pines towering over it, orchids up in the trees and, if you are lucky, a Rafflesia on the forest floor. Many hornbills.'],
  ['Rocky Isle', 'Cliffs, big boulders, Cook pines on the slopes, stone and the only iron ore. Bring a good axe.'],
  ['Sandbars', 'Two little sandy strips between the islands. Driftwood washes up here.'],
  ['Mangrove Swamp', 'Shallow mud and mangrove trees: the place for resin, and for mangrove seedlings.'],
  ['Coral Atoll', 'A ring of sand around a lagoon full of coral, rays and turtles.'],
  ['Volcano Island', 'Black rock, dark boulders and obsidian around a smoking crater, with tree ferns on its slopes. The far east of the map.'],
  ['Wreck Islets', 'Three tiny islets around an old wreck. <b>Salvage crates</b> (2 hits with the axe) give 2 cloth and 1 iron each: the place to get cloth. Mara\'s tender lies sunk off the biggest one.'],
];

export class Guide {
  constructor(el, game, data) {
    this.el = el; this.game = game; this.data = data;
    this.open = false; this.page = 0;
    this.pages = [
      ['The wreck', () => this.diaryIntro(), 'diary'],
      ...SPECIES.map((sp) => [sp.name, () => this.speciesPage(sp), 'diary', sp]),
      ['The draught', () => this.draughtPage(), 'diary'],
      ['The tender', () => this.tenderPage(), 'diary'],
      ['Quest log', () => this.questPage()],
      ['Washed ashore', () => this.start()],
      ['Gathering', () => this.gathering()],
      ['Crafting', () => this.crafting()],
      ['Building', () => this.building()],
      ['Defence', () => this.defence()],
      ['Gardening', () => this.gardening()],
      ['Food & health', () => this.food()],
      ['Fire, fish & fowl', () => this.camp()],
      ['Predators', () => this.predators()],
      ['Diving & salvage', () => this.diving()],
      ['Electricity', () => this.electricity()],
      ['Sea & islands', () => this.sea()],
      ['Controls', () => this.controls()],
    ];
    el.addEventListener('click', (e) => {
      const tab = e.target.closest('[data-page]');
      if (tab) { this.go(+tab.dataset.page); return; }
      if (e.target.closest('[data-close]') || !e.target.closest('.book')) this.game.toggleGuide(false);
    });
    addEventListener('keydown', (e) => {
      if (!this.open) return;
      if (e.code === 'ArrowRight' || e.code === 'PageDown') this.go(this.page + 1);
      else if (e.code === 'ArrowLeft' || e.code === 'PageUp') this.go(this.page - 1);
      else if (e.code === 'Escape') this.game.toggleGuide(false);
    });
  }
  show(v) { this.open = v; this.el.classList.toggle('hidden', !v); if (v) this.render(); }
  go(i) { this.page = (i + this.pages.length) % this.pages.length; this.render(); }
  render() {
    const [title, fn] = this.pages[this.page];
    this.el.innerHTML = `<div class="book">
      <div class="book-tabs"><div class="tab-group">Mara's diary</div>${this.pages.map(([t, , grp, sp], i) => `${i === this.pages.findIndex((p) => !p[2]) ? '<div class="tab-group">Field notes</div>' : ''}<button data-page="${i}" class="${i === this.page ? 'on' : ''}${grp ? ' diary' : ''}">${t}${sp && this.found(sp) ? ' <span class="tick">✓</span>' : ''}</button>`).join('')}</div>
      <div class="book-page"><div class="book-head"><h2>${title}</h2><span class="book-num">${this.page + 1} / ${this.pages.length}</span><button class="book-x" data-close title="Close (H)">×</button></div>
      <div class="book-body">${fn()}</div>
      <div class="book-foot">${key('←')} ${key('→')} turn pages · ${key('H')} or ${key('Esc')} close</div></div></div>`;
  }

  found(sp) { return this.game.story?.found?.includes(sp.id); }
  diaryIntro() {
    const g = this.game, rows = SPECIES.map((sp) => {
      const has = g.inv[sp.item] > 0, f = this.found(sp);
      return [f ? '✓' : '', `<b>${sp.name}</b>`, ISLAND_NAMES[sp.island], has ? 'In your pack' : f ? '<i>Taken back by the sea-folk: find another</i>' : 'Not found yet'];
    });
    const n = SPECIES.filter((sp) => g.inv[sp.item] > 0).length;
    return `<div class="letter">${INTRO.map((p) => `<p>${p}</p>`).join('')}<p class="sig">M. E.</p></div>
      <h3>The six</h3>${table(['', 'Plant', 'Where', ''], rows)}
      <p class="note">${g.ending ? `The draught was brewed: <b>${ENDINGS[g.ending.e].name}</b>. See the last page.` : n === 6 ? 'You carry all six. Brew the draught at a campfire (Tab).' : `You carry ${n} of the 6. Each one draws more of the sea-folk at night, and they come for whoever carries the most.`}</p>`;
  }
  speciesPage(sp) {
    const g = this.game, f = this.found(sp), has = g.inv[sp.item] > 0;
    return `<div class="species">${sketch(sp.id, !f)}<div><p class="latin">${sp.latin}</p><p class="where">${ISLAND_NAMES[sp.island]}</p>
      ${f ? `<p>${sp.page}</p>` : '<p class="faded-text">Mara\'s notes on this one are smudged. Find the plant, and the page will make sense.</p>'}
      <h3>Where to look</h3><p>${sp.clue}</p>
      <p class="note">${has ? 'In your pack. Carry it carefully.' : f ? 'The sea-folk took it back. It grows where you found it: go back for another.' : 'Not found yet.'}</p></div></div>`;
  }
  draughtPage() {
    const g = this.game;
    if (g.ending) {
      const e = ENDINGS[g.ending.e];
      return `<div class="letter"><h3>${e.name}</h3><p>${e.page}</p><p class="sig">Brewed by ${g.ending.by || 'someone'}.</p></div>`;
    }
    return `<p>With all six rare plants, brew the draught over a campfire (${key('Tab')}: <b>The draught</b>). Then you choose what to do with it, and it decides for everyone in this world:</p>
      ${Object.values(ENDINGS).map((e) => `<h3>${e.name}</h3><p>${e.choose}</p>`).join('')}
      <p class="note">Until then the sea-folk keep coming. A few each night with none of the plants on you; more for every one you carry, and a raid on even a small camp. If they kill you, they take one back.</p>`;
  }
  tenderPage() {
    const g = this.game, has = g.inv.scuba > 0;
    return `<div class="letter"><p>The <i>Wardian</i> carried a little steam tender for going ashore: our diving gear was aboard her, and the spare machinery for the condenser, crated in her hold. When the storm broke she tore loose from the davits and went down off the largest of the Wreck Islets, on the slope where the water turns from green to blue. Not deep: ten metres, perhaps a little more.</p>
      <p>The dive locker is up in her bow. There is a set for everyone: tank, mask and fins. Mind the regulator, it sticks. A compressor will fill the tanks again, if you can find the power to run one.</p><p class="sig">M. E.</p></div>
      <p class="note">${has ? 'You have your dive set.' : 'Dive to the tender (follow the quest marker) and press E at the dive locker.'} Underwater a full tank gives ${TANK_MAX / 60} minutes of air.</p>`;
  }
  questPage() {
    const g = this.game, q = g.quests, c = q.c || {};
    const steps = QUESTS.map((st, i) => {
      let how = '', prog = '';
      try { how = st.how(); prog = i === q.s && st.progress ? st.progress(g, c) : ''; } catch { /* (a step that can't say yet) */ }
      const state = i < q.s ? 'done' : i === q.s ? 'now' : 'later';
      return `<div class="qlog ${state}"><div class="qlog-head"><span class="qlog-n">${i < q.s ? '✓' : i + 1}</span><b>${st.title}</b>${state === 'now' ? `<span class="qlog-now">now${prog ? ` · ${prog}` : ''}</span>` : ''}</div>${state === 'done' ? '' : `<div class="qlog-how">${how}</div>`}</div>`;
    }).join('');
    return `<p>The quest trail walks you through island life one step at a time. It's shared by everyone in this world: when anyone finishes a step, it's done for all. ${q.s >= QUESTS.length ? '<b>You have walked the whole trail.</b>' : `You're on step <b>${q.s + 1}</b> of ${QUESTS.length}.`} The panel on the right shows the current step (${key('J')} folds it); here are all of them, done and to come.</p>
      <div class="qlog-list">${steps}</div>`;
  }
  diving() {
    return `<h3>Free diving</h3><p>Hold ${key('C')} to dive and ${key('Space')} to rise. The blue <b>air</b> bar empties in about 25 seconds; when it's gone you start drowning. It fills again quickly at the surface.</p>
    <h3>Loot</h3><ul>
      <li><b>Washed-up boxes</b> (a crate and a barrel) lie on the beaches: food, rope, cloth, sometimes copper wire.</li>
      <li><b>Sunken chests</b> lie on the sea floor near the islands, 3 to 16 m down: iron, copper wire, machine parts, bolts, medicine, tinned food.</li>
      <li>Look at one and press ${key('E')} (or hit it with the axe). They wash up again after about 45 minutes.</li></ul>
    <h3>The sunken tender</h3><p>Mara's tender lies about 10 m down off the biggest Wreck Islet. Its <b>dive locker</b> (in the bow) gives every castaway one <b>dive set</b>; the <b>machinery crates</b> in its hold give machine parts and copper wire.</p>
    <h3>The dive set</h3><ul>
      <li><b>Tank:</b> underwater you breathe from it (the yellow tank bar) for ${TANK_MAX / 60} minutes. Refill it at an <b>air compressor</b> (see Electricity).</li>
      <li><b>Fins:</b> half as fast again, swimming and diving. <b>Mask:</b> you see twice as far underwater.</li></ul>
    <h3>Hunting underwater</h3><p>The spear works underwater too, and the <b>speargun</b> (workbench) shoots bolts about 15 m. Press ${key('3')} again to swap between them. Swim or walk over a bolt to get it back.</p>
    ${table(['Fish', 'Where', 'Raw fish', 'Notes'], [['Reef fish', 'Shallows, 2–9 m', MOB.fish.loot, 'Quick to dart off'], ['Snapper', 'Open water, 3–14 m', MOB.snapper.loot, 'Very shy: the speargun'], ['Grouper', 'Near the bottom, 6–19 m', MOB.grouper.loot, 'Big and slow: let you close']])}
    <p class="note">Fish let you come nearer if you don't sprint. Sharks hunt in the deep water, and the reef sharks off the Coral Atoll are the worst.</p>`;
  }
  electricity() {
    return `<p>The machines are <b>blueprints</b> (${key('Tab')} → Electricity): put one down where it should stand and hold ${key('E')} on it to add its materials. Cable is made at a <b>workbench</b>. Machines that touch are wired together; <b>cable</b> joins the rest. Each machine has a terminal: a copper stud low on one side.</p>
    ${table(['Machine', 'What it does', 'Costs'], ['windmill', 'battery', 'compressor', 'lamp', 'cable'].map((t) => [`<b>${PIECES[t].name}</b>`, { windmill: 'Makes power when the wind blows (more up high): up to about 1.6 units a second.', battery: `Stores ${BATTERY_CAP} units for calm spells and nights.`, compressor: `Fills your dive tank (${key('E')}): 1 unit gives ${AIR_PER_UNIT} s of air, at up to 2 units a second.`, lamp: `Lights up at dusk when it has power (${LAMP_DRAW} units a second).`, cable: 'Carries power. Each length is up to 4 m.' }[t], list(PIECES[t].craft)]))}
    <h3>Laying cable</h3><ol><li>Craft cable at the workbench (1 copper wire + 1 resin make 3 lengths).</li>
      <li>${key('Tab')} → <b>Lay cable</b>. Aim at a machine's copper terminal: the cable's end snaps onto it. ${key('Shift')}+wheel sets the length, the wheel turns it.</li>
      <li>Keep clicking: each new length snaps onto the end of the last. You keep laying until you press ${key('Esc')} or a hotbar key.</li>
      <li>Look at any machine or cable to see what it's connected to.</li></ol>
    <p class="note">The wind is the same for everyone and changes slowly; look at a windmill to see how it's blowing. Copper wire and machine parts come from the sunken tender, sunken chests and (copper) washed-up boxes.</p>`;
  }
  start() {
    return `<p>You've washed up on an archipelago with nothing but an axe. Gather, craft, build a shelter, grow food and explore the other islands. Friends can join your world with the invite link.</p>
    <h3>Your first day</h3><ol>
      <li><b>Gather.</b> With your hand (${key('1')}), click to pick up driftwood on the beach, fibre from bushes, flowers and washed-up boxes. Chop palms with the axe (${key('2')}) for palm wood. Some palms have <b>coconuts</b>: click one with your hand (or ${key('E')}) to shake them down. They're your first water.</li>
      <li><b>Craft.</b> Open crafting with ${key('Tab')}. A <b>workbench</b> unlocks iron tools and cable; a <b>campfire</b> cooks food and keeps the sea-folk away.</li>
      <li><b>Build.</b> Pick a piece (${key('5')}–${key('8')}) and click to place it. Everything sits on a 3 m grid; the wheel picks the kind of piece (wall, doorway, window...), ${key('R')} turns it.</li>
      <li><b>Before night.</b> The conch maidens come out of the sea after dark. Have a fire, walls, a spear (${key('3')}) and a bed (wake up there if you die).</li>
      <li><b>Plant a garden.</b> Craft a garden bed and plant what you gather; it keeps growing while you're away.</li>
    </ol>
    <h3>Staying alive</h3>
    <p><b>Health</b> drops when the sea-folk hit you, when you fall from high up, starve, go thirsty, overheat or run out of air. It comes back slowly while you're fed and watered (faster asleep).
    <b>Food</b> empties over about 45 minutes and <b>water</b> over about 18 (faster in the heat): ${key('9')} eats, ${key('0')} drinks.
    <b>Energy</b> runs down over about two days: sleep in a bed (${key('E')}) or on the ground (${key('Z')}), at night or when you're tired, and <b>7 hours pass</b>. A bed rests and heals you fully; you wake up hungrier and thirstier. Exhausted, you can't run, and at empty you pass out.
    <b>Sleeping with friends:</b> the hours pass for the whole world once everyone is asleep; until then you just rest. They don't pass during a raid, or while something dangerous is close with no wall or burning fire to keep it off. Fires burn down and gardens grow in the meantime.</p>
    <p><b>Heat</b> builds up in the midday sun (the temperature shows above the bars): get into the shade (a roof, a tree, a hill) or go for a swim to cool off. Overheated, you lose health. <b>Air</b> shows when you dive.</p>
    <p>If you die you lose half your resources (not tools or crafted gear) and wake at your bed, or on the beach.</p>
    <p class="note">Everything you build and plant is saved in the world. Your position and backpack are saved under your name.</p>`;
  }

  gathering() {
    const G = this.data.gather;
    // Mara's six rare plants have their own pages in the diary, so they're left out here
    const rows = Object.entries(G).filter(([, g]) => !Object.keys(g.give).some((k) => k.startsWith('spec'))).map(([k, g]) => [g.name[0].toUpperCase() + g.name.slice(1), g.hits > 1 ? `${g.hits} hits` : '1 hit', list(g.give)]);
    return `<p>Your <b>hand</b> (${key('1')}) picks everything that takes 1 hit: left-click. For the rest, use the <b>axe</b> (${key('2')}); it picks small things too. The iron axe needs half the hits. Things you gather grow back after about 45 minutes.</p>
    ${table(['What', 'Axe', 'You get'], rows)}
    <p class="note">Cook pines, tree ferns and cycads are living fossils: their families grew here in the age of the dinosaurs. A Cook pine is the biggest load of hardwood on the islands.</p>
    <h3>Leaves and compost</h3><p>Palms, trees, bushes, banana plants, ferns and mangroves also give <b>leaves</b>. Put them in a <b>compost heap</b> (${key('Tab')}) with ${key('E')}: 3 leaves rot into 1 compost every 2 minutes. Garden beds need compost.</p>
    <h3>Fishing and crabs</h3><p>With a spear (${key('3')}) you can catch fish in shallow water and crabs on the beaches.</p>
    <p class="note">Seeds and cuttings for your garden come from gathering: tree seeds from hardwood trees, cuttings from bushes, suckers from banana plants, seedlings from mangroves, and the flowers, ferns and mushrooms themselves.</p>`;
  }

  crafting() {
    const rows = RECIPES.map((r) => [`<b>${r.name}</b>`, list(r.needs), r.bench ? 'Workbench' : r.blueprint ? 'Blueprint' : r.fire ? 'Campfire' : r.place ? 'Place it' : 'Anywhere', r.desc]);
    return `<p>Press ${key('Tab')} to open crafting. Some things need a workbench or a campfire nearby. Furniture is placed like a building piece after you craft it, along the grid; ${key('R')} turns it.</p>
    <p>Rafts and machines are <b>blueprints</b>: put the see-through plan down where you want it (it's free), then look at it and hold ${key('E')} to add materials. It turns solid as you go, and friends can add to it too. Changed your mind? The axe takes a machine's blueprint down and gives back what you put in.</p>${table(['Item', 'Needs', 'Where', 'Notes'], rows)}`;
  }

  building() {
    const rows = [['floor', '5'], ['wall', '6'], ['doorway', '6'], ['window', '6'], ['halfwall', '6'], ['stairs', '7'], ['roof', '8'], ['triangle', '8']].map(([t, k]) => {
      const c = pieceCosts(t, PIECES[t].len, 'wood')[0], door = t === 'doorway' ? pieceCosts('door', PIECES.door.len, 'wood')[0].n : 0;
      return [`${key(k)} ${PIECES[t].name}`, `${c.n + door} palm wood${door ? ' (with its door)' : ''}`];
    });
    const mats = Object.values(MATERIALS).map((m) => [m.name, item(m.res), m.hp]);
    return `<p>Everything is built on a grid of ${GRID} m squares. Pick a piece on the hotbar, look where it should go and left-click. A <b>floor</b> fills a square, a <b>wall</b> stands on a square's edge (${GRID} m tall), <b>stairs</b> climb to a floor of any height (planks between two beams: you can walk under them) and a <b>roof</b> rises one storey over one square. To take a piece down, <b>break it with the axe</b> (${key('2')}): it drops what it was made of.</p>
    ${table(['Piece', 'Cost'], rows)}
    <h3>How to build</h3><ul>
      <li>${key('Wheel')} picks between the pieces of a slot: wall, doorway, window wall and half wall on ${key('6')}; roof and roof end on ${key('8')}. A doorway comes with its door (${key('E')} opens it). Or press ${key('Tab')}: every piece is at the top of the crafting menu, <b>Door</b> and <b>Window</b> too.</li>
      <li><b>Doors and windows</b> (a window is a small opening at eye height) can be cut into a wall that's already standing, for free: pick one and aim at the wall. If a door gets broken, aim at the empty doorway with a door to hang a new one.</li>
      <li><b>Floors on the ground</b> sit on a height level (every 0.5 m), so floors next to each other line up. On a slope a floor stays level, resting on the highest ground under it, and stands on <b>posts</b> wherever it would hang in the air. The posts are free, and they follow your deck as it grows.</li>
      <li>Standing on your floor, aim past its edge to carry on outwards at the same height.</li>
      <li><b>Walls:</b> look at the edge of a floor. Aim at the top half of a wall for the wall above it.</li>
      <li><b>Upstairs:</b> aim at the top half of a wall with a floor to lay the next storey's floor on top of it.</li>
      <li><b>Roofs:</b> aim at the top of a wall: the roof goes over the house, rising from that wall. Do the same from the opposite wall and the two meet at the ridge. Close the ends with <b>roof ends</b>, aimed at the wall under the roof's side.</li>
      <li><b>Stairs</b> (${key('7')}) fit themselves to a floor: aim at a raised floor's side, at the ground in front of it, or stand on it and aim past its edge, and the flight is made exactly as high as it needs to be (up to 9 m). Anywhere else they climb a whole storey, away from you. ${key('R')} goes through the ways they can stand, and turns roofs a quarter. ${key('V')} changes the material, ${key('Middle click')} copies a piece you look at.</li></ul>
    <h3>Materials</h3>${table(['Material', 'Made from', 'Health'], mats)}
    <h3>Support</h3><p>Everything must connect back to the ground. Walls carry weight well. A floor over a drop stands on its own posts if the ground is less than 8 m below; over anything deeper it hangs from its neighbours, and that only reaches a few squares. Hardwood and metal reach furthest; stone is the toughest against raids but heavy, so it spans a little less than palm wood. The ghost turns yellow when a piece is only just held up. Take away what holds something up and it falls down.</p>`;
  }

  defence() {
    return `<p>After dark, the <b>conch maidens</b> come up out of the sea: a woman's body in a great spiral shell, walking on long crab legs (${MOB.crawler.hp} health, ${MOB.crawler.dmg} damage a strike). They keep away from campfires. Walls stop them, but they walk round looking for a way in: an open door, a gap, or the stairs to your deck.</p>
    <ul><li>Hit one and she pulls into her shell for a couple of seconds: only ${Math.round(SHELL.closed * 100)}% of a blow gets through then. Wait for her to open.</li>
      <li>Before she strikes she opens up and <b>sings</b>. That's your moment: hits land at ${Math.round(SHELL.singing * 100)}%. Then step back.</li>
      <li>They want the rare plants back. The more of Mara's six you carry, the more come, from further away, and they go for whoever carries the most.</li></ul>
    <h3>Raids</h3><p>Some nights a pack of them led by the <b>Matriarch</b> (${MOB.brute.hp} health) comes for a camp of 12 or more pieces (6 or more if you carry a rare plant). A horn warns you. They go for the <b>weakest</b> wall or door, smash through it and anything in the way, then come for you.</p>
    <ul><li>Build outer walls from stone or metal; driftwood and palm wood break fast.</li>
      <li><b>Doors</b> (${key('Tab')}, or ${key('6')} and the wheel): ${key('E')} opens and closes them.</li>
      <li><b>Spike traps</b> and <b>fire traps</b> (${key('Tab')}) hurt anything that walks over them and wear out.</li>
      <li>Damaged pieces get darker. Hold a building piece and ${key('Shift')}+click a damaged one to repair it.</li>
      <li>The spear (${key('3')}) is your weapon; the obsidian spear hits nearly twice as hard. Traps burn them shell or no shell.</li></ul>`;
  }

  gardening() {
    const rows = CROP_KEYS.map((k) => {
      const c = CROPS[k];
      const where = c.shore ? 'Shore mud' : c.host ? 'Next to a hardwood tree' : c.ground ? 'Ground or bed' : 'Garden bed';
      return [`<b>${c.name}</b>`, item(c.seed), where, `<span class="nw">${c.grow} min</span>`, list(c.give), c.perennial ? 'Yes' : c.tree ? 'No (felled)' : 'No'];
    });
    const g = this.game, now = g.garden ? [...g.garden.plants.values()] : [];
    const ripe = now.filter((pl) => g.garden.ripe(pl)).length;
    return `<ol>
      <li><b>Get seeds.</b> Gathering wild plants gives you something to plant (see the table: a coconut grows a palm, a bush gives cuttings, and so on).</li>
      <li><b>Make a garden bed</b> in crafting (${key('Tab')}): ${list(RECIPES.find((r) => r.id === 'garden').needs)}. It has four planting spots, and you can put beds on the ground or on your floors and roofs.</li>
      <li><b>Plant.</b> Look at a free spot on the bed and press ${key('E')}, then a number key. Trees, bananas, berry bushes and the Rafflesia can also go straight into the ground: look at the ground and press ${key('P')}.</li>
      <li><b>Wait.</b> Plants keep growing in real time, even when nobody is playing. Look at one to see how far along it is.</li>
      <li><b>Harvest</b> with ${key('E')} when it's ripe. Perennials fruit again in half the time; trees are felled for their wood. ${key('Shift')}+${key('E')} digs a plant up and gives you the seed back.</li></ol>
    ${table(['Plant', 'Plant with', 'Where', 'Ripe in', 'Harvest', 'Fruits again'], rows)}
    <p class="note">The Rafflesia lives on the roots of a vine that climbs hardwood trees, so it only grows right next to one (wild or planted). Mangroves need salt water: plant them in the mud at the water's edge. Coral and seagrass can't be planted.</p>
    ${now.length ? `<p class="note">Your world has ${now.length} plant${now.length > 1 ? 's' : ''} growing, ${ripe} ready to harvest.</p>` : ''}`;
  }

  predators() {
    const P = (k) => MOB[k];
    const row = (k, where, tip) => [`<b>${P(k).name[0].toUpperCase() + P(k).name.slice(1)}</b>`, where, `${P(k).hp}`, `${P(k).dmg}${P(k).venom ? ' + venom' : ''}`, tip];
    return `<p>Every island but your own has something that will come for you if you get too close. They give up if you get far enough away and stay away for a moment, if they tire out, if you lead them too far from home, or if you stand by a <b>burning campfire</b>. They can't get through walls.</p>
    ${table(['Animal', 'Where', 'Health', 'Bite', 'How to get away'], [
      row('croc', 'Mangrove Swamp: in the water and on the banks', 'Fast in the water, slow on land: get ashore and away from the water. Armoured hide.'),
      row('komodo', 'Jungle Island', 'Quicker than walking: sprint (Shift).'),
      row('boar', 'Rocky Isle', 'Charges in bursts and soon gives up.'),
      row('cassowary', 'Volcano Island', 'Faster than you, but tires within seconds. Keep going.'),
      row('tiger', 'In the sea: many round the Coral Atoll, some by the sandbars, the odd one anywhere', 'Only bother swimmers: get out of the water, or onto a raft.'),
      row('hammerhead', 'As above', 'As above.'),
      row('coconut', 'Wreck Islets', 'Slow: just walk away. Armoured shell.'),
      row('viper', 'Anywhere, in the grass', "Step back: it won't follow far."),
    ])}
    <h3>Venom</h3><p>Komodo dragons and vipers are venomous: your health bar turns green and keeps falling for a while. <b>Herbal salve</b> (${key('F')}) or <b>hibiscus tea</b> (${key('0')}) cures it.</p>
    <p class="note">Kill one with the spear for raw meat (roast it at a fire: 45 hunger). Sharks give fish, coconut crabs crab meat, cassowaries feathers too.</p>`;
  }
  camp() {
    const sk = this.game.skills || {};
    return `<h3>Fire</h3>
    <p>A campfire (${key('Tab')}) starts out cold. Look at it and press ${key('E')} to light it: you need one <b>fibre</b> for tinder.</p>
    <ul><li><b>The bow drill:</b> press ${key('A')} and ${key('D')} in turn, in long, steady strokes, until the heat bar is full. Too fast, or the same key twice, and the cord slips.</li>
      <li><b>The ember:</b> hold ${key('Space')} to blow on it and let go to rest. Keep the glow inside the green band until it catches. Blow too hard and it goes out; that costs the tinder.</li>
      <li>A fire burns about 5 minutes. ${key('E')} with wood adds more (driftwood 3 min, palm 2½, hardwood 4; up to 16).</li>
      <li>Only a <b>burning</b> fire cooks, gives light and keeps the sea-folk away. Your <b>torch</b> lights at one (${key('L')}) and burns for about 10 minutes while it's on.</li></ul>
    <p class="note">Fire-starting skill: <b>${Math.floor(sk.fire || 0)}/10</b>. Every fire you light makes the next one easier (more heat per stroke, a wider band).</p>
    <h3>Fishing</h3>
    <p>Craft a <b>fishing rod</b> and hold it with ${key('4')}. Aim at open water and click to cast.</p>
    <ul><li>Small dips are nibbles: wait. When the float goes right under, <b>click at once</b>.</li>
      <li>Then reel: hold the mouse button to wind in; let go when the line bar gets red, or it snaps. Big fish (more often in deep water) fight harder and give two.</li>
      <li>Bites come sooner at dawn and dusk, in deeper water, and if you carry <b>feathers</b> (for a lure).</li>
      <li>A <b>fish trap</b> on the sea floor in shallow water catches a fish every 4 minutes or so and holds 3.</li></ul>
    <p class="note">Fishing skill: <b>${Math.floor(sk.fish || 0)}/10</b>: a longer moment to strike and less strain on the line.</p>
    <h3>Birds</h3>
    <p>By day <b>junglefowl</b> scratch about in the woods, <b>pigeons</b> keep to the rocks and hills, and <b>sandpipers</b> run along the beaches. They run or fly off when you come close, so a spear hit takes a careful approach.</p>
    <p>A <b>bird trap</b> on land, baited with berries, catches one every 6 minutes or so. Roast the bird at a fire. Birds also give feathers.</p>
    <h3>The chest</h3><p>A <b>chest</b> is shared with everyone in the world: ${key('E')} opens it; click moves one, Shift+click moves them all. Empty it before you take it down.</p>`;
  }
  food() {
    const rows = Object.entries(FOOD).map(([k, n]) => [ITEMS[k], `+${n}`, { fishCooked: 'Rod, fish trap or spear; cook at a campfire', birdCooked: 'Spear a bird or trap one; roast at a campfire', crabCooked: 'Spear crabs on the beach, cook at a campfire', tea: 'Also heals 10 health', coconut: 'Palms, or grow your own', banana: 'Banana plants', berries: 'Grow a berry bush', mushroom: 'Pick or grow glow mushrooms' }[k] || (k.endsWith('Raw') ? 'Cook it at a campfire' : '')]);
    return `<p>${key('9')} eats the best food you have and ${key('0')} drinks. The hotbar shows what that would be.</p>${table(['Food', 'Hunger', 'Notes'], rows)}
    <h3>Water</h3>${table(['Drink', 'Water', 'Notes'], [
      ['Coconut', '+30', `Shake them down from palms that have them (${key('E')}); also +6 food. Leaves you the shell.`],
      ['Fresh water', '+40', 'Boil seawater in a coconut shell at a campfire (Tab). Leaves you the shell again.'],
      ['Hibiscus tea', '+25', 'Brewed at a campfire; also +14 food, +10 health, and it cures venom.'],
    ])}
    <p class="note">Water runs out much sooner than food: about 18 minutes from full, faster in the heat and when you run, a little slower asleep. A drink also cools you down a little.</p>
    <h3>Healing</h3><ul><li>Health comes back slowly while your food bar is more than half full and you aren't thirsty; faster while you sleep.</li>
      <li>${key('F')} uses a <b>herbal salve</b> (+60) if you have one and you're hurt, otherwise a <b>bandage</b> (+35). In the inventory (${key('I')}) a click on either uses that one.</li>
      <li>Hibiscus tea, brewed at a campfire, heals a little as well.</li></ul>`;
  }

  sea() {
    return `<p>Swim with ${key('Space')} (up) and ${key('C')} (dive). Watch your air. To reach the other islands, build a <b>raft</b>: ${key('Tab')} → Raft puts its blueprint down, on the beach or on the water, and holding ${key('E')} adds the materials. ${key('Shift')}+${key('E')} picks a raft up (anywhere, also one that lies on land), a click puts it down again, Walk or jump onto a raft and stand on it (from the water, ${key('Space')} next to it climbs aboard); ${key('E')} sits down on it when it floats (the first seat paddles) and stands up again. A <b>sail raft</b> is nearly twice as fast: put its blueprint on a raft you have and it only needs the sail. ${key('M')} opens the map.</p>
    ${table(['Island', 'What you find there'], ISLANDS.map(([n, d]) => [`<b>${n}</b>`, d]))}
    <h3>Wildlife</h3><p>Gulls and frigatebirds circle the coasts, hornbills fly over the jungle, butterflies dance among the flowers and fireflies come out at night. In the water look for manta rays, spotted eagle rays, turtles, reef fish and dolphins, and keep an eye on the horizon for whales.</p>`;
  }

  controls() {
    const rows = [
      ['Move / sprint / jump', `${key('W')}${key('A')}${key('S')}${key('D')} · ${key('Shift')} · ${key('Space')}`],
      ['Swim up / dive', `${key('Space')} · ${key('C')}`],
      ['Hotbar', `${key('1')} hand (again: crafting) · ${key('2')} axe · ${key('3')} weapon (again: spear → bow → speargun) · ${key('4')} fishing rod · ${key('5')} floor · ${key('6')} wall · ${key('7')} stairs · ${key('8')} roof (${key('Wheel')} picks the piece)`],
      ['Hand: pick up, open, use, add to a blueprint', 'left click (or E)'],
      ['Quest trail: fold / unfold', key('J')],
      ['Use / harvest / open / board', key('E')],
      ['Plant in the ground', key('P')],
      ['Crafting', key('Tab')],
      ['Inventory: what you carry (click food, drink or medicine to use it)', key('I')],
      ['Helper: Mara\'s diary, field notes, quest log', key('H')],
      ['Map', key('M')],
      ['Eat / drink / heal', `${key('9')} · ${key('0')} · ${key('F')}`],
      ['Sleep on the ground (a bed: E)', key('Z')],
      ['Torch', key('L')],
      ['Build: pick the piece (wall, doorway, window...) / turn it', `${key('Wheel')} · ${key('R')}`],
      ['Build: cut a window or doorway into a wall', 'pick Window or Door in the Tab menu (or 6 and the wheel), aim at the wall, left click'],
      ['Build: material, copy, repair', `${key('V')} · middle click · ${key('Shift')}+click`],
      ['Take a piece down', `the axe (${key('2')}), left click until it breaks`],
      ['Raft: paddle and steer / sit down or stand up / pick up and carry', `${key('W')}${key('S')} ${key('A')}${key('D')} · ${key('E')} · ${key('Shift')}+${key('E')}, then click to put it down`],
      ['Carrying a raft: turn / take it apart', `${key('R')} · ${key('X')}`],
      ['Blueprint: add materials', `look at it and hold ${key('E')}`],
      ['Furniture: turn it', key('R')],
    ];
    return table(['Action', 'Keys'], rows);
  }
}
