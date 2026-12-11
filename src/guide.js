// The survival guide (I): a little book with a page for each part of island life.
// The tables are built from the game's own data, so the book can't drift out of date.
import { ITEMS, RECIPES, FOOD } from './crafting.js';
import { CROPS, CROP_KEYS } from './garden.js';
import { PIECES, MATERIALS, pieceCosts } from './pieces.js';
import { MOB } from './mobs.js';

const item = (k) => (ITEMS[k] || k).toLowerCase();
const list = (o) => Object.entries(o).map(([k, n]) => `${n} ${item(k)}`).join(', ');
const key = (k) => `<kbd>${k}</kbd>`;
const table = (head, rows) => `<table><thead><tr>${head.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table>`;

const ISLANDS = [
  ['Home Island', 'Where you wash up. Palms, hardwood trees, bushes, banana plants, flowers and rocks. A good place for a first base and garden.'],
  ['Jungle Island', 'Dense hardwood forest, ferns, orchids up in the trees and, if you are lucky, a Rafflesia on the forest floor. Many hornbills.'],
  ['Rocky Isle', 'Cliffs, stone and the only iron ore. Bring a good axe.'],
  ['Sandbars', 'Two little sandy strips between the islands. Driftwood washes up here.'],
  ['Mangrove Swamp', 'Shallow mud and mangrove trees: the place for resin, and for mangrove seedlings.'],
  ['Coral Atoll', 'A ring of sand around a lagoon full of coral, rays and turtles.'],
  ['Volcano Island', 'Black rock and obsidian around a smoking crater. The far east of the map.'],
  ['Wreck Islets', 'Three tiny islets around an old wreck. Salvage crates give cloth and iron.'],
];

