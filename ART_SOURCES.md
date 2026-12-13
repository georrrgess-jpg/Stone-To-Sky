# Stone to Sky · art sources

All generated art was made with the Higgsfield connector, model **nano_banana_3** (Nano Banana 3), 16:9, resolution **2k** (2720 × 1530 PNG), 0.75 credits per image. Reference inputs were the supplied concept art and two approved test results. Nothing was purchased; no subscription was started.

- Credits at start: 15.8 · spent: 15.75 (21 images × 0.75) · remaining: **0.05**
- One paid retry (Stone Age background). No other retries.
- Post-processing: `tools/art/process.py` (resize to 2048 px wide, alpha-clean, slice by connected components, shelf-pack, WebP export, sprite rects, water masks).

## Reference inputs

| Short name | Higgsfield media / job id | What it is |
|---|---|---|
| REF_MILL | e18342ee-379a-4af5-9bbf-7e59a1864fae | `Art/07_Mill_Creek.png` |
| REF_CAMP | ff0b093b-e6b2-425b-81df-ef44f0bd3336 | `Art/06_River_Camp.png` |
| REF_SKY | 9e6e8b5c-2d7d-4b6d-a18d-6077d450e8a1 | `Art/08_Sky_City.png` |
| REF_TOWERS | ab1f4c53-9f5e-4b58-8afc-ce6ad9d912d4 | `Art/02_Towers.png` |
| SHEET_MIDDLE | 4dc01761-5c72-41f6-9d0e-e32a385db781 | approved Middle Ages tower sheet (test job) |
| BG_MIDDLE | 319bee98-00ce-4288-be9b-771b9a38fd85 | approved clean Middle Ages background (test job) |

## Generated assets

| # | Output file | Kind | Job id | References | Credits |
|---|---|---|---|---|---|
| 1 | assets/bg/middle.webp | background (test) | 319bee98-00ce-4288-be9b-771b9a38fd85 | REF_MILL | 0.75 |
| 2 | assets/towers/middle.webp | tower sheet (test) | 4dc01761-5c72-41f6-9d0e-e32a385db781 | REF_TOWERS, REF_MILL | 0.75 |
| 3 | assets/towers/stone.webp | tower sheet | ca695aa8-1874-457b-9abc-754a8d258166 | SHEET_MIDDLE, REF_CAMP | 0.75 |
| 4 | assets/towers/bronze.webp | tower sheet | c7bcc2bd-6ed9-4f44-87ae-e4fe60bfc1fe | SHEET_MIDDLE | 0.75 |
| 5 | assets/towers/ancient.webp | tower sheet | 0de510eb-6d25-43cc-a825-cc5c4f991b0d | SHEET_MIDDLE | 0.75 |
| 6 | assets/towers/sail.webp | tower sheet | 08b5af7c-476d-49c6-b983-efeae0eaeae4 | SHEET_MIDDLE | 0.75 |
| 7 | assets/towers/steam.webp | tower sheet | 6c46784f-901a-428d-9daf-018386d74a59 | SHEET_MIDDLE | 0.75 |
| 8 | assets/towers/modern.webp | tower sheet | 2abde5b6-40cc-4707-ba5d-971c3340986c | SHEET_MIDDLE | 0.75 |
| 9 | assets/towers/future.webp | tower sheet | b7221fdd-a52b-458a-b0d9-7af5c836738a | SHEET_MIDDLE, REF_SKY | 0.75 |
| 10 | (not shipped: river, bridge and gate drifted) | background, stone v1 | 91cd5086-b255-44c8-bb6c-4276fa7bdab3 | BG_MIDDLE, REF_CAMP | 0.75 |
| 11 | assets/bg/stone.webp | background, stone v2 (retry) | 2d2888bc-6afa-4ea5-a870-b3881ca00c44 | BG_MIDDLE | 0.75 |
| 12 | assets/bg/bronze.webp | background | 5eae9115-087f-4bdd-aaec-ec4fc5d6e16c | BG_MIDDLE | 0.75 |
| 13 | assets/bg/ancient.webp | background | 9d9acf3d-843b-492f-85ea-747a62c2bc4e | BG_MIDDLE | 0.75 |
| 14 | assets/bg/sail.webp | background | 4ced0fb8-c01b-4ad3-a962-f00ade5648c9 | BG_MIDDLE | 0.75 |
| 15 | assets/bg/steam.webp | background | 2446cfa4-6115-45d1-bd1c-f4a3f1247ca4 | BG_MIDDLE | 0.75 |
| 16 | assets/bg/modern.webp | background | 274deac7-4bf5-433a-bf73-76a250a97a65 | BG_MIDDLE | 0.75 |
| 17 | assets/bg/future.webp | background | 4fb2c981-32b9-4fe0-8b55-f7fd1da65c0c | BG_MIDDLE, REF_SKY | 0.75 |
| 18 | assets/items/stone_bronze.webp | cosmetic sheet | 9bff258f-43f7-459e-ae30-e97add9d9e74 | SHEET_MIDDLE | 0.75 |
| 19 | assets/items/ancient_middle.webp | cosmetic sheet | cc4ef104-e16e-463c-a955-8eaadfe0f5e3 | SHEET_MIDDLE | 0.75 |
| 20 | assets/items/sail_steam.webp | cosmetic sheet | a70063cc-a32d-44ca-990b-8c8c2e111c8c | SHEET_MIDDLE | 0.75 |
| 21 | assets/items/modern_future.webp | cosmetic sheet | c610fce1-542e-4a55-9aca-0c39ec46b4cb | SHEET_MIDDLE | 0.75 |

