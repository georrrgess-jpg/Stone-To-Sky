// The 55 maps: roads, build spots, wave scripts, building projects and local rules.
// World space is 1600 x 900 over the painted valley. The river, bluff, standing stone,
// bridge and gate never move; roads, spots and rules change from map to map.
import type { EraId, MapDef, MapSlot, ProjectDef, ProjectType, Pt, Role, RouteDef, SiteDef, StarChallenge, WaveDef, WaveGroup } from '../types';
import { ERA_ORDER } from '../types';
import { ERAS, ERA_ECON, ERA_HP } from './eras';
import { GROUND_MASK, GROUND_W, GROUND_H } from '../gen/ground';
import { MASK_H, MASK_W, WATER_MASK } from '../gen/masks';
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
  // the water part follows the middle of the painted channel (left of the standing stone, then below its island) so hulls stay on water
  W: [[520, -90], [505, 40], [450, 80], [375, 110], [340, 150], [345, 195], [352, 238], [395, 272], [470, 287], [550, 298], [630, 318], [700, 324], [762, 356], [785, 378], [840, 425], [900, 480], [1020, 512], [1105, 532], ...BRIDGE],
  // boats: up the lower river, land beside the bridge
  W2: [[600, 990], [690, 860], [850, 765], [1010, 700], [1110, 650], [1140, 600], [1160, 562], ...BRIDGE],
  // district roads to the mill gate
  N1: [[40, 40], [170, 230], [330, 350], [470, 440], [640, 470], [790, 445], MILL_GATE],
  N2: [[300, 830], [430, 665], [560, 585], [700, 545], [815, 482], MILL_GATE],
  // N2 coming in from the bottom edge (N2 itself starts inside the painting, which shows on 4:3 screens)
  N2L: [[262, 990], [300, 830], [430, 665], [560, 585], [700, 545], [815, 482], MILL_GATE],
  N3: [[-90, 520], [80, 470], [250, 395], [420, 395], [560, 470], [700, 500], [820, 462], MILL_GATE],
  N4: [[620, 960], [640, 790], [560, 690], [600, 600], [720, 560], [800, 500], MILL_GATE],
  // boats to the mill gate
  WN: [[520, -90], [505, 40], [450, 80], [375, 110], [340, 150], [345, 195], [352, 238], [395, 272], [470, 287], [550, 298], [630, 318], [700, 324], [765, 362], [815, 400], MILL_GATE],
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
    return cx >= 0 && cy >= 0 && cx < GROUND_W && cy < GROUND_H && m[cy * GROUND_W + cx] === 1;
  };
  if (!test(x, y)) return false;
  if (pad > 0) return test(x - pad, y) && test(x + pad, y) && test(x, y - pad * 0.6) && test(x, y + pad * 0.6);
  return true;
}

// ── Build spots ──────────────────────────────────────────────────────────────
// Spots are generated from the painted ground, the roads and the HUD, then checked by
// tools/placement.ts (which also renders contact sheets). The rules below are shared by both.

/** Tower footprint: the pad ellipse (with its shadow) and how high the tower art rises above it. */
export const SITE_FOOT = { rx: 32, ry: 18, up: 62 };
/** Clearance from a road centreline (road half-width 25 + pad + a margin), as an ellipse; a road behind a spot needs
 *  more room because the tower art rises over it. */
export const ROAD_CLEAR = { x: 60, up: 56, down: 46 };
/** Minimum spacing between two spots (ellipse radii), so pads never overlap and stay easy to tap on a phone. */
export const SITE_GAP = { x: 98, y: 76 };
/** Reach used to score how much road a spot covers (most tower ranges are 150 to 240). */
export const COVER_R = 185;
/** Reach of the long-range towers; road only they reach still counts a little. */
export const FAR_R = 245;
/** Spots within this distance of a road count as its own; each road of a multi-road map gets ROAD_QUOTA first. */
export const NEAR_R = 150;
export const ROAD_QUOTA = 3;
export const GATE_CLEAR = 100;

type Box = [number, number, number, number];
/** A screen the spots must stay usable on. The canvas is fitted as World.fit() does (src/render/world.ts) with the
 *  pads ui/battle.ts resize() passes; boxes are HUD controls in CSS px (top pills, the card rail on the right, the
 *  bottom-left forecast and wave buttons, the bottom card bar on 4:3). `soft` screens only warn when a spot is
 *  outside the visible area (4:3 crops the sides of wide cameras). */
export interface HudScreen { name: string; w: number; h: number; pad: { l: number; t: number; r: number; b: number }; boxes: Box[]; soft?: boolean }
export const HUD_SCREENS: HudScreen[] = [
  { name: '844x390', w: 844, h: 390, pad: { l: 6, t: 44, r: 74, b: 6 }, boxes: [[0, 0, 92, 46], [598, 0, 844, 58], [764, 50, 844, 390], [0, 300, 262, 390]] },
  { name: '667x375', w: 667, h: 375, pad: { l: 6, t: 44, r: 74, b: 6 }, boxes: [[0, 0, 86, 42], [424, 0, 667, 58], [587, 50, 667, 375], [0, 285, 262, 375]] },
  { name: '1024x768', w: 1024, h: 768, pad: { l: 6, t: 44, r: 6, b: 96 }, boxes: [[0, 0, 140, 64], [712, 0, 1024, 66], [276, 664, 748, 768], [0, 528, 214, 652]], soft: true },
];
/** Where World.fit() puts a camera rectangle on a screen. */
export function viewFor(cam: { x: number; y: number; w: number; h: number }, s: HudScreen): { scale: number; vx: number; vy: number } {
  const fw = Math.max(50, s.w - s.pad.l - s.pad.r), fh = Math.max(50, s.h - s.pad.t - s.pad.b);
  const scale = Math.max(Math.min(fw / cam.w, fh / cam.h), s.w / WORLD_W, s.h / WORLD_H);
  const cx = cam.x + cam.w / 2, cy = cam.y + cam.h / 2;
  const vx = Math.max(0, Math.min(WORLD_W - s.w / scale, cx - (s.pad.l + fw / 2) / scale));
  const vy = Math.max(0, Math.min(WORLD_H - s.h / scale, cy - (s.pad.t + fh / 2) / scale));
  return { scale, vx, vy };
}
/** Screen problems of a footprint at (x, y): 'off' (outside the screen) or 'hud' (under a control), per screen. */
export function hudProblems(cam: { x: number; y: number; w: number; h: number }, x: number, y: number, foot = SITE_FOOT, views = HUD_SCREENS.map((s) => viewFor(cam, s))): { screen: HudScreen; what: 'off' | 'hud' }[] {
  const out: { screen: HudScreen; what: 'off' | 'hud' }[] = [];
  for (let n = 0; n < HUD_SCREENS.length; n++) {
    const s = HUD_SCREENS[n], v = views[n];
    const l = (x - foot.rx - v.vx) * v.scale, r = (x + foot.rx - v.vx) * v.scale;
    const t = (y - foot.up - v.vy) * v.scale, b = (y + foot.ry - v.vy) * v.scale;
    if (l < 2 || t < 2 || r > s.w - 2 || b > s.h - 2) { out.push({ screen: s, what: 'off' }); continue; }
    if (s.boxes.some((q) => l < q[2] && r > q[0] && t < q[3] && b > q[1])) out.push({ screen: s, what: 'hud' });
  }
  return out;
}