export class Guide {
  constructor(el, game, data) {
    this.el = el; this.game = game; this.data = data;
    this.open = false; this.page = 0;
    this.pages = [
      ['Washed ashore', () => this.start()],
      ['Gathering', () => this.gathering()],
      ['Crafting', () => this.crafting()],
      ['Building', () => this.building()],
      ['Defence', () => this.defence()],
      ['Gardening', () => this.gardening()],
      ['Food & health', () => this.food()],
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
      <div class="book-tabs">${this.pages.map(([t], i) => `<button data-page="${i}" class="${i === this.page ? 'on' : ''}">${t}</button>`).join('')}</div>
      <div class="book-page"><div class="book-head"><h2>${title}</h2><span class="book-num">${this.page + 1} / ${this.pages.length}</span><button class="book-x" data-close title="Close (I)">×</button></div>
      <div class="book-body">${fn()}</div>
      <div class="book-foot">${key('←')} ${key('→')} turn pages · ${key('I')} or ${key('Esc')} close</div></div></div>`;
  }

  start() {
    return `<p>You've washed up on an archipelago with nothing but a shovel and an axe. Gather, craft, build a shelter, grow food and explore the other islands. Friends can join your world with the invite link.</p>
    <h3>Your first day</h3><ol>
      <li><b>Gather.</b> Hold the axe (${key('2')}) and chop palms for palm wood and coconuts, cut bushes for fibre, pick up driftwood on the beach.</li>
      <li><b>Craft.</b> Open crafting with ${key('Tab')}. A <b>workbench</b> unlocks rafts and iron tools; a <b>campfire</b> cooks food and keeps crawlers away.</li>
      <li><b>Build.</b> Pick a piece (${key('4')}–${key('0')}) and click to place it. Pieces snap together at many points and angles.</li>
      <li><b>Before night.</b> Crawlers come out after dark. Have a fire, walls, a spear (${key('3')}) and a bed (wake up there if you die).</li>
      <li><b>Plant a garden.</b> Craft a garden bed and plant what you gather; it keeps growing while you're away.</li>
    </ol>
    <h3>Staying alive</h3>
    <p><b>Health</b> drops when crawlers hit you, when you fall from high up, starve or run out of air. It comes back slowly while you're well fed.
    <b>Food</b> empties over about 45 minutes: eat with ${key('F')}. <b>Air</b> shows when you dive.</p>
    <p>If you die you lose half your resources (not tools or crafted gear) and wake at your bed, or on the beach.</p>
    <p class="note">Everything you build, dig and plant is saved in the world. Your position and backpack are saved under your name.</p>`;
  }

  gathering() {
    const G = this.data.gather;
    const rows = Object.entries(G).map(([k, g]) => [g.name[0].toUpperCase() + g.name.slice(1), g.hits > 1 ? `${g.hits} hits` : '1 hit', list(g.give)]);
    return `<p>Hold the <b>axe</b> (${key('2')}) and left-click. The iron axe needs half the hits. Things you gather grow back after about 45 minutes.</p>
    ${table(['What', 'Axe', 'You get'], rows)}
    <h3>Digging</h3><p>The <b>shovel</b> (${key('1')}) digs soil (and stone deep down) with a left click, and puts soil back with a right click. Dig into hills, make terraces, or fill in the sea.</p>
    <h3>Fishing and crabs</h3><p>With a spear (${key('3')}) you can catch fish in shallow water and crabs on the beaches.</p>
    <p class="note">Seeds and cuttings for your garden come from gathering: tree seeds from hardwood trees, cuttings from bushes, suckers from banana plants, seedlings from mangroves, and the flowers, ferns and mushrooms themselves.</p>`;
  }

  crafting() {
    const rows = RECIPES.map((r) => [`<b>${r.name}</b>`, list(r.needs), r.bench ? 'Workbench' : r.fire ? 'Campfire' : r.place ? 'Place it' : 'Anywhere', r.desc]);
    return `<p>Press ${key('Tab')} to open crafting. Some things need a workbench or a campfire nearby. Furniture is placed like a building piece after you craft it.</p>${table(['Item', 'Needs', 'Where', 'Notes'], rows)}`;
  }

  building() {
    const rows = ['plank', 'beam', 'pole', 'floor', 'wall', 'triangle', 'door'].map((t) => {
      const c = pieceCosts(t, PIECES[t].len, 'wood')[0];
      return [`${key(t === 'door' ? '0' : String(['plank', 'beam', 'pole', 'floor', 'wall', 'triangle'].indexOf(t) + 4))} ${PIECES[t].name}`, `${c.n} wood at ${PIECES[t].len} m`];
    });
    const mats = Object.values(MATERIALS).map((m) => [m.name, item(m.res), m.hp]);
    return `<p>Pick a piece on the hotbar and left-click to place it, right-click to take it back (you get the materials back), middle-click to copy one.</p>
    ${table(['Piece', 'Cost'], rows)}
    <h3>Snapping and shaping</h3><ul>
      <li>Pieces join along their middle lines and corners, so planks can cross at any point and angle.</li>
      <li>${key('Wheel')} turns, ${key('Q')}/${key('E')} tilt, ${key('Z')}/${key('X')} twist, ${key('T')} changes the angle step (15° to start), ${key('R')} resets.</li>
      <li>${key('Shift')}+${key('Wheel')} makes a piece longer or shorter. ${key('G')} picks which point of the piece you hold it by.</li>
      <li>${key('V')} changes the material.</li></ul>
    <h3>Materials</h3>${table(['Material', 'Made from', 'Health'], mats)}
    <h3>Support</h3><p>Everything must connect back to the ground. Upright walls and poles carry weight well; long flat spans don't. Hardwood and metal reach furthest; stone is the toughest against raids but heavy, so it spans a little less than palm wood. The ghost turns yellow when a piece is only just held up. Take away what holds something up and it falls down.</p>`;
  }

  defence() {
    return `<p>After dark, <b>crawlers</b> come out of the sea (${MOB.crawler.hp} health, ${MOB.crawler.dmg} damage a bite). They keep away from campfires.</p>
    <h3>Raids</h3><p>Some nights a pack of crawlers led by a <b>brute</b> (${MOB.brute.hp} health) comes for a base of 12 or more pieces. A horn warns you. They go for the <b>weakest</b> wall or door, smash through it and anything in the way, then come for you.</p>
    <ul><li>Build outer walls from stone or metal; driftwood and palm wood break fast.</li>
      <li><b>Doors</b> (${key('0')}): ${key('E')} opens and closes them. Make one longer for a gate.</li>
      <li><b>Spike traps</b> and <b>fire traps</b> (${key('Tab')}) hurt anything that walks over them and wear out.</li>
      <li>Damaged pieces get darker. Hold a building piece and ${key('Shift')}+click a damaged one to repair it.</li>
      <li>The spear (${key('3')}) is your weapon; the obsidian spear hits nearly twice as hard.</li></ul>`;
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

  food() {
    const rows = Object.entries(FOOD).map(([k, n]) => [ITEMS[k], `+${n}`, { fishCooked: 'Spear fish in the shallows, cook at a campfire', crabCooked: 'Spear crabs on the beach, cook at a campfire', tea: 'Also heals 10 health', coconut: 'Palms, or grow your own', banana: 'Banana plants', berries: 'Grow a berry bush', mushroom: 'Pick or grow glow mushrooms' }[k] || (k.endsWith('Raw') ? 'Cook it at a campfire' : '')]);
    return `<p>Press ${key('F')} to eat; it picks the best food you have.</p>${table(['Food', 'Hunger', 'Notes'], rows)}
    <h3>Healing</h3><ul><li>Health comes back slowly while your food bar is more than half full.</li>
      <li>${key('H')} uses a <b>herbal salve</b> (+60) if you have one, otherwise a <b>bandage</b> (+35).</li>
      <li>Hibiscus tea, brewed at a campfire, heals a little as well.</li></ul>`;
  }

  sea() {
    return `<p>Swim with ${key('Space')} (up) and ${key('C')} (dive). Watch your air. To reach the other islands, build a <b>raft</b> at a workbench and launch it from the crafting menu while facing open water. A <b>sail raft</b> is nearly twice as fast. ${key('M')} opens the map.</p>
    ${table(['Island', 'What you find there'], ISLANDS.map(([n, d]) => [`<b>${n}</b>`, d]))}
    <h3>Wildlife</h3><p>Gulls and frigatebirds circle the coasts, hornbills fly over the jungle, butterflies dance among the flowers and fireflies come out at night. In the water look for manta rays, spotted eagle rays, turtles, reef fish and dolphins, and keep an eye on the horizon for whales.</p>`;
  }

  controls() {
    const rows = [
      ['Move / sprint / jump', `${key('W')}${key('A')}${key('S')}${key('D')} · ${key('Shift')} · ${key('Space')}`],
      ['Swim up / dive', `${key('Space')} · ${key('C')}`],
      ['Hotbar', `${key('1')} shovel · ${key('2')} axe · ${key('3')} spear · ${key('4')}–${key('9')} building pieces · ${key('0')} door`],
      ['Use / harvest / open / board', key('E')],
      ['Plant in the ground', key('P')],
      ['Crafting', key('Tab')],
      ['Survival guide', key('I')],
      ['Map', key('M')],
      ['Eat / heal', `${key('F')} · ${key('H')}`],
      ['Torch', key('L')],
      ['Build: turn, tilt, twist', `${key('Wheel')} · ${key('Q')}/${key('E')} · ${key('Z')}/${key('X')}`],
      ['Build: length, joint, angle step, reset', `${key('Shift')}+${key('Wheel')} · ${key('G')} · ${key('T')} · ${key('R')}`],
      ['Build: material, copy, remove, repair', `${key('V')} · middle click · right click · ${key('Shift')}+click`],
      ['Raft: paddle and steer / get off / pick up', `${key('W')}${key('S')} ${key('A')}${key('D')} · ${key('E')} · ${key('Shift')}+${key('E')}`],
    ];
    return table(['Action', 'Keys'], rows);
  }
}
