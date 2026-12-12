// Procedural animated figures: enemies, crews, patrols and villagers, drawn in world units.
import type { EraId, Role } from '../types';
import { ERA_ORDER } from '../types';
import { ERA_COLOR } from '../data/eras';

type Ctx = CanvasRenderingContext2D;
const SKIN = ['#e8b98a', '#c98f62', '#f0c9a0', '#a8703f'];

function ell(c: Ctx, x: number, y: number, rx: number, ry: number, fill: string) { c.fillStyle = fill; c.beginPath(); c.ellipse(x, y, rx, ry, 0, 0, 6.2832); c.fill(); }
function line(c: Ctx, x1: number, y1: number, x2: number, y2: number, w: number, col: string) { c.strokeStyle = col; c.lineWidth = w; c.lineCap = 'round'; c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y2); c.stroke(); }

export interface FigureOpts { role: Role | 'crew' | 'villager' | 'flag'; era: EraId; t: number; id: number; dir: number; moving: boolean; boat?: boolean; col?: string; col2?: string; hit?: boolean; scale?: number }

/** A little walking person. (x, y) is the point on the ground between the feet. */
export function drawFigure(c: Ctx, x: number, y: number, o: FigureOpts) {
  const ei = ERA_ORDER.indexOf(o.era);
  const pal = ERA_COLOR[o.era];
  const big = o.role === 'heavy' ? 1.5 : o.role === 'guard' ? 1.15 : o.role === 'scout' ? 0.82 : o.role === 'boss' ? 1 : 1;
  const s = (o.scale || 1) * big;
  const body = o.col || (o.role === 'guard' || o.role === 'heavy' ? pal.enemy2 : pal.enemy);
  const trim = o.col2 || pal.enemy2;
  const ph = o.t * (o.role === 'scout' ? 13 : o.role === 'heavy' ? 6 : 9) + o.id * 1.7;
  const sw = o.moving ? Math.sin(ph) : 0;
  const bob = o.moving ? Math.abs(Math.cos(ph)) * 1.6 : Math.sin(o.t * 2 + o.id) * 0.4;
  c.save();
  c.translate(x, y);
  ell(c, 0, 1, 9 * s, 3.4 * s, 'rgba(30,20,40,0.28)');
  c.scale(o.dir < 0 ? -s : s, s);
  if (o.role === 'boss') { drawBoss(c, o, ph, ei); c.restore(); return; }
  if (o.boat) {
    c.fillStyle = '#7a5230'; c.beginPath(); c.moveTo(-15, -3); c.quadraticCurveTo(0, 7, 17, -4); c.lineTo(12, 3); c.quadraticCurveTo(0, 8, -11, 3); c.closePath(); c.fill();
    line(c, -13, -3, 15, -4, 1.6, '#a87a48');
    c.strokeStyle = 'rgba(255,255,255,0.7)'; c.lineWidth = 1.2; c.beginPath(); c.moveTo(-17, 4 + Math.sin(ph) * 0.8); c.quadraticCurveTo(-22, 6, -27, 4); c.stroke();
    c.translate(0, -3);
  } else {
    line(c, -2, -9 - bob, -2 - sw * 5, 0, 3, trim);
    line(c, 2, -9 - bob, 2 + sw * 5, 0, 3, trim);
  }
  const lean = o.role === 'scout' ? 0.22 : 0;
  c.translate(0, -bob);
  c.rotate(lean);
  // body
  c.fillStyle = body; c.beginPath();
  const bw = o.role === 'heavy' ? 7.5 : 5.2;
  c.roundRect(-bw, -22, bw * 2, 14, 4); c.fill();
  if (o.hit) { c.fillStyle = 'rgba(255,255,255,0.75)'; c.beginPath(); c.roundRect(-bw, -22, bw * 2, 14, 4); c.fill(); }
  // belt / sash
  c.fillStyle = trim; c.fillRect(-bw, -13, bw * 2, 2.2);
  // arms
  line(c, -bw + 1, -19, -bw - 2 + sw * 3, -12, 2.6, body);
  // head
  ell(c, 0.5, -26.5, 4.6, 4.8, SKIN[o.id % 4]);
  if (o.role === 'villager') { ell(c, 0.5, -29.5, 4.8, 2.6, ['#5a3b24', '#2f2a26', '#8a5a2c'][o.id % 3]); }
  else if (ei >= 6) { c.fillStyle = trim; c.beginPath(); c.arc(0.5, -27.5, 5, Math.PI, 0); c.fill(); c.fillRect(-4.5, -28, 10.5, 1.6); }
  else if (ei >= 2 || o.role === 'guard' || o.role === 'heavy' || o.role === 'crew') { c.fillStyle = ei >= 2 ? '#aab2bd' : '#6b4a2c'; c.beginPath(); c.arc(0.5, -27.2, 5.1, Math.PI * 1.05, -0.05 * Math.PI); c.fill(); if (ei >= 2 && ei < 5) { c.fillStyle = trim; c.fillRect(-0.5, -34, 2, 3.5); } }
  else { c.fillStyle = '#4a3222'; c.beginPath(); c.arc(0.5, -27.6, 4.9, Math.PI * 1.08, -0.08 * Math.PI); c.fill(); }
  // gear
  if (o.role === 'runner' || o.role === 'villager') {
    if (o.role === 'runner') { line(c, 6, -30, 8.5 + sw, -7, 1.5, '#5d4630'); c.fillStyle = '#cfd4da'; c.beginPath(); c.moveTo(6, -34); c.lineTo(8, -29.5); c.lineTo(4.4, -29.8); c.fill(); }
    line(c, bw - 1, -19, bw + 2 - sw * 3, -12, 2.6, body);
  } else if (o.role === 'scout') {
    c.fillStyle = trim; c.beginPath(); c.moveTo(-4, -22); c.lineTo(-11 - sw * 2, -10); c.lineTo(-3, -12); c.fill();
    line(c, bw - 1, -19, bw + 3, -14, 2.4, body);
  } else if (o.role === 'guard' || o.role === 'crew') {
    line(c, bw - 1, -19, bw + 2, -15, 2.6, body);
    c.fillStyle = o.role === 'crew' ? '#f3ead8' : '#8b6a45'; c.strokeStyle = o.role === 'crew' ? body : '#3d2c1c'; c.lineWidth = 1.6;
    c.beginPath(); if (ei >= 2 && ei <= 3) c.roundRect(3.5, -23, 8.5, 14, 2.5); else c.ellipse(8, -16, 5.4, 7.2, 0, 0, 6.2832); c.fill(); c.stroke();
    ell(c, 8, -16, 1.6, 1.8, o.role === 'crew' ? body : '#d9b25a');
  } else if (o.role === 'heavy') {
    c.fillStyle = '#9aa0a8'; c.beginPath(); c.roundRect(-bw - 1.5, -23.5, 5.5, 5, 2); c.roundRect(bw - 4, -23.5, 5.5, 5, 2); c.fill();
    line(c, bw - 1, -19, bw + 4, -13 + sw, 3, body);
    line(c, bw + 4, -13 + sw, bw + 6, -31 + sw, 2.4, '#5d4630');
    c.fillStyle = '#6f7680'; c.beginPath(); c.roundRect(bw + 2, -36 + sw, 8, 7, 1.5); c.fill();
  } else if (o.role === 'courier' || o.role === 'flag') {
    line(c, -5, -20, -6, -40, 1.5, '#5d4630');
    const fw = Math.sin(o.t * 7 + o.id) * 1.6;
    c.fillStyle = o.role === 'flag' ? (o.col2 || '#f3ead8') : '#f0c23a'; c.beginPath(); c.moveTo(-6, -40); c.quadraticCurveTo(-11, -38 + fw, -16, -39.5 - fw); c.lineTo(-16, -33.5 - fw); c.quadraticCurveTo(-11, -32 + fw, -6, -34); c.fill();
    c.fillStyle = trim; c.beginPath(); c.roundRect(-bw - 2.5, -19, 4.5, 7, 1.5); c.fill();
    line(c, bw - 1, -19, bw + 2 - sw * 3, -12, 2.6, body);
  }
  c.restore();
}

