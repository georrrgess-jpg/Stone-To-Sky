// Build spots on all 55 maps: an audit, a scorer and an optimiser.
//   node tools/run.mjs tools/placement.ts [out.json]            audit + score report (exit code 1 when a hard rule fails)
//   node tools/run.mjs tools/placement.ts --write [out.json]    optimise every map and write the SPOTS table in src/data/maps.ts
//   node tools/run.mjs tools/placement.ts --only=a,b ...        just these maps
//   python3 -I tools/art/mapsheet.py out.json assets/bg <dir>   then draw the contact sheets from the JSON
// Hard rules: open painted ground (no water, rock, tree, building), clear of every road, the bridge and the gate,
// inside the map's camera, not under a HUD control and on screen on every phone in HUD_SCREENS (the artifact phones
// included) in the view the game really shows (World.fit with the spots), never under a HUD control on 4:3, spaced from
// every other spot and from project buildings, every road coverable. Soft (reported): a spot the 4:3 view crops,
// anything on the smallest phone frame, thin road coverage, a spot count outside 9 to 13.
//
// The score of a layout (higher is better), over road samples every 16 px on the camera:
//   sum over samples of weight * G(cover), G(x) = (1 - 0.55^x) / 0.45: the first spot in reach counts 1, a second 0.55,
//   a third 0.3 ... (cover adds 1 per spot within COVER_R, 0.33 within FAR_R only, scaled down for spots set far back);
//   weight: every road carries about the same total, bends count up to 1.5x, the last quarter before the gate 1.3x, a
//   trunk two roads share 1.5x; plus a bonus per road third with a spot in reach (front, middle and back all covered),
//   per road with three spots of its own, and for two back-row spots (room for long-range towers).
// The optimiser runs a greedy fill from several seeded starts, then moves single spots while the score improves.
import { readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import {
  MAP_LIST, HUD_SCREENS, COVER_R, FAR_R, NEAR_R, SITE_FOOT, ROAD_CLEAR, SITE_GAP, AVOID, AVOID_POLY, SPOT_PLAN,
  posAt, siteFaults, siteGapOk, hudProblems, hudHard, viewFor, isOpenGround, isWater, type BuiltMap, type View,
} from '../src/data/maps';
import type { Pt, SiteDef } from '../src/types';
import { botPlay } from '../src/sim/bot';
import { deepProbeBattle } from './soak';
import { arrivalRoster } from '../src/meta/save';
import { ERAS } from '../src/data/eras';
import { TESTS, WEEKLIES, testConfig, weeklyConfig } from '../src/data/challenges';

const args = process.argv.slice(2);
const WRITE = args.includes('--write');
const ONLY = (args.find((a) => a.startsWith('--only=')) || '').slice(7).split(',').filter(Boolean);
const out = args.find((a) => !a.startsWith('--'));
/** --baseline=spots.json ({id: {s: [[x, y]...]}}): also score an older layout with the same scorer. */
const BASE = (args.find((a) => a.startsWith('--baseline=')) || '').slice(11);
const baseline: Record<string, { s: Pt[] }> = BASE ? JSON.parse(readFileSync(BASE, 'utf8')) : {};
const t0 = performance.now();
const maps = MAP_LIST.filter((m) => !ONLY.length || ONLY.includes(m.id));

// ── scorer ───────────────────────────────────────────────────────────────────
interface Sample { x: number; y: number; r: number; w: number; bin: number }
/** `anchor`/`lam`: optional pull towards a reference layout (the spots the balance pass was tuned on), worth lam x the
 *  total road weight when every reference spot has a spot on it; used only where the optimum makes a map too easy. */
interface Field { samples: Sample[]; roadW: number[]; nRoads: number; anchor?: Pt[]; lam?: number }

function field(m: BuiltMap): Field {
  const cam = m.cam, raw: (Sample & { shared: boolean })[] = [];
  m.built.forEach((r, ri) => {
    const own: (Sample & { shared: boolean })[] = [];
    for (let s = 0; s <= r.len; s += 16) {
      const p = posAt(r, s);
      if (p.x < cam.x - 40 || p.x > cam.x + cam.w + 40 || p.y < cam.y - 40 || p.y > cam.y + cam.h + 40) continue;
      // a trunk an earlier road already sampled counts once (but heavier: every enemy walks it)
      const dup = raw.find((q) => q.r !== ri && Math.abs(q.x - p.x) < 12 && Math.abs(q.y - p.y) < 12);
      if (dup) { dup.shared = true; continue; }
      const a = posAt(r, Math.max(0, s - 36)).a, b = posAt(r, Math.min(r.len, s + 36)).a;
      let d = Math.abs(b - a); if (d > Math.PI) d = 2 * Math.PI - d;
      const bend = 1 + 0.5 * Math.min(1, d / 1.1);
      const last = s / r.len > 0.75 ? 1.3 : 1;
      own.push({ x: p.x, y: p.y, r: ri, w: bend * last, bin: 0, shared: false });
    }
    own.forEach((q, i) => { q.bin = Math.min(2, Math.floor((i / Math.max(1, own.length)) * 3)); });
    raw.push(...own);
  });
  for (const q of raw) if (q.shared) q.w *= 1.5;
  // every road carries about the same weight, so a long road (or a boat lane) cannot pull every spot its way
  const n = m.built.length, per = m.built.map((_, ri) => raw.filter((q) => q.r === ri).length);
  const mean = raw.length / Math.max(1, per.filter((k) => k > 0).length);
  for (const q of raw) q.w *= Math.max(0.6, Math.min(1.8, mean / (per[q.r] || 1)));
  const roadW = m.built.map((_, ri) => raw.filter((q) => q.r === ri).reduce((t, q) => t + q.w, 0));
  return { samples: raw, roadW, nRoads: n };
}

const GR = 0.55;
const G = (x: number) => (1 - Math.pow(GR, x)) / (1 - GR);
interface Cand { x: number; y: number; q: Int32Array; a: Float32Array; near: number; roads: number; back: boolean }

function candFor(f: Field, x: number, y: number, crop: boolean, small = false): Cand | null {
  const qs: number[] = [], as: number[] = [];
  let near = 1e9, roads = 0;
  f.samples.forEach((s, i) => {
    const d = Math.hypot(s.x - x, s.y - y);
    if (d < near) near = d;
    if (d < NEAR_R) roads |= 1 << s.r;
    if (d < COVER_R) { qs.push(i); as.push(1); } else if (d < FAR_R) { qs.push(i); as.push(0.33); }
  });
  if (!qs.length) return null;
  // spots close to the road read better and reach more of it; a spot the 4:3 view crops is a fallback
  // (and one under the HUD of the smallest phone frame is a little worse)
  const w = (near < 120 ? 1 : Math.max(0.45, 1 - (near - 120) / 140)) * (crop ? 0.75 : 1) * (small ? 0.85 : 1);
  return { x, y, q: Int32Array.from(qs), a: Float32Array.from(as.map((v) => v * w)), near, roads, back: near >= 115 };
}

/** Full score of a layout and its parts. */
const near = (a: Pt, c: { x: number; y: number }) => Math.max(0, 1 - Math.hypot(a[0] - c.x, a[1] - c.y) / 90);
function score(f: Field, set: Cand[]): { total: number; cover: number; bins: number; quota: number; back: number; anch: number } {
  const X = new Float64Array(f.samples.length);
  for (const c of set) for (let k = 0; k < c.q.length; k++) X[c.q[k]] += c.a[k];
  let cover = 0;
  for (let i = 0; i < X.length; i++) cover += f.samples[i].w * G(X[i]);
  // a bin counts as covered once a spot has it in common reach
  const hit = new Set<number>();
  for (const c of set) for (let k = 0; k < c.q.length; k++) if (c.a[k] >= 0.44) { const s = f.samples[c.q[k]]; hit.add(s.r * 3 + s.bin); }
  let bins = 0, quota = 0;
  f.roadW.forEach((w, ri) => {
    for (let b = 0; b < 3; b++) if (hit.has(ri * 3 + b) || !f.samples.some((s) => s.r === ri && s.bin === b)) bins += 0.07 * w;
    if (f.nRoads > 1) { const own = set.filter((c) => c.roads & (1 << ri)).length; quota += Math.min(3, own) * 0.05 * w; }
  });
  const total0 = f.roadW.reduce((t, w) => t + w, 0);
  const back = Math.min(2, set.filter((c) => c.back).length) * 0.01 * total0;
  let anch = 0;
  if (f.anchor && f.anchor.length && f.lam) anch = (f.lam * total0 * f.anchor.reduce((t, a) => t + Math.max(0, ...set.map((c) => near(a, c))), 0)) / f.anchor.length;
  return { total: cover + bins + quota + back + anch, cover, bins, quota, back, anch };
}

function rng(seed: number) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }

