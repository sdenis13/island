# Island

A co-op browser game for up to 6 friends: an archipelago of low-poly islands you can explore, swim between, build on and survive.
Every world is saved online, so friends can drop in any time with a link. No downloads.

Done so far (see the plan in [DESIGN.md](DESIGN.md)): **milestone 1** (islands, day/night, swimming, shared and saved
worlds), **milestone 2** (building; since Dec 2026 on a 3 m grid), **milestone 3** (gathering, crafting, workbench, rafts, the full
archipelago), **milestone 4** (health, hunger, food and cooking, night crawlers, spear combat, campfires, beds),
and structural support with collapses from milestone 5. Since then: camp life, predators, the story, diving and salvage,
electricity (windmills, cable, batteries, an air compressor, lamps) and a shared quest trail.

## How to play

| | Controls |
|---|---|
| Move | WASD, mouse to look, Shift to sprint, Space to jump |
| Swim | Space swims up, C dives (deep water), Shift swims faster |
| Hotbar | 1 hand (again: crafting), 2 axe, 3 weapon (3 again: spear → bow → speargun), 4 fishing rod, 5 floor, 6 wall (wheel: wall, doorway, window wall, half wall), 7 stairs, 8 roof (wheel: roof, roof end), 9 eat, 0 drink |
| Hand | Left click picks up whatever takes one hit (driftwood, bushes, flowers, boxes) and otherwise does what E does: shake a palm, open, light, sleep, board, add to a blueprint |
| Survival | 9 eats the best food you have, 0 drinks (the hotbar shows what), F heals (a herbal salve first, then bandages), E on a bed sleeps there (and sets where you wake up), Z sleeps on the ground, E on a palm with coconuts shakes them down |
| Axe | Chop trees, cut bushes (fibre), break rocks and ore, pick up driftwood, break open salvage crates, **break building pieces** |
| Bow | Hold left click to draw (about a second for a full draw), let go to shoot; walk over your arrows to get them back |
| Music | Four quiet original pieces for a ronroco (public/music, sources in tools/music): three by day, one at night, one at a time with long silences between; they step aside when danger is near. Settings has its own Music volume |
| Inventory | I: everything you carry, in groups (building materials, crafting materials, food, drinks, medicine, tools, rafts, seeds, Mara's plants), with what each thing is for; a click on food, a drink or medicine uses it. What you pick up shows for a few seconds above the right end of the hotbar |
| Helper | H: Mara's diary, her field notes (gathering, crafting, building, defence, gardening, food, diving, electricity, the islands, controls) and the quest log |
| Crafting | Tab opens the crafting menu |
| Raft | Walk and jump about on a raft; Space in the water next to one climbs aboard, and standing on it you move with it while someone paddles. E sits down (the first seat steers: W/S paddle, A/D steer), E stands up again on the deck. Shift+E picks one up to carry: left click puts it down (water or land), R turns it, Shift+E puts it back, X takes it apart |
| Blueprint | Look at it and hold E to add materials; the axe takes a machine's blueprint down |
| Torch | L lights or puts out your torch |
| Build | Left click builds the green ghost, middle click copies a piece; break a piece with the axe (it outlines the piece it will hit) and it drops what it was made of |
| Piece | Mouse wheel picks the piece on a build slot (wall, doorway, window wall, half wall; roof, roof end), R turns stairs, roofs, roof ends and doorways, V changes the material; Window wall or Doorway aimed at a built wall cuts the opening into it; Doorway aimed at a doorway whose door was broken hangs a new door |
| Building menu | Tab: every building piece is at the top of the crafting menu (Floor, Wall, Door, Window, Half wall, Stairs, Roof, Roof end) with its cost in the material you're using; Build puts it in your hand |
| Furniture | Stands along the grid; R (or the wheel) switches between its two directions, remembered for the next one (cables: the wheel turns freely, Shift + wheel sets the length) |
| Map | M (shows islands and your friends) |
| Menu | Esc (invite link, settings, leave) |

- **Create a new world** gives you a 6-letter world code. Use **Copy invite link** in the Esc menu to bring friends in.
- Everything anyone builds, plants or stores is saved in that world, for everyone, even after you all leave.
- **Explore offline** is a private world where nothing is saved.
- **No digging.** The ground can't be dug (it was removed in Dec 2026: it felt like a Minecraft copy and wasn't needed). Worlds
  that were dug before keep their old holes. Everything is drawn with smooth shading now, not flat facets.