function drawBoss(c: Ctx, o: FigureOpts, ph: number, ei: number) {
  const pal = ERA_COLOR[o.era];
  const roll = ph * 0.5;
  if (ei >= 7) { // crawler
    c.fillStyle = '#4b5560'; c.beginPath(); c.roundRect(-30, -30, 60, 24, 9); c.fill();
    c.fillStyle = '#f08a24'; c.fillRect(-30, -20, 60, 3);
    c.fillStyle = '#9fe8ff'; c.beginPath(); c.roundRect(8, -27, 16, 8, 3); c.fill();
    for (let i = -2; i <= 2; i++) { const lx = i * 12; const k = Math.sin(ph + i) * 4; line(c, lx, -8, lx + k, 0, 3.2, '#2d333b'); }
    ell(c, -22, -34, 3, 3, '#ff5a3a');
    return;
  }
  // siege ram / armoured wagon
  const wood = ei >= 5 ? '#5a5f68' : '#7a5230';
  c.fillStyle = wood; c.beginPath(); c.roundRect(-30, -24, 54, 16, 3); c.fill();
  c.fillStyle = ei >= 5 ? '#3c4047' : '#9b6d3f'; c.beginPath(); c.moveTo(-32, -24); c.lineTo(-4, -44); c.lineTo(26, -24); c.closePath(); c.fill();
  c.fillStyle = pal.enemy2; c.fillRect(-18, -34, 3, 10); c.fillRect(8, -32, 3, 8);
  line(c, 18, -17, 40 + Math.sin(ph) * 2, -17, 5, ei >= 5 ? '#2d3036' : '#5d4630');
  c.fillStyle = '#b9bec6'; c.beginPath(); c.moveTo(38 + Math.sin(ph) * 2, -22); c.lineTo(48 + Math.sin(ph) * 2, -17); c.lineTo(38 + Math.sin(ph) * 2, -12); c.fill();
  for (const wx of [-20, 14]) {
    ell(c, wx, -6, 7.5, 7.5, '#3a2a1c'); ell(c, wx, -6, 2.4, 2.4, '#c9a56b');
    line(c, wx + Math.cos(roll) * 6, -6 + Math.sin(roll) * 6, wx - Math.cos(roll) * 6, -6 - Math.sin(roll) * 6, 1.3, '#c9a56b');
  }
  line(c, -24, -44, -24, -58, 1.6, '#3a2a1c');
  const fw = Math.sin(o.t * 6) * 2;
  c.fillStyle = '#c2372f'; c.beginPath(); c.moveTo(-24, -58); c.lineTo(-8, -54 + fw); c.lineTo(-24, -49); c.fill();
}