/** Greedy fill then single-spot moves; several seeded starts, best kept. `fixed` spots stay and count. */
function optimise(f: Field, cands: Cand[], n: number, fixed: Cand[] = [], starts = 8, apart = 0, variant = 0): Cand[] {
  const ok = (c: Cand, set: Cand[]) => set.every((o) => o === c || (siteGapOk(o, c) && (!apart || !fixed.length || fixed.includes(o) || Math.hypot(o.x - c.x, o.y - c.y) > apart)));
  let best: Cand[] = [], bestS = -1;
  for (let st = 0; st < starts; st++) {
    const rnd = rng(17 + st * 101 + variant * 7919);
    const set: Cand[] = [...fixed];
    const X = new Float64Array(f.samples.length);
    for (const c of set) for (let k = 0; k < c.q.length; k++) X[c.q[k]] += c.a[k];
    const pull = f.anchor && f.anchor.length && f.lam ? (f.lam * f.roadW.reduce((t, w) => t + w, 0)) / f.anchor.length : 0;
    const gain = (c: Cand) => {
      let g = 0; for (let k = 0; k < c.q.length; k++) { const x = X[c.q[k]]; g += f.samples[c.q[k]].w * (G(x + c.a[k]) - G(x)); }
      if (pull) g += pull * Math.max(0, ...f.anchor!.map((a) => near(a, c)));
      return g;
    };
    while (set.length < fixed.length + n) {
      // greedy on coverage gain (with noise after the first start), the exact score settles the top few
      const ranked = cands.filter((c) => !set.includes(c) && ok(c, set)).map((c) => ({ c, g: gain(c) * (st ? 0.75 + 0.5 * rnd() : 1) })).sort((a, b) => b.g - a.g).slice(0, 6);
      if (!ranked.length) break;
      let pick = ranked[0].c, ps = -1;
      for (const { c } of ranked) { const s = score(f, [...set, c]).total * (variant ? 0.97 + 0.06 * rnd() : 1); if (s > ps) { ps = s; pick = c; } }
      set.push(pick);
      for (let k = 0; k < pick.q.length; k++) X[pick.q[k]] += pick.a[k];
    }
    // local search: move one spot to the best legal cell while the score improves
    let cur = score(f, set).total;
    for (let pass = 0; pass < 8; pass++) {
      let moved = false;
      for (let i = fixed.length; i < set.length; i++) {
        const rest = set.filter((_, j) => j !== i);
        X.fill(0);
        for (const c of rest) for (let k = 0; k < c.q.length; k++) X[c.q[k]] += c.a[k];
        const top = cands.filter((c) => !rest.includes(c) && ok(c, rest)).map((c) => ({ c, g: gain(c) })).sort((a, b) => b.g - a.g).slice(0, 10);
        let bi: Cand | null = null, bs = cur;
        for (const { c } of top) { const s = score(f, [...rest, c]).total; if (s > bs + 1e-6) { bs = s; bi = c; } }
        if (bi && bi !== set[i]) { set[i] = bi; cur = bs; moved = true; }
      }
      if (!moved) break;
    }
    if (cur > bestS) { bestS = cur; best = [...set]; }
  }
  return best.slice(fixed.length);
}

