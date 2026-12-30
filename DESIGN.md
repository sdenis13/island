# Island: co-op archipelago survival + free-form building

Design doc and handoff. Paste or attach this at the start of a new session.

## Who / context
- Owner: Denis. Prefers Claude to build, test and push; balance tuning is low priority; wants honest feasibility notes.
- Repo: https://github.com/sdenis13/island (empty at start; Claude pushes to `main`).
- Hosting: a new Cloudflare Worker (name must match the Cloudflare project, default `island`) that serves the game files and a Durable Object per world. Auto-deploy on push to `main`, like Bigfoot.
- Previous project (finished, live, keep untouched): **Sasquatch: Night Hunt**, https://github.com/sdenis13/hugefoot-browser
  - Reuse from it: `relay/worker.js` (rooms, host migration), `src/net.js`, `src/input.js`, `src/audio.js` (synth sounds), `src/post.js` (bloom, grain, vignette), `src/settings.js` (quality presets), `src/shaders.js` (wind), `src/sculpt.js` (surface-nets mesher, used for the smooth terrain here too), `src/models.js` (capsule/blob characters), sky/fog/weather/rain from `src/env.js` and `src/world.js`, the test scripts approach.

## What changed from the first plan
- **No Minecraft blocks.** The world is not made of cubes and the look is not pixel-textured.
- **Look = Bigfoot style:** simple low-poly, soft blob shapes, flat colours from vertex colours, no texture files, made cinematic by lighting and post-processing.
- **No digging** (removed Dec 2026). The terrain is fixed; the old cube digging felt like a Minecraft copy. Gardens need compost instead of dug soil.
- **Building = snapping pieces** (planks, beams, poles, panels...) that connect at many points and at any angle, for maximum creativity.
- **An archipelago, not one island:** several islands with different resources, and you must sail between them.

## Core decisions
- **Genre:** co-op survival + building. Up to ~4–6 friends, browser, no download, share a link.
- **World:** one **persistent saved archipelago per group**. Friends join any time; the world is stored online.
- **Purpose:** sandbox freedom + **night creatures and raids** that attack bases + an optional **escape goal** (rebuild a radio or a seaworthy ship from rare parts found on different islands).

## Look
- Low-poly, smooth-shaded (since Dec 2026; no flat facets), vertex-coloured surfaces with a little procedural noise computed in the shader (no texture atlas; see lessons learned).
- Terrain: smooth faceted hills, cliffs and caves (surface nets over the voxel grid), coloured by material (sand, soil, grass, rock, ore veins).
- Characters and creatures: soft capsule/blob bodies like Bigfoot's models.
- Atmosphere does the heavy lifting: real shadows, fog, day/night with sunsets, storms and rain, a nice stylised ocean with shore foam, swaying palms and grass, flickering torch light, bloom, fireflies, birds, crabs, fish.

## Terrain and digging
- Terrain is a **voxel grid** (1 m cells to start; maybe 0.5 m later) with a material per cell, generated from a seed. Only edits are stored.
- Meshed per chunk (32×32 m) in a Web Worker with **surface nets**, so untouched ground looks smooth and organic.
- **Decided:** dug or filled ground shows crisp 1 m cubes, with half-cube slopes where it meets natural ground (done in milestone 1).
- Shovel removes one cell; pick for rock/ore; better tools dig 3×3. You can put soil back (fill, raise, make ramps).
- Caves, tunnels, ore veins and buried loot under the surface.
- Feasibility: proven technique, moderate work. The main cost is re-meshing a chunk after each dig; chunks of 16×16×64 in a worker keep that fast.

## Building on a grid (Dec 2026, replaces free snapping)
The free snapping system (below, kept for history) had too many angles, lengths and joint points; everything is now built
on a world grid of GRID = 3 m squares (x, z multiples of 3). Pieces: floor (fills a square), wall / doorway / window wall /
half wall / roof end (stand on a square's edge), stairs (half a square wide, climb away from you), roof (a floor-like board at
45°, ROOF_L = 4.25 m, rising one storey over one square). Hotbar 5-8: floor, wall, stairs, roof; the wheel picks a slot's
piece (`BUILD_GROUPS`), R turns stairs/roofs/roof ends/doorways a quarter, V the material. No other keys.
- **Where it goes** (`BuildTool.aimGrid`): a ray hits terrain or a grid piece. On terrain: the square under the hit, height
  = the floor level there (`groundLevel`: 0.5 m level touching the ground, or a neighbouring floor's top within 1 m). On a
  floor's top: that square (a floor near an edge goes across it). On a wall: its top half stacks the next edge piece on it
  / lays a floor on top (square on your side); with a roof, the roof goes on the side of the wall with a floor at its foot
  (else away from you), rising from the wall. On stairs' upper half a floor goes at their top (a landing). Standing on a
  floor and aiming past its edge (the ray crosses your floor's height before hitting anything), the piece goes there.
  Edge pieces take the square edge nearest the aim point. Roof ends turn to be high where an adjacent roof is high.
- A wall or stairs straight on sloping ground with nothing to stand on sinks to the lowest ground under it.
- Stairs take the half of the square you aim at (across the way they climb). Aimed at a flight with stairs: the other half,
  same direction (wide stairs from two). For walking, `BuildWorld.groundAt(..., ramp)` treats stairs as a smooth slope
  through the middle of each step (only the player asks for that), and `Player.stepOff` eases the eyes over any snap
  bigger than the ground's slope explains.
- The window's hole is 0.8 × 0.8 m at eye height, in a frame with a sill (Dec 30, 2026; it was 1.2 × 1.1 m and bare).
  When one is cut into a standing wall the preview marks just the hole (`OPENING`), not the whole wall.
- Window wall / Doorway aimed at a plain wall's lower 80%: `planCut` → the `swap` op (server: wall → window/doorway in
  place, broadcast, saved; a doorway's door is added after). Same box and support, so nothing on the wall moves. Free.
- Tab menu, Building section (Dec 24, 2026; `BUILDS` in crafting.js → `Game.pickPiece`): the eight pieces, doors and
  windows were only reachable with the mouse wheel on slot 6 and went unnoticed. It sets the slot's piece like the wheel.
- A doorway without its door (broken by a raid or an axe), aimed at or through with Doorway: `planHang` → an ordinary
  `add` of a door attached to it, at the door's own price.
- Ground under buildings (`BuildWorld.groundWork` → `Terrain.setCarve`, recomputed when the buildings change): every floor
  cuts the ground in its square, and one sample (1 m) around it, down to 12 cm under its top and opens everything above,
  as density overrides between edits and the natural ground. The extra metre is needed because the mesh has one point
  per 1 m cell: a cut stopping at the floor's edge rose from half a metre inside it. It doesn't reach into another
  floor's or stairs' square (at a step up to a higher terrace a lip of up to ~10 cm is left at the foot of the riser).
  Stairs cut along their slope, 0.42 m under the line of their step fronts. Deterministic from the pieces: nothing is
  saved, removing the floor brings the hill back. Plants under a grid piece's footprint (+25 cm, 0.5 m grid, below its
  top + 0.5) aren't drawn; plants near a cut sit on the cut ground (`Terrain.carvedSurface`: the new mesh once its chunk
  is re-meshed, the density until then; vegetation rebuilds when such a chunk gets its mesh), small ones more than 1.2 m
  above it are dropped. The plants are only redrawn when the cover changed (not for furniture).