const waterCache: Record<string, Uint8Array> = {};
function waterOf(era: EraId): Uint8Array {
  return waterCache[era] || (waterCache[era] = unpackBits(WATER_MASK[era] || WATER_MASK.middle, MASK_W * MASK_H));
}
/** True when the painted water mask covers (x, y). */
export function isWater(era: EraId, x: number, y: number): boolean {
  const cx = Math.floor((x / WORLD_W) * MASK_W), cy = Math.floor((y / WORLD_H) * MASK_H);
  if (cx < 0 || cy < 0 || cx >= MASK_W || cy >= MASK_H) return false;
  return waterOf(era)[cy * MASK_W + cx] === 1;
}

/** Painted props the colour masks let through, as ellipses [x, y, rx, ry]: the bridge and the gate are drawn on every
 *  map, used by its roads or not. */
export const AVOID: Partial<Record<EraId | 'all', [number, number, number, number][]>> = {
  all: [
    [1360, 548, 175, 52],   // the painted bridge and its banks
    [1483, 441, 120, 110],  // the town gate
  ],
};
/** The fenced fields in the lower left of each valley (orchard, plots, vineyard, gardens, terraces), as polygons
 *  traced along their fences: thin fence rails slip through the colour mask, and the grass between rows is not
 *  open ground. */