// ── legality ─────────────────────────────────────────────────────────────────
const STEP = 12;
/** The views the game shows with these spots on the map (World.fit with the spots in its must-keep box). */
function realViews(m: BuiltMap, spots: { x: number; y: number }[]): View[] {
  return HUD_SCREENS.map((s) => viewFor(m.cam, s, m.built, [m.gate.x, m.gate.y], spots));
}

// ── audit ────────────────────────────────────────────────────────────────────
interface Row { id: string; era: string; hard: string[]; soft: string[]; score: number }

function audit(m: BuiltMap, f: Field): Row {
  const hard: string[] = [], soft: string[] = [];
  const gate: Pt = [m.gate.x, m.gate.y];
  const all = [...m.sites, ...m.projectSites];
  const views = realViews(m, all);
  for (const s of all) {
    const fl = siteFaults(m.era, m.built, m.cam, gate, s.x, s.y, [], true, undefined, null);
    const hp = hudProblems(views, s.x, s.y);
    if (hudHard(hp)) fl.push('hud(' + hp.filter((p) => !p.screen.warn).map((p) => p.screen.name + ' ' + p.what).join(',') + ')');
    if (fl.length) hard.push(`${s.id}(${s.x},${s.y}) ${fl.join('+')}`);
    for (const p of hp) if (!hudHard([p])) soft.push(`${s.id} ${p.what === 'off' ? 'cropped' : 'under the HUD'} on ${p.screen.name}`);
  }
  for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) if (!siteGapOk(all[i], all[j])) hard.push(`${all[i].id}/${all[j].id} overlap`);
  if (new Set(all.map((s) => s.id)).size !== all.length) hard.push('duplicate site ids');
  for (const p of m.projects || []) {
    if (p.type !== 'range' && p.type !== 'supply' && p.type !== 'wall' && p.type !== 'link') continue;
    const fl = siteFaults(m.era, m.built, m.cam, gate, p.x, p.y, [], true, p.type === 'wall' ? 40 : undefined, null);
    if (hudHard(hudProblems(views, p.x, p.y, { rx: 30, ry: 18, up: 50 }))) fl.push('hud');
    if (fl.length) hard.push(`project ${p.id} ${fl.join('+')}`);
    for (const s of all) if (!siteGapOk(s, p, { x: 84, y: 64 })) hard.push(`project ${p.id} on ${s.id}`);
  }
  // every road coverable. Over the road a phone player can see (on screen, not under a control): `reach` is the
  // share within reach of a spot; `best` is the share any legal spot could reach (what the art, the HUD and the
  // camera allow at all). Layouts are judged on reach / best; a low `best` is a framing note, not a spot fault.
  const dot = { rx: 4, ry: 4, up: 4 };
  const vis = f.samples.filter((q) => !hudProblems(views, q.x, q.y, dot).some((p) => !p.screen.soft));
  const free = freeCells(m);
  m.built.forEach((r, ri) => {
    const own = vis.filter((q) => q.r === ri);
    if (!own.length) { soft.push(`${r.id}: no visible road of its own (hidden by the HUD or shared trunk only)`); return; }
    const within = (pts: { x: number; y: number }[], q: { x: number; y: number }, d: number) => pts.some((s) => Math.hypot(s.x - q.x, s.y - q.y) < d);
    const reach = own.filter((q) => within(all, q, COVER_R)).length / own.length;
    const best = own.filter((q) => within(free, q, COVER_R)).length / own.length;
    const near = all.filter((s) => own.some((q) => Math.hypot(s.x - q.x, s.y - q.y) < NEAR_R)).length;
    const line = `${r.id}: ${(reach * 100).toFixed(0)}% of visible road covered (best possible ${(best * 100).toFixed(0)}%), ${near} spots near`;
    const share = best > 0 ? reach / best : 1;
    if (share < 0.8 || (near < 2 && best > 0.5 && reach < 0.9)) hard.push(line);
    else if (share < 0.95 || best < 0.6 || near < 3) soft.push(line);
  });
  const n = m.sites.length;
  if ((n < 9 || n > 13) && !m.lesson) soft.push(`${n} starting spots (+${m.projectSites.length} from a project)`);
  const sc = score(f, m.sites.map((s) => candFor(f, s.x, s.y, false)!).filter(Boolean)).total / f.roadW.reduce((t, w) => t + w, 0);
  return { id: m.id, era: m.era, hard, soft, score: sc };
}

