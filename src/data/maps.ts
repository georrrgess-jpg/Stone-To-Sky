// The 40 maps: roads, build spots, wave scripts, building projects and local rules.
// World space is 1600 x 900 over the painted valley. The river, bluff, standing stone,
// bridge and gate never move; roads, spots and rules change from map to map.
import type { EraId, MapDef, MapSlot, ProjectDef, ProjectType, Pt, Role, RouteDef, SiteDef, StarChallenge, WaveDef, WaveGroup } from '../types';
import { ERA_ORDER } from '../types';
import { ERAS, ERA_ECON, ERA_HP } from './eras';
import { GROUND_MASK, GROUND_W, GROUND_H } from '../gen/ground';
import { BALANCE } from '../gen/balance';

export const WORLD_W = 1600;
export const WORLD_H = 900;
export const GATE: Pt = [1483, 441];

// ── Road shapes (control points; the sim smooths them) ──────────────────────
const BRIDGE: Pt[] = [[1215, 552], [1300, 534], [1385, 535], [1452, 550], [1508, 574], [1482, 524], [1458, 476], [1483, 441]];
const TAIL: Pt[] = [[1508, 574], [1482, 524], [1458, 476], [1483, 441]];
const MILL_GATE: Pt = [905, 442];
const WEST_GATE: Pt = [1062, 526];

const SHAPES: Record<string, Pt[]> = {
  // across the meadow to the bridge and the town gate
  A: [[-90, 420], [120, 415], [300, 368], [470, 400], [560, 500], [690, 578], [850, 560], [960, 492], [1080, 528], ...BRIDGE],
  A2: [[-90, 392], [110, 380], [250, 440], [380, 520], [540, 470], [660, 430], [800, 470], [900, 560], [1060, 545], ...BRIDGE],
  B: [[130, -90], [150, 120], [215, 300], [400, 385], [620, 425], [840, 455], [1010, 505], [1100, 532], ...BRIDGE],
  B2: [[-90, 190], [70, 215], [190, 330], [330, 420], [500, 440], [640, 520], [820, 520], [980, 470], [1090, 520], ...BRIDGE],
  C: [[380, 990], [400, 830], [470, 740], [565, 650], [700, 612], [880, 600], [1040, 562], [1130, 540], ...BRIDGE],
  C2: [[520, 990], [500, 850], [430, 760], [470, 660], [600, 600], [760, 560], [930, 590], [1090, 545], ...BRIDGE],
  D: [[-90, 330], [100, 332], [260, 420], [420, 520], [560, 590], [660, 560], [800, 530], [950, 565], [1090, 535], ...BRIDGE],
  D2: [[-90, 470], [90, 452], [230, 430], [380, 455], [520, 560], [640, 620], [800, 615], [960, 540], [1085, 530], ...BRIDGE],
  // the far bank: straight to the gate without crossing the bridge
  E: [[1690, 705], [1590, 722], [1480, 772], [1372, 762], [1328, 694], [1396, 640], [1500, 640], [1566, 612], ...TAIL],
  F: [[1320, 990], [1345, 830], [1430, 722], [1530, 652], [1566, 612], ...TAIL],
  F2: [[1690, 800], [1570, 760], [1470, 700], [1500, 640], [1566, 612], ...TAIL],
  // boats: down the upper river, land on the meadow, walk to the bridge
  W: [[520, -90], [440, 60], [345, 170], [352, 250], [470, 300], [640, 346], [770, 372], [820, 420], [900, 480], [1020, 512], [1105, 532], ...BRIDGE],
  // boats: up the lower river, land beside the bridge
  W2: [[600, 990], [690, 860], [850, 765], [1010, 700], [1110, 650], [1140, 600], [1160, 562], ...BRIDGE],
  // district roads to the mill gate
  N1: [[40, 40], [170, 230], [330, 350], [470, 440], [640, 470], [790, 445], MILL_GATE],
  N2: [[300, 830], [430, 665], [560, 585], [700, 545], [815, 482], MILL_GATE],
  N3: [[-90, 520], [80, 470], [250, 395], [420, 395], [560, 470], [700, 500], [820, 462], MILL_GATE],
  N4: [[620, 960], [640, 790], [560, 690], [600, 600], [720, 560], [800, 500], MILL_GATE],
  // boats to the mill gate
  WN: [[520, -90], [440, 60], [345, 170], [352, 250], [470, 300], [640, 346], [760, 372], [820, 410], MILL_GATE],
  // district roads to the west gate
  V1: [[-90, 285], [150, 292], [330, 372], [500, 384], [640, 452], [800, 520], [950, 502], WEST_GATE],
  V2: [[380, 990], [430, 780], [540, 665], [700, 622], [860, 592], [980, 560], WEST_GATE],
  V3: [[130, -90], [160, 150], [250, 310], [300, 450], [430, 560], [600, 560], [760, 470], [900, 470], [1000, 515], WEST_GATE],
  V4: [[-90, 440], [120, 440], [300, 405], [470, 470], [560, 590], [720, 600], [880, 540], [990, 545], WEST_GATE],
};

const CAMS = {
  east: { x: 430, y: 235, w: 1170, h: 658 },
  wide: { x: 150, y: 150, w: 1450, h: 750 },
  full: { x: 0, y: 0, w: 1600, h: 900 },
  north: { x: 60, y: 30, w: 1170, h: 658 },
  west: { x: 0, y: 150, w: 1170, h: 658 },
  mid: { x: 250, y: 200, w: 1300, h: 700 },
};