- **Building on a grid:** everything is built on a world grid of 3 m squares. Look where a piece should go and left-click:
  a floor fills a square, a wall (or doorway with its door, window wall, half wall) stands on a square's edge, stairs
  are half a square wide (aim at a flight for a second one beside it: wide stairs), a roof rises one storey
  over a square. With Window wall or Doorway picked, aim at a wall you've built to cut the opening into it (free; whatever
  stands on the wall stays up). Aim at a wall's top half for the next storey's
  floor or wall, at a wall's top with a roof for the roof over the house (from both sides they meet at the ridge), at the
  wall under a roof's side for its roof end. Standing on a floor, aim past (or near) its edge to carry on outwards.
  The wheel picks the piece, R turns stairs and roofs, V changes the material, middle click copies a piece. No angles or
  lengths to fiddle with. You can walk on what you build, and walls block you. Building is shared live and saved.
  A floor built into a slope cuts the hill back to just under it (with a metre's strip around it, then a bank of
  earth), so no sand or grass shows through; stairs on a hillside cut it along their slope. Plants don't grow through
  floors or walls, and those beside a cut sit on the cut ground. Stairs walk like a smooth ramp, and the view eases over any step.
- **Stairs** are planks held between two side beams, open underneath. They make themselves as high as they need to be:
  aim at the side of a raised floor, at the ground in front of it, or stand on it and aim past its edge, and the flight
  runs from the floor's edge to the ground or to a lower floor (0.3 to 9 m). Where there's no higher floor near they climb
  one storey, away from you. R goes through the ways they can stand.
- **Islands and resources** (in the inventory, I; you start with 12 driftwood):

  | Island | What you find there |
  |---|---|
  | Home Island | Palm wood, driftwood, stone, fibre (bushes, cycads); tree ferns and a few Cook pines up the hills, big boulders |
  | Jungle Island | Hardwood (jungle trees and towering Cook pines), lots of fibre; a dense forest of tree ferns, cycads and ferns |
  | Rocky Isle | Iron ore, stone, big boulders, Cook pines |
  | Mangrove Swamp | Resin and hardwood (mangrove trees) |
  | Wreck Islets | Cloth and scrap iron from salvage crates (2 cloth + 1 iron each), and the shipwreck |
  | Volcano Island | Obsidian, iron ore; a glowing, smoking crater |
  | Coral Atoll | A ring of sand around a turquoise lagoon |

  Each wood colour costs its own wood; removing a piece gives the wood back. Cut trees grow back after 45 minutes.
  Resin and obsidian are collected now and used by later recipes (boats, the escape).
- **Crafting (Tab):** rope (3 fibre), torch, workbench (placed like a piece). The workbench is for building materials and
  tools: cable, bolts, iron axe (half the hits), speargun, obsidian spear.
- **Blueprints:** rafts and machines (windmill, battery, air compressor, lamp) are put down as a see-through plan, for
  free and without a workbench. Look at it and hold E to add what you have; parts turn solid as they go in, friends can
  add too, and it's saved. Raft: 3 palm wood + 4 rope. Sail raft: 3 palm wood + 6 rope + 2 hardwood + 3 cloth (nearly
  twice as fast); put on a raft you already have, it only needs the difference.
- **Rafts:** Shift+E picks one up and you carry it (friends see it over your head); a click puts it down on the water or
  on land. Up to 4 players can ride; the first seat steers. Rafts stop when they reach shallow water, and they stay where
  you leave them (saved in the world).
- **Fire:** campfires start cold. Look at one and press **E** with fibre for tinder: spin the bow drill (A and D in
  turn, long steady strokes) until there's an ember, then blow on it (hold Space, let go to rest) to keep the glow in
  the band until it catches. Your fire-starting skill grows with every fire. A fire burns about 5 minutes; E with wood
  feeds it (up to 16). Only a burning fire cooks, gives light and keeps the sea-folk away.