Tower sheets and cosmetic sheets were requested with `background: transparent`, `output_format: png`.

## Alignment check (water mask IoU against the Middle Ages background, 200 × 113 grid)

| stone | bronze | ancient | middle | sail | steam | modern | future |
|---|---|---|---|---|---|---|---|
| 0.916 | 0.917 | 0.946 | 1.000 | 0.935 | 0.952 | 0.945 | 0.830 |

The rejected Stone Age v1 redrew the river and rapids, moved the bridge about 190 px left and 90 px down and the gate about 300 px left (at 2048 px width), and added dirt paths.

## Prompts

### 1 · Middle Ages background (test)

> Edit this game screenshot into a clean empty battlefield background for a tower defense game. Remove every user interface element (top bar, text, numbers, bottom tower cards, the upgrade panel at lower right). Remove every tower, siege engine, catapult, hoist, soldier, enemy, cart, horse, fire, dotted yellow line and gear icon. Remove ALL dirt roads and paths and replace them with continuous natural grass meadow with soft variations, small wildflowers and a few low bushes, so the whole left and lower part is open walkable meadow. Keep exactly as they are: the turquoise river and its course, the grey cliffs and bluff, the carved standing stone, the half-timbered mill with the water wheel, the walled medieval town with red roofs, the town gate at the right edge, the stone bridge, the orchard and wheat field corners. Naturally extend the landscape into areas that were covered by interface. Same hand-painted cartoon style, same warm sunlight, same bold dark plum outlines, same camera angle. No text, no people, no roads.

### 2 · Middle Ages tower sheet (test)

> Game asset sprite sheet for a 2D medieval tower defense game, drawn in exactly the art style of the reference images: hand-painted cartoon, bold dark plum outlines, warm sunlight from the upper left, cream stone blocks, red tile roofs, red and yellow chevron banners, three-quarter top-down view. Transparent background. A strict even grid of 5 columns and 3 rows: 15 separate objects, each centered in its own cell with clear empty space around it, nothing overlapping or touching, nothing cropped, all at the same scale and same viewing angle, each standing on a small tuft of grass. No text, no labels, no numbers, no frames, no grid lines, no drop shadows.
>
> ROW 1, the basic buildings: (1) Archer Tower: short round stone tower with a red cloth canopy and two archers, like the reference. (2) Gatehouse: small square stone gatehouse with an arched doorway, battlements and a red flag. (3) Tar Pit: wooden hoist frame with a black iron cauldron hanging from a rope, tar dripping. (4) Catapult: wooden counterweight trebuchet on a low stone platform with a stone block in its sling. (5) Water Mill: half-timbered mill house with red roof and a big wooden water wheel with splashing water.
>
> ROW 2, upgraded version A of the building directly above: (1) Double Deck: the archer tower grown taller with two stacked archer decks, each with its own red canopy and two archers. (2) Extra Guards: the gatehouse widened with a second small tower and four guards with red-yellow shields standing in front. (3) Slow Burn: the tar hoist with a burning brazier and flames under a glowing cauldron. (4) Big Hit: a much larger heavy trebuchet with iron bands and one huge boulder. (5) a wide stone town gate with closed wooden doors, two flanking towers and chevron banners.
>
> ROW 3, upgraded version B of the building in row 1: (1) Power Shot: the stone tower with a peaked red tile roof on wooden beams and one big ballista crossbow with a single archer. (2) Quick Return: the gatehouse with a tall signal mast, blue pennants and a horn blower on top. (3) Wide Pool: a wide double hoist with two cauldrons hanging side by side. (4) Stone Rain: a catapult with a wide basket full of many small stones. (5) Golden Mill: a small landmark mill with a gilded golden water wheel, red roof, bright water spray and a tiny bell on a little island of grass and rocks.

### 3–9 · Tower sheets for the other seven eras

Each prompt is the skeleton below with the era's fields filled in, followed by the era's three ROW paragraphs.

Skeleton:

> Game asset sprite sheet for a 2D {GAME} tower defense game. Use the {FIRST}reference image (a finished sprite sheet) for the grid layout, object scale, outline weight and rendering style: hand-painted cartoon, bold dark plum outlines, warm sunlight from the upper left, three-quarter top-down view. {SECOND_REF}Transparent background. A strict even grid of 5 columns and 3 rows: 15 separate objects, each centered in its own cell with clear empty space around it, nothing overlapping or touching, nothing cropped, all at the same scale and viewing angle, each standing on {BASE}. {NO_TEXT}, no labels, no numbers, no frames, no grid lines, no drop shadows. {TONE} Materials: {MATERIALS}.

Fields (`{FIRST}` is "first " only where a second reference is used; `{NO_TEXT}` is "No text" except modern, which is "No text, no letters"):

