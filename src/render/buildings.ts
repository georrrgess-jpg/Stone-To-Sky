// Valley Builder buildings, drawn in code in each era's colours: homes, store, wall, forge, market, shrine,
// three levels each (more buildings, height and dressing per level), with a rise-and-dust build animation.
// Drawn in world units with the base centre at (x, y). Used by the home valley and the builder page thumbnails.
import type { EraId } from '../types';

type Ctx = CanvasRenderingContext2D;
const TAU = Math.PI * 2;
const INK = 'rgba(74,34,66,0.85)';
type Shape = 'hut' | 'flat' | 'gable' | 'box' | 'dome' | 'deco';
interface Style { wall: string; wall2: string; roof: string; roof2: string; trim: string; accent: string; glass: string; shape: Shape; steep: number }
const STYLE: Record<EraId, Style> = {
  stone: { wall: '#b98552', wall2: '#8e5f37', roof: '#e2b65e', roof2: '#b7893a', trim: '#6b4426', accent: '#d8432e', glass: '#3a2418', shape: 'hut', steep: 1.05 },
  bronze: { wall: '#e4bf88', wall2: '#b98d56', roof: '#c98a4a', roof2: '#9a6532', trim: '#7a4a2a', accent: '#2f8fa8', glass: '#4a2a18', shape: 'flat', steep: 0.4 },
  ancient: { wall: '#f2eadb', wall2: '#cfc2a6', roof: '#cf5a35', roof2: '#9e3f22', trim: '#9a8a68', accent: '#2f6fb0', glass: '#4a3a2a', shape: 'gable', steep: 0.42 },
  norse: { wall: '#9a6a44', wall2: '#74492c', roof: '#86a63e', roof2: '#5e7a2e', trim: '#4a3020', accent: '#c8432e', glass: '#3a2418', shape: 'gable', steep: 0.95 },
  middle: { wall: '#f0e2c2', wall2: '#cdb98f', roof: '#bb4a30', roof2: '#8a3220', trim: '#5d3a22', accent: '#2f5fa8', glass: '#3a2a22', shape: 'gable', steep: 0.85 },
  renaissance: { wall: '#ebbd7e', wall2: '#c8925a', roof: '#cc5a30', roof2: '#963c1e', trim: '#7a4a2a', accent: '#2f5fd0', glass: '#3a2a22', shape: 'gable', steep: 0.36 },
  sail: { wall: '#b98656', wall2: '#8a5d3a', roof: '#5f758f', roof2: '#3f5068', trim: '#3e2a1e', accent: '#d8432e', glass: '#2a2a3a', shape: 'gable', steep: 0.7 },
  steam: { wall: '#b5543e', wall2: '#86392a', roof: '#525866', roof2: '#33363f', trim: '#2d2a2e', accent: '#e0a030', glass: '#f3d27a', shape: 'gable', steep: 0.6 },
  jazz: { wall: '#f1e6c8', wall2: '#cfbf98', roof: '#2a9d8f', roof2: '#1d6f65', trim: '#b8902a', accent: '#c8432e', glass: '#f3d27a', shape: 'deco', steep: 0 },
  modern: { wall: '#dcdcd4', wall2: '#aeb0aa', roof: '#8d939a', roof2: '#666b72', trim: '#4a4f57', accent: '#e0533a', glass: '#86c0e0', shape: 'box', steep: 0 },
  future: { wall: '#f4f7fa', wall2: '#c3d0db', roof: '#e9eff5', roof2: '#9fb2c2', trim: '#5e7a90', accent: '#3fd8e6', glass: '#7ee8f2', shape: 'dome', steep: 0.5 },
};
export const buildingAccent = (era: EraId) => STYLE[era].accent;

function poly(c: Ctx, pts: number[], fill: string, stroke = true) {
  c.beginPath(); c.moveTo(pts[0], pts[1]);
  for (let i = 2; i < pts.length; i += 2) c.lineTo(pts[i], pts[i + 1]);
  c.closePath(); c.fillStyle = fill; c.fill();
  if (stroke) { c.strokeStyle = INK; c.lineWidth = 1.4; c.lineJoin = 'round'; c.stroke(); }
}
function door(c: Ctx, x: number, y: number, w: number, h: number, col: string) {
  c.fillStyle = col; c.beginPath(); c.moveTo(x - w / 2, y); c.lineTo(x - w / 2, y - h + w / 2); c.arc(x, y - h + w / 2, w / 2, Math.PI, 0); c.lineTo(x + w / 2, y); c.closePath(); c.fill();
}
function win(c: Ctx, x: number, y: number, w: number, h: number, col: string, lit: boolean) {
  c.fillStyle = lit ? '#ffd877' : col; c.fillRect(x - w / 2, y - h / 2, w, h);
  c.strokeStyle = INK; c.lineWidth = 1; c.strokeRect(x - w / 2, y - h / 2, w, h);
}