- **Torch:** craft one and light it at a burning fire (L). It burns about 10 minutes while it's on; friends see your light too. Nights are dark.
- **Fishing:** craft a rod; it lives in slot **4**. Cast onto open water, wait out the nibbles, click
  the moment the float goes under, then reel: hold to wind in, let go when the line gets tight. Fishing skill grows with
  every catch; feathers (a lure) bring bites sooner. Fish traps in shallow water catch fish while you're away.
- **Birds:** junglefowl, pigeons and sandpipers peck about by day and run or fly off when you come near. Spear one, or
  set a bird trap (baited with berries) on land. Roast the meat at a fire; birds also give feathers.
- **Predators:** saltwater crocodiles in the Mangrove Swamp (fast in the water, slow ashore), Komodo dragons on
  Jungle Island (venomous), wild boar on Rocky Isle, cassowaries on Volcano Island (faster than you, but they tire),
  coconut crabs on the Wreck Islets, hammerhead and tiger sharks in the sea (most of all round the Coral Atoll; they
  only go for swimmers), and venomous pit vipers on any island. Get too close and they come for you; they give up when
  you get far enough away, tire, stray too far from home, or you stand by a burning fire. Salve or tea cures venom.
  Kill them with the spear for raw meat (roast it at a fire).
- **Chest:** shared storage for everyone in the world (E; click moves one, Shift+click moves all).
- **Survival:** health, food (empties in about 45 minutes), water (about 18 minutes, faster in the heat or running; always well before food), energy and heat, and air
  when diving. Long falls hurt. Food: crabs (beaches) and fish (shallow water) caught with the spear; cook them at a
  campfire to fill up much more. 9 eats, 0 drinks.