| Era | {GAME} | {SECOND_REF} | {BASE} | {TONE} | {MATERIALS} |
|---|---|---|---|---|---|
| stone | Stone Age | The second reference image shows the Stone Age towers and crews; the towers here must match those designs. | a small tuft of grass | Friendly non-gory tone; crews are small cartoon people. | lashed timber, rope, hide, thatch, painted red spiral target shields |
| bronze | Bronze Age | — | a small tuft of grass | Friendly non-gory tone; crews are small cartoon people. | sun-dried mudbrick, reeds, bronze fittings, blue-and-ochre paint, striped linen awnings |
| ancient | ancient classical (Roman-like) | — | a small tuft of grass | Friendly non-gory tone; crews are small cartoon people. | white stone, red roof tiles, columns, red-and-gold standards |
| sail | Age of Sail (1650s harbor town) | — | a small tuft of grass or dock planks | Friendly non-gory tone; crews are small cartoon people. | timber and brick, navy blue and brass, canvas, lanterns |
| steam | Steam Age (1880s industrial town) | — | a small tuft of grass or gravel | Friendly non-gory tone; crews are small cartoon workers in flat caps. | red brick, cast iron, brass, white steam puffs, green-and-cream paint |
| modern | modern-day city (year 2000) | — | a small tuft of grass or paving | Friendly non-gory tone; crews are small cartoon people in safety vests. | concrete, glass, steel, safety orange and blue, sign shapes without letters |
| future | optimistic future city (year 2180) | The second reference image shows the future towers, crews and gate; the towers here must match those designs. | a small round paved base with a little grass | Friendly tone; crews are small cartoon people in yellow suits. | white-and-cream composite panels, orange sails and canopies, yellow power fittings, a sun-over-waves emblem |

**3 · stone**

> ROW 1, basic buildings: (1) Sling: two slingers on a low lashed-timber platform with round red spiral target shields. (2) Lookout: tall lashed watchtower with one archer and a hide canopy. (3) Thorns: a thorn-branch barrier with a small thatched stand and a watcher. (4) Rock Drop: timber hoist frame with a rope net full of rocks hanging. (5) Workshop: domed clay kiln with smoke, a thatched lean-to and baskets of stones.
>
> ROW 2, upgraded version A of the building directly above: (1) Extra Crew: the sling platform doubled into two joined platforms with four slingers. (2) Long Reach: the watchtower grown much taller with an extra ladder section. (3) Wide Patch: a long, wide thorn hedge with the thatched stand. (4) Big Rocks: a heavier hoist holding one huge boulder in a thick rope sling. (5) a sharpened log palisade gate with closed log doors and a leaf banner.
>
> ROW 3, upgraded version B of the building in row 1: (1) Heavy Hit: one big staff-sling on a braced timber frame with a single heavy stone and one strong slinger. (2) Quick Shot: the watchtower with two archers and racks of quivers. (3) Deep Roots: tall dense thorns reinforced with sharpened wooden stakes. (4) Two Drops: a wide double hoist with two rock nets side by side. (5) Harvest Tree: a great old tree hung with glowing seed lanterns on a small island of grass and rocks.

**4 · bronze**

> ROW 1, basic buildings: (1) Bow Tower: short mudbrick tower with two archers and a linen awning. (2) Reed Trap: a staked reed net trap on the ground with a watcher holding a rope. (3) Fire Pot: a clay fire-pot thrower with a small brazier and a stack of clay pots. (4) Canal Tower: a small mudbrick sluice tower beside a short water channel with a reed boat and a spearman in it. (5) Storehouse: a domed mudbrick granary with big clay jars.
>
> ROW 2, upgraded version A of the building directly above: (1) Quick Pair: the bow tower with extra quiver racks, bronze-tipped arrows and a striped awning. (2) Long Hold: a deep pit net trap weighted with hanging stones. (3) Hot Coals: a large glowing bronze brazier with the pot thrower. (4) Fast Boat: the sluice tower with a sleek reed boat with a small sail. (5) a mudbrick town gate with bronze-studded doors and a sun banner.
>
> ROW 3, upgraded version B of the building in row 1: (1) Split Shot: a wide two-sided mudbrick platform with archers facing two opposite directions. (2) Wide Net: a very wide net stretched on tall poles. (3) Wide Splash: a wooden rack holding several fire pots ready to throw. (4) Long Patrol: the sluice tower with a bigger boat, a tall mast and two crew. (5) Bird Dock: a small reed-and-timber dock with a diving water bird, on a small island base with water.

**5 · ancient**

> ROW 1, basic buildings: (1) Road Guard: square white stone watch post with one javelin thrower on top. (2) Shield Wall: a low stone guard post with three soldiers holding big rectangular red shields in a row. (3) Bolt Tower: a wooden ballista on a stone platform with one operator. (4) Flag Tower: a slim stone tower with a standard bearer and a horn. (5) Guard Post: a small columned guard house with a red tile roof.
>
> ROW 2, upgraded version A of the building directly above: (1) Long Watch: the watch post grown into a taller tower with a beacon fire on top. (2) More Guards: the guard post with six soldiers and shields in two rows. (3) Long Shot: a very long-armed ballista. (4) Quick Call: the flag tower with a big curved horn and a runner at its foot. (5) a white stone city gate with twin arches and red-gold banners.
>
> ROW 3, upgraded version B of the building in row 1: (1) Fast Patrol: the watch post with two javelin throwers and javelin racks. (2) Strong Shields: soldiers behind huge tower shields locked together in a wall. (3) Heavy Bolt: a massive thick-armed ballista with a heavy bolt. (4) Extra Patrol: the flag tower with two standards and two small squads of soldiers at its foot. (5) Grand Arch: a triumphal arch with a tiny procession passing through, on a small island base.

