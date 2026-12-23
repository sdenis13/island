// The story: Dr Mara Ellison's expedition, the six rare species, and the draught.
// You wash up from the wreck of her ship. Her field diary (the Helper, H) fills in as you find each species; with all
// six you can brew the draught at a campfire and choose its ending for the whole world. The conch maidens want the
// plants back: the more you carry, the more of them come at night, and if they kill you they take one.
import { mulberry32 } from './noise.js';

// kind: the plant in the world (src/vegetation.js), item: the specimen in your pack.
export const SPECIES = [
  {
    id: 'rafflesia', item: 'specRafflesia', kind: 'rafflesia', island: 'jungle', name: 'Rafflesia', latin: 'Rafflesia arnoldii',
    clue: 'Somewhere on the forest floor of Jungle Island, under the hardwoods. Most of the year it is only a dark bud: it opens for one day in three, so check back.',
    page: 'The largest flower on Earth, nearly a metre across, and it smells of rotting meat to call in the flies that pollinate it. No leaves, no stem, no roots of its own: it lives inside the vine that climbs the hardwood trees, and only shows itself to bloom. The islanders call it the heart of the forest. The sea-folk call it something I could not write down.',
  },
  {
    id: 'ghost', item: 'specGhost', kind: 'ghostorchid', island: 'mangrove', name: 'Ghost orchid', latin: 'Dendrophylax lindenii',
    clue: 'On the trunks of the mangroves in the swamp. By day you will walk right past it. Go at night: it glows.',
    page: 'An orchid with no leaves at all: a tangle of grey-green roots flat against the bark, and once a year a single white flower that seems to hang in the air, with two long tails like a frog jumping. In the swamp at night it gives off a faint light. Mara drew it three times and was not happy with any of them.',
  },
  {
    id: 'silver', item: 'specSilver', kind: 'silversword', island: 'volcano', name: 'Silversword', latin: 'Argyroxiphium sandwicense',
    clue: 'High on the cinder slopes of Volcano Island, near the crater. Nothing else grows that high. Bring food: it is a long climb.',
    page: 'A ball of silver blades, covered in fine hairs that keep off the heat of the sun and the cold of the night. It grows for decades, flowers once with a tall spike of purple blooms, and dies. The cinders around it are warm to the touch.',
  },
  {
    id: 'brighamia', item: 'specBrighamia', kind: 'brighamia', island: 'rocky', name: 'Brighamia', latin: 'Brighamia insignis',
    clue: 'On the sea cliffs of Rocky Isle, where only a rope or a ladder will get you. The moth that pollinated it is gone: pollinate it by hand, and come back the next day for the seed pod.',
    page: 'They call it cabbage on a stick: a fat green stem topped with a tuft of leaves, clinging to cliffs above the surf. Its long white flowers were made for a hawk moth that no longer exists, so it cannot set seed on its own. Botanists abseil down the cliffs to brush the pollen from flower to flower. Mara did the same.',
  },
  {
    id: 'moon', item: 'specMoon', kind: 'moonflower', island: 'atoll', name: 'Moonflower', latin: 'Ipomoea alba',
    clue: 'On the dunes of the Coral Atoll. In daylight it is a closed white twist; it opens only after dark, so pick it at night.',
    page: 'A vine of the dunes whose flowers open at dusk, fast enough to watch, and close again before morning. Big, white and scented, for the moths of the night. Mara wrote that on the atoll she could hear the sea-folk singing to them.',
  },
  {
    id: 'camellia', item: 'specCamellia', kind: 'camellia', island: 'wreck', name: "Middlemist's Red", latin: "Camellia japonica 'Middlemist's Red'",
    clue: 'I brought it in a sealed glass case, and the case broke open on the rocks when we struck. The cuttings took root on the Wreck Islets, among the coconut crabs: look for a dark, glossy bush with deep pink-red flowers.',
    page: 'Perhaps the rarest flower in the world: brought to London from China in 1804, and now only two plants are known to grow anywhere. A deep pink-red, like a rose. I carried a cutting from one of them, sealed in glass, to finish the draught.',
  },
];
export const SPECIES_BY_KIND = Object.fromEntries(SPECIES.filter((s) => s.kind).map((s) => [s.kind, s]));
export const SPECIMEN_ITEMS = SPECIES.map((s) => s.item);

