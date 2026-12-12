# Stone to Sky

A landscape mobile tower defense about one river valley, played from the Stone Age to a future Sky City.
You place towers beside the roads, upgrade them, pick one of two building projects halfway through a battle,
and watch the same valley grow a little with every win. River Chests fill a 96-item collection.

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
- **Battle**: Start Wave, 1× / 2×, Pause (Retry Wave, Restart Map, Back to Valley). A battle you leave is saved and
  can be resumed. The gate has 20 health: most enemies cost 1, heavies 3, bosses 10.
- **Keys** (desktop): Space starts a wave or pauses, `F` toggles speed, `1`–`5` pick a card, `U` undo, Esc cancels.

## What is in it

- 8 eras × 5 maps = 40 layouts on eight painted versions of the valley; 32 towers with 64 final upgrades and
  8 support buildings; 78 project options; era rules such as tides, platforms and blackouts.
- River Camp lesson (three waves) → Thorns and the first River Chest.
- Challenges: 32 tower tests (opened by a tower's crew banner), three-map runs with boosts after each first
  finale, 12 weekly challenges with a stamp book.
- River Chests: 12 per era from 12 sources, no duplicates, opening six is always Your Pick, live odds, pin,
  defer, open-all, a reveal that survives closing the game, and a replay track after the finale.
- Settings: music and sound volume, mute, vibration, reduced motion, high-contrast roads, start at 2×, erase save.

## How it is built

| Path | What lives there |
|---|---|
| `src/strings.ts` | Every piece of player-facing text, keyed by stable IDs (names from the naming sheet). |
| `src/data/` | Towers, eras, enemies, collection items, 40 map specs with wave scripts, challenges. Validated on load. |
| `src/sim/battle.ts` | The battle: fixed 30 Hz steps, seeded random, plain-JSON state, snapshots for retry and undo. No rendering. |
| `src/sim/bot.ts` | The test bot that plays battles headlessly for balance and tests. |
| `src/meta/save.ts` | Versioned save (v3) with migration, unlock rules, stars, chest transactions, runs. |
| `src/render/` | Canvas renderer: painted backdrop, roads per era, figures, towers, effects. Runs on its own frame clock. |
| `src/ui/` | Home valley, battle HUD, Towers / Chests / Challenges / Settings / Timeline screens, chest reveal. |
| `src/audio.ts` | Procedural music and sound effects (Web Audio, no audio files). |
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

Automated (`npm test`, 40 tests, about 20 seconds): definitions and text coverage, supply arithmetic, identical
outcomes at 1× and 2×, both district routes and unlock rules, every map winnable with its arrival roster and with
either project, branch switch costs, sell and undo rules, project timing and undo, retry and loss recovery,
mid-wave save and resume, gate costs, save migration (v1, v2, damaged data), chest odds and sequences (Your Pick at
six, twelve unique, the cap, interrupted reveal), all 96 finds attainable, replay track, all tower tests and
weeklies, runs, and every final upgrade able to earn its banner.

Through the real interface in headless Chromium (`tools/ui`), with touch at 667×375 and 844×390 and with a mouse at
1024×768, 700×900 and 1280×720: the full lesson with tap and drag placement, the project choice with preview and
undo, upgrade / final / switch / priority / undo / sell arithmetic, pause, loss and retry, leaving and resuming a
battle after a page reload, chest opening with a reload mid-reveal, Your Pick, odds, open-all, a tower preview, a
tower test, a full three-map run, every era's valley and finale, and every menu screen.

## Honest gaps

- **Balance is simulated.** Difficulty numbers come from a test bot playing every map, test and weekly headlessly,
  with a margin on top. No person has played all 40 maps start to finish. Expect some maps to feel too easy or
  too tight for a human; `tools/balance.ts` regenerates the numbers.
- **Stars are untuned.** The third-star challenges are authored per map but were not played for fairness.
- **Enemies and villagers are drawn in code** (simple figures per era), not painted sprites; towers, backgrounds
  and collection items are painted.
- **Towers do not animate** beyond recoil, flashes and projectiles. Later-era visual rules (tides, platforms,
  blackout) are shown with simple markers.
- **Audio is synthesised** in the browser; there are no recorded tracks.
- **Weekly challenge** follows the device calendar and a fixed list of 12; there is no server.
- **Narrow portrait phones** get a "turn your phone" prompt instead of a portrait layout.
- **Real devices**: checked in headless Chromium only, not on physical phones, Safari or with screen readers.
- `window.stoneToSky` is exposed for the browser check scripts (it is how they hand planning to the test bot).

## Art and plugin use

Backgrounds, tower sheets and collection sheets were generated with the Higgsfield connector from the supplied
concept art (21 images, model Nano Banana 3 at 2k, 15.75 of the account's existing 15.8 credits; nothing was
purchased). Every job, prompt reference and output file is listed in `ART_SOURCES.md`. Fonts are Lilita One,
Nunito and Lora (SIL Open Font License) from the `@fontsource` packages, bundled locally.