**6 · sail**

> ROW 1, basic buildings: (1) Dock Guard: a timber dock tower with two musketeers in navy coats. (2) Volley Tower: a multi-barrel organ gun on a wheeled carriage on a small platform. (3) Cannon: a ship's cannon on a round stone bastion with one gunner. (4) Chain Gate: a small winch house with a heavy iron chain running to a wooden post standing in a patch of water. (5) Dock Crane: a wooden treadwheel harbor crane with a hanging crate.
>
> ROW 2, upgraded version A of the building directly above: (1) Sea Watch: the dock tower with a crow's nest, a lookout with a spyglass and signal flags. (2) Quick Burst: the organ gun with crew holding ramrods and stacked ammunition crates. (3) Knockback: the bastion with a very long-barreled cannon. (4) Double Chain: the winch house with two heavy chains to two posts in water. (5) a brick harbor fort gate with closed doors and lanterns.
>
> ROW 3, upgraded version B of the building in row 1: (1) Shore Watch: a sandbag-and-barrel redoubt with two musketeers. (2) Extra Shot: the organ gun with an extra upper row of barrels. (3) Big Splash: the bastion with a short fat mortar. (4) Quick Reset: the winch house with a large capstan wheel turned by two crew. (5) Tide Clock: a harbor clock tower whose dial shows waves and a moon, on a small island base with water.

**7 · steam**

> ROW 1, basic buildings: (1) Crew House: a small red-brick depot with two workers in caps at the door. (2) Steam Press: a brass boiler with a vertical piston hammer. (3) Rail Cart: an armored rail cart with a small steam gun, sitting on a short piece of railway track. (4) Signal Box: a raised wooden signal cabin with one semaphore arm. (5) Train Shed: a small arched brick engine shed with a handcar in front.
>
> ROW 2, upgraded version A of the building directly above: (1) Fast Shift: the depot with a clock and a brass bell on its roof. (2) Double Tap: the boiler with two piston hammers side by side. (3) Extra Stop: the rail cart with a second small carriage and a signal lantern, on track. (4) Long Detour: the signal cabin with a tall mast carrying two semaphore arms. (5) a brick-and-iron factory gate with closed iron doors and gas lamps.
>
> ROW 3, upgraded version B of the building in row 1: (1) Full Crew: a larger depot with four workers. (2) Heavy Press: the boiler with one giant hammer head. (3) Hold Ground: the rail cart with stabilizer legs down and thick armor plates, on track. (4) Quick Switch: the signal cabin with a row of big levers and coloured signal lamps. (5) Grand Station: a miniature glass-roofed railway station with a tiny steam train, on a small island base.

**8 · modern**

> ROW 1, basic buildings: (1) Patrol Car: a small garage booth with a compact patrol car with a light bar parked in front. (2) Spotlight: a steel lattice mast with one searchlight. (3) Sky Guard: a rooftop-style mast with a net launcher aimed upward and one operator. (4) Radio Tower: an antenna mast with a small cabin at its base. (5) Control Room: a low glass control room with glowing screens inside and dishes on the roof.
>
> ROW 2, upgraded version A of the building directly above: (1) Speed Boost: the booth with a sleek fast patrol car with boost stripes. (2) Wide Beam: the mast with one very large searchlight lamp. (3) High Reach: the launcher on a very tall telescoping mast. (4) Quick Backup: the antenna mast with a motorbike courier beside it. (5) a civic plaza gate with striped barrier arms and a glass canopy.
>
> ROW 3, upgraded version B of the building in row 1: (1) Backup: the booth with two patrol cars. (2) Long Mark: the mast with twin lamps and an antenna. (3) Fast Lock: the net launcher with a radar dish. (4) Two Teams: the antenna mast with two dishes and two small crews. (5) River Stage: a riverside concert stage with coloured lights, on a small island base with water.

**9 · future**

> ROW 1, basic buildings: (1) Drone Tower: the orange-sailed spiral drone roost from the reference with one small drone. (2) Pulse Tower: three white-and-orange emitter arms on a hexagonal base, like the reference. (3) Laser Tower: the grey-and-cream prism turret from the reference. (4) Rail Tower: the mass-driver cannon on a round base from the reference. (5) Power Hub: the yellow power distribution hub from the reference.
>
> ROW 2, upgraded version A of the building directly above: (1) Twin Patrol: the roost with two landing pads and two small drones. (2) Long Pulse: taller emitter arms with glowing rings. (3) Quick Charge: the turret with twin small lenses. (4) Line Shot: the cannon with a very long thin barrel. (5) the Sky City gate: white pylons with a closed door and an orange sun banner, like the reference.
>
> ROW 3, upgraded version B of the building in row 1: (1) Big Drone: the roost with one large drone docked on top. (2) Wide Wave: a wide curved emitter dish array. (3) Full Power: the turret with one large glowing lens. (4) Hard Hit: the cannon with a short massive barrel. (5) Sky Garden: stacked garden terraces unfolding above a small tram, on a small island base.

### 10, 12–17 · Era backgrounds (edits of BG_MIDDLE)

Skeleton:

> Edit the {FIRST}reference image (an empty game battlefield background) into the same valley in {WHEN}. Same camera, same composition, pixel-aligned with the original. Keep EXACTLY where they are: the turquoise river course and its banks, the open grassy meadow ({MEADOW}), the grey bluff, the carved standing stone on its islet{STONE_NOTE}, the position of the bridge over the river at lower right, and the position of the gate at the right edge. Only restyle the settlement on the right, the bridge, the gate, the riverside building where the water mill stands, the fences and fields at the lower left, and details of the distant hills. {DRESSING} Same hand-painted cartoon style, bold dark plum outlines, warm sunlight, teal water.

Default `{MEADOW}`: "it stays open and empty: no roads, no paths added, no people, no animals, no vehicles, no text". `{STONE_NOTE}` is empty except future.

| # | Era | {WHEN} | {MEADOW} if different | {DRESSING} |
|---|---|---|---|---|
| 10 | stone v1 (rejected) | the Stone Age, 3500 BCE | — | Stone Age dressing, using the second reference image only as a style guide for buildings: thatched round huts with smoke, a raised granary on stilts, a sharpened log palisade with a log gate where the stone gate was, a log footbridge where the stone bridge was, a fish weir and drying racks where the mill was, wild fruit trees instead of the orchard, one small first grain plot instead of the wheat field, no stone walls. |
| 12 | bronze | the Bronze Age, 1400 BCE | — | Bronze Age dressing: flat-roofed sun-dried mudbrick houses with striped linen awnings, a clay dock with moored reed boats where the mill was, a timber plank bridge where the stone bridge was, a mudbrick gate with bronze-studded doors and a sun banner where the stone gate was, small irrigated fields with channels instead of the orchard and wheat field. |
| 13 | ancient | ancient classical times, 150 CE | — | Ancient dressing: a white stone town with red tile roofs and columns, an aqueduct in the distance, a stone arched bridge, a twin-arch white stone city gate with red-gold banners where the gate was, a small columned riverside market where the mill was, olive trees and a vineyard instead of the orchard and wheat field. |
| 14 | sail | the Age of Sail, 1650 CE | — | Age of Sail dressing: a port town of tall brick-and-timber houses, a small harbor with wooden docks, a treadwheel crane and two moored sailing ships where the mill was, a lantern-lit stone bridge, a brick harbor fort gate with lanterns where the gate was, a kitchen garden and hay field at the lower left. |
| 15 | steam | the Steam Age, 1880 CE | it stays open and empty: no roads, no paths added, no rails on the meadow, no people, no animals, no vehicles, no text | Steam Age dressing: red-brick factories with chimneys and white steam, a railway station with a glass roof in the town, an iron truss bridge where the stone bridge was, gas lamps, a brick-and-iron factory gate where the gate was, a brick pump house with a wheel where the mill was, allotment gardens with sheds at the lower left. |
| 16 | modern | the modern age, year 2000 | it stays an open, empty plain park lawn: no roads, no paths added, no sports lines, no people, no animals, no vehicles, no text | Modern dressing: a clean mid-rise city of glass and concrete, a stadium far away, a modern road bridge with a tram where the stone bridge was, a riverside promenade with a cafe pavilion where the mill was, a civic plaza gate with a glass canopy and barrier arms where the gate was, a community garden and a small flower park at the lower left. |
| 17 | future | an optimistic future, year 2180 | it stays open and empty: no roads, no paths added, no people, no animals, no vehicles, no robots, no text | Future dressing, using the second reference image only as a style guide for buildings: a white terraced Sky City with roof gardens, orange canopies and a glass dome, a tram viaduct with an orange-white tram, a sleek white bridge where the stone bridge was, a white-pylon gate with an orange sun banner where the gate was, a small glass river station where the mill was, tidy garden terraces at the lower left. |

Future `{STONE_NOTE}`: " (preserved in a small tidy public park)".

### 11 · Stone Age background v2 (the one shipped)

> Edit the reference image (an empty game battlefield background) into the same valley in the Stone Age, 3500 BCE, by repainting ONLY the man-made things in place. Same camera, same composition, pixel-aligned with the original. Do NOT move, reshape or redraw the turquoise river anywhere: its whole course, the rapids below the gate, the lower branch and every bank stay identical to the original. The open grassy meadow stays identical, open and empty: no roads, no dirt paths, no people, no animals, no text. The grey bluff, the trees, bushes and rocks, and the carved standing stone on its islet stay identical. Replace each man-made thing with a Stone Age thing of the same size at exactly the same spot: the stone bridge at lower right becomes a log footbridge of the same span in the same position; the stone gate towers at the right edge become a sharpened log palisade gate of the same size in the same position; the walled town behind it becomes thatched round huts with smoke and a raised granary on stilts, staying behind the gate on the far right bank only; the water mill becomes a small fish weir with drying racks on the same bank spot without changing the water; the orchard becomes a few wild fruit trees, the wheat field becomes one small first grain plot, wooden fences become simple lashed stick fences. No stone walls, no tiles, no metal. Same hand-painted cartoon style, bold dark plum outlines, warm sunlight, teal water.

### 18–21 · Cosmetic miniature sheets (6 × 4 grid, two eras per sheet)

Shared opening (the last two sheets say "each on a tiny round base of grass or paving"):