const freeMemo = new Map<string, { x: number; y: number }[]>();
function freeCells(m: BuiltMap): { x: number; y: number }[] {
  if (freeMemo.has(m.id)) return freeMemo.get(m.id)!;
  const cells: { x: number; y: number }[] = [];
  for (let y = 7; y < 900; y += 14) for (let x = 7; x < 1600; x += 14) if (!siteFaults(m.era, m.built, m.cam, [m.gate.x, m.gate.y], x, y, [], false).length) cells.push({ x, y });
  freeMemo.set(m.id, cells);
  return cells;
}

// ── optimise and write ───────────────────────────────────────────────────────
function layoutFor(m: BuiltMap, f: Field, ref?: { s: Pt[]; p?: Pt[] }, lam = 0, variant = 0): { s: Pt[]; p: Pt[]; band: string } {
  void m.sites; // fills SPOT_PLAN
  const plan = SPOT_PLAN[m.id];
  const gate: Pt = [m.gate.x, m.gate.y];
  // every rule but the HUD, once; the HUD depends on where the view sits, which depends on the spots
  const base: { x: number; y: number }[] = [];
  for (let y = STEP / 2; y < 900; y += STEP) for (let x = STEP / 2; x < 1600; x += STEP) {
    if (x < m.cam.x || x > m.cam.x + m.cam.w || y < m.cam.y || y > m.cam.y + m.cam.h) continue;
    if (!siteFaults(m.era, m.built, m.cam, gate, x, y, [], false, undefined, null).length) base.push({ x, y });
  }
  // A phone shows a band of the valley; the game slides it to hold every spot when they fit in it. Try the default
  // band and bands slid up and down (the smallest phone's height), keep the best layout.
  const v0 = realViews(m, []);
  const spanMin = Math.min(...HUD_SCREENS.map((s, n) => (!s.soft && v0[n].span ? v0[n].span![3] - v0[n].span![1] : 1e9)));
  const bands: (number | null)[] = [null];
  if (spanMin < 900) for (let o = 0; o + spanMin <= 900 + 1e-6; o += 30) if (o <= gate[1] - 120 && o + spanMin >= gate[1] + 40) bands.push(o);
  let best: { s: Cand[]; p: Cand[]; sc: number; band: string } | null = null;
  // strict first (no spot outside the 4:3 view either); if nothing fits, let 4:3 crop; then one spot fewer (not below 9)
  const tiers: [boolean, number][] = [];
  for (let want = plan.want; want >= Math.min(plan.want, 9); want--) tiers.push([true, want], [false, want]);
  for (const [strict, want] of tiers) {
    if (best) break;
    for (const o of bands) {
      const banned = new Set<string>();
      const vb = o === null ? v0 : realViews(m, [{ x: gate[0], y: o + 70.5 }, { x: gate[0], y: o + spanMin - 20.5 }]);
      for (let tries = 0; tries < 10; tries++) {
        const cands = base.filter((c) => !banned.has(c.x + ',' + c.y)).map((c) => ({ c, hp: hudProblems(vb, c.x, c.y) })).filter((q) => !hudHard(q.hp))
          .map(({ c, hp }) => candFor(f, c.x, c.y, hp.some((p) => !p.screen.warn), hp.some((p) => p.screen.warn))).filter((c): c is Cand => !!c);
        f.anchor = ref && ref.s; f.lam = lam;
        const start = optimise(f, cands, want, [], o === null ? 8 : 4, 0, variant);
        if (start.length < want) break;
        f.anchor = ref && ref.p;
        let extra = plan.extra ? optimise(f, cands, plan.extra, start, 4, 150, variant) : [];
        // a "sites" project must open both of its spots: closer together if they will not fit apart
        if (extra.length < plan.extra) extra = optimise(f, cands, plan.extra, start, 4, 0, variant);
        if (extra.length < plan.extra) break;
        f.anchor = ref && ref.s;
        const all = [...start, ...extra];
        // check in the view the game will really show with these spots; ban what fails there and retry
        const views = realViews(m, all);
        // (4:3 tablets too: there a spot outside the view is not hard, but it should not happen)
        const bad = all.filter((c) => { const hp = hudProblems(views, c.x, c.y); return strict ? hp.some((p) => !p.screen.warn) : hudHard(hp); });
        if (!bad.length) {
          f.anchor = ref && ref.s;
          const sc = score(f, start).total + 0.5 * score(f, all).total;
          if (!best || sc > best.sc) best = { s: start, p: extra, sc, band: (o === null ? 'default' : 'y' + o + '+' + Math.round(spanMin)) + (strict ? '' : ', 4:3 may crop') + (want < plan.want ? `, ${want} spots` : '') };
          break;
        }
        if (process.env.DEBUG) console.log(m.id, o, 'retry', bad.map((c) => `${c.x},${c.y} ` + hudProblems(views, c.x, c.y).map((p) => p.screen.name + ' ' + p.what).join('/')).join('; '));
        for (const c of bad) for (const q of base) if (Math.abs(q.x - c.x) <= 24 && Math.abs(q.y - c.y) <= 24) banned.add(q.x + ',' + q.y);
      }
    }
  }
  f.anchor = undefined; f.lam = 0;
  if (!best) throw new Error(m.id + ': no layout passes the HUD check in the real view');
  return { s: best.s.map((c) => [c.x, c.y] as Pt), p: best.p.map((c) => [c.x, c.y] as Pt), band: best.band };
}