- **Water:** about a third of the palms have 1-3 coconuts in the crown: look at the palm and press E to shake them down
  (they're the first water, +30, and leave a shell). Boil seawater in a coconut shell at a campfire for fresh water
  (+40, shell back); hibiscus tea is a drink too.
- **Heat and the temperature:** the air is about 24 °C at night and 32 °C at midday (shown above the bars, with where you
  are: sun, shade, water, by the fire). The midday sun heats you up (full in about 2.5 minutes); shade (a roof, a tree's
  crown, a hill) and a swim cool you down. Overheated you lose health and can't run.
- **Energy and sleep:** energy runs down over about two days and nights awake (faster running). Sleep in a bed (E; you also
  wake there after dying) or on the ground (Z), at night any time, by day when tired: **7 hours pass** in the world. A bed
  rests and heals you fully, the ground less; you wake hungrier and thirstier. Exhausted you can't run; at empty you pass out.
- **Sleeping together:** time is shared, so the 7 hours pass once everyone in the world is asleep (a game left in a
  background tab doesn't count after 20 s). The others are told who sleeps; until they do too, you just rest. Crops,
  fires, traps and regrowing trees all move on with the clock. The hours don't pass during a raid, or with something
  dangerous close by, unless a wall or a burning fire keeps it off. Being attacked wakes you.
  Bandages (fibre + resin) and herbal salve heal (F). If you die you wake up at your bed (or the beach) and lose half your resources, not your tools.
- **The story:** you wash up with a waterlogged diary (H). Find the six rare plants of the islands (one per island,
  each with a catch: a Rafflesia that blooms one day in three, a ghost orchid you can only see at night, a silversword
  high on the volcano, a Brighamia on the cliffs you have to pollinate by hand, a moonflower that opens after dark, and
  a camellia in a glass case buried by the wreck), then brew the draught at a campfire and choose the ending for your
  world: the Accord (the sea-folk become friends) or the Bane (they leave, and take the sea's animals with them).
- **Conch maidens:** at night they climb out of the sea (or the undergrowth, far inland) and hunt you. Hit one and she
  shuts her shell; strike while she sings, just before she attacks. They won't come near a campfire, walls keep them out,
  and at dawn they go back to the sea. The more rare plants you carry, the more of them come, and if they kill you they
  take one back. One player's game runs the creatures for everyone; if that player leaves, another takes over.
- **Pieces:** walls are 3 m tall and floors 3 × 3 m (a palm-wood floor or wall costs 1 palm wood, or 8 of the other woods; a
  palm gives 16 palm wood). A doorway costs a wall plus its door. Furniture and machines go anywhere, turned
  along the grid one way or the other (R). Planks, beams and free-standing doors from the old free building still stand in old worlds and can be
  broken, but can't be made any more. You can't walk through walls or floors.
- **Drops:** a broken piece drops all it was made of (pieces that fall down drop half); felled trees, broken rocks, cut
  bushes and killed animals drop theirs too. Everyone sees drops and the first to walk over one gets it; they last 30 min.
- **Compass** under the clock (the quest marker shows on it). **H → Quest log** lists every quest step, done and to come.
- **Support:** every piece needs a path down to the ground. Walls carry weight well; a floor over a drop of up to 8 m
  stands on its own posts, and over anything deeper it hangs from its neighbours and loses support with each square. Hardwood is
  the strongest, driftwood the weakest. The ghost turns yellow when support is low and red when the piece wouldn't hold.
  Removing a support makes whatever loses support fall down, leaving one pile with half its materials.
- **Floors on hills:** a floor laid on the ground stays level, with its top on a height level every 0.5 m, so floors built
  near each other line up, anchored to the highest ground under it. Wherever its corners or outer edges would hang in the
  air it stands on posts (free, shown in the ghost). They're worked out from the decks and the ground, so they also
  appear under decks built earlier and follow a deck as it grows. Aim past its edge to run a deck out over a slope.
- **Fire:** campfires and torches burn with flickering cartoon flames (shader: red edge, orange body, yellow core),
  sparks and a wisp of smoke that drifts off (src/fire.js).
- **Defence:** pieces come in five materials (V): driftwood, palm wood, hardwood, **stone** and **metal**, from weakest to strongest.
  Damaged pieces get darker; **Shift+click** repairs one. A doorway comes with its door (E opens and closes it).
  Spike traps and fire traps (Tab) hurt sea-folk that walk over them (shell or no shell) and wear out.
- **Raids:** on some nights, conch maidens led by the Matriarch come for a camp of 12 or more pieces (6 if you carry a rare plant). They go for its weakest wall
  or door, smash through it (and anything in their way), then come for you. A horn warns you.
- **Compost:** palms, jungle trees, bushes, mangroves, bananas and ferns give **leaves** when you gather them. Build a compost
  heap (Tab, 1 palm wood), look at it and press **E** to put leaves in. Every 2 minutes 3 leaves rot into 1 compost, even
  while nobody plays; **E** takes it out.
- **Gardening:** a garden bed needs compost: 1 palm wood + 2 compost (Tab), look at a free spot and press **E** to plant. Seeds come from gathering: a coconut
  grows a palm, hardwood trees drop tree seeds, bushes give cuttings, banana plants give suckers, and flowers, ferns, mushrooms,
  orchids and even the Rafflesia can be replanted. Trees, bananas, berry bushes and the Rafflesia also grow in the ground (**P**).
  Plants grow in real time, even while nobody plays; **E** harvests, **Shift+E** digs up.
- **Quest trail** (top right; **J** folds it): one step at a time, from picking up driftwood and lighting a fire to
  building a windmill and diving with scuba. Each step says what to do and how (which keys, which recipe), and a marker
  (on screen and on the map, M) shows where to go. It's shared: when anyone finishes a step, it's done for everyone in
  the world, and the server keeps the step.
- **Loot:** washed-up boxes (a crate and a barrel) on the beaches and sunken chests on the sea floor near the islands
  (3-16 m down) hold food, rope, cloth, iron, copper wire, machine parts, bolts and medicine. **E** opens them (the axe
  works too); they wash up again after about 45 minutes.
- **Diving:** hold C to dive; free diving gives you about 25 s of air. Mara's **sunken tender** lies about 10 m down off the
  biggest Wreck Islet: its dive locker gives every player one **dive set** (tank, mask and fins: 3 minutes of air, faster
  swimming, you see twice as far and hover at your depth), and its hold has machinery crates (machine parts, copper wire).
  Fish let you closer if you don't sprint: reef fish, shy **snappers** and big, slow **groupers**. The spear works
  underwater; the **speargun** (workbench; press 3 again to swap) shoots bolts about 15 m, and you get them back by
  swimming over them.
- **Electricity** (blueprints): a **windmill** makes power when the wind blows (more up high), **cable** carries it
  (Tab → Lay cable: ends snap onto the machines' copper terminals and onto each other, Shift+wheel sets the length), a
  **battery** stores 200 units, the **air compressor** refills your dive tank (E; 90 units for a full tank) and
  **electric lamps** light up at night. The wind is the same for everyone; look at a machine to see what it's wired to.
- **Helper:** press **H** for Mara's diary and her field notes, covering gathering, crafting, building, defence, gardening, food, diving, electricity, the islands and controls.
- **Nature:** flowers, ferns, banana plants (food), glowing mushrooms, orchids high on jungle trees and, if you're lucky,
  a huge rare Rafflesia in the jungle. Reefs have coral and seagrass; watch for manta and eagle rays, turtles, dolphins,
  hornbills, fireflies, and the odd whale.
- **Saving:** your position and inventory are saved in each world under your name, so you come back where you left off.
- A full day lasts 20 minutes (about 14 min of daylight, 6 min of night) and is the same for everyone in a world.

**Settings** (menu or Esc): graphics quality (Low / Medium / High), mouse sensitivity, field of view, volume, invert Y.
If the game stutters, switch to Medium or Low.

## How it works

- `src/` is the game, built with [Three.js](https://threejs.org) and bundled with Vite. No texture, model or sound files:
  everything is generated in code.
- The islands come from a seed (the world code), so the terrain itself is never stored or downloaded. Only edits are.
- The terrain is a voxel grid (1 m samples). Chunks of 32×32 m are meshed in Web Workers with "surface nets":
  natural cells give smooth hills; edited cells are solved per axis, which gives sharp cubes.
- Further away, a low-detail copy of the whole archipelago is drawn so distant islands are always on the horizon.
- Building: grid pieces are stored like any piece (position, rotation, length); the build tool only works out where on the
  grid they go (src/building.js aimGrid). All pieces of one type and
  wood are drawn as one instanced mesh, and collisions use the pieces' exact (rotated) boxes.
- `relay/worker.js` is a Cloudflare Worker that serves the game and runs one Durable Object per world. The Durable Object
  relays player positions, and is the authority for terrain edits and building: it checks them, saves them in its SQLite
  storage (one row per edited chunk, one row per piece), sends them to everyone in the same order, and sends the saved
  world to anyone who joins. A world can hold up to 30,000 pieces.

## Run it locally

Needs [Node.js](https://nodejs.org) 20 or newer.

```bash
npm install
npm run preview     # builds the game and runs the Worker locally at http://localhost:8787
```

Open http://localhost:8787 in two browser tabs and join the same world code to play with yourself.

## Deploy for free on Cloudflare

Everything (game files + world server) is one Cloudflare Worker, so it's a single deploy.

1. In the Cloudflare dashboard go to **Workers & Pages → Create → Import a repository** and pick `sdenis13/island`.
2. Use deploy command `npx wrangler deploy`. The build command can stay empty: `wrangler.jsonc` tells wrangler to build
   the game (`npm run build`) before every deploy.
3. Deploy. You get an address like `https://island.<your-subdomain>.workers.dev`.

From then on, every push to the main branch redeploys automatically.
The Worker name in `wrangler.jsonc` (`island`) must match the project name in Cloudflare.

**Free plan limits:** Durable Objects on the free plan allow 100,000 requests a day (incoming WebSocket messages count
at 20 per request), 100,000 SQLite rows written a day and 5 GB of storage. Each player sends 10 position updates a second,
so 6 players use about 11,000 requests an hour. Each piece placed or removed writes 1, so a busy evening is a few thousand writes.

## Tests

The tests drive the real game in headless Chrome through debug hooks (`?debug&noloop`, `window.__game`, `window.__step`).
Start the game with `npm run preview`, install Playwright (`npm i -D playwright && npx playwright install chromium`), then:

```bash
node tests/multi.mjs     # two players share building live; a later player gets the saved world
node tests/shelter.mjs   # half-width stairs side by side, cutting windows and doorways into walls, the ground cut away under floors, smooth stairs
node tests/body.mjs      # temperature and heat (sun, shade, sea, night), water and drinks, coconuts on palms, sleep (ground, bed, passing out), saved
node tests/grid.mjs      # building on the grid with real controls: a house (doorway, window, upper floor, roof, roof ends), doors, walls, windows, decks, stairs, support, costs, furniture, old pieces, online
node tests/survival.mjs  # support and collapses, gathering, costs, saving position and inventory
node tests/raft.mjs      # crafting, workbench, rafts (drive, run aground, passengers, saved), torch, new islands
node tests/blueprint.mjs # rafts and machines as blueprints (fill, finish, take down), carrying a raft, a sail for a raft, furniture's two angles, shared online
node tests/stuck.mjs     # creatures among buildings: no bodies in walls, round a house, in through an open door, up stairs, never through a wall at 20 fps
node tests/hotbar.mjs    # the ten slots, the hand (picks up, opens, presses), 9 eats and 0 drinks
node tests/raftdeck.mjs  # standing on rafts: climb aboard from the water, jump, walk off, ride along (also while a friend paddles), the mast, one on the beach, sit and stand up
node tests/world2.mjs    # forests, living fossils and boulders (older tree ids unchanged; boulders stop you and creatures), the music, the oval-ended arm
node tests/sleep.mjs     # sleeping: 7 hours pass, alone and online (everyone asleep, background tabs, leaving), the world clock the server keeps
node tests/buildmenu.mjs # the Building section of the Tab menu (door, window and the rest), cutting them into walls, hanging a new door
node tests/inventory.mjs # nothing at the top left; I opens the inventory (groups, counts, what things are for, a click eats/drinks/heals), pickups above the hotbar, H the Helper, F heals, panels take turns
node tests/stairs.mjs    # stairs fitted to a deck's height, feet on the ground, planks open underneath, maidens climb them, the server checks heights
node tests/creatures.mjs # conch maidens, spear, campfire and wall safety, dawn, food, bandage, drowning, death and bed, online creatures
node tests/handover.mjs # the host leaves (flying birds and all) and a guest takes over; bad messages to the server are ignored
node tests/predators.mjs # who lives where, chasing and giving up (outrun, tired, fire), sharks and swimmers, venom and cures, loot
node tests/camp.mjs     # fire (bow drill, skill, fuel, torches), the shared chest, fish and bird traps, the rod, birds, online sharing
node tests/story.mjs    # the six plants and their catches, the camellia on the Wreck Islets, the diary, shells and songs, tougher nights, theft, brewing, the ending online
node tests/garden.mjs   # garden beds, planting rules, growing, harvesting, wild seeds, the guide, server rules for plants
node tests/raids.mjs    # flowers, Rafflesia, wildlife, material health, doors, repair, raids, traps, online sync
node tests/physics.mjs   # walking on slopes, walls blocking, jumping a 1 m step
node tests/building2.mjs # 3 m pieces, the grid hotbar, stairs, no walking through walls, the bow, compass, quest log, shared drops, no ghost on rejoin
node tests/diving.mjs    # loot boxes, sunken chests, the tender (locker, cargo), the dive set, spear and speargun underwater, windmill/cable/battery/compressor/lamp, the quest trail offline and shared online
node tests/qa2.mjs       # same-named strangers both stay in, a 30-wall tower collapsing on both screens into one pile, fast chopping, tank bar, axe outline, a message without WebGL
node tests/slopes.mjs    # floors on height levels, no gap on gentle ground, posts under every hanging corner and edge, a deck run downhill, no posts on walls
node tests/terrain.mjs   # no coarse far terrain ("grass bridges") where real ground is loaded, and no holes between chunks
node tests/gardenloop.mjs # the garden from an empty pack with real costs: palms + bush -> compost heap -> compost -> garden bed -> plant; menu prices = placing prices
node tests/shot.mjs "debug&noloop&autostart=offline&time=0.3" tests/out/day.png   # screenshot
```

Debug URL options: `?debug` (no pointer lock needed, ` to fly, N to skip time), `&creative` (unlimited resources), `&autostart=offline` or `&autostart=CODE`,
`&time=0.0–1.0` (fixed time of day: 0 sunrise, 0.35 noon, 0.7 sunset), `&pos=x,z,yaw` (spawn point), `&raid` (a raid comes the first night for any base).

## Project layout

```
index.html            menus and HUD markup
src/main.js           menus, creating/joining worlds, pause and settings screens
src/game.js           the running game: frame loop, tools, network wiring
src/gen.js            archipelago generation: island shapes, heights, voxel density, terrain colours
src/garden.js         gardening: crops, garden beds, growth, the seed picker
src/guide.js          the Helper book (H): Mara's diary, field notes, quest log
src/inventory.js      the inventory panel (I)
src/ambient.js        local wildlife: birds, rays, turtles, dolphins, fish, butterflies, fireflies
src/mesher.js         surface-nets chunk mesher (smooth natural ground, crisp edited cubes)
src/mesher.worker.js  runs the mesher in Web Workers
src/terrain.js        chunk streaming, edits, ground/raycast queries, distant-island silhouettes
src/water.js          ocean shader: shallows, depth colour, shore foam, sun glints
src/sky.js            sky dome, sun/moon/stars/clouds and the day/night lighting
src/vegetation.js     palms, jungle trees, bushes, rocks, grass (instanced)
src/pieces.js         building piece types: sizes, grid slot (square or edge), hotbar groups, geometry
src/building.js       placed pieces (storage, instanced drawing, collisions, support) and the build tool (grid placement, ghost)
src/crafting.js       items, recipes and the crafting menu
src/vehicles.js       rafts: paddling, smoothing for other players, seats, lying on land, where one fits
src/blueprint.js      blueprints (adding materials to rafts and machines) and carrying rafts
src/nav.js            how creatures get round buildings: solid bodies, path search, prowling
src/landmarks.js      the shipwreck, the sunken tender, and the volcano's lava and smoke
src/mobs.js           conch maidens, the Matriarch, crabs and fish: host simulation, smoothing for others, attacks
src/camp.js           campfires (lighting mini-game, fuel), torches, the shared chest, fish and bird traps
src/fishing.js        the fishing rod: cast, bite, reel
src/predators.js      predators: models, chase-and-give-up AI, water movement, where they live
src/diving.js         the dive set and its air, the speargun and bolts, loot boxes and what's in them, the sunken tender
src/power.js          electricity: wind, networks of touching machines and cable, battery charge, the compressor, lamps
src/quests.js         the shared quest trail: steps, how-to text (from the real recipes), checks, the on-screen marker
src/drops.js          things lying on the ground: shared, picked up by walking over them
src/bow.js            the bow: draw, release, arrows
src/story.js          the story: the six species, Mara's letter, the endings, where the plants grow
src/player.js         first-person walking, swimming, diving and collisions
src/avatars.js        other players as blob characters with name tags
src/hud.js            clock, toasts, map and player list
src/net.js            WebSocket connection to the world server
src/clock.js          the day and its clock, shared with the server (day length, hours, how far 7 hours is)
src/music.js          plays the pieces in public/music (made with tools/music)
src/audio.js          synthesized sound (surf, wind, splashes, steps)
src/post.js           bloom, light film grade, underwater tint
src/shaders.js        wind sway and ground-detail shader tweaks
src/settings.js       saved settings and quality presets
relay/worker.js       Cloudflare Worker + World Durable Object (relay + saved edits and pieces)
tests/                headless browser tests
```