> Game asset sprite sheet of small collectible miniatures for a 2D valley-building tower defense game. Use the reference image only for rendering style: hand-painted cartoon, bold dark plum outlines, warm sunlight from the upper left, three-quarter top-down view. Transparent background. A strict even grid of 6 columns and 4 rows: 24 separate miniatures, each centered in its own cell with clear empty space around it, nothing overlapping or touching, nothing cropped, all at the same scale, each on a tiny round base of grass. No text, no letters, no labels, no numbers, no frames, no grid lines, no drop shadows.

**18 · stone + bronze**

> ROW 1, Stone Age: (1) Seed Bags: three hide sacks of seeds. (2) Hay Cart: a simple wooden sledge cart piled with hay. (3) Fire Pit: a ring of stones with a small fire. (4) Clay Bowls: stacked painted clay bowls. (5) Sun Flag: a small hide flag painted with a rising sun on a pole. (6) Red Tent: a small red hide tent.
> ROW 2, Stone Age: (1) Painted Fence: a short stick fence painted with red spirals. (2) Straw Roof: a round hut with a fresh golden straw roof. (3) Green Cloaks: two villagers in green cloaks. (4) Fireflies: glowing fireflies over reeds. (5) Deer Herd: three small deer. (6) Harvest Tree: a great tree hung with glowing seed lanterns.
> ROW 3, Bronze Age: (1) Reed Basket: a woven reed basket of grain. (2) Fish Stall: a small market stall with fish. (3) Clay Lamps: three lit clay oil lamps. (4) Sun Banner: a blue banner with a golden sun on a pole. (5) Pottery Stand: a shelf stand of painted pots. (6) Bronze Roof: a small mudbrick house with a shining bronze roof.
> ROW 4, Bronze Age: (1) Striped Sail: a reed boat with a blue-striped sail. (2) Red Shields: two guards with round red shields. (3) Painted Boat: a brightly painted river boat. (4) Jumping Fish: fish leaping from a splash of water. (5) Duck Pond: a small pond with ducks. (6) Bird Dock: a small reed-and-timber dock with a diving water bird.

**19 · ancient + middle**

> ROW 1, ancient classical town: (1) Olive Trees: two small olive trees. (2) Stone Bench: a carved white stone bench. (3) Red Flag: a red-and-gold standard on a pole. (4) Water Jars: three tall clay amphora jars. (5) Market Cart: a two-wheeled market cart with fruit. (6) White Stone: a small house of bright white marble.
> ROW 2, ancient classical town: (1) Blue Shields: two soldiers with big blue rectangular shields. (2) Red Tiles: a small house with a bright red tile roof. (3) Gold Trim: a small stone tower with golden trim and a gold eagle. (4) Fountain: a round stone fountain with splashing water. (5) Street Parade: a tiny parade of people with flags and a drum. (6) Grand Arch: a triumphal arch with a tiny procession.
> ROW 3, medieval town: (1) Orchard Flag: a flagpole with a red-and-yellow chevron flag beside a small apple tree. (2) Clay Lanterns: three glowing clay lanterns on posts. (3) Flower Cart: a wooden cart full of flowers. (4) Straw Cover: a market stall with a straw cover. (5) Blue Flags: a string of blue pennant flags over a small arch. (6) Blue Roof: a round stone archer tower with a blue cloth canopy.
> ROW 4, medieval town: (1) Bird Crest: two gate guards with shields showing a bird crest. (2) Red Sails: a small river ferry with a red sail. (3) Copper Roof: a market hall with a green copper roof. (4) Lantern Bridge: a small stone bridge with floating lanterns on the water. (5) Falcon Yard: a castle yard perch with falcons circling above. (6) Golden Mill: a mill with a gilded golden water wheel, red roof, bright water spray and a tiny bell.

**20 · sail + steam**

> ROW 1, Age of Sail harbor town: (1) Rope Coil: a big coil of ship's rope on a bollard. (2) Shell Stall: a small stall selling seashells. (3) Port Flag: a navy-and-white harbor flag on a pole. (4) Wood Barrels: three stacked wooden barrels. (5) Anchor: a large iron anchor leaning on a post. (6) Black Sails: a small sailing ship with black sails.
> ROW 2, Age of Sail harbor town: (1) Blue Coats: two harbor guards in blue coats and tricorn hats. (2) Brass Rail: a small dock tower with shining brass railings. (3) Red Hull: a small ship with a bright red hull. (4) Dolphins: two dolphins leaping from a splash of water. (5) Boat Race: two tiny rowing boats racing. (6) Tide Clock: a harbor clock tower whose dial shows waves and a moon.
> ROW 3, Steam Age industrial town: (1) Coal Cart: a small mine cart full of coal on rails. (2) Gas Lamp: a glowing cast-iron gas street lamp. (3) Station Sign: a blank enamel station sign on two posts. (4) Tool Rack: a rack of spanners and hammers. (5) Iron Bench: a cast-iron park bench. (6) Green Engine: a small green steam locomotive.
> ROW 4, Steam Age industrial town: (1) Red Brick: a small red-brick house. (2) Blue Caps: two workers in blue flat caps. (3) Steel Roof: a small workshop with a riveted steel roof. (4) Steam Whistle: a brass steam whistle on a pipe blowing steam. (5) Clock Tower: a brick clock tower. (6) Grand Station: a miniature glass-roofed railway station with a tiny steam train.