export const AVOID_POLY: Partial<Record<EraId, Pt[][]>> = {
  stone: [[[0, 460], [170, 495], [475, 600], [255, 740], [170, 800], [0, 810]]],
  bronze: [[[0, 510], [90, 500], [305, 515], [475, 620], [250, 750], [80, 855], [0, 855]]],
  ancient: [[[0, 445], [335, 475], [475, 610], [340, 695], [220, 765], [80, 855], [0, 855]]],
  norse: [[[0, 590], [170, 500], [470, 600], [265, 740], [170, 835], [0, 850]]],
  middle: [[[0, 440], [160, 495], [475, 605], [260, 745], [170, 835], [0, 850]]],
  renaissance: [[[0, 540], [260, 505], [470, 600], [575, 760], [565, 865], [200, 885], [0, 875]]],
  sail: [[[0, 485], [175, 500], [475, 600], [260, 740], [150, 835], [0, 845]]],
  steam: [[[0, 475], [120, 485], [475, 600], [260, 740], [100, 835], [0, 845]]],
  jazz: [[[0, 560], [200, 500], [465, 600], [350, 700], [160, 810], [0, 815]]],
  modern: [[[0, 475], [130, 485], [300, 515], [475, 610], [270, 775], [60, 855], [0, 855]]],
  future: [[[0, 485], [160, 475], [335, 525], [475, 640], [545, 740], [525, 845], [300, 865], [0, 865]]],
};
function inPoly(poly: Pt[], x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
export function inAvoid(era: EraId, x: number, y: number, extra: [number, number, number, number][] = []): boolean {
  for (const list of [AVOID.all, AVOID[era], extra]) if (list) for (const z of list) {
    const dx = (x - z[0]) / (z[2] + SITE_FOOT.rx * 0.6), dy = (y - z[1]) / (z[3] + SITE_FOOT.ry * 0.6);
    if (dx * dx + dy * dy < 1) return true;
  }
  // the pad (and a few px of margin) must stay outside every field
  for (const poly of AVOID_POLY[era] || []) for (let k = -1; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2, px = k < 0 ? x : x + Math.cos(a) * (SITE_FOOT.rx + 6), py = k < 0 ? y : y + Math.sin(a) * (SITE_FOOT.ry + 6);
    if (inPoly(poly, px, py)) return true;
  }
  return false;
}

function openAt(g: Uint8Array, w: Uint8Array, x: number, y: number): number {
  const cx = Math.floor(x * (GROUND_W / WORLD_W)), cy = Math.floor(y * (GROUND_H / WORLD_H));
  if (cx < 0 || cy < 0 || cx >= GROUND_W || cy >= GROUND_H) return 0;
  const wx = Math.floor(x * (MASK_W / WORLD_W)), wy = Math.floor(y * (MASK_H / WORLD_H));
  return g[cy * GROUND_W + cx] === 1 ? (w[wy * MASK_W + wx] === 1 ? 2 : 1) : (w[wy * MASK_W + wx] === 1 ? 2 : 0);
}
/** Share of mask samples over the footprint that are open ground: [inner pad, outer shadow ring, art above]. */
export function groundShare(era: EraId, x: number, y: number): [number, number, number] {
  const g = maskOf(era), wm = waterOf(era);
  let inN = 0, inOk = 0, outN = 0, outOk = 0, upN = 0, upOk = 0;
  for (let dy = -SITE_FOOT.ry - 4; dy <= SITE_FOOT.ry + 4; dy += 4) for (let dx = -SITE_FOOT.rx - 6; dx <= SITE_FOOT.rx + 6; dx += 6) {
    const e = (dx / (SITE_FOOT.rx + 4)) ** 2 + (dy / (SITE_FOOT.ry + 4)) ** 2;
    if (e > 1) continue;
    const ok = openAt(g, wm, x + dx, y + dy) === 1;
    if (e <= 0.55) { inN++; if (ok) inOk++; } else { outN++; if (ok) outOk++; }
  }
  // the tower art above the pad may stand against water or meadow, not against a roof, tree or rock
  for (let dy = -SITE_FOOT.up; dy < -SITE_FOOT.ry; dy += 8) for (let dx = -20; dx <= 20; dx += 10) { upN++; if (openAt(g, wm, x + dx, y + dy) > 0) upOk++; }
  return [inOk / (inN || 1), outOk / (outN || 1), upOk / (upN || 1)];
}
/** groundShare(...) passing (inner 1, outer >= 0.85, up >= 0.4), with early exits: the generator asks this per cell. */
const FOOT_IN: [number, number][] = [], FOOT_OUT: [number, number][] = [], FOOT_UP: [number, number][] = [];
for (let dy = -SITE_FOOT.ry - 4; dy <= SITE_FOOT.ry + 4; dy += 4) for (let dx = -SITE_FOOT.rx - 6; dx <= SITE_FOOT.rx + 6; dx += 6) {
  const e = (dx / (SITE_FOOT.rx + 4)) ** 2 + (dy / (SITE_FOOT.ry + 4)) ** 2;
  if (e <= 1) (e <= 0.55 ? FOOT_IN : FOOT_OUT).push([dx, dy]);
}
for (let dy = -SITE_FOOT.up; dy < -SITE_FOOT.ry; dy += 8) for (let dx = -20; dx <= 20; dx += 10) FOOT_UP.push([dx, dy]);
function footOk(era: EraId, x: number, y: number): boolean {
  const g = maskOf(era), wm = waterOf(era);
  for (const [dx, dy] of FOOT_IN) if (openAt(g, wm, x + dx, y + dy) !== 1) return false;
  let bad = 0;
  const outMax = FOOT_OUT.length * 0.15 + 1e-9;
  for (const [dx, dy] of FOOT_OUT) if (openAt(g, wm, x + dx, y + dy) !== 1 && ++bad > outMax) return false;
  bad = 0;
  const upMax = FOOT_UP.length * 0.6 + 1e-9;
  for (const [dx, dy] of FOOT_UP) if (openAt(g, wm, x + dx, y + dy) === 0 && ++bad > upMax) return false;
  return true;
}
/** Elliptical clearance from a road (1 = just touching the clear zone, below 1 = too close). */
export function roadClearance(routes: Route[], x: number, y: number): number {
  let best = 1e9;
  for (const r of routes) for (let i = 0; i < r.pts.length - 1; i++) {
    const a = r.pts[i], b = r.pts[i + 1];
    if (Math.abs(a[0] - x) > 200 && Math.abs(b[0] - x) > 200) continue;
    if (Math.abs(a[1] - y) > 200 && Math.abs(b[1] - y) > 200) continue;
    for (let k = 0; k <= 2; k++) {
      const px = a[0] + (b[0] - a[0]) * k / 2, py = a[1] + (b[1] - a[1]) * k / 2;
      const dx = (px - x) / ROAD_CLEAR.x, dy = (py - y) / (py < y ? ROAD_CLEAR.up : ROAD_CLEAR.down);
      const d = dx * dx + dy * dy;
      if (d < best) best = d;
    }
  }
  return Math.sqrt(best);
}
export function siteGapOk(a: { x: number; y: number }, b: { x: number; y: number }, gap = SITE_GAP): boolean {
  return ((a.x - b.x) / gap.x) ** 2 + ((a.y - b.y) / gap.y) ** 2 >= 1;
}
interface Cam { x: number; y: number; w: number; h: number }
const CAM_INSET = 26;
/** Every hard rule a build spot must pass; returns the names of the rules it breaks (empty when fine).
 *  With `all` false it stops at the first broken rule (cheap checks run first). */
export function siteFaults(era: EraId, routes: Route[], cam: Cam, gate: Pt, x: number, y: number, avoid: [number, number, number, number][] = [], all = true, gateR = GATE_CLEAR): string[] {
  const bad: string[] = [];
  const fail = (k: string) => { bad.push(k); return !all; };
  if (x - SITE_FOOT.rx < cam.x + CAM_INSET || x + SITE_FOOT.rx > cam.x + cam.w - CAM_INSET || y - SITE_FOOT.up < cam.y + CAM_INSET * 0.5 || y + SITE_FOOT.ry > cam.y + cam.h - CAM_INSET * 0.5) { if (fail('camera')) return bad; }
  if (Math.hypot(x - gate[0], y - gate[1]) < gateR) { if (fail('gate')) return bad; }
  if (inAvoid(era, x, y, avoid)) { if (fail('avoid')) return bad; }
  if (roadClearance(routes, x, y) < 1) { if (fail('road')) return bad; }
  if (hudProblems(cam, x, y).some((p) => !p.screen.soft || p.what === 'hud')) { if (fail('hud')) return bad; }
  let wet = false;
  for (let dy = -SITE_FOOT.ry; dy <= SITE_FOOT.ry && !wet; dy += 6) for (let dx = -SITE_FOOT.rx; dx <= SITE_FOOT.rx; dx += 8) if ((dx / SITE_FOOT.rx) ** 2 + (dy / SITE_FOOT.ry) ** 2 <= 1 && isWater(era, x + dx, y + dy)) { wet = true; break; }
  if (wet) { if (fail('water')) return bad; }
  const [inner, outer, up] = groundShare(era, x, y);
  if (inner < 1 || outer < 0.85) { if (fail('ground')) return bad; }
  else if (up < 0.4) { if (fail('prop')) return bad; }
  return bad;
}

interface SiteSpec { add?: Pt[]; drop?: number[]; avoid?: [number, number, number, number][] }
/** A candidate spot; its reach is idx[c0..c1) (common reach) and idx[c1..c2) (long-range reach only). */
interface Cand { x: number; y: number; c0: number; c1: number; c2: number; w: number }

/** Road samples that matter for coverage: on the camera, one per 20 px, shared trunks counted once. */
export function roadSamples(routes: Route[], cam: Cam): { x: number; y: number; r: number }[] {
  const out: { x: number; y: number; r: number }[] = [];
  routes.forEach((r, ri) => {
    for (let s = 0; s <= r.len; s += 20) {
      const p = posAt(r, s);
      if (p.x < cam.x - 40 || p.x > cam.x + cam.w + 40 || p.y < cam.y - 40 || p.y > cam.y + cam.h + 40) continue;
      if (out.some((q) => q.r !== ri && Math.abs(q.x - p.x) < 14 && Math.abs(q.y - p.y) < 14)) continue;
      out.push({ x: p.x, y: p.y, r: ri });
    }
  });
  return out;
}
const GAIN = [1, 0.55, 0.3, 0.16, 0.08, 0.04];

// Candidates sit on a world grid; the painted-ground part of the rules depends only on the era, so it is cached.
const GSTEP = 14, GX = Math.ceil(WORLD_W / GSTEP), GY = Math.ceil(WORLD_H / GSTEP);
const eraGrid: Record<string, Uint8Array> = {};
/** Whether the painted ground suits a pad at grid cell k (worked out on first use: 1 yes, 2 no). */
function eraOk(era: EraId, k: number): boolean {
  const g = eraGrid[era] || (eraGrid[era] = new Uint8Array(GX * GY));
  if (!g[k]) {
    const x = (k % GX) * GSTEP + GSTEP / 2, y = Math.floor(k / GX) * GSTEP + GSTEP / 2;
    const ok = isOpenGround(era, x, y) && !isWater(era, x, y) && footOk(era, x, y) && !inAvoid(era, x, y);
    g[k] = ok ? 1 : 2;
  }
  return g[k] === 1;
}
/** Grid cells too close to a road (same ellipse as roadClearance, rasterised along each road). */
const blockCache = new WeakMap<Route[], Uint8Array>();
function roadBlock(routes: Route[]): Uint8Array {
  const hit = blockCache.get(routes);
  if (hit) return hit;
  const g = new Uint8Array(GX * GY);
  blockCache.set(routes, g);
  for (const r of routes) for (let s = 0; s <= r.len; s += 6) {
    const p = posAt(r, s);
    const i0 = Math.max(0, Math.floor((p.x - ROAD_CLEAR.x) / GSTEP)), i1 = Math.min(GX - 1, Math.ceil((p.x + ROAD_CLEAR.x) / GSTEP));
    const j0 = Math.max(0, Math.floor((p.y - ROAD_CLEAR.down) / GSTEP)), j1 = Math.min(GY - 1, Math.ceil((p.y + ROAD_CLEAR.up) / GSTEP));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const x = i * GSTEP + GSTEP / 2, y = j * GSTEP + GSTEP / 2;
      const dx = (p.x - x) / ROAD_CLEAR.x, dy = (p.y - y) / (p.y < y ? ROAD_CLEAR.up : ROAD_CLEAR.down);
      if (dx * dx + dy * dy < 1.04) g[j * GX + i] = 1;
    }
  }
  return g;
}