// ── Smooth routes ────────────────────────────────────────────────────────────
export interface Route {
  id: string; pts: Pt[]; len: number; cum: number[];
  water: [number, number][]; elev: [number, number][];
  forks: { s: number; to: string; toS: number }[];
}

function smooth(ctrl: Pt[]): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i < ctrl.length - 1; i++) {
    const p0 = ctrl[Math.max(0, i - 1)], p1 = ctrl[i], p2 = ctrl[i + 1], p3 = ctrl[Math.min(ctrl.length - 1, i + 2)];
    const steps = Math.max(4, Math.round(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) / 14));
    for (let k = 0; k < steps; k++) {
      const u = k / steps, u2 = u * u, u3 = u2 * u;
      out.push([
        0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * u + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * u2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * u3),
        0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * u + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * u2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * u3),
      ]);
    }
  }
  out.push(ctrl[ctrl.length - 1]);
  return out;
}

export function buildRoute(def: RouteDef, all: RouteDef[]): Route {
  const pts = smooth(def.pts);
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const len = cum[cum.length - 1];
  return {
    id: def.id, pts, cum, len,
    water: (def.water || []).map(([a, b]) => [a * len, b * len] as [number, number]),
    elev: (def.elev || []).map(([a, b]) => [a * len, b * len] as [number, number]),
    forks: (def.forks || []).map((f) => ({ s: f.at * len, to: f.to, toS: f.toAt })),
  };
}

/** Position and heading at distance s along a route. */
export function posAt(r: Route, s: number): { x: number; y: number; a: number } {
  if (s <= 0) return { x: r.pts[0][0], y: r.pts[0][1], a: Math.atan2(r.pts[1][1] - r.pts[0][1], r.pts[1][0] - r.pts[0][0]) };
  if (s >= r.len) { const n = r.pts.length - 1; return { x: r.pts[n][0], y: r.pts[n][1], a: Math.atan2(r.pts[n][1] - r.pts[n - 1][1], r.pts[n][0] - r.pts[n - 1][0]) }; }
  let lo = 0, hi = r.cum.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (r.cum[m] <= s) lo = m; else hi = m; }
  const u = (s - r.cum[lo]) / (r.cum[hi] - r.cum[lo] || 1);
  const a = r.pts[lo], b = r.pts[hi];
  return { x: a[0] + (b[0] - a[0]) * u, y: a[1] + (b[1] - a[1]) * u, a: Math.atan2(b[1] - a[1], b[0] - a[0]) };
}