- Slots are exclusive (`occupied`): same edge with overlapping heights, or overlapping square footprints (stairs fill half).
- Doorway = frame (`parts`: sub-boxes, so collisions and raycasts see the opening) + a door record placed with it; a
  broken doorway takes its door down. Windows are frames too. Records are ordinary pieces (p, q, l): support, raids,
  collapse, axe, saving and the server are unchanged (server knows the 4 new types).
- Furniture, machines and cables keep free placement (`aimFree`; furniture needs a surface facing up). Planks, beams and
  free doors are `legacy`: they load and break, can't be built.
- Ground measurements per square are cached (the terrain doesn't change), so aiming costs ~0.4 ms a frame.

## (History) Building: snapping pieces
Inspiration: Valheim (snap points + structural support), Sons of the Forest (logs at any angle, cut to length), Raft (floating builds).

**Pieces** (each in several materials: driftwood, bamboo, hardwood, stone, metal sheet):
- Linear: plank, beam/log, pole, rope. Cut to length (0.5–4 m in 0.25 m steps) when placing.
- Panels: floor/wall board (2×2, 2×1, 1×1), triangle panel (roofs and odd angles), window panel, door, hatch, gate.
- Helpers: stairs, ladder, railing, bracket, foundation pile (driven into the ground).
- Functional: bed (respawn), workbench, storage chest, campfire, torch, rain catcher, drying rack, later traps.

**Snapping rules:**
- Every piece has **snap points** (ends, middle, quarters, corners) and **snap lines** (its edges and centre line). A new piece can attach to a point, or slide anywhere along a line (with an optional 0.25 m step).
- **Any angle:** once attached, the piece swings around the connection like a hinge. Rotation steps of 90° / 45° / 15° / 5° / free, chosen with a key; rotate on all three axes. **Decided:** default step 15°.
- **Flush on surfaces:** panels can lie on any face of another piece or on the terrain.
- **Free placement** (no snapping) is allowed, as long as the piece touches something.
- Green/red ghost preview; shows which connection it will use and how much support it will get.
- Each placed piece stores its **connections** (which pieces it is attached to). These drive structural support, collapse, and which pieces belong to a boat.

**Structural support (Valheim-style, adapted to free angles):**
- Pieces touching terrain or a foundation pile have full support. Support flows through connections and drops per piece, more for horizontal spans and weak materials (bamboo < wood < stone < metal).
- Below a threshold a piece breaks and falls as physics debris, which can bring down what it held. Big builds need real pillars and bracing.

**Tools:** copy/paste, mirror, and **blueprints** saved and shared with the group (a blueprint = a list of pieces with relative positions).

**Rendering:** one `InstancedMesh` per piece type × material (length is a per-instance scale), so thousands of pieces stay cheap.

**Feasibility (honest):** the snapping system itself is very doable. Two parts are the hard ones:
1. Good feel of the placement tool (picking the right snap among many candidates, not fighting the player). Expect several rounds of tuning.
2. Free angles make collisions and creature path-finding harder than on a block grid. Plan: pieces are rasterised into a coarse 0.5 m "occupancy grid" used for creature path-finding and simple overlap checks; players collide with the real piece boxes.

**As built (Dec 2026 feedback round):** grid GRID = 3 m (walls 3 m, floors 3×3), boards T = 0.1 m thick, planks 0.25 m
wide and T thick, beams T×T. Boards are one solid slab (the shader draws faint board lines). Planks have snap lines one
board-width to each side (and one thickness above/below) so they lie side by side with no gap; a beam's end anchor on a
plank's end point continues it in line. Poles are legacy (kept for old worlds; copying one gives an upright beam).
Stairs: 3 m run, 3 m rise, 10 steps, width = length (scaled along z); collision follows the steps (`stairTop`), and the
player's knee-height checks ignore stairs so you climb them. Turning: wheel (90° default step), Q = quarter roll around
the piece's length, E = stand up / lay down (±90° tilt), Z/X = 15° tilt. Removal: the axe hits pieces (35, iron 60) via
build op `hit` (server: any player, rate-limited, chests must be empty); at 0 the server deletes it (`broke: 1`) and
the breaker drops its full cost; pieces that fall in a collapse drop half. The collapsing client sends the removals ≤ 40/s and
leaves one pooled pile (half the cost of everything that fell) once the last piece is down. Server rate limits are per kind
and per socket: build 60/s, gather 30/s, drop 80/s, plant 25/s. Rejoin clean-up: each browser keeps a random player
id (`island-pid`, sent as `pid`); a new socket replaces an old one only with the same pid *and* name, so two
strangers both called "Castaway" don't kick each other. Drops: server table `drops` (30 min), op
`add` from the dropper and `take` (first wins). Floors on the ground: a flat floor, plank or beam laid straight on the terrain puts its top on a height level (every
0.5 m), as low as it can while touching the highest ground under its corners, edge middles or centre (so it counts
as on the ground; it sinks up to 0.5 m into bumps, ideally ≤ 0.4). Floors laid apart on similar ground line up.
**Posts** (Dec 20; replaced the leg pieces): wherever a floor's corner or the middle of an outer edge hangs more than 4 cm
over the ground, a post stands under it, down to 16 m. They aren't pieces: `BuildWorld.updateProps` works them out from
the floors and the ground after each change (like the slope cut, the same for everyone, nothing saved), so decks built
earlier get them too, they reach down when the ground is cut away, and a seam between floors loses its edge posts. None
where a floor lies on walls, or where a wall, stairs or a floor (a room) is below. They're solid (colliders), free, and
shown in the ghost. A floor put up on posts of at most 8 m carries `s: 1` in its record and counts as grounded. Old
`pole` pieces still load; one that no longer reaches the ground gets a post beside it. Player movement is sub-stepped (≤ 4 cm) and checks pieces every 8 cm
of height, so no wall or floor can be skipped.

**Hotbar** (Dec 20, Denis's order): 1 hand, 2 axe, 3 weapon, 4 rod, 5-8 floor, wall, stairs, roof (`SLOTS` in
src/crafting.js); 9 eats and 0 drinks, which are actions, not things you hold (the old F picked one of the two). The hand
gathers everything with `hits: 1` in GATHER and otherwise calls `useThing()`, the same as E; choosing something to craft
and place, or a raft, puts the hand in front; 1 again opens crafting.

**Stairs of any height** (Dec 20: "if there is a floor that's on beams, I need to be able to put stairs there"). A flight
climbs `r` metres over a run of `r` (`rec.r`; missing = 3, a storey), in `round(r / 0.3)` steps. `BuildTool.stairLinks`
looks for floors near the aim point whose edge is open; `stairFlight` walks out from the edge until the ground (or a lower
floor) is as far down as it has come out, so every flight has the same slope. R steps through those and then the four plain
directions. Too steep or over 9 m: it asks for a floor half way. Drawn as plank treads between two beams, one geometry per
number of steps, stretched a little to the exact height; solid only between `stairUnder` (0.25 m below the slope line) and
`stairTop`, so you can walk and build underneath. A flight beside another copies its height. Cost scales with the height.

**Furniture** (Dec 20): stands along the grid, one of two ways (R or the wheel; the last one used is kept in
localStorage). Only cable still turns freely, since it has to reach terminals.

**Blueprints** (Dec 20, Denis: "let me put down a blueprint that's transparent and I keep adding stuff to it"; the
workbench is for materials and tools). Rafts, windmill, battery, compressor and lamp are put down free with `bp: {}` in
their record. Op `feed` { id, k, n } adds n of item k; the server takes what's still needed and answers { n, sent, bp },
so two people adding at once each get back what wasn't used; `bp: null` means finished. A blueprint is walked through,
doesn't stop creatures, shots or shade, isn't a raid target and isn't part of a power network until it's finished. One
hit of the axe takes a machine's blueprint down and drops what was in it. Costs: `RAFT_COST` (src/vehicles.js) and
`PIECES[..].craft`, mirrored in relay/worker.js. Rafts draw by part (each part belongs to a material), machines by how
many of their triangles are solid.

**Carrying rafts** (Dec 20). Ops on `veh`: `carry` { on } marks who has it (in memory only; everyone else sees it over
the carrier's head and can't board, move or take it apart), `place` { p, yaw, land } puts it down, `upgrade` puts a sail
blueprint on a finished raft (it can still be boarded meanwhile), `del` takes it apart and returns the materials. If the
carrier leaves or dies it lies where it was. A raft floats where `Vehicles.blocked` is false (the same test as paddling);
anywhere else it lies on the ground (`land: 1`), tilted to the slope. `raft` and `sailraft` items from before can still be
put down from the crafting menu.

## Archipelago and travel
- World about 1.5 × 1.5 km of ocean to start (can grow), with 6–8 islands. Chunks stream in around each player; distant islands show as low-detail silhouettes.
- Each island has its own look, dangers and resources, so travel is necessary:

| Island | Character | Key resources |
|---|---|---|
| Home island (start) | Beach, palms, small hill, a stream | Driftwood, palm wood, fibre, stone, coconuts, crabs |
| Jungle island | Dense, dark, more wildlife | Hardwood, bamboo, vines (rope), fruit |
| Rocky isle | Cliffs, seabird colonies | Stone, iron ore, eggs |
| Mangrove swamp | Shallow, foggy, slow to move through | Clay, resin/tar (needed to seal boats), herbs |
| Coral atoll | Reef and lagoon, diving | Coral (lime), pearls, fish, a sunken wreck |
| Wreck sandbars | Tiny islets, exposed to storms | Salvaged metal, nails, cloth (sails), rare parts |
| Volcano island | Caves, lava, creature nests | Obsidian, sulfur, gold/rare ore, escape parts |
| Ruins island (optional) | Old stone ruins, puzzles | Cut stone, radio parts |

- **Resource chains force sailing:** sails need cloth from the wrecks, sealed hulls need resin from the mangroves, metal tools need ore from the rocky isle, the escape needs parts from the most dangerous islands.
- **Ways to travel:**
  - Swimming: limited by stamina; sharks in deep water; can dive for reef loot.
  - **Starter raft:** a craftable ready-made raft with paddles, so the second island is reachable early.
  - **Player-built boats:** place a *hull core* piece and build on it with the normal snapping pieces. Floating pieces (logs, barrels, sealed panels) give buoyancy, paddles/sails/rudder give control. Sails use the wind from the weather system. Storms make crossings risky.
  - Rope bridges and zip-lines between nearby islets.
  - A map table that fills in as islands are explored.
- **Feasibility (honest):** player-built boats are the riskiest feature. A moving build with friends standing on it needs the boat to be simulated by one client (the driver), positions sent 10–20 times a second, and players aboard stored relative to the boat. Doable, but it's its own milestone with a size cap (e.g. ~300 pieces per boat). The starter raft guarantees travel works even if custom boats take longer.

## Survival, creatures, raids (from the first plan, still valid)
- Health, hunger, thirst, cooking, sleeping.
- Night creatures; **raids** that path-find to the weakest point of a base and attack the piece blocking their path with the least health. Enemy types: diggers (tunnel under walls), climbers, flyers during storms, swimmers that attack boats.
- Combat with feel: light/heavy swing, block, dodge, bow, thrown spear.
- Island pressure: storms that damage exposed builds, tides that flood low ground, a rumbling volcano.
- Later: seasons by day count (dry season, monsoon), proximity voice chat (WebRTC), walkie-talkies built from parts.

## Story: the Rafflesia draught (built Dec 2026)

**Premise.** You wash up from the wreck of Dr Mara Ellison's plant-collecting ship, the *Wardian*. Her diary is the
The Helper (H; it was on I until Dec 23): a letter, a page per rare plant (a clue and a faded sketch until you find it, then her notes), the draught,
and after it the field notes (the old survival guide). The sea-folk turned hostile after a Rafflesia was taken from
the jungle; a draught of all six rare plants can settle it (src/story.js has the species, the text and the spots).

**The six and their catches** (one per island; plants regrow 45 minutes after picking, like everything else):
- Jungle Island: wild *Rafflesia arnoldii*. Each one is a closed bud most days and opens one day in three (a hash of
  its id and the in-game day). Picking a bloom gives the specimen (once; you need one).
- Mangrove Swamp: ghost orchid on the mangrove trunks. Nearly invisible by day, glows at night.
- Volcano Island: silversword, 4 on the cinder slopes high up (50-86% of the peak).
- Rocky Isle: Brighamia, 3 on steep sea cliffs. Click to hand-pollinate (kept per player in the save); half a game day
  (10 min) later the seed pod is ripe.
- Coral Atoll: moonflower, 6 on the dunes. Shut by day, open at night.
- Wreck Islets: Middlemist's Red. Mara's Wardian case broke on the rocks, and the cuttings took root as a camellia bush on
  each wreck islet, among the coconut crabs. Gather it with the axe (no more digging for a buried case).

**Night creatures: conch maidens** (replaced the spider crawlers; internally still type `crawler`, the Matriarch is
`brute`). A woman's body in a spiral conch on six spider-crab legs (src/conch.js: the shell is a tube coiled down a
logarithmic helix with knobs, zigzag bands, a flared lip and a pink inside; static parts are merged, ~43 meshes each). Blows land at 60% while she walks; a hit makes her
shut her shell for a moment (15%); before she strikes she opens and sings (160%). Traps ignore the shell. Fire keeps
them off. The Matriarch leads raids. Health 45 / 160.