/** The hard rules for a grid cell, using the era grid and road raster (same rules as siteFaults). Returns the
 *  'soft' when only the 4:3 tablet crops it, 'clear' when it passes everywhere, null when it fails. */
const hudCache = new WeakMap<Cam, Uint8Array>();
function cellOk(era: EraId, cam: Cam, gate: Pt, views: { scale: number; vx: number; vy: number }[], block: Uint8Array, k: number, avoid?: [number, number, number, number][], gateR = GATE_CLEAR) {
  const x = (k % GX) * GSTEP + GSTEP / 2, y = Math.floor(k / GX) * GSTEP + GSTEP / 2;
  if (block[k]) return null;
  if (x - SITE_FOOT.rx < cam.x + CAM_INSET || x + SITE_FOOT.rx > cam.x + cam.w - CAM_INSET || y - SITE_FOOT.up < cam.y + CAM_INSET * 0.5 || y + SITE_FOOT.ry > cam.y + cam.h - CAM_INSET * 0.5) return null;
  if (Math.hypot(x - gate[0], y - gate[1]) < gateR || (avoid && inAvoid(era, x, y, avoid))) return null;
  let hc = hudCache.get(cam);
  if (!hc) hudCache.set(cam, (hc = new Uint8Array(GX * GY)));
  if (!hc[k]) { const hud = hudProblems(cam, x, y, SITE_FOOT, views); hc[k] = hud.some((p) => !p.screen.soft || p.what === 'hud') ? 3 : hud.length ? 2 : 1; }
  if (hc[k] === 3) return null;
  return eraOk(era, k) ? (hc[k] === 2 ? 'soft' : 'clear') : null;
}