// ── balance guard ───────────────────────────────────────────────────────────
// Better spots make a map easier, and the enemy toughness per map (src/gen/balance.ts) was tuned on the old spots.
// --balance checks, per map, what the test suite asks (tools/tests.ts): the mixed bot wins with either project and
// its deep probe stays clean, a lazy build loses the finales (and most runs in the inserted eras), the tower tests and
// weeklies set on the map stay winnable. A map that fails gets a layout pulled towards its reference spots (--anchor
// file, else the spots now in SPOTS) by the smallest pull that passes; the result is written with the others.
const INSERTED = ['norse', 'renaissance', 'jazz'];
function applyLayout(m: BuiltMap, lay: { s: Pt[]; p: Pt[] }) {
  const extra = (m.projects || []).some((p) => p.type === 'sites');
  const tagged = [...lay.s.map((p) => ({ p, project: false })), ...(extra ? lay.p : []).map((p) => ({ p, project: true }))].sort((a, b) => a.p[0] - b.p[0] || a.p[1] - b.p[1]);
  const all: SiteDef[] = tagged.map((t, i) => ({ id: 's' + i, x: t.p[0], y: t.p[1], ...(t.project ? { group: 'project' } : {}) }));
  m.sites = all.filter((q) => !q.group); m.projectSites = all.filter((q) => q.group);
  for (const p of m.projects || []) if (p.type === 'sites') { p.sites = m.projectSites.map((q) => q.id); if (m.projectSites[0]) { p.x = m.projectSites[0].x; p.y = m.projectSites[0].y; } }
}
function balanceProblems(m: BuiltMap): string[] {
  // (project buildings are laid out again from the new spots when the table is written)
  const out: string[] = audit(m, field(m)).hard.filter((h) => !/^project \S+ on /.test(h)).map((h) => 'audit: ' + h);
  if (out.length) return out;
  const cfg = (seed = 7) => ({ mapId: m.id, mode: 'story' as const, seed, roster: arrivalRoster(m.id) });
  (m.projects ? [0, 1] : [0]).forEach((p) => { if (!botPlay(m, cfg(), { project: p }).won) out.push('mixed loses with project ' + 'AB'[p]); });
  const slot = ERAS[m.era].maps.indexOf(m.id);
  if (INSERTED.includes(m.era)) {
    const wins = [{ seed: 7, vary: 0 }, { seed: 11, vary: 1 }, { seed: 23, vary: 2 }].filter((pl) => botPlay(m, cfg(pl.seed), { style: 'lazy', project: 0, vary: pl.vary }).won).length;
    if (wins * 2 > 3 || (slot === 4 && wins)) out.push(`lazy wins ${wins}/3`);
  } else if (slot === 4 && botPlay(m, cfg(), { style: 'lazy', project: 0 }).won) out.push('lazy wins the finale');
  for (const opt of [{}, { early: true }, { style: 'lazy' as const }, { style: 'strong' as const, early: true }]) {
    const r = deepProbeBattle(m, cfg(), opt);
    if (r.problems.length) out.push('probe: ' + r.problems[0]);
  }
  for (const tt of TESTS.filter((t) => t.map === m.id)) { const c = testConfig(tt.tower, 7); if (![0, 1].some((branch) => botPlay(m, c, { branch }).won)) out.push(tt.id + ' lost'); }
  for (const w of WEEKLIES.filter((x) => x.map === m.id)) { const c = weeklyConfig(w.id, 7); if (![0, 1].some((branch) => botPlay(m, c, { branch }).won)) out.push(w.id + ' lost'); }
  return out;
}
if (args.includes('--balance')) {
  const ANCHOR = (args.find((a) => a.startsWith('--anchor=')) || '').slice(9);
  const refs: Record<string, { s: Pt[]; p?: Pt[] }> = ANCHOR ? JSON.parse(readFileSync(ANCHOR, 'utf8')) : {};
  const file = 'src/data/maps.ts';
  let src = readFileSync(file, 'utf8');
  const LAMS = [0.03, 0.06, 0.1, 0.16, 0.25, 0.4, 0.7, 1.2, 2.5];
  for (const m of maps) {
    const t = performance.now();
    const now = { s: m.sites.concat().map((q) => [q.x, q.y] as Pt), p: m.projectSites.map((q) => [q.x, q.y] as Pt) };
    const bad0 = balanceProblems(m);
    if (!bad0.length) { console.log(`ok   ${m.id}`); continue; }
    const ref = refs[m.id] || now, f = field(m);
    let done = false;
    const tries = LAMS.map((lam) => [lam, 0]).concat(...[1, 2, 3, 4, 5].map((v) => LAMS.map((lam) => [lam, v])));
    for (const [lam, variant] of tries) {
      const lay = layoutFor(m, f, ref, lam, variant);
      applyLayout(m, lay);
      const bad = balanceProblems(m);
      if (process.env.DEBUG) console.log('  ', m.id, lam, variant, bad.join('; '));
      if (bad.length) continue;
      const fmt = (l: Pt[]) => '[' + l.map(([x, y]) => `[${x}, ${y}]`).join(', ') + ']';
      const re = new RegExp(`^ {2}${m.id}: \\{ s: .*\\},$`, 'm');
      src = src.replace(re, `  ${m.id}: { s: ${fmt(lay.s)}${lay.p.length ? `, p: ${fmt(lay.p)}` : ''} },`);
      const sc = score(field(m), lay.s.map(([x, y]) => candFor(f, x, y, false)!)).total / f.roadW.reduce((a, w) => a + w, 0);
      console.log(`FIX  ${m.id} (${bad0.join('; ')}) -> pull ${lam} variant ${variant}, score ${sc.toFixed(3)}  ${(performance.now() - t).toFixed(0)} ms`);
      done = true;
      break;
    }
    if (!done) { applyLayout(m, now); console.log(`LEFT ${m.id}: ${bad0.join('; ')} (no pulled layout passes)`); }
  }
  writeFileSync(file, src);
  const r = spawnSync(process.execPath, ['tools/run.mjs', 'tools/placement.ts', '--bake-projects', ...(ONLY.length ? ['--only=' + ONLY.join(',')] : [])], { stdio: 'inherit' });
  process.exit(r.status ?? 1);
}