export const INTRO = [
  'If you are reading this, the sea gave you my diary back. I am Dr Mara Ellison, botanist of the <i>Wardian</i>, and the ship is broken on the islets at the edge of these islands. I do not expect to leave.',
  'When we came ashore we cut a Rafflesia in the jungle. We did not know. That night the sea-folk came up out of the water: women\'s faces and voices, in great spiral shells, walking on legs like crabs. They sing before they strike. They want the flower back, and everything like it.',
  'The old stories here tell of a draught made from the six rarest plants of these islands, brewed over a fire. It settles the quarrel between the land and the sea. One way or the other.',
  'I have drawn each plant and where to find it. Carry them carefully: the sea-folk can smell them on you, and more of them will come each night. If they take you, they will take one back.',
];

export const ENDINGS = {
  accord: {
    name: 'The Accord',
    choose: 'Pour it into the sea. The quarrel ends: the conch maidens become your friends, and sing to you at night instead of hunting you.',
    page: 'You poured the draught into the surf, and the singing changed. The sea-folk still come up out of the water at night, but they come to sit on the beaches with their shells glowing, and sing until morning. They no longer want anything from you. The Rafflesia is still the heart of the forest, and now it is shared.',
  },
  bane: {
    name: 'The Bane',
    choose: 'Burn it on the fire. The smoke drives the sea-folk away from these islands for good. The nights are safe, but the sea will be quieter.',
    page: 'You burned the draught, and the smoke lay on the water for three days. The sea-folk went down and did not come back. The nights are quiet and safe now. The rays and turtles left with them, and the dolphins no longer come. The islands are yours.',
  },
};

// Where the story plants grow: a few fixed spots per world, from the world's seed.
export function storySpots(gen) {
  const rand = mulberry32((gen.seed ^ 0x5701) >>> 0), out = [];
  const slope = (x, z) => Math.abs(gen.height(x + 1, z) - gen.height(x - 1, z)) + Math.abs(gen.height(x, z + 1) - gen.height(x, z - 1));
  const pick = (type, n, ok, kind, gap = 12) => {
    const isl = gen.islands.find((i) => i.type === type);
    if (!isl) return;
    const got = [];
    for (let k = 0; k < 3000 && got.length < n; k++) {
      const a = rand() * Math.PI * 2, r = Math.sqrt(rand()) * isl.r * 1.1, x = isl.x + Math.cos(a) * r, z = isl.z + Math.sin(a) * r, y = gen.height(x, z);
      if (!ok(y, x, z, isl) || got.some((g) => Math.hypot(g.x - x, g.z - z) < gap)) continue;
      got.push({ kind, x, z, y, s: 0.9 + rand() * 0.3, rot: rand() * Math.PI * 2 });
    }
    out.push(...got);
  };
  pick('volcano', 4, (y, x, z, isl) => y > isl.peak * 0.5 && y < isl.peak * 0.86 && slope(x, z) < 2.2, 'silversword', 10);
  pick('rocky', 3, (y, x, z) => y > 2.5 && y < 16 && slope(x, z) > 2.4, 'brighamia', 14);
  pick('atoll', 6, (y, x, z) => y > 0.9 && y < 2.8 && slope(x, z) < 0.9, 'moonflower', 9);
  for (const isl of gen.islands.filter((i) => i.type === 'wreck')) { // one Middlemist's Red bush on each wreck islet (picked last: keeps the others where they were)
    for (let k = 0; k < 400; k++) {
      const a = rand() * Math.PI * 2, r = Math.sqrt(rand()) * isl.r * 0.8, x = isl.x + Math.cos(a) * r, z = isl.z + Math.sin(a) * r, y = gen.height(x, z);
      if (y > 0.6 && y < 2.2 && slope(x, z) < 1) { out.push({ kind: 'camellia', x, z, y, s: 0.9 + rand() * 0.25, rot: rand() * Math.PI * 2 }); break; }
    }
  }
  return out;
}

// One wild Rafflesia in three is in bloom on any given day (which ones changes each day).
export function rafflesiaBlooming(id, day) {
  let h = 0; for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return (h + day) % 3 === 0;
}
