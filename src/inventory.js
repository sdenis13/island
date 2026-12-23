// The inventory (I): everything you carry, grouped, with what each thing is for. Food, drinks and medicine are used
// with a click. (Resources used to sit in a list at the top left of the screen; now this panel has them, and what
// you pick up shows for a moment above the hotbar: Hud.pickup.)
import { ITEMS, FOOD, RECIPES, ALWAYS_SHOWN } from './crafting.js';
import { DRINK } from './survival.js';
import { MATERIALS } from './pieces.js';
import { CROPS } from './garden.js';
import { TANK_MAX } from './diving.js';

// Every item is in exactly one group (tests/inventory.mjs checks).
export const INV_GROUPS = [
  ['Building materials', ['palm', 'hard', 'drift', 'stone', 'iron']],
  ['Crafting materials', ['fiber', 'rope', 'cloth', 'resin', 'obsidian', 'feather', 'copper', 'parts', 'cable', 'cocoShell', 'leaves', 'soil', 'compost']],
  ['Food', Object.keys(FOOD)],
  ['Drinks', Object.keys(DRINK)],
  ['Medicine', ['bandage', 'salve']],
  ['Tools and weapons', ['torch', 'ironAxe', 'spear', 'spearObs', 'bow', 'arrow', 'speargun', 'bolt', 'rod', 'scuba', 'ironShovel']],
  ['Rafts', ['raft', 'sailraft']],
  ['Seeds and plants', ['seedTree', 'propagule', 'cutting', 'sucker', 'hibiscus', 'frangipani', 'fern', 'wildflower', 'morningglory', 'rafflesia', 'orchid']],
  ["Mara's six plants", ['specRafflesia', 'specGhost', 'specSilver', 'specBrighamia', 'specMoon', 'specCamellia']],
];
export const HEAL = { bandage: 35, salve: 60 };

const NOTES = {
  torch: 'Light it at a burning campfire (L). It burns about 10 minutes while it is on.',
  ironAxe: 'The axe (2) chops and breaks things in half the hits.',
  spear: 'Slot 3: fights the sea-folk, catches crabs, fish and birds.',
  spearObs: 'Slot 3: a sharper spear (press 3 again to switch weapons).',
  bow: 'Slot 3 (press 3 again to switch weapons): shoots arrows.',
  arrow: 'Shot with the bow.',
  speargun: 'Slot 3 (press 3 again to switch weapons): hunts fish underwater.',
  bolt: 'Shot with the speargun.',
  rod: 'Slot 4: cast with a left click, strike when the float goes under.',
  ironShovel: 'From before digging was taken out of the game: it has no use now.',
  raft: 'A raft from before blueprints: put it down from crafting (Tab).',
  sailraft: 'A sail raft from before blueprints: put it down from crafting (Tab).',
  cocoShell: 'Boil seawater in it at a burning campfire for fresh water.',
};

const verb = (k) => (FOOD[k] ? 'eat' : DRINK[k] ? 'drink' : HEAL[k] ? 'use' : '');
export const usable = (k) => !!verb(k);

// One line on what a thing does and what it's for.
export function describe(k, game) {
  const out = [];
  if (FOOD[k]) out.push(`Eat: +${FOOD[k]} food.`);
  if (DRINK[k]) { const d = DRINK[k]; out.push(`Drink: +${d.water} water${d.food ? `, +${d.food} food` : ''}${d.hp ? `, +${d.hp} health` : ''}${k === 'tea' ? ', cures venom' : ''}${d.shell ? ' (you keep the shell)' : ''}.`); }
  if (HEAL[k]) out.push(`+${HEAL[k]} health${k === 'salve' ? ', cures venom' : ''}. F uses the salve first, then bandages.`);
  if (k === 'scuba') out.push(`Underwater you breathe from the tank: ${Math.round(game?.diving?.tank ?? TANK_MAX)} of ${TANK_MAX} s of air. Refill it at an air compressor.`);
  if (NOTES[k]) out.push(NOTES[k]);
  if (k.startsWith('spec')) out.push("One of Mara's six plants: with all six, brew her draught at a campfire (H: Mara's diary). The sea-folk come for whoever carries them.");
  const crop = Object.values(CROPS).find((c) => c.seed === k);
  if (crop) out.push(`Plant it (P, or in a garden bed): grows into a ${crop.name.toLowerCase()}.`);
  const mat = Object.values(MATERIALS).find((m) => m.res === k);
  const uses = RECIPES.filter((r) => r.needs[k] && !(r.story && game?.ending)).map((r) => r.name);
  if (mat) uses.unshift(`building pieces (V: ${mat.name.toLowerCase()})`);
  if (uses.length) out.push(`Used for: ${uses.join(', ')}.`);
  return out.join(' ') || 'Nothing to make with it.';
}