/** Patrol units: boats, cars and drones. */
export function drawPatrol(c: Ctx, kind: string, x: number, y: number, a: number, t: number, col: string, id: number) {
  c.save();
  c.translate(x, y);
  const dir = Math.cos(a) < 0 ? -1 : 1;
  if (kind === 'drone') {
    ell(c, 0, 4, 9, 3, 'rgba(30,20,40,0.22)');
    c.translate(0, -34 + Math.sin(t * 5 + id) * 2.5);
    c.scale(dir, 1);
    ell(c, 0, 0, 8, 4.5, '#f4f1ea'); ell(c, 3, -0.5, 3, 2, '#34b7c9');
    c.fillStyle = col; c.fillRect(-8, 1.5, 16, 1.8);
    for (const rx of [-9, 9]) { line(c, rx * 0.5, -1, rx, -4, 1.4, '#59606a'); ell(c, rx, -5, 6.5, 1.3, 'rgba(220,235,240,0.75)'); }
    ell(c, 0, 5, 1.6, 1.6, '#f6c12e');
  } else if (kind === 'car') {
    ell(c, 0, 2, 15, 4.5, 'rgba(30,20,40,0.28)');
    c.scale(dir, 1);
    c.fillStyle = '#f4f1ea'; c.beginPath(); c.roundRect(-14, -12, 28, 9, 3); c.fill();
    c.fillStyle = '#2f4f8f'; c.fillRect(-14, -8, 28, 3);
    c.fillStyle = '#9fd6ea'; c.beginPath(); c.roundRect(-6, -17, 13, 6.5, 2.5); c.fill();
    ell(c, -8, -2.5, 3.2, 3.2, '#22252a'); ell(c, 8, -2.5, 3.2, 3.2, '#22252a');
    c.fillStyle = Math.floor(t * 6) % 2 ? '#ff4a3a' : '#3a8bff'; c.fillRect(-2, -19.5, 4.5, 2.6);
  } else { // boat / cart
    ell(c, 0, 2, 13, 4, 'rgba(30,20,40,0.25)');
    c.scale(dir, 1);
    c.fillStyle = '#8a5a34'; c.beginPath(); c.moveTo(-14, -8); c.quadraticCurveTo(0, 3, 15, -9); c.lineTo(11, -1); c.quadraticCurveTo(0, 4, -10, -1); c.closePath(); c.fill();
    line(c, 0, -8, 0, -26, 1.5, '#5d4630');
    c.fillStyle = '#f3ead8'; c.beginPath(); c.moveTo(1, -26); c.quadraticCurveTo(11 + Math.sin(t * 3) * 1.5, -19, 1, -11); c.fill();
    c.fillStyle = col; c.fillRect(-1.5, -29, 5, 3);
  }
  c.restore();
}