**21 · modern + future**

> ROW 1, modern city: (1) Bus Stop: a glass bus shelter with a bench. (2) Street Lamp: a modern street lamp. (3) Park Bench: a wooden park bench. (4) Bike Rack: a bike rack with two bicycles. (5) Snack Stand: a small snack kiosk with an awning. (6) Team Colors: a row of stadium flags and scarves in orange and blue.
> ROW 2, modern city: (1) Green Bus: a small green city bus. (2) Glass Roof: a pavilion with a glass roof. (3) Blue Train: a short blue tram. (4) Night Market: market stalls with strings of glowing lights. (5) Street Band: a tiny three-person street band. (6) River Stage: a riverside concert stage with coloured lights.
> ROW 3, optimistic future city in white, cream and orange: (1) Light Strip: a glowing curved light strip along a low wall. (2) Roof Plants: a white roof module covered in plants. (3) Solar Lamp: a lamp post with a small solar panel. (4) Glass Bench: a curved glass bench. (5) Water Wall: a small wall with a sheet of falling water. (6) White Panels: a small tower clad in clean white panels.
> ROW 4, optimistic future city: (1) Sun Wings: a small drone with sun-orange wings. (2) Silver Shell: a shiny silver domed pod building. (3) Orange Fins: a tower with orange sail fins. (4) Drone Show: tiny drones forming a glowing star shape above a pad. (5) Star Lights: a mast with floating star-shaped lights. (6) Sky Garden: stacked garden terraces unfolding above a small tram.

## Output files

- `assets/bg/<era>.webp` — 2048 × 1152, WebP q84 (8 files, about 2.6 MB)
- `assets/towers/<era>.webp` — repacked atlases 2048 px wide with alpha, WebP q88 (8 files, about 3.6 MB)
- `assets/items/<pair>.webp` — repacked atlases 2048 px wide with alpha (4 files, about 1.7 MB)
- `src/gen/sprites.ts` — 216 sprite rects (120 tower/gate/landmark sprites, 96 cosmetics)
- `src/gen/masks.ts` — per-era 200 × 113 water bitmasks

Not generated with Higgsfield: enemies, effects, UI icons, chests, audio (made in code).

## Second batch: three new eras (Norse Age, Renaissance, Jazz Age)

Same model and settings (nano_banana_3, 16:9, 2k, PNG; sheets with a transparent background). Backgrounds are edits of BG_MIDDLE using the Stone Age v2 wording ("repaint ONLY the man-made things in place"); tower and collectible sheets use SHEET_MIDDLE as the style and grid reference. All 8 images were usable on the first try: 8 × 0.75 = **6 credits**, no retries.

| # | Output file | Kind | Job id | References |
|---|---|---|---|---|
| 22 | assets/bg/norse.webp | background | 29aad4c8-16bb-4ec7-970a-581f28c96d39 | BG_MIDDLE |
| 23 | assets/bg/renaissance.webp | background | 433a493c-ad7a-4fb0-b389-d601af52efe2 | BG_MIDDLE |
| 24 | assets/bg/jazz.webp | background | 3da9ca75-4098-4525-821c-783b90f80523 | BG_MIDDLE |
| 25 | assets/towers/norse.webp | tower sheet | 30a71099-b73e-48a9-8451-522ab84faa67 | SHEET_MIDDLE |
| 26 | assets/towers/renaissance.webp | tower sheet | 21acb646-e405-4601-a3d6-18c10c03b8d0 | SHEET_MIDDLE |
| 27 | assets/towers/jazz.webp | tower sheet | 3207777e-8ce8-4ebc-833b-639fea014fb2 | SHEET_MIDDLE |
| 28 | assets/items/norse_renaissance.webp | cosmetic sheet (6 × 4) | 913ef8a1-19a4-4d06-88e6-6674af22cda8 | SHEET_MIDDLE |
| 29 | assets/items/jazz.webp | cosmetic sheet (6 × 2) | f4155ef0-e512-4e4f-9019-4439b007805a | SHEET_MIDDLE |

Water mask IoU against the Middle Ages valley: norse 0.927, renaissance 0.952, jazz 0.933. Every sheet sliced into its full set (15 tower sprites each, 24 + 12 cosmetics).

