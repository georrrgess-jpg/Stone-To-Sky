# Stone to Sky

A landscape mobile tower defense about one river valley, played from the Stone Age to a future Sky City.
You place towers beside the roads, upgrade them, pick one of two building projects halfway through a battle,
and watch the same valley grow a little with every win. River Chests fill a collection of tower skins.

The game is a TypeScript web app: a deterministic simulation, a Canvas 2D valley, and DOM controls on top.
It runs offline from local files and keeps a versioned save in the browser.

## Play it

```bash
npm install
```

```bash
npm run dev
```

Then open http://localhost:5173 (set `PORT` to use another port). Turn a phone sideways; tablets and desktop
windows work as they are.

Production build (static files in `dist/`, serve them from any web server):

```bash
npm run build
```

Checks:

```bash
npm run typecheck
```

```bash
npm test
```

### Controls

- **Build**: tap a tower card, then a spot — or drag the card onto a spot and release. A preview shows what you
  can afford, the road it covers and the support links.
- **Tower**: tap it to upgrade once, then choose one of two final upgrades. The first switch between finals in a
  battle is free, later ones cost 25% of the final's price. Target priority is First, Strongest or Crowd.
- **Sell**: full refund in the planning break you bought it in, 75% afterwards. **Undo** steps back through
  everything bought since the last wave.
- **Project**: after the midpoint wave the villagers ask what to build. Hold (or hover) a card to preview it on the
  map; you can change your mind until the next wave starts. The River Camp lesson has no project.
- **Call early**: once a wave has finished arriving, Call Early starts the next one at once for bonus supplies
  (up to three waves on the road). The bonus is paid immediately and shown on the button.
- **Battle**: Start Wave, 1× / 2× / 3×, Pause (Retry Wave, Restart Map, Back to Valley). A battle you leave is saved and
  can be resumed. The gate has 20 health: most enemies cost 1, heavies 3, bosses 10.
- **Keys** (desktop): Space starts a wave or pauses, `F` toggles speed, `1`–`5` pick a card, `U` undo, Esc cancels.

## What is in it

- 11 eras × 5 maps = 55 layouts on eleven painted versions of the valley (Stone, Bronze, Ancient, Norse, Middle,
  Renaissance, Sail, Steam, Jazz, Modern, Future); 44 towers with 88 final upgrades and 11 support buildings; two
  project options per map; era rules such as tides, platforms, blackouts, longship raids, festival nights and
  streetcar crossings.