function genSites(era: EraId, routes: Route[], cam: Cam, gate: Pt, spec: SiteSpec, max: number): SiteDef[] {
  const samples = roadSamples(routes, cam);
  const block = roadBlock(routes);
  const views = HUD_SCREENS.map((s) => viewFor(cam, s));
  const S = samples.length, sx = new Float64Array(S), sy = new Float64Array(S);
  samples.forEach((q, i) => { sx[i] = q.x; sy[i] = q.y; });
  const cands: Cand[] = [];
  const idx: number[] = [], farTmp: number[] = [];
  const R2 = COVER_R * COVER_R, F2 = FAR_R * FAR_R;
  for (let j = Math.max(0, Math.floor(cam.y / GSTEP)); j < Math.min(GY, Math.ceil((cam.y + cam.h) / GSTEP)); j++) for (let i = Math.max(0, Math.floor(cam.x / GSTEP)); i < Math.min(GX, Math.ceil((cam.x + cam.w) / GSTEP)); i++) {
    const k = j * GX + i;
    const x = i * GSTEP + GSTEP / 2, y = j * GSTEP + GSTEP / 2;
    const hud = cellOk(era, cam, gate, views, block, k, spec.avoid);
    if (!hud) continue;
    // road within common reach, and road only long-range towers reach (counted at a third)
    const c0 = idx.length;
    farTmp.length = 0;
    let near = 1e9;
    for (let q = 0; q < S; q++) { const dx = sx[q] - x, dy = sy[q] - y, d = dx * dx + dy * dy; if (d < R2) idx.push(q); else if (d < F2) farTmp.push(q); if (d < near) near = d; }
    if (idx.length === c0 && !farTmp.length) continue;
    const c1 = idx.length;
    for (const q of farTmp) idx.push(q);
    near = Math.sqrt(near);
    // spots close to the road read better and reach more; far-field spots are a fallback, and so are spots the
    // 4:3 tablet view crops off its sides
    const w = (near < 120 ? 1 : Math.max(0.45, 1 - (near - 120) / 140)) * (hud === 'soft' ? 0.6 : 1);
    cands.push({ x, y, c0, c1, c2: idx.length, w });
  }
  const count = new Uint8Array(S);
  const picked: { x: number; y: number }[] = [];
  // every road carries the same total weight, so a long road (or a boat lane) cannot pull all the spots its way
  const perRoad = routes.map((_, ri) => samples.filter((q) => q.r === ri).length);
  const mean = S / Math.max(1, perRoad.filter((n) => n > 0).length);
  const wt = samples.map((q) => Math.max(0.6, Math.min(1.8, mean / (perRoad[q.r] || 1))));
  const N = cands.length;
  const live = new Uint8Array(N).fill(1);
  const val = new Float64Array(N);
  // sample -> the spots that reach it (and at what share), so a pick only touches the spots that share its road
  const off = new Int32Array(S + 1);
  for (const q of idx) off[q + 1]++;
  for (let q = 0; q < S; q++) off[q + 1] += off[q];
  const fill = off.slice(0, S), invN = new Int32Array(idx.length), invF = new Float64Array(idx.length);
  for (let n = 0; n < N; n++) {
    const c = cands[n];
    let v = 0;
    for (let m = c.c0; m < c.c2; m++) {
      const q = idx[m], f = m < c.c1 ? 1 : 0.33, at = fill[q]++;
      invN[at] = n; invF[at] = f * c.w; v += GAIN[0] * wt[q] * f;
    }
    val[n] = v * c.w;
  }
  const take = (c: { x: number; y: number }, n = -1) => {
    picked.push(c);
    if (n >= 0) for (let m = cands[n].c0; m < cands[n].c1; m++) {
      const i = idx[m], k = count[i]++;
      const drop = ((k < GAIN.length ? GAIN[k] : 0) - (k + 1 < GAIN.length ? GAIN[k + 1] : 0)) * wt[i];
      if (drop) for (let j = off[i]; j < off[i + 1]; j++) val[invN[j]] -= drop * invF[j];
    }
    for (let m = 0; m < N; m++) if (live[m] && !siteGapOk(cands[m], c)) live[m] = 0;
  };
  for (const a of spec.add || []) take({ x: a[0], y: a[1] });
  // which roads each spot stands near; every road first gets a few spots of its own, then the best spots win
  const N2 = NEAR_R * NEAR_R;
  const nearMask = (c: { x: number; y: number }) => { let k = 0; for (let q = 0; q < S; q++) if ((sx[q] - c.x) ** 2 + (sy[q] - c.y) ** 2 < N2) k |= 1 << samples[q].r; return k; };
  const masks = cands.map(nearMask);
  const have = routes.map(() => 0);
  const quota = routes.length > 1 ? ROAD_QUOTA : 0;
  for (const p of picked) { const k = nearMask(p); routes.forEach((_, ri) => { if (k & (1 << ri)) have[ri]++; }); }
  while (picked.length < max) {
    let short = 0;
    routes.forEach((_, ri) => { if (have[ri] < quota) short |= 1 << ri; });
    let bi = -1;
    for (let pass = 0; pass < 2 && bi < 0; pass++) {
      for (let n = 0; n < N; n++) {
        if (!live[n] || val[n] < 0.2) continue;
        if (pass === 0 && !(short & masks[n])) continue;
        if (bi < 0 || val[n] > val[bi] + 1e-9) bi = n;
      }
    }
    if (bi < 0) break;
    take(cands[bi], bi);
    routes.forEach((_, ri) => { if (masks[bi] & (1 << ri)) have[ri]++; });
  }
  picked.sort((a, b) => a.x - b.x || a.y - b.y);
  return picked.filter((_, i) => !(spec.drop || []).includes(i)).map((p, i) => ({ id: 's' + i, x: Math.round(p.x), y: Math.round(p.y) }));
}