if (WRITE) {
  const file = 'src/data/maps.ts';
  const src = readFileSync(file, 'utf8');
  const cur = src.match(/\/\/ BEGIN SPOTS\n([\s\S]*?)\/\/ END SPOTS/);
  if (!cur) throw new Error('SPOTS markers not found in ' + file);
  // keep maps not optimised this run
  const keep: Record<string, string> = {};
  for (const line of cur[1].split('\n')) { const k = line.match(/^ {2}(\w+): /); if (k) keep[k[1]] = line; }
  for (const m of maps) {
    const f = field(m);
    const before = score(f, m.sites.map((s) => candFor(f, s.x, s.y, false)!).filter(Boolean)).total;
    const t = performance.now();
    const lay = layoutFor(m, f);
    const after = score(f, lay.s.map(([x, y]) => candFor(f, x, y, false)!)).total;
    const fmt = (l: Pt[]) => '[' + l.map(([x, y]) => `[${x}, ${y}]`).join(', ') + ']';
    keep[m.id] = `  ${m.id}: { s: ${fmt(lay.s)}${lay.p.length ? `, p: ${fmt(lay.p)}` : ''} },`;
    console.log(`${m.id.padEnd(15)} ${String(lay.s.length).padStart(2)}+${lay.p.length} score ${before.toFixed(1)} -> ${after.toFixed(1)} (${(((after - before) / before) * 100).toFixed(1)}%) band ${lay.band}  ${(performance.now() - t).toFixed(0)} ms`);
  }
  const order = MAP_LIST.map((m) => m.id).filter((id) => keep[id]);
  const body = 'const SPOTS: Record<string, { s: Pt[]; p?: Pt[]; q?: (Pt | null)[] }> = {\n' + order.map((id) => keep[id]).join('\n') + '\n};\n';
  writeFileSync(file, src.replace(cur[0], '// BEGIN SPOTS\n' + body + '// END SPOTS'));
  console.log(`\nwrote ${order.length} maps to ${file}; placing project buildings for the new spots...`);
  // project buildings stand on clear ground apart from the spots: a fresh run lays them out from the new spots
  const r = spawnSync(process.execPath, ['tools/run.mjs', 'tools/placement.ts', '--bake-projects', ...(ONLY.length ? ['--only=' + ONLY.join(',')] : [])], { stdio: 'inherit' });
  process.exit(r.status ?? 1);
}
if (args.includes('--bake-projects')) {
  const file = 'src/data/maps.ts';
  let src = readFileSync(file, 'utf8');
  for (const m of maps) {
    if (!m.projects) continue;
    const q = m.projects.map((p) => (p.type === 'range' || p.type === 'supply' || p.type === 'wall' || p.type === 'link') ? `[${Math.round(p.x)}, ${Math.round(p.y)}]` : 'null');
    const re = new RegExp(`^( {2}${m.id}: \\{ s: .*?)(, q: \\[.*?\\])? \\},$`, 'm');
    if (!re.test(src)) throw new Error('no SPOTS line for ' + m.id);
    src = src.replace(re, (_, head) => `${head}, q: [${q.join(', ')}] },`);
  }
  writeFileSync(file, src);
  console.log(`placed project buildings on ${maps.filter((m) => m.projects).length} maps; run without --write to audit`);
  process.exit(0);
}