- River Camp lesson (three waves) → Thorns and the first River Chest.
- Challenges: 44 tower tests (opened by a tower's crew banner), three-map runs with boosts after each first
  finale, 12 weekly challenges with a stamp book.
- Tower skins: every chest find is a cosmetic skin for an age's towers (single tower, a pair, or the whole age). One skin is worn per tower type
  (Tower Skins loadout on the Chests page, live preview). Drawn procedurally, so no art files: Common recolour, Rare blue shimmer and trim,
  Epic purple aura with finials and sparkles, Legendary gold prismatic rays, halo and crown (src/render/skinart.ts). Visual only.
- River Chests: 12 per era from 12 sources, no duplicates, opening six is always Your Pick, live odds, pin,
  defer, open-all, a reveal that survives closing the game, and a replay track after the finale. The reveal drops
  the chest onto a podium and climbs through the rarities before the lid opens.
- **Valley Builder**: wins, first clears, stars and daily tasks earn Harvest, which builds and upgrades six
  buildings per era on the home valley. Each gives a small perk (starting supplies, wave supplies, gate health and
  so on) in that era's story and replay battles only — tests, weeklies and previews are unaffected. A daily Harvest
  Basket runs on a 7-day streak, and three daily tasks refresh each day.
- Battle information: Coming Next strip with armored / fast / boss / boat badges, a card the first time a new
  enemy type appears, a live damage meter (tap a row to select that tower) and per-tower damage on the results.
- Armor and armor piercing, crowd-control caps (stun immunity, slow floor, push-back limits), and gentler first
  three waves on every map.
- An opening sequence: the valley fades in through mist, the eight ages sweep past with a tower from each, and the
  title builds from stone to sky. Later launches play a short version; reduced motion shows the last frame.
- Settings: music and sound volume, mute, vibration, reduced motion, high-contrast roads, start at 2×, erase save.

## How it is built

| Path | What lives there |
|---|---|
| `src/strings.ts` | Every piece of player-facing text, keyed by stable IDs (names from the naming sheet). |
| `src/data/` | Towers, eras, enemies, collection items, 55 map specs with wave scripts, challenges. Validated on load. |
| `src/sim/battle.ts` | The battle: fixed 30 Hz steps, seeded random, plain-JSON state, snapshots for retry and undo. No rendering. |
| `src/sim/bot.ts` | The test bot that plays battles headlessly for balance and tests. |
| `src/meta/save.ts` | Versioned save (v6) with migration, unlock rules, stars, chest transactions, runs. |
| `src/render/` | Canvas renderer: painted backdrop, roads per era, figures, towers, effects. Runs on its own frame clock. |
| `src/ui/` | Home valley, battle HUD, Towers / Chests / Challenges / Settings / Timeline screens, chest reveal. |
| `src/audio.ts` | Recorded soundtrack with crossfades, boss switch and stings; sampled effects; synthesised fallbacks and interface sounds (Web Audio). |
| `src/gen/` | Generated data: sprite rectangles, water and ground masks, balance multipliers. |
| `tools/` | Balance run, tests, map diagnostics, art processing, browser check scripts (`tools/ui`). |
| `assets/` | Local art: eight backgrounds, eight tower sheets, four collection sheets (WebP). |

Battle state and the permanent collection are separate: a chest opening writes the debit and the item together,
flagged as not yet shown, before any animation starts. Tests use fixed seeds; live chests use fresh random values.

### Two layouts were sketched

**Navigation**

1. *Chosen — side dock.* Valley, Towers, Chests and Challenges sit in a dock on the left edge under the thumb; the
   era pill (top left) opens the timeline; Play sits bottom right. Pages slide over the valley beside the dock.
   On squarer screens the dock moves to the bottom centre.
2. *Considered — bottom tab bar with full-screen pages.* Familiar, but on a 375-pixel-tall phone it takes a
   strip of height from every screen and hides the valley, which is the reward for playing.

**Battle controls**

1. *Chosen — card rail on the right edge.* Tower cards stack along the right edge, where the town and gate art
   has no build spots; status pills float along the top; Start Wave, the wave forecast and Undo sit bottom left;
   the tower panel opens on the side away from the selected tower. On squarer screens the cards become a bottom row.
2. *Considered — bottom card bar on every screen.* It keeps cards in one place across devices but covers the
   lower bank and the bridge approach on phones, where several maps put their last build spots.

## What was checked

Automated (`npm test`, 73 tests, about 55 seconds): definitions and text coverage, supply arithmetic, identical
outcomes at 1× and 2×, both district routes and unlock rules, every map winnable with its arrival roster and with
either project, branch switch costs, sell and undo rules, project timing and undo, retry and loss recovery,
mid-wave save and resume, gate costs, save migration (v1, v2, damaged data), chest odds and sequences (Your Pick at
six, twelve unique, the cap, interrupted reveal), all 132 finds attainable, replay track, all tower tests and
weeklies, runs, and every final upgrade able to earn its banner. Since the large update it also runs a deep
probe over all 55 maps with four bot styles (220 battles: no stuck units, no endless waves, no idle towers with a
target in reach, no unexplained changes to supplies or gate health), a tower × enemy × lane matrix (276 cells), a
soak test with save-resumes, retries, early calls and sales replayed step by step, identical results at 1×/2×/3×,
and save migration up to v5 (the three inserted eras open for players already past them; nothing is relocked).

Through the real interface in headless Chromium (`tools/ui`), with touch at 667×375 and 844×390 and with a mouse at
1024×768, 700×900 and 1280×720: the full lesson with tap and drag placement, the project choice with preview and
undo, upgrade / final / switch / priority / undo / sell arithmetic, pause, loss and retry, leaving and resuming a
battle after a page reload, chest opening with a reload mid-reveal, Your Pick, odds, open-all, a tower preview, a
tower test, a full three-map run, every era's valley and finale, and every menu screen.

## Honest gaps

- **Balance is simulated.** Difficulty numbers come from test bots (lazy, mixed, strong, rush) playing every map,
  test and weekly headlessly with three seeded players each, aiming at an era target for gate health left (74% in
  the Stone Age down to about 57% in the Future), with a margin on top. On five maps with a single damage tower
  (mill_creek, west_bank, port_office, rail_pass, roof_garden) a lazy player still wins most runs, and building the
  dearest tower first is a strong opening on most maps. No person has played all 55 maps start to finish. Expect some maps to feel too easy or
  too tight for a human; `tools/balance.ts` regenerates the numbers.
- **Stars are untuned.** The third-star challenges are authored per map but were not played for fairness.
- **Enemies are painted sprites** (eight roles per era), each rigged automatically from its own pixels
  (`src/render/rig.ts`): legs are found as separate parts touching the ground, then hips, knees, neck and shoulders,
  and a skinned triangle mesh is posed into a 12-frame cycle (legs swing and bend at the knee, the pelvis dips at
  each footfall, arms swing against the legs, the head nods; riders lean over sprung vehicles, drones tilt, the
  spring robot compresses, boats sway their rigging). The rig is found by measurement, not by hand, so a few sprites
  (anything holding a big shield low, robes, legs drawn far back) stretch slightly at the back of a stride.
  Busy waves can bunch up visually.
- **Tower animation** (build, upgrade tier marks, sell with flying coins, wind-up, recoil, shot trails, idle motion)
  is done on the single painted sprite; there are no separate turret pieces.
- **Inserted eras are bot-tuned.** The Renaissance reaches its difficulty target through gentle enemies rather than
  tower strength, and the lazy bot wins its finale (Carnival Night) plus rune_ford and vineyard_lane; Fireworks and
  the Mooring Mast look strong. 
- **Phone framing and spots**: build spots on all 55 maps were re-placed and audited against the real battle HUD at
  artifact phone sizes (844×342, 740×292, 667×260) and tablet sizes. Eleven maps (copper_hill, high_water,
  stone_road, barley_field, dragon_raid, castle_siege, port_office, rail_pass, pump_street, east_station, blackout)
  keep spots part-way towards the old ones so existing balance holds; re-running `tools/balance.ts` and then the
  placement optimiser would let them move fully. On High Water one spot is still half cropped at 4:3, and the lower
  road has no spots because phones cover that ground with the wave buttons. A lazy build now wins Last Train.
- **Nobody has listened to the audio.** The soundtrack (theme, three calm planning tracks, three battle tracks,
  boss, victory, defeat) and 13 effects are AI-generated and were checked by measurement only (loudness, structure, silences). The tracks were
  prompted with a shared key and motif, but a shared melody is not guaranteed. Mix levels are set from file
  loudness, not by ear. Every effect is rendered offline through the real chain and trimmed to a loudness target
  by kind (`tools/audio/sfxmeter.cjs`: rewards about -26, shots -33, hits -36 LUFS momentary before the master; the
  loudest event now peaks around -13 dBFS where it reached the compressor at about -5 before). Adjust `TRIM`,
  `EFFECTS_LIFT` and `STREAM_K` in `src/audio.ts` after a listen. The calm and battle
  tracks are not tempo-matched, so the 2 s blend between them is not on the beat. Not tested on iOS.
- **Weekly challenge** follows the device calendar and a fixed list of 12; there is no server.
- **Narrow portrait phones** get a "turn your phone" prompt instead of a portrait layout.
- **Real devices**: checked in headless Chromium only, not on physical phones, Safari or with screen readers.
- `window.stoneToSky` is exposed for the browser check scripts (it is how they hand planning to the test bot).

## Art and plugin use

Backgrounds, tower sheets and collection sheets were generated with the Higgsfield connector from the supplied
concept art (21 images, model Nano Banana 3 at 2k, 15.75 of the account's existing 15.8 credits; nothing was
purchased). Every job, prompt reference and output file is listed in `ART_SOURCES.md`. Fonts are Lilita One,
Nunito and Lora (SIL Open Font License) from the `@fontsource` packages, bundled locally.
