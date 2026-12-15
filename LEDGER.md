# Stone to Sky · progress ledger

## Completed

- Project: TypeScript + esbuild, one `dist/game.js`, local fonts and art, `npm run dev` / `build` / `typecheck` / `test`.
- Data: 11 eras, 55 maps (road sets, build spots, wave scripts, star challenges, rules), 44 towers, 88 final
  upgrades, 11 support buildings, 132 collection items, 44 tower tests, 12 weekly challenges. Norse, Renaissance
  and Jazz Age were inserted in date order (save v5).
  All text in `src/strings.ts` by stable ID. Definitions are validated when the game loads.
- Simulation: fixed 30 Hz, seeded, plain-JSON state; planning and wave phases; First / Strongest / Crowd;
  one upgrade then two finals; free first switch then 25%; sell 75% (full in the same break); undo; projects with
  preview and undo; retry wave; restart from the project; mid-wave save and resume; 1× and 2×.
- Progression: River Camp lesson → Thorns + first chest; arrival → two districts → next → finale; tower unlock
  rules; three stars per map; era badge and landmark finish; crew banners; tower mastery.
- River Chests: 12 sources per era, cap of 12, tier weights 55/30/12/3 over unowned tiers, Your Pick on the sixth
  opening, no duplicates, debit and item saved together before the reveal, interrupted reveal resumes at
  start-up, live odds, pin, defer, open-all summary, replay track after the finale.
- Challenges: tower tests, three-map runs with boosts and records, weekly challenge with a stamp book and
  town decorations.
- Screens: valley home with growing town and displayed finds, map briefing, battle HUD, tower panel, project
  sheet, pause, win and loss sheets, Towers, Chests (with timed reveal and skip), Challenges, Settings, Timeline.
  Two layouts each for navigation and battle controls were sketched; the choice is recorded in the README.
- Art: eight valley backgrounds, eight tower sheets and four collection sheets generated with Higgsfield from the
  concept art and processed locally; sources in `ART_SOURCES.md`. Enemies are painted sprite sheets (8 roles × 11 eras); villagers and effects drawn in code.
- Audio: AI-generated soundtrack (10 tracks, including calm planning layers between waves) and 13 sampled effects, crossfaded and loaded only after a tap; synth fallbacks. Era-themed UI, Field Guide, coach tips and animations throughout.
- Save: version 3 with migration from v1 and v2, damaged-field recovery, in-memory fallback when storage is blocked.

- Large update: animated enemies, boats and bosses per era; tower wind-up, recoil, level visuals (trim, ring,
  aura, emblem); textured roads, water glints, ambient life, era build pads; capped particles with an automatic
  lite mode. Build-spot audit with `tools/placement.ts` (no spot on water, buildings, other spots or the road).
- Menus and battle update: redesigned home with hero Play card and next-step chip, press ripple and bounce on every
  button, page intros, empty states and first-visit hints; dock fits short artifact screens; battle HUD and tower
  panel refresh with labelled stats; layered build and upgrade animations with clearer tier steps; era landmark on
  every map; calm music between waves with ducking and limits on repeated sounds; spots re-placed for phone HUDs.
  3× speed, call early with bonus, armor, crowd-control caps, aim prediction, gentler first waves, wave badges,
  new-enemy cards, damage meter, stronger upgrades, stuck-wave safety. Valley Builder with Harvest, daily basket
  and tasks (save v4). Interface overhaul, opening sequence, new chest art and reveal. Rebalance with four bot
  styles. Review pass found 24 issues; all fixed and re-checked.

## Tested

- `npm run typecheck`: clean.
- `npm test`: 73 tests, all passing (rules, arithmetic, determinism, routes, every map / test / weekly by bot,
  chest sequences, collection attainability, save migration, runs, banners).
- Balance tool: every map is won by the test bot with the arrival roster and with either project; every weekly and
  30 of 32 tower tests are won with either final upgrade (Gatehouse and Signal Box only with their first one).
  These are simulated runs.
- Browser checks with real touch input at 667×375 and 844×390, and mouse input at 1024×768, 700×900 and 1280×720:
  lesson, drag and tap placement, project preview / choice / undo, upgrade and switch arithmetic, undo chain,
  sell refunds, pause, loss and retry, reload and resume, chest reveal with reload mid-way, Your Pick, odds,
  open-all, tower preview, tower test, three-map run, each era's home and finale, all menu screens,
  reduced motion and high-contrast roads. No console errors in any run.