Contents in brief:
- **norse**: axe thrower platform, turf-roofed shield ring, longship jetty, fire beacon, longhouse; finals Twin Axes / Bearded Axe, More Shields / Iron Rims, Swift Oars / Big Longship, Big Blaze / Twin Beacons; dragon-post stockade gate; Dragon Hall. Valley: turf longhouses, stave church, boat shed with two longships, plank bridge, barley field.
- **renaissance**: crossbow loggia, pike square, sun mirror, fireworks cart, printing house; finals Arbalest Pair / Great Arbalest, More Pikes / Long Pikes, Wide Mirror / Twin Mirrors, Grand Finale / Big Bloom; marble gate; Great Dome. Valley: stucco hill city with a cathedral dome, inventor's water-wheel workshop, arched bridge with shops, formal garden and vineyard.
- **jazz**: biplane hangar, klaxon tower, fire engine, airship mooring mast, art deco garage; finals Two Planes / Fast Climb, Wide Horn / Twin Horns, Big Tank / Two Hoses, Bigger Blimp / Two Blimps; sunburst gate; Grand Theatre. Valley: cream art deco town, airship on a mast, boathouse, steel arch bridge with a streetcar, bandstand park and victory garden.
- Collectibles as listed in `src/data` (12 per era, the last of each is the era's legendary).

## Third batch: painted enemies, soundtrack and sound effects

**Enemies.** Same model and settings as the tower sheets (nano_banana_3, 16:9, 2k, PNG, transparent background), with SHEET_MIDDLE as the style reference. One 4 × 2 sheet per era, in this order: runner, guard, scout, heavy, courier, boss, boat, second runner. `tools/art/process.py` slices them into `assets/enemies/<era>.webp` with keys `enemy_<era>_<role>` (people at most 200 px on the long side, boss 300, boat 260). The first Stone Age sheet gave the chief a feathered war bonnet; it was edited (job c4777c33) to a bone-and-horn crown and the scout's feather band to a leather one. 12 images × 0.75 = 9 credits.

| Era | Job id |
|---|---|
| stone (edited) | c4777c33-210c-4e2e-8497-f47ee29863d8 (from 0d3cf184-c64a-491b-a79e-a4a2a21e1930) |
| bronze | d97d64a5-ac46-4c5f-9b46-4cbee5505d44 |
| ancient | 57220ee2-8e41-4af4-808e-1eee2527c537 |
| norse | 8bffec4d-85db-4999-8885-307482e0ba61 |
| middle | 7d5ad2d1-4f43-4c53-b726-87432867887f |
| renaissance | 4db6b6a3-4366-48ef-9bec-06bb23a192bf |
| sail | 164912b8-410d-4899-92bd-21f6c95a65a4 |
| steam | 323af429-1508-4f83-a195-c3cb026669ff |
| jazz | 1fd6318f-c7cb-4506-9878-5e481c8a9e24 |
| modern | 0d8ff5b9-f0c2-4316-b501-ff5d1f57c259 |
| future | 4da1ae9e-c88b-4f40-a6e2-711bf02eb392 |

**Music** (elevenlabs_music_v2_5 through Higgsfield, instrumental, about 0.145 credits a second, 57 credits in all). Every prompt names the same key (D), the same "heroic climbing four-bar melody" and seamless-loop ending so the set reads as one score; the model does not guarantee a shared melody. `tools/audio/process.sh` trims trailing silence, matches loudness to -16 LUFS and writes 96 kbps MP3s to `assets/audio/music/`.

| File | Use | Length | Job id |
|---|---|---|---|
| theme.mp3 | home, menus | 90 s | 20c8f52f-5ffc-4823-bb9f-5afc8a34e039 |
| battle_early.mp3 | Stone, Bronze, Ancient, Norse battles | 75 s | 08701e96-76cb-4b53-9d9a-e12b9d6c6b83 |
| battle_mid.mp3 | Middle, Renaissance, Sail, Steam battles | 75 s | 1d5dd429-c8b2-42af-93f2-ef45493b1b22 |
| battle_late.mp3 | Jazz, Modern, Future battles | 72 s | c7fd9116-f218-4aa2-ad57-dbafc1a1e992 |
| boss.mp3 | boss on the field, finales | 59 s | a5939369-521d-4a2d-ae25-30645e88189c |
| victory.mp3 | win sting | 9 s | 9c641b48-a5a7-469c-b9e6-4ceff1ffc305 |
| defeat.mp3 | loss sting | 7 s | a47323ef-b526-4adf-84cc-67d9cc5e33c2 |

**Sound effects** (mirelo_text_to_audio, 0.5 credits each, 16 generated = 8 credits). Written to `assets/audio/sfx/` at -14 LUFS, 64 kbps mono: arrow, boss, build, cannon, chest, gate, hit, poof, reveal, sell, upgrade, wave, zap. The first sell, click and place clips came back silent (RMS below -50 dB); sell was regenerated (7365339f-da9f-4bfb-8f08-8756af1a4142), click and place stay synthesised in code. Effect job ids: build 452b8d4e, upgrade 19c218a3, wave a44c5688, poof 97bb18c7, boss 1fc89dc4, arrow 0396ed40, cannon f9f10d96, zap eb8bfd09, hit 8288099e, chest f5de0a2f, reveal 9546b3b7, gate ce424107.

Total for this batch: about 73 credits.

### Fourth batch: calm between-wave music

Three 45-second instrumental layers made with elevenlabs_music_v2_5 through Higgsfield, played while you plan between waves so long sessions are easier on the ear. Each asks for D major, 84 BPM, a slow relaxed take on the same climbing four-bar melody, no harsh highs or big build, and a seamless loop ending.

| File | Instruments asked for | Job |
| --- | --- | --- |
| `plan_early.mp3` | lute, nylon guitar, hand drum, wooden flute | 43b8628e-8714-4db6-b220-3326e20ff2ac |
| `plan_mid.mp3` | harp, pizzicato strings, clarinet, brushes, horn pad | 0d0d0bf2-cf24-4eec-8d84-231ee71173d0 |
| `plan_late.mp3` | electric piano, celesta, brushed kit, upright bass, muted trumpet | 040a64bb-6c6a-4006-be88-da2657cab2c7 |

Processed by `tools/audio/process.sh` to -18 LUFS (about -17.5 measured), 96 kbps. 135 s × 0.145 ≈ 19.6 credits.