/** One house in the era's style. (x, y) = front-bottom centre; w = front width; h = wall height. */
function house(c: Ctx, st: Style, x: number, y: number, w: number, h: number, lit: boolean, roof?: string) {
  const d = w * 0.34; // side depth (drawn up and to the right)
  const R = roof || st.roof;
  if (st.shape === 'hut') {
    c.fillStyle = st.wall2; c.beginPath(); c.ellipse(x, y - 1, w * 0.56, w * 0.16, 0, 0, TAU); c.fill();
    poly(c, [x - w / 2, y, x - w / 2, y - h, x + w / 2, y - h, x + w / 2, y], st.wall);
    c.fillStyle = st.wall2; c.fillRect(x + w * 0.18, y - h + 1, w * 0.31, h - 1);
    door(c, x - w * 0.08, y, w * 0.3, h * 0.82, st.glass);
    const rh = w * st.steep;
    poly(c, [x - w * 0.66, y - h + 3, x, y - h - rh, x + w * 0.66, y - h + 3], R);
    c.strokeStyle = st.roof2; c.lineWidth = 1.2;
    for (let i = 1; i < 5; i++) { const u = i / 5; c.beginPath(); c.moveTo(x, y - h - rh); c.lineTo(x - w * 0.66 + w * 1.32 * u, y - h + 3); c.stroke(); }
    c.fillStyle = st.trim; c.fillRect(x - 1.5, y - h - rh - 5, 3, 7);
    return;
  }
  // side wall
  poly(c, [x + w / 2, y, x + w / 2 + d, y - d * 0.5, x + w / 2 + d, y - h - d * 0.5, x + w / 2, y - h], st.wall2);
  // front wall
  poly(c, [x - w / 2, y, x - w / 2, y - h, x + w / 2, y - h, x + w / 2, y], st.wall);
  if (st === STYLE.middle) { // timber frame
    c.strokeStyle = st.trim; c.lineWidth = 2;
    c.beginPath(); c.moveTo(x - w / 2, y - h * 0.5); c.lineTo(x + w / 2, y - h * 0.5); c.moveTo(x - w / 2 + 3, y - h); c.lineTo(x - w / 2 + 3, y); c.moveTo(x + w / 2 - 3, y - h); c.lineTo(x + w / 2 - 3, y); c.moveTo(x - w / 2, y - h); c.lineTo(x - w * 0.15, y - h * 0.5); c.stroke();
  }
  if (st === STYLE.norse) { // vertical planks
    c.strokeStyle = 'rgba(50,25,15,0.35)'; c.lineWidth = 1;
    for (let k = 1; k < 6; k++) { const xx = x - w / 2 + (w * k) / 6; c.beginPath(); c.moveTo(xx, y); c.lineTo(xx, y - h); c.stroke(); }
  }
  if (st === STYLE.renaissance) { c.fillStyle = 'rgba(255,240,210,0.35)'; c.fillRect(x - w / 2, y - h, w, 3); c.fillStyle = st.wall2; c.fillRect(x - w / 2, y - 4, w, 4); }
  if (st.shape === 'deco') { // stepped parapet, a gold band, tall windows and a teal door
    poly(c, [x - w / 2, y - h, x + w / 2, y - h, x + w / 2 + d, y - h - d * 0.5, x - w / 2 + d, y - h - d * 0.5], st.wall2);
    poly(c, [x - w * 0.22, y - h, x - w * 0.22, y - h - 8, x + w * 0.22, y - h - 8, x + w * 0.22, y - h], st.wall);
    poly(c, [x - w * 0.1, y - h - 8, x - w * 0.1, y - h - 14, x + w * 0.1, y - h - 14, x + w * 0.1, y - h - 8], st.wall);
    c.fillStyle = st.trim; c.fillRect(x - w / 2, y - h + 3, w, 2.4); c.fillRect(x - w * 0.22, y - h - 3, w * 0.44, 1.6);
    c.fillStyle = st.roof; c.fillRect(x - w / 2, y - 3, w, 3);
    const cols = Math.max(2, Math.round(w / 12));
    for (let k = 0; k < cols; k++) { const wx = x - w / 2 + (k + 0.5) * (w / cols); if (Math.abs(wx - (x - w * 0.18)) < w * 0.12) continue; win(c, wx, y - h * 0.55, Math.min(5, w / cols - 4), h * 0.42, st.glass, lit && k % 2 === 0); }
    door(c, x - w * 0.18, y, w * 0.2, h * 0.62, st.roof);
    return;
  }
  if (st === STYLE.steam) { // brick courses
    c.strokeStyle = 'rgba(60,20,20,0.35)'; c.lineWidth = 1;
    for (let k = 1; k < 5; k++) { c.beginPath(); c.moveTo(x - w / 2, y - (h * k) / 5); c.lineTo(x + w / 2, y - (h * k) / 5); c.stroke(); }
  }
  if (st.shape === 'box') {
    const rows = Math.max(1, Math.round(h / 14)), cols = Math.max(2, Math.round(w / 14));
    for (let r = 0; r < rows; r++) for (let k = 0; k < cols; k++) win(c, x - w / 2 + (k + 0.5) * (w / cols), y - h + 8 + r * ((h - 12) / rows), w / cols - 5, Math.min(8, (h - 12) / rows - 3), st.glass, lit && (r + k) % 3 === 0);
    poly(c, [x - w / 2, y - h, x + w / 2, y - h, x + w / 2 + d, y - h - d * 0.5, x - w / 2 + d, y - h - d * 0.5], st.roof);
    c.fillStyle = st.trim; c.fillRect(x - w / 2, y - h, w, 2.5);
    return;
  }
  door(c, x - w * 0.18, y, w * 0.22, h * 0.7, st.glass);
  win(c, x + w * 0.22, y - h * 0.55, w * 0.2, h * 0.24, st.glass, lit);
  if (st.shape === 'flat') {
    poly(c, [x - w / 2 - 2, y - h, x + w / 2 + 2, y - h, x + w / 2 + d + 2, y - h - d * 0.5, x - w / 2 + d - 2, y - h - d * 0.5], st.roof);
    c.fillStyle = st.trim; c.fillRect(x - w / 2 - 2, y - h - 2, w + 4, 3);
    // reed awning
    poly(c, [x - w * 0.36, y - h * 0.62, x + w * 0.02, y - h * 0.62, x + w * 0.08, y - h * 0.42, x - w * 0.42, y - h * 0.42], st.roof2);
    return;
  }
  if (st.shape === 'dome') {
    c.fillStyle = st.roof; c.beginPath(); c.ellipse(x + d / 2, y - h - d * 0.25, w * 0.62, w * 0.46, 0, Math.PI, 0); c.closePath(); c.fill();
    c.strokeStyle = INK; c.lineWidth = 1.4; c.stroke();
    c.strokeStyle = st.accent; c.lineWidth = 2.2; c.beginPath(); c.ellipse(x + d / 2, y - h - d * 0.25, w * 0.62, w * 0.14, 0, 0, Math.PI); c.stroke();
    c.fillStyle = st.glass; c.beginPath(); c.ellipse(x + d / 2 - w * 0.12, y - h - d * 0.25 - w * 0.22, w * 0.14, w * 0.08, -0.4, 0, TAU); c.fill();
    return;
  }
  // gable: roof slope over the side, gable triangle on the front
  const rh = w * st.steep;
  poly(c, [x, y - h - rh, x + w / 2 + 4, y - h + 3, x + w / 2 + d + 4, y - h + 3 - d * 0.5, x + d, y - h - rh - d * 0.5], R);
  poly(c, [x - w / 2, y - h, x, y - h - rh, x + w / 2, y - h], st.wall);
  c.strokeStyle = st.roof2; c.lineWidth = 3.2; c.lineCap = 'round';
  c.beginPath(); c.moveTo(x - w / 2 - 4, y - h + 3); c.lineTo(x, y - h - rh); c.lineTo(x + w / 2 + 4, y - h + 3); c.stroke(); c.lineCap = 'butt';
  if (st === STYLE.norse) { // turf tufts on the roof and crossed carved boards at the gable peak
    c.strokeStyle = '#4f7a2a'; c.lineWidth = 1.2;
    for (let k = 1; k < 6; k++) { const u = k / 6, tx = x + (w / 2 + d) * u * 0.9 + 2, ty = y - h - rh + (rh) * u - d * 0.25 * u; c.beginPath(); c.moveTo(tx, ty); c.lineTo(tx - 1, ty - 3); c.moveTo(tx + 1.5, ty); c.lineTo(tx + 2.5, ty - 3); c.stroke(); }
    c.strokeStyle = st.trim; c.lineWidth = 2; c.beginPath(); c.moveTo(x - 4, y - h - rh + 2); c.lineTo(x + 4, y - h - rh - 7); c.moveTo(x + 4, y - h - rh + 2); c.lineTo(x - 4, y - h - rh - 7); c.stroke();
  }
  if (st === STYLE.renaissance) { // green shutters beside the window
    c.fillStyle = '#4f7a4a'; c.fillRect(x + w * 0.22 - w * 0.17, y - h * 0.55 - h * 0.12, w * 0.06, h * 0.24); c.fillRect(x + w * 0.22 + w * 0.11, y - h * 0.55 - h * 0.12, w * 0.06, h * 0.24);
  }
  if (st === STYLE.steam) { c.fillStyle = st.wall2; c.fillRect(x + w * 0.32 + d * 0.5, y - h - rh * 0.9 - d * 0.3, 7, rh * 0.6); c.strokeStyle = INK; c.lineWidth = 1; c.strokeRect(x + w * 0.32 + d * 0.5, y - h - rh * 0.9 - d * 0.3, 7, rh * 0.6); }
}
function flag(c: Ctx, x: number, y: number, len: number, col: string, t: number, calm: boolean) {
  c.strokeStyle = '#5d4630'; c.lineWidth = 1.6; c.beginPath(); c.moveTo(x, y); c.lineTo(x, y - len); c.stroke();
  const wv = calm ? 0 : Math.sin(t * 5 + x) * 2;
  c.fillStyle = col; c.beginPath(); c.moveTo(x, y - len); c.quadraticCurveTo(x + 8, y - len + 2 + wv, x + 15, y - len + 4 + wv); c.lineTo(x, y - len + 9); c.closePath(); c.fill();
}
function bunting(c: Ctx, x0: number, y0: number, x1: number, y1: number, t: number, calm: boolean) {
  c.strokeStyle = '#5d4630'; c.lineWidth = 1; c.beginPath(); c.moveTo(x0, y0); c.quadraticCurveTo((x0 + x1) / 2, Math.max(y0, y1) + 8, x1, y1); c.stroke();
  const n = Math.max(4, Math.round(Math.abs(x1 - x0) / 9));
  for (let i = 1; i < n; i++) {
    const u = i / n, x = x0 + (x1 - x0) * u, y = y0 + (y1 - y0) * u + Math.sin(u * Math.PI) * 6;
    c.fillStyle = ['#f08a24', '#34b7c9', '#f6c12e', '#c2372f'][i % 4];
    c.beginPath(); c.moveTo(x - 3, y); c.lineTo(x + 3, y); c.lineTo(x, y + 6 + (calm ? 0 : Math.sin(t * 4 + i) * 1)); c.fill();
  }
}
function lights(c: Ctx, x0: number, y0: number, x1: number, y1: number, t: number, calm: boolean) {
  const n = Math.max(4, Math.round(Math.abs(x1 - x0) / 10));
  for (let i = 0; i <= n; i++) {
    const u = i / n, x = x0 + (x1 - x0) * u, y = y0 + (y1 - y0) * u + Math.sin(u * Math.PI) * 5;
    const a = calm ? 0.85 : 0.6 + 0.4 * Math.sin(t * 3 + i * 1.7);
    c.fillStyle = `rgba(255,216,120,${a})`; c.beginPath(); c.arc(x, y, 1.9, 0, TAU); c.fill();
  }
}
function smoke(c: Ctx, x: number, y: number, t: number, calm: boolean, k = 1) {
  if (calm) return;
  for (let i = 0; i < 4; i++) {
    const u = (t * 0.45 + i / 4) % 1;
    c.fillStyle = `rgba(236,232,226,${0.5 * (1 - u)})`;
    c.beginPath(); c.arc(x + Math.sin(u * 5 + i) * 4 + u * 10, y - u * 46 * k, (3 + u * 8) * k, 0, TAU); c.fill();
  }
}