const rows: Row[] = [];
const dump: unknown[] = [];
for (const m of maps) {
  const f = field(m);
  const row = audit(m, f);
  rows.push(row);
  const bad = new Set(row.hard.map((h) => h.split('(')[0]));
  const views = realViews(m, [...m.sites, ...m.projectSites]);
  dump.push({
    id: m.id, era: m.era, cam: m.cam, gate: m.gate, rule: m.rule || '',
    routes: m.built.map((r) => { const pts: number[][] = []; for (let s = 0; s <= r.len; s += 10) { const p = posAt(r, s); pts.push([Math.round(p.x), Math.round(p.y)]); } return { id: r.id, pts, water: r.water, len: r.len }; }),
    sites: m.sites.map((s) => ({ ...s, bad: bad.has(s.id) })), projectSites: m.projectSites.map((s) => ({ ...s, bad: bad.has(s.id) })),
    projects: (m.projects || []).map((p) => ({ id: p.id, type: p.type, x: p.x, y: p.y })),
    views: HUD_SCREENS.map((s, n) => { const v = views[n]; return { name: s.name, x: v.vx, y: v.vy, w: s.w / v.scale, h: s.h / v.scale, boxes: s.boxes.concat(v.extra || []).map((b) => [v.vx + b[0] / v.scale, v.vy + b[1] / v.scale, v.vx + b[2] / v.scale, v.vy + b[3] / v.scale]) }; }),
    hard: row.hard, soft: row.soft,
    free: out ? freeCells(m).map((c) => [c.x, c.y]) : [],
  });
}

