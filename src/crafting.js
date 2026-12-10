// Items, recipes and the crafting menu (Tab).
export const ITEMS = {
  palm: 'Palm wood', hard: 'Hardwood', drift: 'Driftwood', stone: 'Stone', soil: 'Soil',
  fiber: 'Fibre', rope: 'Rope', iron: 'Iron', cloth: 'Cloth', resin: 'Resin', obsidian: 'Obsidian',
  torch: 'Torch', raft: 'Raft', sailraft: 'Sail raft', ironAxe: 'Iron axe', ironShovel: 'Iron shovel',
};
// Shown in the inventory panel even when you have none.
export const ALWAYS_SHOWN = ['palm', 'hard', 'drift', 'stone', 'soil'];
export const newInventory = () => Object.fromEntries(Object.keys(ITEMS).map((k) => [k, 0]));

export const RECIPES = [
  { id: 'rope', name: 'Rope', needs: { fiber: 3 }, gives: { rope: 1 }, desc: 'Fibre comes from bushes and jungle vines.' },
  { id: 'torch', name: 'Torch', needs: { drift: 1, fiber: 2 }, gives: { torch: 1 }, max: 1, desc: 'Press L to light it. Friends see it too.' },
  { id: 'bench', name: 'Workbench', needs: { palm: 6, stone: 3 }, place: 'bench', desc: 'Place it, then craft rafts and iron tools next to it.' },
  { id: 'raft', name: 'Raft', needs: { palm: 12, rope: 4 }, gives: { raft: 1 }, bench: true, desc: 'Paddle between islands. Launch it below, near water.' },
  { id: 'sailraft', name: 'Sail raft', needs: { raft: 1, cloth: 3, rope: 2, hard: 2 }, gives: { sailraft: 1 }, bench: true, desc: 'Nearly twice as fast. Cloth is salvaged at the Wreck Islets.' },
  { id: 'ironAxe', name: 'Iron axe', needs: { iron: 4, hard: 2 }, gives: { ironAxe: 1 }, bench: true, max: 1, desc: 'Chops and breaks in half the hits. Iron ore is on Rocky Isle.' },
  { id: 'ironShovel', name: 'Iron shovel', needs: { iron: 3, hard: 2 }, gives: { ironShovel: 1 }, bench: true, max: 1, desc: 'Digs twice as fast.' },
];

export function canCraft(r, inv, nearBench) {
  if (r.bench && !nearBench) return 'Needs a workbench nearby';
  if (r.max && Object.keys(r.gives || {}).some((k) => (inv[k] || 0) >= r.max)) return 'You already have one';
  for (const [k, n] of Object.entries(r.needs)) if ((inv[k] || 0) < n) return `Needs ${n} ${ITEMS[k].toLowerCase()}`;
  return '';
}

// The menu. `game` supplies inv, nearBench(), craft(recipe), launch(), launchSpot().
export class CraftMenu {
  constructor(game) {
    this.game = game;
    this.el = document.getElementById('craft');
    this.list = document.getElementById('craft-list');
    this.actions = document.getElementById('craft-actions');
    this.el.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (b?.dataset.recipe) { this.game.craft(RECIPES.find((r) => r.id === b.dataset.recipe)); this.render(); return; }
      if (b?.dataset.action) { this.game.craftAction(b.dataset.action); this.render(); return; }
      if (b || e.target.closest('.panel')) return;
      this.game.toggleCraft(false); // clicked outside the panel
    });
  }
  get open() { return !this.el.classList.contains('hidden'); }
  show(v) { this.el.classList.toggle('hidden', !v); if (v) this.render(); }
  render() {
    const g = this.game, inv = g.inv, bench = g.nearBench();
    const chip = (k, n) => `<span class="need ${(inv[k] || 0) >= n ? 'ok' : 'no'}">${n} ${ITEMS[k].toLowerCase()}</span>`;
    this.list.innerHTML = RECIPES.map((r) => {
      const why = canCraft(r, inv, bench);
      return `<div class="recipe"><div class="r-head"><b>${r.name}</b>${r.bench ? '<span class="tag">workbench</span>' : ''}</div>
        <div class="r-needs">${Object.entries(r.needs).map(([k, n]) => chip(k, n)).join('')}</div>
        <div class="r-desc">${r.desc}</div>
        <button data-recipe="${r.id}" ${why ? 'disabled' : ''} title="${why}">${r.place ? 'Craft &amp; place' : 'Craft'}</button>${why ? `<span class="why">${why}</span>` : ''}</div>`;
    }).join('');
    const acts = [];
    const spot = g.launchSpot();
    if (inv.sailraft > 0) acts.push(`<button data-action="launch-sail" ${spot ? '' : 'disabled'}>Launch sail raft</button>`);
    if (inv.raft > 0) acts.push(`<button data-action="launch" ${spot ? '' : 'disabled'}>Launch raft</button>`);
    if ((inv.raft > 0 || inv.sailraft > 0) && !spot) acts.push('<span class="why">Face open water near the shore to launch</span>');
    this.actions.innerHTML = acts.join(' ');
  }
}