// ── the six building kinds ───────────────────────────────────────────────────
function homes(c: Ctx, st: Style, lvl: number, t: number) {
  if (st.shape === 'box') { // apartment blocks grow taller
    if (lvl >= 2) house(c, st, -34, -8, 34, 34 + lvl * 6, lvl >= 3);
    house(c, st, 4, 0, 44, 30 + lvl * 14, lvl >= 3);
    if (lvl >= 3) house(c, st, 46, 6, 28, 30, true);
    return;
  }
  if (lvl >= 2) house(c, st, -30, -10, 34, 24, lvl >= 3);
  if (lvl >= 3) house(c, st, 36, -6, 30, 22, true);
  house(c, st, 0, 4, 44, 30, lvl >= 3);
  if (lvl >= 3) { // little fence and garden
    c.strokeStyle = '#6b4a2a'; c.lineWidth = 1.6;
    for (let i = 0; i < 7; i++) { c.beginPath(); c.moveTo(-50 + i * 8, 14); c.lineTo(-50 + i * 8, 6); c.stroke(); }
    c.beginPath(); c.moveTo(-52, 9); c.lineTo(-2, 9); c.stroke();
    for (let i = 0; i < 4; i++) { c.fillStyle = ['#e85a8a', '#f6c12e', '#ffffff', '#c06ae0'][i]; c.beginPath(); c.arc(-44 + i * 11, 15 + (i % 2) * 2, 2.2, 0, TAU); c.fill(); }
  }
  void t;
}
function silo(c: Ctx, st: Style, x: number, y: number, w: number, h: number) {
  const body = st.shape === 'box' || st.shape === 'dome' ? st.wall : st.shape === 'hut' ? st.wall : st.wall2;
  c.fillStyle = body; c.beginPath(); c.moveTo(x - w / 2, y); c.lineTo(x - w / 2, y - h); c.lineTo(x + w / 2, y - h); c.lineTo(x + w / 2, y); c.ellipse(x, y, w / 2, w * 0.18, 0, 0, Math.PI); c.closePath(); c.fill();
  c.strokeStyle = INK; c.lineWidth = 1.4; c.stroke();
  c.fillStyle = 'rgba(40,20,30,0.18)'; c.fillRect(x + w * 0.12, y - h, w * 0.38, h);
  c.strokeStyle = 'rgba(40,20,30,0.3)'; c.lineWidth = 1;
  for (let k = 1; k < 4; k++) { c.beginPath(); c.ellipse(x, y - (h * k) / 4, w / 2, w * 0.16, 0, 0, Math.PI); c.stroke(); }
  const cap = st.shape === 'dome' || st.shape === 'box' ? w * 0.35 : w * 0.7;
  poly(c, [x - w / 2 - 3, y - h, x, y - h - cap, x + w / 2 + 3, y - h], st.roof);
  if (st.shape === 'hut') { c.strokeStyle = st.roof2; c.lineWidth = 1; for (let i = 1; i < 4; i++) { c.beginPath(); c.moveTo(x, y - h - cap); c.lineTo(x - w / 2 - 3 + ((w + 6) * i) / 4, y - h); c.stroke(); } }
}
function store(c: Ctx, st: Style, lvl: number) {
  if (lvl >= 2) house(c, st, -26, 2, 40, 22, lvl >= 3, st.roof2);
  if (lvl >= 3) silo(c, st, 40, 0, 20, 40);
  silo(c, st, 14, 6, 26, 38 + lvl * 4);
  if (lvl >= 3) for (let i = 0; i < 3; i++) { c.fillStyle = '#d9b26a'; c.beginPath(); c.ellipse(-46 + i * 9, 14, 5, 6, 0, 0, TAU); c.fill(); c.strokeStyle = INK; c.lineWidth = 1; c.stroke(); }
}
function wallSeg(c: Ctx, st: Style, era: EraId, x0: number, x1: number, y: number, h: number) {
  if (era === 'stone') { // palisade of sharpened stakes woven with thorns
    for (let x = x0; x <= x1; x += 6) { poly(c, [x - 3, y, x - 3, y - h, x, y - h - 6, x + 3, y - h, x + 3, y], (x / 6) % 2 ? '#9a6a3c' : '#87592f', false); }
    c.strokeStyle = INK; c.lineWidth = 1.2; c.strokeRect(x0 - 3, y - h, x1 - x0 + 6, h);
    c.strokeStyle = '#5e7a2e'; c.lineWidth = 2.4; c.beginPath(); for (let x = x0; x <= x1; x += 4) c.lineTo(x, y - h * 0.45 + Math.sin(x * 0.7) * 3); c.stroke();
    return;
  }
  const d = 8;
  poly(c, [x0, y, x0, y - h, x1, y - h, x1, y], st.shape === 'box' ? '#bfc2bd' : st.shape === 'dome' ? st.wall2 : st.wall2);
  poly(c, [x0, y - h, x1, y - h, x1 + d, y - h - d * 0.5, x0 + d, y - h - d * 0.5], st.wall);
  if (st.shape === 'dome') { c.strokeStyle = st.accent; c.lineWidth = 2; c.globalAlpha = 0.85; c.beginPath(); c.moveTo(x0, y - h * 0.5); c.lineTo(x1, y - h * 0.5); c.stroke(); c.globalAlpha = 1; return; }
  if (st.shape === 'box') { c.fillStyle = st.accent; for (let x = x0 + 4; x < x1 - 4; x += 16) c.fillRect(x, y - h + 4, 8, 3); return; }
  c.strokeStyle = 'rgba(60,30,30,0.3)'; c.lineWidth = 1;
  for (let k = 1; k < 3; k++) { c.beginPath(); c.moveTo(x0, y - (h * k) / 3); c.lineTo(x1, y - (h * k) / 3); c.stroke(); }
  for (let x = x0; x < x1 - 2; x += 9) poly(c, [x, y - h, x, y - h - 5, x + 5, y - h - 5, x + 5, y - h], st.wall);
}
function tower(c: Ctx, st: Style, era: EraId, x: number, y: number, h: number) {
  if (era === 'stone') { // a lookout of poles
    c.strokeStyle = '#7a5230'; c.lineWidth = 2.4; c.beginPath(); c.moveTo(x - 8, y); c.lineTo(x - 5, y - h); c.moveTo(x + 8, y); c.lineTo(x + 5, y - h); c.moveTo(x - 7, y - h * 0.4); c.lineTo(x + 7, y - h * 0.6); c.stroke();
    poly(c, [x - 11, y - h, x, y - h - 12, x + 11, y - h], st.roof);
    return;
  }
  const w = 16, d = 6;
  poly(c, [x + w / 2, y, x + w / 2 + d, y - d * 0.5, x + w / 2 + d, y - h - d * 0.5, x + w / 2, y - h], st.shape === 'box' ? '#a9aca7' : st.wall2);
  poly(c, [x - w / 2, y, x - w / 2, y - h, x + w / 2, y - h, x + w / 2, y], st.shape === 'box' ? '#cfd1cc' : st.wall);
  win(c, x, y - h * 0.6, 4, 7, st.glass, false);
  if (st.shape === 'gable' || st.shape === 'hut') poly(c, [x - w / 2 - 3, y - h, x + d / 2, y - h - 14, x + w / 2 + d + 2, y - h - d * 0.5], st.roof);
  else if (st.shape === 'dome') { c.fillStyle = st.accent; c.beginPath(); c.arc(x + d / 2, y - h - 2, 4, 0, TAU); c.fill(); }
  else for (let i = 0; i < 3; i++) poly(c, [x - w / 2 + i * 6, y - h, x - w / 2 + i * 6, y - h - 4, x - w / 2 + i * 6 + 4, y - h - 4, x - w / 2 + i * 6 + 4, y - h], st.wall);
}
function wall(c: Ctx, st: Style, era: EraId, lvl: number, t: number, calm: boolean) {
  wallSeg(c, st, era, -46, 46, 6, 18 + lvl * 2);
  if (lvl >= 2) tower(c, st, era, 52, 8, 34 + lvl * 3);
  if (lvl >= 3) { tower(c, st, era, -52, 8, 37); door(c, 0, 6, 14, 16, st.glass); flag(c, -52, 8 - 52, 14, st.accent, t, calm); }
}
function forge(c: Ctx, st: Style, era: EraId, lvl: number, t: number, calm: boolean) {
  const ch = 24 + lvl * 8;
  // chimney behind
  c.fillStyle = era === 'future' ? st.wall2 : era === 'modern' ? '#9a9c98' : '#8d5a40';
  c.fillRect(14, -30 - ch + 12, 10, ch); c.strokeStyle = INK; c.lineWidth = 1.2; c.strokeRect(14, -30 - ch + 12, 10, ch);
  if (lvl >= 3) { c.fillRect(-20, -26 - ch * 0.7 + 12, 8, ch * 0.7); c.strokeRect(-20, -26 - ch * 0.7 + 12, 8, ch * 0.7); smoke(c, -16, -26 - ch * 0.7 + 10, t + 0.7, calm, 0.8); }
  smoke(c, 19, -30 - ch + 10, t, calm, 1 + lvl * 0.15);
  house(c, st, 0, 6, 50, 28, true, st.roof2);
  // forge glow in the doorway
  const g = calm ? 0.7 : 0.55 + 0.3 * Math.sin(t * 6);
  c.fillStyle = `rgba(255,140,40,${g})`; c.beginPath(); c.arc(-9, 2, 4 + lvl, 0, TAU); c.fill();
  // anvil
  c.fillStyle = '#4a4a52'; c.beginPath(); c.moveTo(-40, 14); c.lineTo(-26, 14); c.lineTo(-29, 9); c.lineTo(-23, 6); c.lineTo(-42, 6); c.lineTo(-37, 9); c.closePath(); c.fill(); c.strokeStyle = INK; c.lineWidth = 1; c.stroke();
  if (lvl >= 2 && !calm && Math.sin(t * 7) > 0.6) for (let i = 0; i < 3; i++) { c.fillStyle = '#ffd36a'; c.fillRect(-33 + i * 3 - 3, 3 - i * 2 - (t * 30) % 4, 1.6, 1.6); }
}
function stall(c: Ctx, st: Style, x: number, y: number, w: number, col: string, era: EraId) {
  c.strokeStyle = '#5d4630'; c.lineWidth = 2;
  c.beginPath(); c.moveTo(x - w / 2, y); c.lineTo(x - w / 2, y - 22); c.moveTo(x + w / 2, y); c.lineTo(x + w / 2, y - 22); c.stroke();
  poly(c, [x - w / 2 - 2, y - 9, x + w / 2 + 2, y - 9, x + w / 2 + 2, y, x - w / 2 - 2, y], era === 'modern' || era === 'future' ? st.wall2 : '#a8774a');
  for (let i = 0; i < 4; i++) { c.fillStyle = ['#e2553a', '#f6c12e', '#7cb342', '#f08a24'][(i + Math.round(x)) % 4]; c.beginPath(); c.arc(x - w / 2 + 4 + i * ((w - 8) / 3), y - 11, 2.6, 0, TAU); c.fill(); }
  const n = 5, aw = (w + 8) / n;
  for (let i = 0; i < n; i++) poly(c, [x - w / 2 - 4 + i * aw, y - 22, x - w / 2 - 4 + (i + 1) * aw, y - 22, x - w / 2 - 4 + (i + 1) * aw + 2, y - 14, x - w / 2 - 4 + i * aw + 2, y - 14], i % 2 ? '#fff6e0' : col, false);
  c.strokeStyle = INK; c.lineWidth = 1.2; c.beginPath(); c.moveTo(x - w / 2 - 4, y - 22); c.lineTo(x + w / 2 + 4, y - 22); c.lineTo(x + w / 2 + 6, y - 14); c.lineTo(x - w / 2 - 2, y - 14); c.closePath(); c.stroke();
}
function market(c: Ctx, st: Style, era: EraId, lvl: number, t: number, calm: boolean) {
  if (lvl >= 2) stall(c, st, -28, -4, 28, '#2f8fa8', era);
  if (lvl >= 3) stall(c, st, 30, -6, 26, '#7cb342', era);
  stall(c, st, 2, 8, 32, st.accent, era);
  // crates
  c.fillStyle = '#b98652'; c.fillRect(22, 4, 10, 8); c.strokeStyle = INK; c.lineWidth = 1; c.strokeRect(22, 4, 10, 8);
  if (lvl >= 3) bunting(c, -44, -30, 46, -32, t, calm);
}
function shrine(c: Ctx, st: Style, era: EraId, lvl: number, t: number, calm: boolean) {
  const h = 34 + lvl * 12;
  // steps
  poly(c, [-30, 10, 30, 10, 26, 4, -26, 4], st.shape === 'hut' ? '#9a948a' : st.wall2);
  if (lvl >= 2) poly(c, [-24, 4, 24, 4, 20, -1, -20, -1], st.shape === 'hut' ? '#b0aaa0' : st.wall);
  const top = lvl >= 2 ? -1 : 4;
  if (era === 'stone') { // standing stones around a fire
    for (const [x, hh] of [[-20, 26], [20, 28], [-8, 32], [8, 30]] as [number, number][]) poly(c, [x - 4, top, x - 3, top - hh - lvl * 4, x + 3, top - hh - lvl * 4 - 2, x + 4, top], '#a59f94');
    const f = calm ? 1 : 0.8 + 0.25 * Math.sin(t * 9);
    c.fillStyle = '#f08a24'; c.beginPath(); c.moveTo(-5, top); c.quadraticCurveTo(0, top - 18 * f, 5, top); c.fill();
    c.fillStyle = '#ffd36a'; c.beginPath(); c.moveTo(-2.5, top); c.quadraticCurveTo(0, top - 10 * f, 2.5, top); c.fill();
  } else if (era === 'norse') { // a stave church: stacked shingle roofs with dragon-head finials
    const w = 24, base = top;
    poly(c, [-w / 2, base, -w / 2, base - 18 - lvl * 3, w / 2, base - 18 - lvl * 3, w / 2, base], st.wall);
    door(c, 0, base, 7, 12, st.glass);
    let yy = base - 18 - lvl * 3;
    for (let k = 0; k < 1 + lvl; k++) {
      const ww = w + 10 - k * 7, hh = 9;
      poly(c, [-ww / 2, yy, 0, yy - hh - 3, ww / 2, yy], '#4a3020');
      c.strokeStyle = '#2e1e14'; c.lineWidth = 0.8; for (let q = 1; q < 4; q++) { c.beginPath(); c.moveTo(-ww / 2 + (ww * q) / 4, yy); c.lineTo(0, yy - hh - 3); c.stroke(); }
      for (const sx of [-1, 1]) { c.strokeStyle = '#4a3020'; c.lineWidth = 1.6; c.beginPath(); c.moveTo(sx * ww / 2, yy); c.quadraticCurveTo(sx * (ww / 2 + 4), yy - 4, sx * (ww / 2 + 2), yy - 7); c.stroke(); }
      if (k < lvl) poly(c, [-(ww - 10) / 2, yy - 4, -(ww - 10) / 2, yy - 10, (ww - 10) / 2, yy - 10, (ww - 10) / 2, yy - 4], st.wall2);
      yy -= 10;
    }
    c.fillStyle = '#e6c25a'; c.beginPath(); c.arc(0, yy - 5, 2, 0, TAU); c.fill();
  } else if (era === 'renaissance') { // a cathedral dome on a drum, with a lantern
    const r = 13 + lvl * 3, dy = top - 14 - lvl * 2;
    poly(c, [-r - 4, top, -r - 4, dy, r + 4, dy, r + 4, top], st.wall);
    for (let k = -1; k <= 1; k++) door(c, k * (r * 0.6), top - 2, 5, 9, st.glass);
    poly(c, [-r - 1, dy, -r - 1, dy - 6, r + 1, dy - 6, r + 1, dy], st.wall2);
    c.fillStyle = st.roof; c.beginPath(); c.moveTo(-r, dy - 6); c.quadraticCurveTo(-r, dy - 6 - r * 1.25, 0, dy - 6 - r * 1.3); c.quadraticCurveTo(r, dy - 6 - r * 1.25, r, dy - 6); c.closePath(); c.fill(); c.strokeStyle = INK; c.lineWidth = 1.4; c.stroke();
    c.strokeStyle = '#f3ead8'; c.lineWidth = 1.2; for (const k of [-0.5, 0, 0.5]) { c.beginPath(); c.moveTo(k * r * 1.6, dy - 6); c.quadraticCurveTo(k * r * 1.2, dy - 6 - r * 1.1, 0, dy - 6 - r * 1.3); c.stroke(); }
    poly(c, [-3, dy - 6 - r * 1.3, -3, dy - 12 - r * 1.3, 3, dy - 12 - r * 1.3, 3, dy - 6 - r * 1.3], '#f3ead8');
    c.fillStyle = '#e6c25a'; c.beginPath(); c.arc(0, dy - 14 - r * 1.3, 2, 0, TAU); c.fill();
  } else if (era === 'jazz') { // a theatre: stepped facade, a gold sunburst over the doors and marquee lights
    const w = 34, h2 = 28 + lvl * 8;
    poly(c, [-w / 2, top, -w / 2, top - h2, w / 2, top - h2, w / 2, top], st.wall);
    poly(c, [-w * 0.3, top - h2, -w * 0.3, top - h2 - 8, w * 0.3, top - h2 - 8, w * 0.3, top - h2], st.wall);
    poly(c, [-w * 0.12, top - h2 - 8, -w * 0.12, top - h2 - 16 - lvl * 3, w * 0.12, top - h2 - 16 - lvl * 3, w * 0.12, top - h2 - 8], st.wall2);
    c.fillStyle = st.trim; c.beginPath(); c.moveTo(-10, top - 10); c.arc(0, top - 10, 10, Math.PI, 0); c.closePath(); c.fill();
    c.strokeStyle = st.wall; c.lineWidth = 1; c.beginPath(); for (let k = 1; k < 8; k++) { const q = Math.PI + (k / 8) * Math.PI; c.moveTo(0, top - 10); c.lineTo(Math.cos(q) * 10, top - 10 + Math.sin(q) * 10); } c.stroke();
    door(c, 0, top, 8, 10, st.roof);
    c.fillStyle = st.accent; c.fillRect(-w / 2 - 2, top - h2 * 0.62, w + 4, 5);
    for (let k = 0; k < 9; k++) { const a = calm ? 0.9 : 0.5 + 0.5 * Math.sin(t * 6 + k); c.fillStyle = `rgba(255,224,130,${a})`; c.beginPath(); c.arc(-w / 2 + k * (w / 8), top - h2 * 0.62 + 2.5, 1.1, 0, TAU); c.fill(); }
    c.fillStyle = st.roof; c.fillRect(-w / 2, top - h2 + 2, w, 2);
  } else if (st.shape === 'box') { // a park: trees, a fountain and a stage arch
    for (const x of [-20, 20]) { c.fillStyle = '#6b4a2a'; c.fillRect(x - 1.5, top - 14, 3, 14); c.fillStyle = '#5aa846'; c.beginPath(); c.arc(x, top - 18 - lvl * 2, 9 + lvl, 0, TAU); c.fill(); c.strokeStyle = INK; c.lineWidth = 1; c.stroke(); }
    c.fillStyle = st.glass; c.beginPath(); c.ellipse(0, top - 2, 9, 3.5, 0, 0, TAU); c.fill(); c.strokeStyle = INK; c.stroke();
    if (!calm) { c.strokeStyle = 'rgba(200,235,255,0.9)'; c.lineWidth = 1.4; c.beginPath(); c.moveTo(0, top - 2); c.quadraticCurveTo(-3, top - 14 - Math.sin(t * 6) * 2, -7, top - 3); c.moveTo(0, top - 2); c.quadraticCurveTo(3, top - 14 - Math.cos(t * 6) * 2, 7, top - 3); c.stroke(); }
    if (lvl >= 2) { c.strokeStyle = st.accent; c.lineWidth = 3; c.beginPath(); c.arc(0, top - 6, 16 + lvl * 2, Math.PI * 1.05, Math.PI * 1.95); c.stroke(); }
  } else { // a tall tower / spire with a light
    const w = 18;
    poly(c, [w / 2, top, w / 2 + 6, top - 3, w / 2 + 6, top - h - 3, w / 2, top - h], st.wall2);
    poly(c, [-w / 2, top, -w / 2, top - h, w / 2, top - h, w / 2, top], st.wall);
    win(c, 0, top - h * 0.62, 5, 9, st.glass, lvl >= 3);
    if (era === 'ancient') for (const x of [-6, 0, 6]) { c.strokeStyle = 'rgba(80,60,40,0.35)'; c.lineWidth = 1; c.beginPath(); c.moveTo(x, top); c.lineTo(x, top - h); c.stroke(); }
    if (st.shape === 'dome') { c.fillStyle = st.accent; c.beginPath(); c.moveTo(-w / 2, top - h); c.lineTo(3, top - h - 24); c.lineTo(w / 2 + 6, top - h - 3); c.closePath(); c.fill(); c.strokeStyle = INK; c.lineWidth = 1.2; c.stroke(); }
    else poly(c, [-w / 2 - 4, top - h, 3, top - h - 18, w / 2 + 8, top - h - 3], st.roof);
    // the light at the top
    const ly = top - h - (st.shape === 'dome' ? 26 : 20);
    const a = calm ? 0.8 : 0.6 + 0.3 * Math.sin(t * 2.4);
    c.fillStyle = `rgba(255,224,130,${a})`; c.beginPath(); c.arc(3, ly, 3 + lvl * 0.6, 0, TAU); c.fill();
    if (era === 'sail' && lvl >= 3 && !calm) { // lighthouse beam
      const ang = t * 1.4;
      c.fillStyle = 'rgba(255,236,170,0.22)'; c.beginPath(); c.moveTo(3, ly); c.lineTo(3 + Math.cos(ang) * 70, ly + Math.sin(ang) * 18 - 8); c.lineTo(3 + Math.cos(ang) * 70, ly + Math.sin(ang) * 18 + 8); c.closePath(); c.fill();
    }
  }
  if (lvl >= 2) { flag(c, -27, 4, 30, st.accent, t, calm); flag(c, 27, 4, 30, '#f6c12e', t, calm); }
  if (lvl >= 3) bunting(c, -27, -24, 27, -24, t, calm);
}