let hardN = 0, softN = 0, scoreT = 0, baseT = 0, baseHid = 0;
for (const r of rows) {
  hardN += r.hard.length; softN += r.soft.length; scoreT += r.score;
  const m = maps.find((x) => x.id === r.id)!;
  let was = '';
  if (baseline[r.id]) { const f = field(m); const b = score(f, baseline[r.id].s.map(([x, y]) => candFor(f, x, y, false)!).filter(Boolean)).total / f.roadW.reduce((t, w) => t + w, 0); baseT += b; const bv = realViews(m, baseline[r.id].s.map(([x, y]) => ({ x, y }))); const hid = baseline[r.id].s.filter(([x, y]) => hudHard(hudProblems(bv, x, y))).length; baseHid += hid; was = ` (was ${b.toFixed(3)}${hid ? `, ${hid} under the HUD or off screen` : ''})`; }
  console.log(`${r.hard.length ? 'FAIL' : 'ok  '} ${r.id.padEnd(14)} ${String(m.sites.length).padStart(2)}+${m.projectSites.length} score ${r.score.toFixed(3)}${was}  ${r.hard.join('; ')}${r.soft.length ? '   (' + r.soft.join('; ') + ')' : ''}`);
}
const t1 = performance.now();
console.log(`\n${rows.length} maps, ${hardN} hard failures, ${softN} notes, mean score ${(scoreT / rows.length).toFixed(3)}${BASE ? ` (baseline ${(baseT / rows.length).toFixed(3)}, ${baseHid} baseline spots under the HUD or off screen)` : ''}; audit ${(t1 - t0).toFixed(0)} ms`);
console.log(`rules: foot ${JSON.stringify(SITE_FOOT)} road ${JSON.stringify(ROAD_CLEAR)} gap ${JSON.stringify(SITE_GAP)} reach ${COVER_R}; screens ${HUD_SCREENS.map((s) => s.name).join(' ')}`);

if (out) {
  // open-ground / water grid per era at 8 px for the sheets, and the avoid zones
  const grid: Record<string, string[]> = {};
  for (const era of new Set(maps.map((m) => m.era))) {
    const rowsG: string[] = [];
    for (let y = 4; y < 900; y += 8) { let row = ''; for (let x = 4; x < 1600; x += 8) row += isWater(era, x, y) ? 'w' : isOpenGround(era, x, y) ? '1' : '0'; rowsG.push(row); }
    grid[era] = rowsG;
  }
  writeFileSync(out, JSON.stringify({ maps: dump, grid, avoid: AVOID, avoidPoly: AVOID_POLY, foot: SITE_FOOT }));
}
process.exitCode = hardN ? 1 : 0;