- Gameplay review and visual review were done as separate passes over those runs and their screenshots; fixes
  made from them are in the git history (drag gesture, lesson difficulty, results sheet, card rail on short
  screens, enemy size and colour on phones, page inset, chest badge, weekly feature, tall-window stage).

## Sound and rig update

- Effects: per-sound level trims from an offline loudness meter (spread cut from 36 dB to about 10 dB), a glue
  compressor and limiter that no longer add make-up gain, a small generated room for rewards and calls, defeats that
  match the enemy (bloop, heavy thud, boss boom, splash for boats), a contact click on hits.
- Enemies: automatic cut-out rigs with skinned meshes, 12 posed frames per sprite baked lazily per zoom (a few per
  frame), checked on contact sheets for all eras and in battles at 60 fps with no console errors.

## Menu and chest update

- Menus: one calmer page surface (era pattern kept faint), headers with an accent emblem instead of the ribbon,
  tab tracks with a raised chosen tab and padlocks on locked ages, softer cards and callouts, section rules,
  a chest hero on a pedestal (rays when a chest is ready, buttons side by side so none are cut off), rarity-tinted
  collection tiles, a Your Pick showcase card, numbered stamp sets in the stamp book, tinted odds rows.
- Chest opening: a dark stage with floating motes and a vignette; the chest drops onto a podium with a thump, then
  climbs through the rarities up to the one inside (shake, colour, ring and tier badge per step, each with a note);
  then the lid, water and item as before. The old tile strip is gone. Skip and reduced motion still jump to the end.

## Chest vault update

- Chest art: ornate corner guards with set gems, metal bun feet, a starburst lock plate behind the medallion,
  faceted gems on the lid, a rim light along the lid and twinkling glints, on all eleven era skins.
- Chests page: the chest sits in a dark spotlit vault on a stone pedestal with a rarity-coloured rune ring that
  spins and glows when a chest is ready, rising motes, a pulsing count, a moody dimmed state when none is ready;
  collection tiles carry their rarity mark in the corner.

## Era chests and unboxings

- Every age has its own chest silhouette: mammoth tusks and feathers (Stone), ram-horn spirals and a sun disc
  (Bronze), a pediment (Ancient), dragon-prow heads (Norse), battlements and a pennant (Middle Ages), a fleur-de-lis
  (Renaissance), a ship's wheel (Sail), smokestacks with steam (Steam), a rooftop beacon and stickers (Modern), an
  art-deco fan (Jazz), a floating halo (Future), plus cave-paint hands on the Stone case.
- Every age has its own unboxing: a themed room, podium and its own arrival (strike of lightning, rising from the
  water, velvet curtains parting, a materialising scan, a rocking wave ...), ambient and falling particles, a burst
  from the lid in the age's own material (embers, laurel, runes, ribbons, notes, data), and set pieces such as
  torches, columns, banners, gears, searchlights or a marquee. The tier climb and finale are shared.

## Pending / not done

- Renaissance difficulty comes from gentle enemies, not tower power; the lazy bot wins Carnival Night.
- Fireworks and Mooring Mast tower tests need high multipliers (probably strong towers).
- Lazy play still wins most runs on five single-damage-tower maps; a dear-tower opening is strong on most maps.
- Lite mode never switches back off within a session once it turns on.
- Eleven maps keep build spots part-way towards their old places for balance; a balance re-run would free them.
- High Water keeps one half-cropped spot at 4:3; the lazy bot now wins Last Train.

- Human playtesting of balance, star challenges and pacing across all 55 maps.
- Checks on physical phones, Safari and assistive technology (the published artifact was opened once in the
  artifact viewer: it loads with no errors).
- Painted villager sprites; separate tower turret pieces; hand-checked rigs for the few sprites that stretch.
- A listening pass on the soundtrack and effects mix, and an iOS audio check.
- A portrait layout (narrow portrait screens are asked to rotate).
- Online weekly rotation or shared records (the weekly list is local and follows the device calendar).

## Tower skins update
- Chest finds moved from valley decorations to tower skins (same ids `<era>_<i>` and rarities, so owned finds keep). Per age: 4 single-tower
  commons, an age-wide livery, 4 single-tower rares, two epic pairs and an age-wide legendary. One skin per tower type, stored as
  `equipped['skin:<tower>']`; save v6 turns old `era:slot` decorations into skins (rarest first, nothing refunded).
- Skins are drawn live in battle (render/skinart.ts via the world.ts hook, `BattleView.skins`) and in chest cards, detail sheet, reveal and the
  Tower Skins loadout. All procedural, no new art or audio. Rarity frames in styles.css; the valley no longer shows chest scenery.