/** Nearest point on a route to (x, y): distance along it and world distance. */
export function nearestOn(r: Route, x: number, y: number): { s: number; d: number; x: number; y: number } {
  let best = 1e9, bs = 0, bx = 0, by = 0;
  for (let i = 0; i < r.pts.length - 1; i++) {
    const a = r.pts[i], b = r.pts[i + 1];
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const l2 = dx * dx + dy * dy || 1;
    let u = ((x - a[0]) * dx + (y - a[1]) * dy) / l2;
    u = u < 0 ? 0 : u > 1 ? 1 : u;
    const px = a[0] + dx * u, py = a[1] + dy * u;
    const d = Math.hypot(px - x, py - y);
    if (d < best) { best = d; bs = r.cum[i] + Math.sqrt(l2) * u; bx = px; by = py; }
  }
  return { s: bs, d: best, x: bx, y: by };
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
/** Decode a base64 bitmask (MSB first) into one byte per cell. */
export function unpackBits(b64: string, n: number): Uint8Array {
  const out = new Uint8Array(n);
  let k = 0;
  for (let i = 0; i < b64.length && k < n; i++) {
    const v = B64.indexOf(b64[i]);
    if (v < 0) break;
    for (let b = 5; b >= 0 && k < n; b--) out[k++] = (v >> b) & 1;
  }
  return out;
}

// ── Ground mask (painted meadow) ─────────────────────────────────────────────
const maskCache: Record<string, Uint8Array> = {};
function maskOf(era: EraId): Uint8Array {
  if (maskCache[era]) return maskCache[era];
  const b64 = GROUND_MASK[era] || GROUND_MASK.middle;
  const bits = unpackBits(b64, GROUND_W * GROUND_H);
  return (maskCache[era] = bits);
}
/** True when the painted ground at (x, y) is open meadow (not water, rock, trees or buildings). */
export function isOpenGround(era: EraId, x: number, y: number, pad = 0): boolean {
  const m = maskOf(era);
  const test = (px: number, py: number) => {
    const cx = Math.floor((px / WORLD_W) * GROUND_W), cy = Math.floor((py / WORLD_H) * GROUND_H);
    if (cx < 0 || cy < 0 || cx >= GROUND_W || cy >= GROUND_H) return false;
    return m[cy * GROUND_W + cx] === 1;
  };
  if (!test(x, y)) return false;
  if (pad > 0) return test(x - pad, y) && test(x + pad, y) && test(x, y - pad * 0.6) && test(x, y + pad * 0.6);
  return true;
}

// ── Build spots ──────────────────────────────────────────────────────────────
interface SiteSpec { add?: Pt[]; drop?: number[]; count?: number }

function genSites(era: EraId, routes: Route[], cam: { x: number; y: number; w: number; h: number }, gate: Pt, spec: SiteSpec, max: number): SiteDef[] {
  const cands: { x: number; y: number; score: number; r: number }[] = [];
  const inset = 70;
  const ok = (x: number, y: number) => {
    if (x < cam.x + inset || x > cam.x + cam.w - inset - 40 || y < cam.y + inset + 20 || y > cam.y + cam.h - inset) return false;
    if (!isOpenGround(era, x, y, 26)) return false;
    if (Math.hypot(x - gate[0], y - gate[1]) < 95) return false;
    for (const r of routes) if (nearestOn(r, x, y).d < 52) return false;
    return true;
  };
  for (let ri = 0; ri < routes.length; ri++) {
    const r = routes[ri];
    for (let s = 60; s < r.len - 40; s += 34) {
      const p = posAt(r, s);
      const wet = r.water.some(([a, b]) => s >= a && s <= b);
      for (const side of [-1, 1]) for (const off of wet ? [84, 108, 132] : [66, 84, 104]) {
        const x = p.x + Math.cos(p.a + (Math.PI / 2) * side) * off, y = p.y + Math.sin(p.a + (Math.PI / 2) * side) * off;
        if (!ok(x, y)) continue;
        // score: how much road lies within reach of this spot
        let cover = 0;
        for (const q of routes) for (let t = 0; t < q.len; t += 30) { const w = posAt(q, t); if (Math.hypot(w.x - x, w.y - y) < 170) cover++; }
        cands.push({ x, y, score: cover, r: ri });
      }
    }
  }
  cands.sort((a, b) => b.score - a.score || a.x - b.x || a.y - b.y);
  // last-stand spots beside the bridge and the gate road, when the map shows them
  const anchors: Pt[] = gate === GATE ? [[1408, 664], [1150, 468]] : [];
  const picked0 = anchors.filter((a) => ok(a[0], a[1])).map((a) => ({ x: a[0], y: a[1], score: 99, r: 0 }));
  const picked: { x: number; y: number; score: number; r: number }[] = picked0;
  const free = (c: { x: number; y: number }) => picked.every((p) => Math.hypot(p.x - c.x, p.y - c.y) >= 108);
  // every road gets its share of spots first, spread along its length
  const quota = Math.max(3, Math.floor((max / routes.length) * 0.7));
  for (let ri = 0; ri < routes.length; ri++) {
    let n = picked.filter((p) => nearestOn(routes[ri], p.x, p.y).d < 150).length;
    for (const c of cands) { if (n >= quota) break; if (c.r === ri && free(c)) { picked.push(c); n++; } }
  }
  for (const c of cands) { if (picked.length >= max) break; if (free(c)) picked.push(c); }
  for (const a of spec.add || []) picked.push({ x: a[0], y: a[1], score: 0, r: 0 });
  picked.sort((a, b) => a.x - b.x || a.y - b.y);
  return picked.filter((_, i) => !(spec.drop || []).includes(i)).map((p, i) => ({ id: 's' + i, x: Math.round(p.x), y: Math.round(p.y) }));
}

// ── Wave scripts ─────────────────────────────────────────────────────────────
// A wave is a few tokens: PATTERN[*mult]@route[+delaySeconds]
//  L loose runners · S surge · P tight pack · T scouts · G guards with runners · H heavies
//  E escorted heavy · C couriers · F formation · B boss with escorts
function waveFromSpec(spec: string, idx: number, total: number, routeIds: string[], note?: string): WaveDef {
  const b = 1 + idx * (2.2 / Math.max(6, total));
  const hp = 1 + idx * 0.085;
  const groups: WaveGroup[] = [];
  for (const tok of spec.trim().split(/\s+/)) {
    const m = /^([LSPTGHECFB])(?:\*([\d.]+))?@(\d)(?:\+([\d.]+))?$/.exec(tok);
    if (!m) throw new Error('bad wave token ' + tok);
    const mult = m[2] ? parseFloat(m[2]) : 1;
    const route = routeIds[Math.min(routeIds.length - 1, parseInt(m[3], 10))];
    const t = m[4] ? parseFloat(m[4]) : 0;
    const n = (x: number) => Math.max(1, Math.round(x * b * mult));
    const g = (role: Role, count: number, gap: number, dt = 0, extra: Partial<WaveGroup> = {}) => groups.push({ t: t + dt, role, n: count, gap, route, hpMul: hp, ...extra });
    switch (m[1]) {
      case 'L': g('runner', n(5), 1.25); break;
      case 'S': g('runner', n(7), 0.5); break;
      case 'P': g('runner', n(6), 0.28); break;
      case 'T': g('scout', n(5), 0.7); break;
      case 'G': g('guard', Math.max(1, Math.round((1 + b * 0.7) * mult)), 1.7); g('runner', n(4), 0.45, 0.5); break;
      case 'H': g('heavy', Math.max(1, Math.round((0.5 + b * 0.5) * mult)), 3.6); break;
      case 'E': g('heavy', Math.max(1, Math.round(b * 0.45 * mult)), 4); g('guard', 2, 0.9, 0.6); g('runner', n(3), 0.5, 2.2); break;
      case 'C': g('courier', n(4), 0.9); break;
      case 'F': g('runner', n(8), 0.34, 0, { formation: true }); g('guard', Math.max(1, Math.round(b * 0.5)), 1.2, 0.3, { formation: true }); break;
      case 'B': g('boss', 1, 1, 2); g('guard', 2, 1.1, 0); g('runner', n(4), 0.5, 4); break;
    }
  }
  groups.sort((a, c) => a.t - c.t);
  return { groups, note };
}

const TPL: Record<string, string[]> = {
  lesson: ['L*0.6@0', 'S*0.6@0', 'L*0.7@0 G*0.5@0+6'],
  one: ['L@0', 'S@0', 'P@0', 'T@0', 'G@0', 'S@0 T@0+6', 'H@0', 'P@0 G@0+5', 'E@0', 'S@0 P@0+5 H@0+9'],
  oneFast: ['L@0', 'T@0', 'S@0', 'P@0 T@0+5', 'S*1.2@0', 'G@0', 'T*1.3@0 S@0+4', 'H@0 P@0+6', 'S*1.3@0 T@0+3', 'P@0 S@0+4 T*1.2@0+8'],
  fork: ['L@0', 'G*0.7@1', 'S@0', 'H@1', 'L@0 G@1+4', 'C@0', 'E@1', 'P@0 H@1+3', 'C@0 G@1+3', 'E@1 S@0+2 C@0+9'],
  two: ['L@0', 'S@1', 'P@0', 'G@1', 'L@0 L@1+3', 'T@0 S@1+5', 'H@0', 'P@1 G@0+3', 'S@0 S@1+1', 'E@0 P@1+4', 'C@1 H@0+4', 'E@0 E@1+3 S@0+10'],
  mill: ['T@0', 'T*1.2@0', 'L@0 P@0+7', 'S@0 P@0+5', 'G@0 L@1+3', 'H@0 S@1+2', 'G@0 S@1+5', 'P@0 L@1+2', 'S@0 S@1+1', 'E@0 S@1+3', 'E@0 T@1+2 S@1+7', 'B@0 P@1+3 S@1+9'],
  finale2: ['L@0', 'S@1', 'G@0', 'P@1 T@0+4', 'H@0 L@1+3', 'S@0 S@1+2', 'E@1', 'C@0 G@1+3', 'P@0 P@1+1', 'E@0 H@1+5', 'S@0 S@1+1 T@0+7', 'B@0 E@1+4 S@1+12'],
  finale3: ['L@0', 'S@1', 'P@2', 'G@0 L@1+4', 'H@2 T@0+3', 'S@0 S@2+2', 'E@1', 'C@0 G@2+3', 'P@0 P@1+1 T@2+5', 'E@2 H@0+5', 'S@0 S@1+1 S@2+2', 'B@0 E@1+4 S@2+8 P@1+13'],
  water: ['L@0', 'S@1', 'P@0', 'G@1', 'T@0 L@1+3', 'H@0', 'S@1 S@0+4', 'G@0 P@1+3', 'E@1', 'S@0 P@1+2 H@0+9'],
  formation: ['L@0', 'F*0.7@0', 'S@1', 'F@1', 'G@0 L@1+3', 'F@0 T@1+5', 'H@1', 'F@0 F@1+2', 'E@0 S@1+4', 'F*1.2@0 H@1+3 C@0+9'],
};

// ── Map table ────────────────────────────────────────────────────────────────
interface Spec {
  id: string; slot: MapSlot; cam: keyof typeof CAMS; routes: string[]; tpl: string;
  gate?: Pt; sites?: SiteSpec; n?: number; start?: number; grant?: number;
  proj?: [ProjectType, string, ProjectType, string]; ch: StarChallenge; rule?: string;
  water?: Record<string, [number, number][]>; elev?: Record<string, [number, number][]>;
  forks?: [string, number, string, number][];
}

const SPECS: Record<EraId, Spec[]> = {
  stone: [
    { id: 'river_camp', slot: 'arrival', cam: 'east', routes: ['A'], tpl: 'lesson', start: 180, n: 7, ch: { type: 'noLeak3' } },
    { id: 'reed_creek', slot: 'districtA', cam: 'north', routes: ['N1'], tpl: 'oneFast', gate: MILL_GATE, proj: ['sites', 'raised_bank', 'slow', 'deep_ditch'], ch: { type: 'maxTowers', n: 5 } },
    { id: 'orchard_path', slot: 'districtB', cam: 'west', routes: ['V4', 'V2'], tpl: 'fork', gate: WEST_GATE, proj: ['supply', 'grain_store', 'wall', 'stone_wall'], ch: { type: 'noSell' }, forks: [['V4', 0.6, 'V2', 0.66]] },
    { id: 'stone_bend', slot: 'next', cam: 'wide', routes: ['B', 'D'], tpl: 'two', proj: ['range', 'lookout_hill', 'hazard', 'thorn_fence'], ch: { type: 'oneKind' } },
    { id: 'last_harvest', slot: 'finale', cam: 'wide', routes: ['A2', 'C'], tpl: 'finale2', proj: ['sites', 'log_bridge', 'supply', 'grain_store'], ch: { type: 'noLeak3' }, rule: 'converge' },
  ],
  bronze: [
    { id: 'clay_dock', slot: 'arrival', cam: 'east', routes: ['D'], tpl: 'one', proj: ['slow', 'side_canal', 'range', 'watch_step'], ch: { type: 'noSell' }, rule: 'channels' },
    { id: 'canal_walk', slot: 'districtA', cam: 'west', routes: ['V1'], tpl: 'oneFast', gate: WEST_GATE, proj: ['sites', 'new_dock', 'link', 'kiln_yard'], ch: { type: 'maxTowers', n: 5 }, rule: 'channels' },
    { id: 'copper_hill', slot: 'districtB', cam: 'north', routes: ['N3', 'N2'], tpl: 'fork', gate: MILL_GATE, proj: ['supply', 'fish_weir', 'wall', 'clay_wall'], ch: { type: 'noLeak3' }, rule: 'channels', forks: [['N3', 0.55, 'N2', 0.6]] },
    { id: 'low_fields', slot: 'next', cam: 'wide', routes: ['A', 'C2'], tpl: 'two', proj: ['sites', 'new_dock', 'slow', 'side_canal'], ch: { type: 'noFinal' }, rule: 'crossing1' },
    { id: 'high_water', slot: 'finale', cam: 'full', routes: ['B2', 'C', 'D2'], tpl: 'finale3', proj: ['link', 'kiln_yard', 'wall', 'clay_wall'], ch: { type: 'noLeak3' }, rule: 'crossing' },
  ],
  ancient: [
    { id: 'old_road', slot: 'arrival', cam: 'wide', routes: ['B'], tpl: 'one', proj: ['slow', 'sand_pit', 'range', 'signal_fire'], ch: { type: 'noSell' }, rule: 'formation' },
    { id: 'stone_road', slot: 'districtA', cam: 'west', routes: ['V3'], tpl: 'oneFast', gate: WEST_GATE, proj: ['sites', 'paved_square', 'link', 'barracks'], ch: { type: 'oneKind' }, rule: 'formation' },
    { id: 'east_market', slot: 'districtB', cam: 'east', routes: ['A2', 'F'], tpl: 'fork', proj: ['supply', 'toll_post', 'wall', 'city_wall'], ch: { type: 'maxTowers', n: 6 }, rule: 'formation' },
    { id: 'twin_roads', slot: 'next', cam: 'wide', routes: ['A', 'D2'], tpl: 'formation', proj: ['sites', 'paved_square', 'hazard', 'spike_row'], ch: { type: 'noLeak3' }, rule: 'formation', forks: [['A', 0.32, 'D2', 0.34]] },
    { id: 'city_gate', slot: 'finale', cam: 'full', routes: ['B', 'C2', 'E'], tpl: 'finale3', proj: ['link', 'barracks', 'slow', 'sand_pit'], ch: { type: 'noFinal' }, rule: 'formation' },
  ],
  middle: [
    { id: 'orchard_wall', slot: 'arrival', cam: 'mid', routes: ['C'], tpl: 'one', proj: ['slow', 'moat', 'range', 'watch_tower'], ch: { type: 'noSell' } },
    { id: 'mill_creek', slot: 'districtA', cam: 'north', routes: ['N1', 'N4'], tpl: 'mill', gate: MILL_GATE, start: 340, grant: 100, proj: ['link', 'mill_link', 'sites', 'ferry'], ch: { type: 'maxTowers', n: 6 } },
    { id: 'west_bank', slot: 'districtB', cam: 'west', routes: ['V1', 'V2'], tpl: 'fork', gate: WEST_GATE, proj: ['supply', 'market_stall', 'wall', 'drawbridge'], ch: { type: 'noLeak3' }, forks: [['V1', 0.62, 'V2', 0.7]] },
    { id: 'toll_bridge', slot: 'next', cam: 'east', routes: ['B2', 'C2'], tpl: 'two', proj: ['sites', 'ferry', 'hazard', 'caltrops'], ch: { type: 'oneKind' }, rule: 'escort' },
    { id: 'castle_siege', slot: 'finale', cam: 'full', routes: ['B2', 'D', 'F'], tpl: 'finale3', proj: ['link', 'mill_link', 'slow', 'moat'], ch: { type: 'noLeak3' }, rule: 'ram' },
  ],
  sail: [
    { id: 'port_office', slot: 'arrival', cam: 'wide', routes: ['A2', 'W'], tpl: 'water', proj: ['slow', 'sea_chain', 'range', 'beacon'], ch: { type: 'noSell' }, rule: 'tide', water: { W: [[0, 0.47]] } },
    { id: 'dry_dock', slot: 'districtA', cam: 'north', routes: ['N2', 'WN'], tpl: 'water', gate: MILL_GATE, proj: ['sites', 'quay', 'link', 'rope_walk'], ch: { type: 'maxTowers', n: 6 }, rule: 'tide', water: { WN: [[0, 0.86]] } },
    { id: 'salt_yard', slot: 'districtB', cam: 'east', routes: ['F2', 'W2'], tpl: 'water', proj: ['supply', 'customs_house', 'wall', 'breakwater'], ch: { type: 'noLeak3' }, rule: 'tide', water: { W2: [[0, 0.56]] } },
    { id: 'canal_gate', slot: 'next', cam: 'wide', routes: ['C', 'W'], tpl: 'two', proj: ['sites', 'quay', 'hazard', 'shoal'], ch: { type: 'noFinal' }, rule: 'tide', water: { W: [[0, 0.47]] } },
    { id: 'night_fleet', slot: 'finale', cam: 'full', routes: ['D', 'W', 'W2'], tpl: 'finale3', proj: ['link', 'rope_walk', 'slow', 'sea_chain'], ch: { type: 'noLeak3' }, rule: 'fleet', water: { W: [[0, 0.47]], W2: [[0, 0.56]] } },
  ],
  steam: [
    { id: 'brick_yard', slot: 'arrival', cam: 'east', routes: ['D2'], tpl: 'one', proj: ['slow', 'level_crossing', 'range', 'gas_lamps'], ch: { type: 'noSell' }, rule: 'rail' },
    { id: 'rail_pass', slot: 'districtA', cam: 'west', routes: ['V4'], tpl: 'oneFast', gate: WEST_GATE, proj: ['sites', 'siding', 'link', 'boiler_house'], ch: { type: 'maxTowers', n: 5 }, rule: 'rail' },
    { id: 'pump_street', slot: 'districtB', cam: 'east', routes: ['C2', 'F2'], tpl: 'fork', proj: ['supply', 'coal_depot', 'wall', 'iron_fence'], ch: { type: 'noLeak3' }, rule: 'rail' },
    { id: 'train_yard', slot: 'next', cam: 'wide', routes: ['B', 'C'], tpl: 'two', proj: ['sites', 'siding', 'hazard', 'steam_vent'], ch: { type: 'oneKind' }, rule: 'rail' },
    { id: 'last_train', slot: 'finale', cam: 'full', routes: ['A2', 'C2', 'B2'], tpl: 'finale3', proj: ['link', 'boiler_house', 'slow', 'level_crossing'], ch: { type: 'noFinal' }, rule: 'platforms' },
  ],
  modern: [
    { id: 'ring_road', slot: 'arrival', cam: 'wide', routes: ['B2'], tpl: 'one', proj: ['slow', 'speed_bumps', 'range', 'floodlights'], ch: { type: 'noSell' }, rule: 'marks' },
    { id: 'stadium', slot: 'districtA', cam: 'north', routes: ['N3', 'N4'], tpl: 'two', gate: MILL_GATE, n: 10, proj: ['sites', 'parking_deck', 'link', 'relay_mast'], ch: { type: 'maxTowers', n: 6 }, rule: 'marks', elev: { N3: [[0.3, 0.52]] } },
    { id: 'east_station', slot: 'districtB', cam: 'east', routes: ['A', 'F'], tpl: 'fork', proj: ['supply', 'ticket_hall', 'wall', 'barrier_line'], ch: { type: 'noLeak3' }, rule: 'marks', elev: { A: [[0.42, 0.6]] } },
    { id: 'crossroads', slot: 'next', cam: 'wide', routes: ['D', 'C2'], tpl: 'two', proj: ['sites', 'parking_deck', 'hazard', 'road_works'], ch: { type: 'noFinal' }, rule: 'outage', elev: { D: [[0.3, 0.46]] } },
    { id: 'blackout', slot: 'finale', cam: 'full', routes: ['B', 'D2', 'F2'], tpl: 'finale3', proj: ['link', 'relay_mast', 'slow', 'speed_bumps'], ch: { type: 'noLeak3' }, rule: 'blackout', elev: { B: [[0.34, 0.5]] } },
  ],
  future: [
    { id: 'roof_garden', slot: 'arrival', cam: 'mid', routes: ['C2'], tpl: 'one', proj: ['slow', 'grav_field', 'range', 'sensor_mast'], ch: { type: 'noSell' }, rule: 'power' },
    { id: 'sky_bridge', slot: 'districtA', cam: 'west', routes: ['V3', 'V2'], tpl: 'two', gate: WEST_GATE, n: 10, proj: ['sites', 'sky_deck', 'link', 'power_line'], ch: { type: 'maxTowers', n: 6 }, rule: 'power', elev: { V3: [[0.35, 0.55]] } },
    { id: 'river_park', slot: 'districtB', cam: 'north', routes: ['N1', 'N2'], tpl: 'fork', gate: MILL_GATE, proj: ['supply', 'solar_field', 'wall', 'shield_wall'], ch: { type: 'noLeak3' }, rule: 'power', forks: [['N1', 0.5, 'N2', 0.55]] },
    { id: 'sea_wall', slot: 'next', cam: 'wide', routes: ['D2', 'C'], tpl: 'two', proj: ['sites', 'sky_deck', 'hazard', 'spark_fence'], ch: { type: 'oneKind' }, rule: 'power' },
    { id: 'sky_city', slot: 'finale', cam: 'full', routes: ['A', 'B2', 'C2'], tpl: 'finale3', proj: ['link', 'power_line', 'slow', 'grav_field'], ch: { type: 'noLeak3' }, rule: 'crawler' },
  ],
};

const PROJECT_ICON: Record<ProjectType, string> = { sites: 'sites', link: 'link', slow: 'slow', supply: 'supply', wall: 'wall', hazard: 'hazard', range: 'range' };

function makeProject(mapId: string, i: number, type: ProjectType, textId: string, routes: Route[], sites: SiteDef[], extra: SiteDef[], gate: Pt): ProjectDef {
  const main = routes[0];
  const other = routes[routes.length - 1];
  const p: ProjectDef = { id: textId, type, x: gate[0] - 120, y: gate[1] + 40, icon: PROJECT_ICON[type] };
  const along = (r: Route, f: number, off: number) => { const q = posAt(r, r.len * f); return { x: q.x + Math.cos(q.a + Math.PI / 2) * off, y: q.y + Math.sin(q.a + Math.PI / 2) * off }; };
  if (type === 'sites') { p.sites = extra.map((s) => s.id); const c = extra[0] || sites[0]; p.x = c.x; p.y = c.y; }
  else if (type === 'slow') { const r = i === 0 ? main : other; p.route = r.id; p.from = 0.52; p.to = 0.68; const q = along(r, 0.6, 0); p.x = q.x; p.y = q.y; p.amount = 0.68; }
  else if (type === 'hazard') { const r = i === 0 ? main : other; p.route = r.id; p.from = 0.4; p.to = 0.54; const q = along(r, 0.47, 0); p.x = q.x; p.y = q.y; p.amount = 5; }
  else if (type === 'link') { const q = along(main, 0.62, -120); p.x = q.x; p.y = q.y; p.amount = 2; }
  else if (type === 'range') { const q = along(main, 0.5, 100); p.x = q.x; p.y = q.y; p.amount = 0.25; }
  else if (type === 'supply') { p.amount = 0.25; const q = along(main, 0.82, 110); p.x = q.x; p.y = q.y; }
  else if (type === 'wall') { p.amount = 5; p.x = gate[0] - 70; p.y = gate[1] + 55; }
  void mapId;
  return p;
}

export interface BuiltMap extends MapDef { built: Route[]; projectSites: SiteDef[]; index: number }

function buildMap(era: EraId, spec: Spec, index: number): BuiltMap {
  const cam = CAMS[spec.cam];
  const gate = spec.gate || GATE;
  const routeDefs: RouteDef[] = spec.routes.map((name) => ({
    id: name, pts: SHAPES[name],
    water: spec.water && spec.water[name], elev: spec.elev && spec.elev[name],
    forks: (spec.forks || []).filter((f) => f[0] === name).map((f) => ({ at: f[1], to: f[2], toAt: f[3] })),
  }));
  const built = routeDefs.map((r) => buildRoute(r, routeDefs));
  const want = spec.n || (spec.routes.length === 1 ? 9 : spec.routes.length === 2 ? 11 : 13);
  const hasSitesProject = !!spec.proj && (spec.proj[0] === 'sites' || spec.proj[2] === 'sites');
  const all = genSites(era, built, cam, gate, spec.sites || {}, want + (hasSitesProject ? 2 : 0));
  // The two best-covered spots are held back for a "sites" project.
  let projectSites: SiteDef[] = [];
  let sites = all;
  if (hasSitesProject && all.length > 4) {
    const cover = (s: SiteDef) => { let c = 0; for (const q of built) for (let t = 0; t < q.len; t += 30) { const w = posAt(q, t); if (Math.hypot(w.x - s.x, w.y - s.y) < 170) c++; } return c; };
    const ranked = [...all].sort((a, b) => cover(b) - cover(a));
    const first = ranked[1] || ranked[0];
    const second = ranked.find((s) => s !== first && Math.hypot(s.x - first.x, s.y - first.y) > 150) || ranked[2];
    projectSites = [first, second].filter(Boolean).map((s) => ({ ...s, group: 'project' }));
    sites = all.filter((s) => !projectSites.some((p) => p.id === s.id));
  }
  const econ = ERA_ECON[era];
  const tpl = TPL[spec.tpl];
  const ids = spec.routes;
  const waves = tpl.map((w, i) => waveFromSpec(w, i, tpl.length, ids));
  // Short side roads carry smaller raiding parties: there is less road to stop them on.
  for (const w of waves) for (const g of w.groups) {
    const r = built.find((q) => q.id === g.route)!;
    if (r.len < 1100 && g.role !== 'boss') g.n = Math.max(1, Math.round(g.n * Math.max(0.4, r.len / 1500)));
  }
  const projects = spec.proj ? [
    makeProject(spec.id, 0, spec.proj[0], spec.proj[1], built, sites, projectSites, gate),
    makeProject(spec.id, 1, spec.proj[2], spec.proj[3], built, sites, projectSites, gate),
  ] as [ProjectDef, ProjectDef] : undefined;
  const def: BuiltMap = {
    id: spec.id, era, slot: spec.slot, cam, routes: routeDefs, sites, gate: { x: gate[0], y: gate[1], painted: gate === GATE },
    start: spec.start ?? econ.start, grant: spec.grant ?? econ.grant, health: 20, waves,
    projects, projectAfter: projects ? Math.floor(waves.length / 2) - 1 : undefined,
    challenge: spec.ch, rule: spec.rule, hpMul: ERA_HP[era] * (BALANCE[spec.id] ?? 1) * (spec.tpl === 'lesson' ? 0.5 : 1), lesson: spec.tpl === 'lesson',
    built, projectSites, index,
  };
  applyRule(def);
  return def;
}

/** Era and finale rules that reshape the wave script. */
function applyRule(m: BuiltMap) {
  const ids = m.routes.map((r) => r.id);
  const W = m.waves;
  if (m.id === 'river_camp') { // the short lesson pays 60 then 80
    W[0].note = 'line.newWave';
  }
  if (m.rule === 'channels' || m.rule === 'crossing' || m.rule === 'crossing1') {
    const a = m.built[0], b = m.built[m.built.length - 1];
    m.channels = [
      { id: 'c0', route: a.id, from: 0.3, to: 0.48 },
      { id: 'c1', route: b.id, from: m.built.length > 1 ? 0.5 : 0.62, to: m.built.length > 1 ? 0.68 : 0.8 },
    ];
  }
  if (m.rule === 'crossing1') { // one crossing change, announced a wave ahead
    for (let i = 0; i < W.length; i++) W[i].routes = i < 6 ? [ids[0]] : [ids[1]];
    for (const w of W) for (const g of w.groups) g.route = w.routes![0];
    W[5].note = 'line.routeChange';
  }
  if (m.rule === 'crossing') { // the active crossings shift twice
    const sets = [[ids[0], ids[1]], [ids[1], ids[2]], [ids[0], ids[2]]];
    for (let i = 0; i < W.length; i++) {
      const set = sets[i < 4 ? 0 : i < 8 ? 1 : 2];
      W[i].routes = set;
      for (const g of W[i].groups) if (!set.includes(g.route)) g.route = set[(ids.indexOf(g.route) + i) % 2];
    }
    W[3].note = 'line.routeChange'; W[7].note = 'line.routeChange';
  }
  if (m.rule === 'fleet') { // boats land where the tide marker stops: landings alternate, shown a wave ahead
    for (let i = 0; i < W.length; i++) {
      const landing = i % 2 === 0 ? ids[1] : ids[2];
      W[i].tide = i % 2;
      for (const g of W[i].groups) if (g.route !== ids[0]) g.route = landing;
    }
  }
  if (m.rule === 'platforms') { // three platforms open in sequence inside each wave
    for (let i = 0; i < W.length; i++) {
      const order = [ids[i % 3], ids[(i + 1) % 3], ids[(i + 2) % 3]];
      W[i].groups.forEach((g, k) => { if (g.role !== 'boss') g.route = order[k % 3]; g.t = g.t * 0.5 + (k % 3) * 5.5; });
      W[i].groups.sort((a, c) => a.t - c.t);
    }
  }
  if (m.rule === 'blackout' || m.rule === 'outage') {
    const mid = posAt(m.built[0], m.built[0].len * 0.55);
    const second = m.built[1] ? posAt(m.built[1], m.built[1].len * 0.6) : mid;
    m.blackoutZones = [{ id: 'z0', x: mid.x, y: mid.y, r: 210 }, { id: 'z1', x: second.x, y: second.y, r: 210 }];
    if (m.rule === 'outage') W[6].blackout = 'z0';
    else { W[4].blackout = 'z0'; W[8].blackout = 'z1'; W[10].blackout = 'z0'; }
  }
  if (m.rule === 'ram') m.boss = { hp: 1, pauses: [0.36, 0.66], spawn: [{ t: 0, role: 'guard', n: 3, gap: 0.8, route: ids[1] }, { t: 1, role: 'runner', n: 8, gap: 0.4, route: ids[2] }] };
  if (m.rule === 'crawler') m.boss = { hp: 1.25, split: true };
  if (m.rule === 'escort') { W[7] = waveFromSpec('E@0 G@1+2', 7, W.length, ids); W[9] = waveFromSpec('E*1.5@0 E@1+4', 9, W.length, ids); }
}

export const MAPS: Record<string, BuiltMap> = {};
let counter = 0;
for (const era of ERA_ORDER) for (const spec of SPECS[era]) MAPS[spec.id] = buildMap(era, spec, counter++);
export const MAP_LIST: BuiltMap[] = Object.values(MAPS);

/** Supplies paid after clearing wave index i (0-based). The last wave pays nothing. */
export function grantAfter(m: MapDef, i: number): number {
  if (i >= m.waves.length - 1) return 0;
  if (m.id === 'river_camp' && m.lesson) return i === 0 ? 60 : 80;
  return m.grant;
}

/** Full-length River Camp used for replays and runs: same road, eight waves, no project. */
export function fullRiverCamp(): BuiltMap {
  const base = MAPS.river_camp;
  const tpl = TPL.one.slice(0, 8);
  const waves = tpl.map((w, i) => waveFromSpec(w, i, tpl.length, base.routes.map((r) => r.id)));
  return { ...base, waves, start: ERA_ECON.stone.start, lesson: false, hpMul: ERA_HP.stone * (BALANCE.river_camp_full ?? 1) };
}

/** Short fixed wave sets for tower tests, previews and weekly challenges. */
export function testWaves(m: BuiltMap, kind: 'test' | 'preview' | 'weekly'): WaveDef[] {
  const ids = m.routes.map((r) => r.id);
  const two = ids.length > 1;
  const sets = {
    preview: ['L@0 P@0+7 G*0.6@0+13'],
    test: two ? ['L@0', 'P@1', 'H*0.7@0 T@1+3', 'S@0 S@1+2'] : ['L@0', 'P@0', 'H*0.7@0 T@0+3', 'S@0 G*0.7@0+4'],
    weekly: two ? ['S@0 L@1+3', 'G@0 P@1+3', 'H@0 T@1+2', 'E@0 S@1+3'] : ['S@0', 'G@0 P@0+5', 'H@0 T@0+3', 'E@0 S@0+5'],
  }[kind];
  return sets.map((w, i) => waveFromSpec(w, i + 2, 10, ids));
}

/** Checks every definition once at load. Returns a list of problems (empty when clean). */
export function validateMaps(): string[] {
  const bad: string[] = [];
  const seen = new Set<string>();
  for (const m of MAP_LIST) {
    if (seen.has(m.id)) bad.push('duplicate map ' + m.id); seen.add(m.id);
    if (m.sites.length < 5) bad.push(`${m.id}: only ${m.sites.length} build spots`);
    if (m.waves.length < 3) bad.push(`${m.id}: too few waves`);
    if (!m.lesson && !m.projects) bad.push(`${m.id}: no building projects`);
    for (const w of m.waves) for (const g of w.groups) if (!m.routes.some((r) => r.id === g.route)) bad.push(`${m.id}: wave uses unknown road ${g.route}`);
    for (const r of m.built) if (r.len < 600) bad.push(`${m.id}: road ${r.id} is very short`);
    for (const p of m.projects || []) if (p.type === 'sites' && (!p.sites || p.sites.length < 2)) bad.push(`${m.id}: project ${p.id} opens fewer than two spots`);
  }
  for (const e of ERA_ORDER) if (ERAS[e].maps.some((id) => !MAPS[id])) bad.push('era ' + e + ' is missing a map');
  if (MAP_LIST.length !== 40) bad.push('expected 40 maps, found ' + MAP_LIST.length);
  const sig = new Set(MAP_LIST.map((m) => m.routes.map((r) => r.id).join('+') + '|' + m.cam.x + ',' + m.cam.y + '|' + m.sites.length + '|' + (m.rule || '')));
  if (sig.size !== MAP_LIST.length) bad.push('two maps share the same layout signature');
  return bad;
}