/** A clear patch of ground near (x, y) for a project's building icon: off roads and water, apart from every spot. */
function clearSpot(era: EraId, routes: Route[], cam: Cam, gate: Pt, x: number, y: number, taken: { x: number; y: number }[], gateR = GATE_CLEAR): Pt {
  const block = roadBlock(routes), views = HUD_SCREENS.map((s) => viewFor(cam, s));
  let best: Pt | null = null, bd = 1e18;
  // nearest clear cell anywhere on the camera
  for (let j = Math.max(0, Math.floor(cam.y / GSTEP)); j < Math.min(GY, Math.ceil((cam.y + cam.h) / GSTEP)); j++) for (let i = Math.max(0, Math.floor(cam.x / GSTEP)); i < Math.min(GX, Math.ceil((cam.x + cam.w) / GSTEP)); i++) {
    const px = i * GSTEP + GSTEP / 2, py = j * GSTEP + GSTEP / 2, d = (px - x) ** 2 + ((py - y) / 0.75) ** 2;
    if (d >= bd || !cellOk(era, cam, gate, views, block, j * GX + i, undefined, gateR)) continue;
    if (!taken.every((t) => siteGapOk(t, { x: px, y: py }, { x: 84, y: 64 }))) continue;
    best = [px, py]; bd = d;
  }
  return best || [Math.round(x), Math.round(y)];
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
  norse: [
    { id: 'birch_shore', slot: 'arrival', cam: 'wide', routes: ['A', 'W'], tpl: 'water', proj: ['slow', 'turf_dyke', 'range', 'watch_mound'], ch: { type: 'noSell' }, rule: 'longships', water: { W: [[0, 0.488]] } },
    { id: 'boat_shed', slot: 'districtA', cam: 'north', routes: ['N3', 'WN'], tpl: 'water', gate: MILL_GATE, proj: ['sites', 'plank_jetty', 'link', 'feast_fire'], ch: { type: 'maxTowers', n: 6 }, rule: 'longships', water: { WN: [[0, 0.86]] } },
    { id: 'barley_field', slot: 'districtB', cam: 'full', routes: ['D2', 'W2'], tpl: 'water', proj: ['supply', 'smoke_shed', 'wall', 'palisade'], ch: { type: 'noLeak3' }, rule: 'longships', water: { W2: [[0, 0.56]] } },
    { id: 'rune_ford', slot: 'next', cam: 'wide', routes: ['B2', 'W'], tpl: 'two', proj: ['sites', 'plank_jetty', 'hazard', 'stake_row'], ch: { type: 'oneKind' }, rule: 'longships', water: { W: [[0, 0.488]] } },
    { id: 'dragon_raid', slot: 'finale', cam: 'full', routes: ['W', 'B', 'W2'], tpl: 'finale3', proj: ['link', 'feast_fire', 'slow', 'turf_dyke'], ch: { type: 'noLeak3' }, rule: 'searaid', water: { W: [[0, 0.488]], W2: [[0, 0.56]] } },
  ],
  middle: [
    { id: 'orchard_wall', slot: 'arrival', cam: 'mid', routes: ['C'], tpl: 'one', proj: ['slow', 'moat', 'range', 'watch_tower'], ch: { type: 'noSell' } },
    { id: 'mill_creek', slot: 'districtA', cam: 'north', routes: ['N1', 'N4'], tpl: 'mill', gate: MILL_GATE, start: 340, grant: 100, proj: ['link', 'mill_link', 'sites', 'ferry'], ch: { type: 'maxTowers', n: 6 } },
    { id: 'west_bank', slot: 'districtB', cam: 'west', routes: ['V1', 'V2'], tpl: 'fork', gate: WEST_GATE, proj: ['supply', 'market_stall', 'wall', 'drawbridge'], ch: { type: 'noLeak3' }, forks: [['V1', 0.62, 'V2', 0.7]] },
    { id: 'toll_bridge', slot: 'next', cam: 'east', routes: ['B2', 'C2'], tpl: 'two', proj: ['sites', 'ferry', 'hazard', 'caltrops'], ch: { type: 'oneKind' }, rule: 'escort' },
    { id: 'castle_siege', slot: 'finale', cam: 'full', routes: ['B2', 'D', 'F'], tpl: 'finale3', proj: ['link', 'mill_link', 'slow', 'moat'], ch: { type: 'noLeak3' }, rule: 'ram' },
  ],
  renaissance: [
    { id: 'lemon_grove', slot: 'arrival', cam: 'mid', routes: ['A'], tpl: 'one', proj: ['slow', 'canal_cut', 'range', 'bell_loft'], ch: { type: 'noSell' }, rule: 'festival' },
    { id: 'water_wheel', slot: 'districtA', cam: 'north', routes: ['N1', 'N3'], tpl: 'two', gate: MILL_GATE, n: 10, proj: ['sites', 'gear_loft', 'link', 'guild_press'], ch: { type: 'maxTowers', n: 6 }, rule: 'festival' },
    { id: 'vineyard_lane', slot: 'districtB', cam: 'west', routes: ['V3', 'V4'], tpl: 'fork', gate: WEST_GATE, proj: ['supply', 'merchant_bank', 'wall', 'bastion'], ch: { type: 'noLeak3' }, rule: 'festival', forks: [['V3', 0.62, 'V4', 0.62]] },
    { id: 'shop_bridge', slot: 'next', cam: 'east', routes: ['A2', 'C'], tpl: 'two', proj: ['sites', 'gear_loft', 'hazard', 'firecracker_row'], ch: { type: 'oneKind' }, rule: 'festival' },
    { id: 'carnival_night', slot: 'finale', cam: 'full', routes: ['B', 'D2', 'C2'], tpl: 'finale3', proj: ['link', 'guild_press', 'slow', 'canal_cut'], ch: { type: 'noFinal' }, rule: 'float' },
  ],
  sail: [
    { id: 'port_office', slot: 'arrival', cam: 'wide', routes: ['A2', 'W'], tpl: 'water', proj: ['slow', 'sea_chain', 'range', 'beacon'], ch: { type: 'noSell' }, rule: 'tide', water: { W: [[0, 0.488]] } },
    { id: 'dry_dock', slot: 'districtA', cam: 'north', routes: ['N2', 'WN'], tpl: 'water', gate: MILL_GATE, proj: ['sites', 'quay', 'link', 'rope_walk'], ch: { type: 'maxTowers', n: 6 }, rule: 'tide', water: { WN: [[0, 0.86]] } },
    { id: 'salt_yard', slot: 'districtB', cam: 'east', routes: ['F2', 'W2'], tpl: 'water', proj: ['supply', 'customs_house', 'wall', 'breakwater'], ch: { type: 'noLeak3' }, rule: 'tide', water: { W2: [[0, 0.56]] } },
    { id: 'canal_gate', slot: 'next', cam: 'wide', routes: ['C', 'W'], tpl: 'two', proj: ['sites', 'quay', 'hazard', 'shoal'], ch: { type: 'noFinal' }, rule: 'tide', water: { W: [[0, 0.488]] } },
    { id: 'night_fleet', slot: 'finale', cam: 'full', routes: ['D', 'W', 'W2'], tpl: 'finale3', proj: ['link', 'rope_walk', 'slow', 'sea_chain'], ch: { type: 'noLeak3' }, rule: 'fleet', water: { W: [[0, 0.488]], W2: [[0, 0.56]] } },
  ],
  steam: [
    { id: 'brick_yard', slot: 'arrival', cam: 'east', routes: ['D2'], tpl: 'one', proj: ['slow', 'level_crossing', 'range', 'gas_lamps'], ch: { type: 'noSell' }, rule: 'rail' },
    { id: 'rail_pass', slot: 'districtA', cam: 'west', routes: ['V4'], tpl: 'oneFast', gate: WEST_GATE, proj: ['sites', 'siding', 'link', 'boiler_house'], ch: { type: 'maxTowers', n: 5 }, rule: 'rail' },
    { id: 'pump_street', slot: 'districtB', cam: 'east', routes: ['C2', 'F2'], tpl: 'fork', proj: ['supply', 'coal_depot', 'wall', 'iron_fence'], ch: { type: 'noLeak3' }, rule: 'rail' },
    { id: 'train_yard', slot: 'next', cam: 'wide', routes: ['B', 'C'], tpl: 'two', proj: ['sites', 'siding', 'hazard', 'steam_vent'], ch: { type: 'oneKind' }, rule: 'rail' },
    { id: 'last_train', slot: 'finale', cam: 'full', routes: ['A2', 'C2', 'B2'], tpl: 'finale3', proj: ['link', 'boiler_house', 'slow', 'level_crossing'], ch: { type: 'noFinal' }, rule: 'platforms' },
  ],
  jazz: [
    { id: 'bandstand_park', slot: 'arrival', cam: 'east', routes: ['C2'], tpl: 'one', proj: ['slow', 'traffic_light', 'range', 'searchlight'], ch: { type: 'noSell' }, rule: 'streetcar' },
    { id: 'boathouse', slot: 'districtA', cam: 'north', routes: ['N2L', 'N4'], tpl: 'two', gate: MILL_GATE, n: 10, proj: ['sites', 'fire_escape', 'link', 'filling_station'], ch: { type: 'maxTowers', n: 6 }, rule: 'streetcar' },
    { id: 'victory_garden', slot: 'districtB', cam: 'west', routes: ['V2', 'V1'], tpl: 'fork', gate: WEST_GATE, proj: ['supply', 'news_stand', 'wall', 'sandbag_wall'], ch: { type: 'noLeak3' }, rule: 'streetcar', forks: [['V2', 0.6, 'V1', 0.62]] },
    { id: 'streetcar_line', slot: 'next', cam: 'wide', routes: ['D', 'B'], tpl: 'two', proj: ['sites', 'fire_escape', 'hazard', 'hot_tar'], ch: { type: 'noFinal' }, rule: 'streetcar' },
    { id: 'air_show', slot: 'finale', cam: 'full', routes: ['A2', 'D2', 'F'], tpl: 'finale3', proj: ['link', 'filling_station', 'slow', 'traffic_light'], ch: { type: 'noLeak3' }, rule: 'airship' },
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

function makeProject(era: EraId, cam: Cam, i: number, type: ProjectType, textId: string, routes: Route[], sites: SiteDef[], extra: SiteDef[], gate: Pt): ProjectDef {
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
  // what stands on the map (lookout, store, wall, and the free support building a link project raises) goes on
  // clear ground, apart from every build spot; the wall belongs beside the gate, so it may stand closer to it
  if (type === 'range' || type === 'supply' || type === 'wall' || type === 'link') [p.x, p.y] = clearSpot(era, routes, cam, gate, p.x, p.y, [...sites, ...extra], type === 'wall' ? 40 : GATE_CLEAR);
  return p;
}

export interface BuiltMap extends MapDef { built: Route[]; projectSites: SiteDef[]; index: number }

/** Whether a saved battle still fits this map's build spots. Spots are generated, so a new version of the game can
 *  move them; a battle saved before that has towers standing where no spot is (or names spots that are gone) and
 *  should be dropped rather than resumed. Checks open spot ids, each tower against its spot, and the free building
 *  of a link project against the project's position. */
export function savedSitesFit(m: BuiltMap, st: { sitesOpen: string[]; towers: { site: string; x: number; y: number }[] }): boolean {
  const all = [...m.sites, ...m.projectSites];
  const at = (id: string) => all.find((s) => s.id === id);
  if (!Array.isArray(st.sitesOpen) || !Array.isArray(st.towers)) return false;
  if (st.sitesOpen.some((id) => !at(id))) return false;
  return st.towers.every((tw) => {
    if (!tw.site) return (m.projects || []).some((p) => p.type === 'link' && Math.abs(p.x - tw.x) < 0.5 && Math.abs(p.y - tw.y) < 0.5);
    const s = at(tw.site);
    return !!s && Math.abs(s.x - tw.x) < 0.5 && Math.abs(s.y - tw.y) < 0.5;
  });
}

function buildMap(era: EraId, spec: Spec, index: number): BuiltMap {
  const cam = CAMS[spec.cam];
  const gate = spec.gate || GATE;
  const routeDefs: RouteDef[] = spec.routes.map((name) => ({
    id: name, pts: SHAPES[name],
    water: spec.water && spec.water[name], elev: spec.elev && spec.elev[name],
    forks: (spec.forks || []).filter((f) => f[0] === name).map((f) => ({ at: f[1], to: f[2], toAt: f[3] })),
  }));
  const built = routeDefs.map((r) => buildRoute(r, routeDefs));
  // Build spots and project positions are generated on first use: only the maps a player opens pay for them.
  let lay: { sites: SiteDef[]; projectSites: SiteDef[]; projects?: [ProjectDef, ProjectDef] } | null = null;
  const layout = () => {
    if (lay) return lay;
    const want = spec.n || (spec.routes.length === 1 ? 9 : spec.routes.length === 2 ? 11 : 13);
    const hasSitesProject = !!spec.proj && (spec.proj[0] === 'sites' || spec.proj[2] === 'sites');
    const all = genSites(era, built, cam, gate, spec.sites || {}, want + (hasSitesProject ? 2 : 0));
    // The two best-covered spots are held back for a "sites" project.
    let projectSites: SiteDef[] = [];
    let sites = all;
    if (hasSitesProject && all.length > 4) {
      const pts: { x: number; y: number }[] = [];
      for (const q of built) for (let t = 0; t < q.len; t += 30) pts.push(posAt(q, t));
      const cov = new Map(all.map((s) => [s, pts.filter((w) => Math.hypot(w.x - s.x, w.y - s.y) < 170).length]));
      const ranked = [...all].sort((a, b) => cov.get(b)! - cov.get(a)!);
      // never hold back a spot a road needs: every road keeps at least two spots of its own from the start
      const samples = roadSamples(built, cam);
      const roadsNear = new Map(all.map((s) => { let k = 0; for (const q of samples) if (Math.hypot(q.x - s.x, q.y - s.y) < NEAR_R) k |= 1 << q.r; return [s, k]; }));
      const keeps = (held: SiteDef[]) => built.every((_, ri) => !samples.some((q) => q.r === ri) || all.filter((s) => !held.includes(s) && roadsNear.get(s)! & (1 << ri)).length >= 2);
      const first = ranked.slice(1).find((s) => keeps([s])) || ranked[1] || ranked[0];
      const second = ranked.find((s) => s !== first && Math.hypot(s.x - first.x, s.y - first.y) > 150 && keeps([first, s])) || ranked.find((s) => s !== first && Math.hypot(s.x - first.x, s.y - first.y) > 150) || ranked[2];
      projectSites = [first, second].filter(Boolean).map((s) => ({ ...s, group: 'project' }));
      sites = all.filter((s) => !projectSites.some((p) => p.id === s.id));
    }
    const projects = spec.proj ? [
      makeProject(era, cam, 0, spec.proj[0], spec.proj[1], built, sites, projectSites, gate),
      makeProject(era, cam, 1, spec.proj[2], spec.proj[3], built, sites, projectSites, gate),
    ] as [ProjectDef, ProjectDef] : undefined;
    return (lay = { sites, projectSites, projects });
  };
  const econ = ERA_ECON[era];
  const tpl = TPL[spec.tpl];
  const ids = spec.routes;
  const waves = tpl.map((w, i) => waveFromSpec(w, i, tpl.length, ids));
  // Short side roads carry smaller raiding parties: there is less road to stop them on.
  for (const w of waves) for (const g of w.groups) {
    const r = built.find((q) => q.id === g.route)!;
    if (r.len < 1100 && g.role !== 'boss') g.n = Math.max(1, Math.round(g.n * Math.max(0.4, r.len / 1500)));
  }
  const def: BuiltMap = {
    id: spec.id, era, slot: spec.slot, cam, routes: routeDefs, sites: [], gate: { x: gate[0], y: gate[1], painted: gate === GATE },
    start: spec.start ?? econ.start, grant: spec.grant ?? econ.grant, health: 20, waves,
    projectAfter: spec.proj ? Math.floor(waves.length / 2) - 1 : undefined,
    challenge: spec.ch, rule: spec.rule, hpMul: ERA_HP[era] * (BALANCE[spec.id] ?? 1) * (spec.tpl === 'lesson' ? 0.5 : 1), lesson: spec.tpl === 'lesson',
    built, projectSites: [], index,
  };
  for (const k of ['sites', 'projectSites', 'projects'] as const) {
    Object.defineProperty(def, k, {
      enumerable: true, configurable: true,
      get: () => layout()[k],
      set: (v) => Object.defineProperty(def, k, { value: v, writable: true, enumerable: true, configurable: true }),
    });
  }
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
  // Norse Age finale: the Sea King's dragon ship (on the river road) stops twice to land raiders on the other roads
  if (m.rule === 'searaid') m.boss = { hp: 1, pauses: [0.5, 0.74], spawn: [{ t: 0, role: 'guard', n: 2, gap: 0.8, route: ids[1] }, { t: 1, role: 'runner', n: 7, gap: 0.4, route: ids[2] }] };
  // Renaissance: festival nights pack the crowd tight (every third wave from wave 6); the finale float bursts into dancers
  if (m.rule === 'festival' || m.rule === 'float') {
    for (let i = 5; i < W.length; i += 3) { for (const g of W[i].groups) if (g.role !== 'boss') g.gap = Math.round(g.gap * 0.5 * 100) / 100; W[i].note = 'line.festival'; }
  }
  if (m.rule === 'float') m.boss = { hp: 1.3, split: true };
  // Jazz Age: a streetcar crossing on every road (on the bridge where the road crosses it); the finale airship drops raiders
  if (m.rule === 'streetcar' || m.rule === 'airship') {
    m.crossings = m.built.map((r, i) => {
      const onBridge = nearestOn(r, 1300, 538);
      const at = onBridge.d < 30 ? onBridge.s / r.len : 0.6;
      const p = posAt(r, at * r.len);
      return { id: 'x' + i, route: r.id, at: Math.round(at * 1000) / 1000, period: 11, dur: 3, off: i * 3.7, x: Math.round(p.x), y: Math.round(p.y) };
    });
  }
  if (m.rule === 'airship') m.boss = { hp: 1.1, pauses: [0.33, 0.62], spawn: [{ t: 0, role: 'guard', n: 2, gap: 0.8, route: ids[1] }, { t: 1, role: 'scout', n: 6, gap: 0.5, route: ids[2] }] };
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
  if (MAP_LIST.length !== 55) bad.push('expected 55 maps, found ' + MAP_LIST.length);
  const sig = new Set(MAP_LIST.map((m) => m.routes.map((r) => r.id).join('+') + '|' + m.cam.x + ',' + m.cam.y + '|' + m.sites.length + '|' + (m.rule || '')));
  if (sig.size !== MAP_LIST.length) bad.push('two maps share the same layout signature');
  return bad;
}