**Getting round buildings** (src/nav.js, Dec 20). Before: only a creature's middle point was tested against walls, so
bodies sank into them; a step at a low frame rate (15 cm) was longer than a wall is thick (10 cm), so some came through;
and there was no path finding, so they pushed at a wall for good. Now a walker is an upright cylinder (0.45 m, the
Matriarch 0.75) that is pushed out of pieces and posts and slides along them, in moves of at most 10 cm; `unstick` frees
one that something was built on. When the straight way is blocked for a quarter of a second, `navigate` starts an A*
search on a 0.5 m grid (stairs, steps up to 0.65 m, drops to 1.4 m; 140 spots a tick shared by everyone, at most 2600).
With a path they walk it, slowing for corners; with none they prowl between spots the search reached and look again every
few seconds, or at once when something is built, broken or opened. Strikes need a clear line (windows and half walls
don't block it). Raiders still go straight and smash what stops them; kept from you by height, they go for the nearest
wall or post. One shut in at dawn is gone after 8 s. Predators use the same code while they chase.

**Tougher nights with plants** (Denis's addition). Each player's specimen count is sent with their position. They
come for whoever carries the most (counted as up to 15 m nearer per specimen, seen from 8 m further per specimen),
more spawn (3 + 1 per specimen near you), raids come for a camp of 6 pieces instead of 12 and more often, with one
more raider per specimen. If they kill you, they take back the specimen you found last (it grows again where it was).
Dying any other way doesn't cost specimens.

**Ending: your choice.** All six at a campfire (Tab: The draught), then choose. The server keeps the first choice for
the world (meta table) and tells everyone; joining later gets it in the welcome message.
- *The Accord*: the maidens can't be hurt and don't attack, wander the beaches at night, sing (a softer chord) and
  go back to sea at dawn. No raids.
- *The Bane*: the sea-folk sink away and no more come, and the rays, turtles, dolphins, whales and the fish school go
  with them. No raids. The sea is empty.
Either way the draught page of the diary shows the epilogue and who brewed it.

## Camp life: fire, fishing, birds, the chest (built Dec 2026)

- **Fire.** Campfires are placed cold (`rec.f` = when the fire burns out, 0/missing = out; the server keeps it, op
  `fire`). Lighting is a two-stage mini-game (src/camp.js): the bow drill (A/D in turn; 0.09-0.75 s between strokes
  builds heat, repeating a key or rushing slips), then the ember (hold Space to blow; keep the glow in a band for 2.2 s;
  over 100 or down to 0 fails and costs the fibre tinder). Fire-starting skill 0..10 (+1 per fire, +0.25 per failure)
  gives more heat per stroke, slower cooling and a wider band. 5 min on lighting, wood adds 2.5-4 min, max 16. Only lit
  fires cook, light, and repel the sea-folk. Torches light only at a burning fire and burn 10 min while on. Note: fires
  in worlds from before this change start out cold.
- **Fishing.** Rod in slot 3 (press 3 again to swap with the spear). Cast to open water (<16 m, >0.5 m deep); bite after
  3-11 s (longer in the shallows, shorter at dawn/dusk and with feathers as a lure), 0-2 nibbles before it; the strike
  window is 0.75 s + 0.06 s per skill level. Reeling: hold to wind in (tension rises with the fish's pull, which comes in
  bursts), release to ease off; 100% tension snaps the line. 18-35% of fish are big (two fish, pulls harder). Fishing
  skill +0.5 per fish (+0.75 big). The line is only shown to the angler.
- **Traps.** Fish trap (on the sea floor, 0.3-3.5 m of water) catches one fish per 4 min, holds 3; bird trap (on land)
  one bird per 6 min, holds 1. `rec.c` is when it was last emptied; the server counts the catch (op `collect`), so it
  works while everyone is away and can't be cheated.
- **Birds.** Host-run creatures (like crabs): junglefowl (woods; run), pigeons (rocks, hills; fly), sandpipers (beaches;
  fly). Startled within 4.5-6.5 m; fliers land 18-32 m away. Loot: raw bird + feathers.
- **Chest.** `rec.items` on the piece; op `chest` { k, n } puts in (n > 0) or takes out (n < 0, only what's there),
  at most 40 kinds. A chest with anything in it can't be taken down.
- **Compost.** A compost heap piece stores `lv` (leaves rotting), `cp` (compost ready) and `c` (when the clock started).
  Every 2 min, 3 leaves become 1 compost (max 30 leaves, 20 compost), settled by the server on op `compost` / `collect`,
  so it works while everyone is away. Leaves come from gathering palms, jungle trees, bushes, mangroves, bananas, ferns.
  Garden beds cost 4 palm + 2 compost. (Not `q`/`r`: `q` is the piece's rotation.)
- **Smooth shading (Dec 2026).** Flat shading is off everywhere; terrain normals get two extra averaging passes;
  vegetation keeps hard edges only past 80° (`creaseNormals`); rocks and creatures use finer polyhedra; predators use
  rounded boxes.

## Predators (built Dec 2026)

One per island type, plus sharks and vipers (src/predators.js, run by the host like the other creatures):
crocodile (mangrove; swims 5.2 m/s, walks 4.6 charging; armour 0.7), Komodo dragon (jungle; 5.3; venom 1.2/s for 10 s),
wild boar (rocky; 6.4 charge, tires after 9 s), cassowary (volcano; 8.2, tires after 7 s), hammerhead / tiger shark
(sea: up to 7 within 80 m round the atoll, 2 round sandbars, 1 near anyone swimming elsewhere; only hunt swimmers),
coconut crab (wreck; slow, armour 0.75), pit viper (any island, rare; venom 2.5/s for 15 s). Home Island: vipers only.
For comparison the player walks 4.5, sprints 7.2, swims 2.8/4.2.

Each roams near where it appeared. Aggro when someone comes within `aggro` m (not on a raft; not beside a lit fire).
It gives up when the target has been more than `lose` m away for `loseT` s, after `chaseMax` s (rests 6 s), beyond
`leash` m from home, or when the target reaches a lit fire, then walks home. Being hit provokes it. The strike is a
lunge (it keeps moving during the wind-up), so walking away isn't enough but sprinting is. Spikes and fire traps hurt
land predators. Venom: poison ticks until it wears off; salve (F; it was H until Dec 23) or tea (0) cures. Loot: raw meat (Roast meat, 45).


- **Client:** Three.js + Vite. Terrain chunks 16×16×64 meshed in a Web Worker (surface nets). Pieces as instanced meshes. Bigfoot post-processing and quality presets.
- **Server:** one Durable Object per world:
  - The authority for the world: orders and validates edits, sends the world to joining players.
  - SQLite tables: `terrain_chunks` (one row per edited chunk, a compressed diff blob), `pieces` (id, type, material, length, position, rotation, health, connections, boat id), `boats` (last parked position), `players` (inventory, spawn point).
  - Batch writes: dirty chunks flushed every few seconds; boats saved when parked or every ~30 s, never every frame.
- **Host client** (as in Bigfoot, with host migration) runs creatures, raids, structural-collapse checks and sends the results as edits.
- **Free-tier budget:** Workers Free allows 100,000 SQLite rows written and 5 million rows read per day, and 5 GB of storage per account in total. A busy evening of building is a few thousand writes, so a group fits easily if writes stay batched. Also check how WebSocket messages count towards the 100,000 Worker requests per day.

## Diving, salvage and electricity (built Dec 2026)

- **Loot** is vegetation (ids, the server's `cut` table, back after 45 min): `lootbox` on beaches (y 0.7-2.6), `seachest`
  on the sea floor near islands (y -2.5 to -16; more round the Wreck Islets), `cargo` and `locker` in the sunken tender.
  These are added in their own pass at the end of each cell, so older item ids don't move. The opener rolls the contents
  (src/diving.js `rollLoot`); the server only makes sure each box opens once.
- **The sunken tender:** fixed per world, on the slope 9-13.5 m deep off the biggest Wreck Islet (`tenderSite`). Its
  dive locker gives a dive set to anyone who doesn't carry one (so one per player); 4 machinery crates (2 parts + 2 copper).
- **Dive set:** `inv.scuba`, tank air saved per player (`tank`, 0-180 s). Underwater with air you breathe from the tank and
  hover at your depth (`player.neutral`); fins x1.5 swim and dive speed; mask: underwater fog 62 m instead of 30.
- **Fish:** reef fish (1 raw fish), snapper (2; shy: darts at 4.8 m), grouper (3; slow, 20 hp, 6-19 m deep). Not
  sprinting halves the distance they keep (`quiet`, sent with your position). Each swims at its own depth.
- **Speargun:** slot 3 again swaps spear/speargun (`spearGun`). Bolts fly 22 m/s underwater with drag (about 15 m), 30 m/s
  with gravity in air, 30 damage; the shooter's game hits creatures (host applies damage), friends see the bolt. Spent
  bolts sink and are picked up by touching them (10 min).
- **Electricity:** pieces with `elec` (windmill = source, battery = store, compressor = use, lamp = light, cable). Pieces
  that touch (the building adjacency) are wired; a network is a connected group (`Power.rebuild` on every build change).
  Wind is a smooth function of the world clock (sum of slow sines; below 0.12 it's calm), the same for everyone, so no
  messages are needed for it. Windmill output = wind x (1 + height/30, 0.8-1.6) units/s. Battery: `rec.e` charge as of
  `rec.c`; anyone works out its charge now by stepping the network forward in 10 s steps (production shared between its
  batteries, lamps drawing 0.05/s each at night), up to 6 h back. The compressor draws up to 2 units/s (wind first, then
  batteries); 1 unit = 2 s of air. Drawn charge is written back every 2 s (op `power`, server checks 0-200 and the time).
  Cable is laid like furniture but keeps coming while you have some (`repeat`); machines have a copper terminal to snap
  to. Machines are always metal and drawn plain (no plates). Lamp lights are only created once a lamp lights up.
- **Quest trail** (src/quests.js): 28 steps, each with a how-to (keys, recipes), a check (world state, your pack, or
  counters of what you did since the step began) and an optional marker target. Shared per world: the server keeps
  `meta.quest = { s }`, accepts `{ t: 'quest', s }` only for the current step and moves everyone on.

## Milestones
1. ✅ **Islands you can walk and dig** (done, Dec 2026): Home Island, Jungle Island, Rocky Isle and two sandbars from a seed (the world code), smooth voxel terrain with cube digging, ocean with shallows and surf, day/night, walking, swimming, diving, dig and fill, map. Multiplayer: see friends, shared digging, and digging is already **saved in the Durable Object** (pulled forward from milestone 2). Not yet: saved player positions (everyone spawns on the home beach), trees can't be cut, sound is basic.
2. ✅ **Snap building core** (done, Dec 2026): plank, beam, pole, floor (boards), wall (boards), triangle; three wood colours; snap points and snap lines (0.25 m steps), turn/tilt/twist in 15° (or 5°/45°/90°) steps, cut to length 0.5–4 m, choosable joint point, green/red ghost, remove, copy a piece (middle click). You can stand on pieces and walls block you. Shared live and saved in the Durable Object (one row per piece, 30,000 pieces per world). How snapping works: pieces join at their core (centre line / centre plane), so joints always line up and thicknesses overlap at the joint; with nothing to snap to, a piece rests on the surface you aim at. Not yet: free placement mode without snapping, copy/paste/mirror/blueprints (milestone 6), structural support (milestone 5), building costs resources (milestone 3).
   ✅ **Pulled forward (Dec 2026):** axe gathering (palm wood, hardwood, stone, driftwood pickups; trees regrow after 45 min, shared and saved), building costs wood (refunded on removal), soil from digging pays for filling, saved player position and inventory per world (by name), structural support with collapses (from milestone 5), and the plank-on-floor fix (pieces snapped to the middle of a panel rest on top of it).
3. ✅ **Gathering and crafting** (done, Dec 2026): inventory, hotbar, axe gathering, crafting menu (rope, torch, workbench, raft, sail raft, iron axe, iron shovel), rafts for up to 4 players (driver simulates, seats handed out by the server, saved where left), torches with shared light, and the full archipelago: Mangrove Swamp (resin), Coral Atoll, Wreck Islets (cloth and scrap from crates, a shipwreck), Volcano Island (obsidian, iron, glowing crater) added in open sea so existing worlds keep their terrain. Resin and obsidian have no recipe yet (boats and the escape will use them).
   ✅ **Body (Dec 2026):** `src/survival.js`. Air temperature (24 °C night, ~32 °C midday, cooler up high) and felt
   temperature (+10 × sun height in the sun; shade = a piece, the terrain or a tree crown between you and the sun; −7 in
   the water; +5 by a fire). Heat 0-100 rises above 33 °C felt (0.065/s per degree, +3 running) and falls below it; at 100:
   −1.5 hp/s, no running. Water 0-100 over 18 min (it was 30 until Dec 24, 2026; always quicker than food's 45) (×1 + heat/100, running more; 0 drinks: coconut +30, boiled water +40,
   tea +25; coconuts and boiled water leave a shell; Boil water = shell at a fire). Energy over 40 min awake (running
   ×1.6); sleep: 7 hours pass (Dec 25, 2026, below); while waiting for others, bed 30 s / ground (Z) 70 s to full, lying still, screen dark; at 0 you pass out; damage from outside
   wakes you. Saved with the player (water, energy, heat). Coconuts: ~35% of palms get 1-3 (`palm.nuts`, items appended
   last in the cell so other ids stay put), E on the palm sends a gather per coconut, they fall and drop under the crown;
   a felled palm drops the ones still on it.
   **Wiping worlds:** `WORLD_EPOCH` in relay/worker.js. Each world stores the epoch it was made in (`meta.epoch`); one from
   an older epoch is emptied (every table) the first time it's opened. Bumped to 2 in December 2026 (all worlds reset).
4. ✅ **Survival** (done, Dec 2026): health, hunger (45 min), air underwater, fall damage; coconuts, crabs and fish, cooking at a campfire; bandages (resin); crawlers that climb out of the sea at night (or out of the undergrowth inland), hunt players, avoid campfires, are stopped by walls and go back to sea at dawn; spear and obsidian spear (the axe works too); beds set where you wake up; death costs half your resources (tools kept). Creatures run on the host's game with host migration; hits go to the host, bites to the bitten player. Not yet: thirst, sleeping through the night, ranged weapons (bow, thrown spear), blocking/dodging, more creature types (diggers, climbers, flyers).
5. ✅ **Raids and defence** (done, Dec 2026): material tiers with health (driftwood 80 < palm 120 < hardwood 180 < stone 300 < metal 500; damaged pieces darken), doors and gates (a door is cut to length, E opens it, shared), spike and fire traps that wear out, Shift+click repair (costs the missing share of the piece), and night raids: on some nights, a base of 12+ pieces gets 3–10 crawlers led by a brute. They spawn out beyond the base's weakest upright piece (lowest health, then nearest), walk to it and smash it, smash any piece in their way, then go for the player. Damage is reported by the host only and the server only lets health go down (repair only up); a piece at 0 health is removed and whatever it held collapses. Structural support was already done. Honest note: "path-find to the weakest point" is done as steering to the weakest piece plus breaking whatever blocks them, not a full navmesh; it behaves the same for bases on open ground, but raiders can get stuck on cliffs. Not yet: diggers and climbers.
   ✅ **Nature pass (Dec 2026):** flowers (hibiscus, frangipani, wildflowers, morning glory), ferns, banana plants (food), glowing mushrooms at night, orchids on some jungle trees, and a rare **Rafflesia** (a few per world, deep in the jungle; picking one is announced). Reefs with coral, seagrass and starfish. Local wildlife on each player's own game (not shared, costs no network): gulls and frigatebirds, hornbills over the jungle, manta and spotted eagle rays, sea turtles, a reef fish school, dolphins jumping, a rare whale breach, butterflies by day, fireflies at night; crickets and birdsong.
   ✅ **Gardening and the survival guide (Dec 2026):** garden beds (2 m × 2 m, four spots, on the ground or on floors and roofs); 13 plants grown from things you gather (coconut → palm, tree seed → hardwood tree, mangrove seedling, banana sucker, bush cutting → berry bush, hibiscus, frangipani, fern, glow mushrooms, wildflowers, morning glory, orchid, Rafflesia). Trees, bananas, berry bushes and the Rafflesia can also go straight into the ground (P). Growth runs on the world clock, so gardens grow while nobody plays, and nothing is sent while they grow: the server stores each plant with the time it was planted. Harvests are ripe-only (checked by the server); perennials fruit again in half the time, trees are felled. The Rafflesia must grow next to a hardwood tree and mangroves on the shore. New produce: berries, mushrooms, hibiscus tea (heals), herbal salve (F, +60). The survival guide (now the Helper, H) is a book with nine pages whose tables are built from the game's own data. Not plantable: coral, seagrass, grass.
   ✅ **Graphics detail pass (Dec 2026):** still simple low-poly, but the ground has small-scale detail drawn in the shader (no textures): grass gets blade strokes, sunny and lush patches and the odd clover speck; sand gets round grains, wind ripples and tiny pebbles and shells; rock gets cracks, speckles, moss and layers on cliffs; soil gets clods, stones and roots. Faces of dug or filled cubes (which lie exactly on the half-metre grid) are shown as soil with outlined edges, so blocks are easy to read. 3D ground details near the player: denser grass, low weeds and clover, dune grass on the beaches, pebbles, shells, fallen leaves and twigs (made only for nearby cells, so far-away islands cost nothing). Every tree, bush, rock and tuft gets a slightly different shade. Building pieces show wood grain, board seams and knots; stone shows bricks; metal shows riveted plates (stone and metal pieces are solid, without the gaps between wooden boards). Fine detail fades with distance so it doesn't shimmer.
6. **Player-built boats** (hull core, floats, sails, rudder), rope bridges, zip-lines, blueprints, copy/paste/mirror.
7. **Escape project**, storms/tides/volcano, then voice chat, polish, performance presets.

## Decisions log
- Digging: cubes once dug, half-cubes on slopes (Dec 2026). Then removed entirely (Dec 2026); compost replaces soil for gardens.
- Default rotation step when placing pieces: 15° (Dec 2026).
- Dec 25, 2026: the music is now four recordings Denis picked from 22 samples (7, 11, 12 by day, 15 at night; the nylon
  ones, 17 to 22, sounded "underwater" to him): `public/music/*.mp3`, 128 kbit/s, 2.8 MB in all, each fetched when first
  needed. `src/music.js` only plays them: 30 to 70 s of silence after a day piece, 45 to 100 s at night, gone when
  something that bites is within 28 m. Their synthesis (Karplus-Strong ronroco, tremolo as one re-brushed string) is kept
  in tools/music. This replaces the music made in code described below.
- Dec 25, 2026: sleeping moves time. The world clock is `Date.now() + skip`, kept by the server (`World.now()`, meta
  `skip`) and used for everything that grows, burns, catches, charges or grows back; real time is used only for rate
  limits and saves. A client says `sleep on` once it has dropped off (3 s) and nothing is after it (`Game.sleepThreat`:
  a raid in the last 2 minutes, or a creature that bites within 14 m with no wall between and, for sea-folk, no fire).
  When every connected player who has sent something in the last 20 s is asleep, `World.checkSleep` adds 7 hours of the
  clock to `skip` (252 s of night, 420 s of day, or a mix: src/clock.js `msAhead`), tells everyone (`time`) and moves
  dropped things' timestamps along so they don't rot. Why everyone and not a majority: a jump into the night, with your
  fire burnt out, shouldn't happen to someone who's awake and out exploring. Sleepers pay water and food for the hours
  (never below 8), a bed gives full energy and health, the ground +65 and +50. Sleep is allowed at night, when energy is
  90 or less, or when someone else is already asleep.
- Dec 24, 2026: ambient music made in code (src/music.js): a plucked string with doubled strings in the spirit of the
  Andean ronroco (Karplus-Strong), original phrases from eight motifs in D minor with rests, slides and tremolo, a quiet
  drone and a long reverb; 15 to 40 s of silence between phrases by day, 28 to 68 at night (an octave lower); it fades
  out while something that bites is within 28 m, is muffled underwater, and has its own Music volume (Settings).
  The hand is now a forearm ending in a smooth oval. Fuller forests and living fossils: a new placement pass appended
  last in each cell (ids of older items unchanged) adds hardwood trees, bushes, banana plants and ferns on Jungle
  Island, tree ferns, cycads and Cook pines (Araucaria columnaris, about 16 to 25 m), and big boulders (3 to 9 m wide)
  that the player and creatures can't walk through (nav.js solids). Cook pine: 8 hits, 18 hardwood; tree fern: 3 hits,
  fibre, ferns and palm wood; cycad: 2 hits, fibre and leaves. Water now empties in 18 minutes (food 45).
- Standing on rafts (Dec 23, 2026): a raft's deck is ground you can walk and jump on (Vehicles.deckUnder, used by the
  player's ground check like a floor), and its mast is a collider. From the water, Space next to a raft pulls you up
  onto the deck (Vehicles.boardFrom, Player.climbAboard). Standing on one, you move and turn with it each frame
  (Game.rideAlong, from how far it moved since last frame), whoever paddles it. E sits you down; E again stands you up
  on the deck where you sat (it used to drop you into the sea beside it).
- Graphics (Dec 23, 2026): soft-edged shadows that let some sky light in (shadow.radius 2.5, intensity 0.8); wet,
  darker sand just above the sea and a sea floor that takes on the water's colour with depth (src/shaders.js), so the
  shallows read clearer; leaves and grass vary in colour plant to plant, their shaded sides get more fill light, and
  they glow when you look towards the sun through them (patchFoliage). A new first-person hand: back of the hand up,
  three-jointed fingers loosely curled, a tucked thumb, nails, a rolled sleeve.
- Inventory (Dec 23, 2026): the resource list at the top left of the screen is gone. I opens an inventory panel
  (src/inventory.js): every item in one of nine groups, the building materials always shown, a details line on what
  each thing does and which recipes use it, and a click on food, a drink or medicine uses that one (eat(k), drink(k),
  bandage(k)). What you pick up shows for 3.5 s above the right end of the hotbar (Hud.pickup, from the change in the
  inventory each frame; loading a save doesn't count), which replaced the "+2 driftwood" toasts. The book moved from I
  to H and is called the Helper; healing moved from H to F (free since eating went to 9).

## Lessons learned from the Bigfoot build (avoid repeating)
- Cloudflare build runs `npm ci`: keep `package-lock.json` in sync (pin `@types/node@^22` as a devDependency; vite and wrangler deps conflict otherwise).
- Worker `name` in `wrangler.jsonc` must match the Cloudflare project name (it defaults to the repo name).
- Durable Objects on the free plan must be SQLite-backed (`new_sqlite_classes` migration).
- Custom textures sampled in patched Lambert shaders broke shadow receiving; compute detail noise in the shader instead.
- Use the exact rendered terrain height for feet/decals, not a smooth approximation.
- Watch draw calls: merge static meshes, instance repeated objects. Aim for under ~300 calls on High.
- Testing: Playwright + headless Chrome with SwiftShader, debug hooks (`?debug&noloop`, `window.__step`, `window.__game`), multi-page tests through `wrangler dev`. Local loopback messages are delivered on a microtask, so read results in a separate `evaluate` call.
- Colours set via hex in three.js are converted to linear: night scenes need much brighter base colours/ambient than expected; check screenshots for both day and night.