export interface PaintOpts { t: number; calm: boolean; age?: number; scale?: number }
/** Seconds the build animation runs. */
export const BUILD_ANIM = 1.6;
const easeBack = (u: number) => { const k = 1.70158; const v = u - 1; return 1 + (k + 1) * v * v * v + k * v * v; };
/**
 * Draw one Valley Builder building. (x, y) = base centre in world units. `age` = seconds since it was built or upgraded
 * (plays the rise, dust and sparkle animation while below BUILD_ANIM; skipped when calm / reduced motion).
 */
export function paintBuilding(c: Ctx, era: EraId, plot: string, lvl: number, x: number, y: number, o: PaintOpts) {
  if (lvl <= 0) return;
  const st = STYLE[era] || STYLE.stone, k = o.scale || 1, t = o.t, calm = o.calm;
  const age = o.age === undefined || o.age < 0 || calm ? BUILD_ANIM : o.age;
  const rise = Math.min(1, age / 0.75);
  const sy = age >= BUILD_ANIM ? 1 : Math.max(0.02, easeBack(rise));
  c.save();
  c.translate(x, y); c.scale(k, k);
  // ground: shadow, worked earth and (level 3) a warm glow
  if (lvl >= 3) { const g = c.createRadialGradient(0, 0, 4, 0, 0, 70); g.addColorStop(0, 'rgba(255,224,130,0.35)'); g.addColorStop(1, 'rgba(255,224,130,0)'); c.fillStyle = g; c.fillRect(-72, -50, 144, 80); }
  c.fillStyle = 'rgba(30,20,40,0.2)'; c.beginPath(); c.ellipse(4, 10, 62, 13, 0, 0, TAU); c.fill();
  c.fillStyle = 'rgba(150,110,60,0.28)'; c.beginPath(); c.ellipse(0, 8, 54, 10, 0, 0, TAU); c.fill();
  c.save(); c.scale(1, sy);
  if (plot === 'homes') homes(c, st, lvl, t);
  else if (plot === 'store') store(c, st, lvl);
  else if (plot === 'wall') wall(c, st, era, lvl, t, calm);
  else if (plot === 'forge') forge(c, st, era, lvl, t, calm);
  else if (plot === 'market') market(c, st, era, lvl, t, calm);
  else shrine(c, st, era, lvl, t, calm);
  // level dressing: a pennant at level 2, gold flag and string lights at level 3
  if (lvl >= 2 && plot !== 'shrine' && plot !== 'wall') flag(c, -48, 12, 34, lvl >= 3 ? '#f6c12e' : st.accent, t, calm);
  if (lvl >= 3 && plot !== 'shrine' && plot !== 'market') lights(c, -48, -20, 48, -16, t, calm);
  c.restore();
  // build animation: a timber scaffold that is struck once the walls are up, a dust ring and rising sparkles
  if (age < BUILD_ANIM) {
    const u = age / BUILD_ANIM;
    const sa = age < 0.85 ? Math.min(1, age / 0.12) : Math.max(0, 1 - (age - 0.85) / 0.4);
    if (sa > 0) {
      const top = -24 - Math.min(1, age / 0.5) * 52, drop = age > 0.85 ? (age - 0.85) * 60 : 0;
      c.globalAlpha = sa; c.lineCap = 'round';
      c.strokeStyle = INK; c.lineWidth = 3.4; c.beginPath();
      for (const px of [-44, -15, 15, 44]) { c.moveTo(px, 10 + drop); c.lineTo(px, top + drop); }
      c.stroke();
      c.strokeStyle = '#c9a06a'; c.lineWidth = 2; c.stroke();
      c.strokeStyle = '#a87a48'; c.lineWidth = 1.6; c.beginPath();
      for (const [x0, x1] of [[-44, -15], [-15, 15], [15, 44]]) { c.moveTo(x0, 4 + drop); c.lineTo(x1, top * 0.5 + drop); c.moveTo(x0, top * 0.5 + drop); c.lineTo(x1, top + 4 + drop); }
      c.stroke();
      c.fillStyle = '#b98d58'; c.strokeStyle = INK; c.lineWidth = 1; for (const py of [top * 0.5, top + 2]) { c.fillRect(-47, py + drop - 2, 94, 4); c.strokeRect(-47, py + drop - 2, 94, 4); }
      // hammer glints along the planks while it goes up
      if (age < 0.85) for (let i = 0; i < 3; i++) { const ph = (age * 3.2 + i * 0.37) % 1; if (ph > 0.3) continue; const hx = -36 + ((i * 29 + Math.floor(age * 3.2) * 17) % 72); c.globalAlpha = sa * (1 - ph / 0.3); c.fillStyle = '#fff3b0'; c.beginPath(); c.arc(hx, top * 0.5 - 4, 2 + ph * 8, 0, TAU); c.fill(); }
      c.globalAlpha = 1;
    }
    c.globalAlpha = Math.max(0, 1 - u * 1.4);
    c.fillStyle = 'rgba(222,200,160,0.9)';
    for (let i = 0; i < 10; i++) { const a = (i / 10) * TAU, r = 30 + u * 46; c.beginPath(); c.arc(Math.cos(a) * r, 8 + Math.sin(a) * r * 0.25, 7 * (1 - u) + 2, 0, TAU); c.fill(); }
    c.globalAlpha = Math.max(0, 1 - u);
    for (let i = 0; i < 12; i++) {
      const sx = Math.sin(i * 2.3) * 46, h2 = (u * 90 + i * 7) % 90;
      c.fillStyle = i % 2 ? '#ffe08a' : '#ffffff';
      c.beginPath(); c.moveTo(sx, -h2 - 4); c.lineTo(sx + 2, -h2); c.lineTo(sx, -h2 + 4); c.lineTo(sx - 2, -h2); c.closePath(); c.fill();
    }
    c.globalAlpha = 1;
  }
  c.restore();
}