const fmt = (n) => (n > 9000 ? '∞' : String(n));

export class Inventory {
  constructor(game) {
    this.game = game;
    this.el = document.getElementById('inv');
    this.open = false;
    this.sel = null;     // the item the details line is about
    this.said = '';      // what the last click did
    this.el.addEventListener('click', (e) => {
      const t = e.target.closest('[data-item]');
      if (t) { this.click(t.dataset.item); return; }
      if (e.target.closest('[data-close]') || !e.target.closest('.inv-panel')) this.game.toggleInventory(false);
    });
    this.el.addEventListener('mouseover', (e) => {
      const t = e.target.closest('[data-item]');
      if (t && t.dataset.item !== this.sel) { this.sel = t.dataset.item; this.renderInfo(); }
    });
    addEventListener('keydown', (e) => { if (this.open && e.code === 'Escape') this.game.toggleInventory(false); });
  }
  show(v) {
    this.open = v;
    this.el.classList.toggle('hidden', !v);
    if (v) { this.said = ''; this.render(); }
  }
  // what to show: the building materials always, everything else only when you have some
  groups() {
    const inv = this.game.inv;
    return INV_GROUPS.map(([name, keys]) => [name, keys.filter((k) => inv[k] > 0 || ALWAYS_SHOWN.includes(k))]).filter(([, keys]) => keys.length);
  }
  click(k) {
    const g = this.game;
    this.sel = k;
    if (!usable(k) || !(g.inv[k] > 0)) { this.render(); return; }
    if (g.dead) { this.said = 'Not while you are dead'; this.render(); return; }
    const before = g.hud.lastToast;
    g.hud.lastToast = '';
    if (FOOD[k]) g.eat(k); else if (DRINK[k]) g.drink(k); else g.bandage(k);
    this.said = g.hud.lastToast || before || '';
    this.render();
  }
  render() {
    if (!this.open) return;
    const inv = this.game.inv, groups = this.groups();
    const kinds = Object.keys(ITEMS).filter((k) => inv[k] > 0).length;
    if (!this.sel || !(inv[this.sel] > 0 || ALWAYS_SHOWN.includes(this.sel))) this.sel = groups.flatMap(([, keys]) => keys).find((k) => inv[k] > 0) || groups[0]?.[1][0] || null; // (the first thing you have)
    this.el.innerHTML = `<div class="inv-panel">
      <div class="inv-head"><h2>Inventory</h2><span class="muted">${kinds ? kinds === 1 ? '1 kind of thing' : `${kinds} kinds of things` : 'Your pack is empty'}</span><button class="inv-x" data-close title="Close (I)">×</button></div>
      <div class="inv-body">${groups.map(([name, keys]) => `<h3>${name}</h3><div class="inv-grid">${keys.map((k) => {
        const n = inv[k] || 0, v = verb(k);
        return `<button class="inv-item${n ? '' : ' none'}${v && n ? ' use' : ''}${k === this.sel ? ' sel' : ''}" data-item="${k}" title="${v && n ? `Click to ${v}` : ITEMS[k]}"><span>${ITEMS[k]}</span><b>${fmt(n)}</b>${v && n ? `<em>${v}</em>` : ''}</button>`;
      }).join('')}</div>`).join('')}</div>
      <div class="inv-info"></div>
      <div class="inv-foot">Click food, drinks or medicine to use them · ${key('9')} eats and ${key('0')} drinks the best you have · ${key('I')} or ${key('Esc')} closes</div>
    </div>`;
    this.renderInfo();
  }
  renderInfo() {
    const el = this.el.querySelector('.inv-info');
    if (!el) return;
    for (const b of this.el.querySelectorAll('.inv-item')) b.classList.toggle('sel', b.dataset.item === this.sel);
    const k = this.sel, n = k ? this.game.inv[k] || 0 : 0;
    el.innerHTML = `${this.said ? `<div class="inv-said">${this.said}</div>` : ''}${k ? `<b>${ITEMS[k]}</b> <span class="muted">× ${fmt(n)}</span><div>${describe(k, this.game)}</div>` : ''}`;
  }
}
const key = (k) => `<kbd>${k}</kbd>`;
