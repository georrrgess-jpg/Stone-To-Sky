// Stone to Sky audio.
// Music: recorded tracks in assets/audio/music, streamed through media elements (small memory on phones), with
// crossfades between screens and seamless self-crossfaded loops. If a track cannot play, the old synthesised
// arrangement for that screen takes over (one three-note motif, A – B – D, re-arranged per era).
// Sound effects: recorded samples in assets/audio/sfx for the busiest events (decoded once, lazily), with small
// pitch and level variation and per-sound voice limits; everything else is synthesised with the Web Audio API.
import type { EraId } from './types';

export type SfxName =
  | 'tap' | 'back' | 'invalid' | 'place' | 'upgrade' | 'final' | 'sell' | 'undo' | 'link'
  | 'wave_start' | 'wave_clear' | 'leak' | 'gate_hit' | 'win' | 'lose' | 'star' | 'unlock' | 'project' | 'coin'
  | 'shot_sling' | 'shot_arrow' | 'shot_bolt' | 'shot_pot' | 'shot_cannon' | 'shot_gun' | 'shot_steam' | 'shot_net' | 'shot_laser' | 'shot_rail' | 'shot_pulse' | 'drop' | 'horn' | 'bell'
  | 'shot_axe' | 'shot_fire' | 'shot_water' | 'shot_rocket' | 'shot_klaxon' | 'shot_sandbag' | 'shot_beam'
  | 'hit_soft' | 'hit_hard' | 'hit_metal' | 'splash' | 'burn' | 'block' | 'stun' | 'pop'
  | 'chest_clasp' | 'chest_lid' | 'chest_wave' | 'chest_tile' | 'chest_common' | 'chest_rare' | 'chest_epic' | 'chest_legend' | 'equip'
  // interface and feedback
  | 'click' | 'whoosh' | 'ding' | 'poof' | 'boss_arrive' | 'zap'
  // layers used inside other sounds
  | 'knock' | 'motif';
export interface SfxOpts { pan?: number; pitch?: number; vol?: number; material?: 'wood' | 'clay' | 'stone' | 'iron' | 'steel' | 'tech' }

type TrackId = EraId | 'menu' | 'chests';
/** Shot sounds for the inserted eras' projectiles (merged into the app's projectile → sound table). */
export const ERA_SHOT_SFX: Record<string, SfxName> = { axe: 'shot_axe', firearrow: 'shot_fire', water: 'shot_water', rocket: 'shot_rocket', horn: 'shot_klaxon', sandbag: 'shot_sandbag' };
type Mat = NonNullable<SfxOpts['material']>;
interface Src { node: AudioScheduledSourceNode; end: number }

const mtof = (m: number) => 440 * Math.pow(2, (m - 69) / 12);
const rnd = (a: number, b: number) => a + Math.random() * (b - a);

// ---------------------------------------------------------------- engine

class Engine {
  ctx: BaseAudioContext;
  master: GainNode; music: GainNode; sfx: GainNode; bus: GainNode; duckG: GainNode;
  /** recorded music: stream → duckS → out (bypasses the effects compressor, still limited) */
  stream: GainNode; duckS: GainNode; out: GainNode;
  noise: AudioBuffer;
  constructor(ctx: BaseAudioContext) {
    this.ctx = ctx;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16; comp.knee.value = 12; comp.ratio.value = 6;
    comp.attack.value = 0.004; comp.release.value = 0.18;
    // brick-wall-ish limiter on everything, so a busy wave over loud music never clips
    const lim = ctx.createDynamicsCompressor();
    lim.threshold.value = -3; lim.knee.value = 0; lim.ratio.value = 20;
    lim.attack.value = 0.001; lim.release.value = 0.09;
    this.out = ctx.createGain(); this.out.connect(lim); lim.connect(ctx.destination);
    this.master = ctx.createGain(); this.master.gain.value = 0.9;
    this.master.connect(comp); comp.connect(this.out);
    this.duckS = ctx.createGain(); this.duckS.connect(this.out);
    this.stream = ctx.createGain(); this.stream.connect(this.duckS);
    this.music = ctx.createGain(); this.music.connect(this.master);
    this.sfx = ctx.createGain(); this.sfx.connect(this.master);
    this.duckG = ctx.createGain(); this.duckG.connect(this.music);
    this.bus = ctx.createGain(); this.bus.connect(this.duckG);
    // Small feedback-delay "room" for the music only.
    const send = ctx.createGain(); send.gain.value = 0.2; this.bus.connect(send);
    for (const [time, fb, cut] of [[0.097, 0.42, 2600], [0.151, 0.36, 2000]] as const) {
      const d = ctx.createDelay(0.5); d.delayTime.value = time;
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = cut;
      const g = ctx.createGain(); g.gain.value = fb;
      send.connect(d); d.connect(lp); lp.connect(g); g.connect(d); lp.connect(this.duckG);
    }
    const len = Math.floor(ctx.sampleRate * 2);
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const ch = this.noise.getChannelData(0);
    let s = 0x2545f491;
    for (let i = 0; i < len; i++) { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; ch[i] = ((s >>> 0) / 0xffffffff) * 2 - 1; }
  }
  noiseSrc(t: number, stop: number): AudioBufferSourceNode {
    const n = this.ctx.createBufferSource(); n.buffer = this.noise; n.loop = true;
    n.start(t, Math.random() * 1.5); n.stop(stop); return n;
  }
}

// ---------------------------------------------------------------- instruments

type NoteFn = (e: Engine, t: number, midi: number, dur: number, vel: number, dest: AudioNode) => Src;

function mk(c: BaseAudioContext, type: OscillatorType, f: number, t: number, stop: number, cents = 0): OscillatorNode {
  const o = c.createOscillator(); o.type = type; o.frequency.setValueAtTime(f, t);
  if (cents) o.detune.setValueAtTime(cents, t);
  o.start(t); o.stop(stop); return o;
}
function lvl(c: BaseAudioContext, v: number): GainNode { const g = c.createGain(); g.gain.value = v; return g; }
function done(src: AudioScheduledSourceNode, out: AudioNode, end: number): Src {
  src.addEventListener('ended', () => { try { out.disconnect(); } catch { /* gone */ } });
  return { node: src, end };
}
/** Attack → decay to a sustain level → release at relAt. */
function shape(p: AudioParam, t: number, a: number, peak: number, sus: number, decTc: number, relAt: number, relTc: number) {
  p.setValueAtTime(0.0001, t);
  p.linearRampToValueAtTime(peak, t + a);
  p.setTargetAtTime(peak * sus, t + a, decTc);
  p.setTargetAtTime(0.0001, Math.max(relAt, t + a + 0.01), relTc);
}
function vibrato(c: BaseAudioContext, o: OscillatorNode[], t: number, stop: number, rate: number, cents: number, delay: number) {
  const l = c.createOscillator(); l.frequency.value = rate;
  const g = c.createGain(); g.gain.setValueAtTime(0, t); g.gain.setValueAtTime(0, t + delay);
  g.gain.linearRampToValueAtTime(cents, t + delay + 0.25);
  l.connect(g); for (const x of o) g.connect(x.detune);
  l.start(t); l.stop(stop);
}

/** Breathy end-blown flute. */
const flute: NoteFn = (e, t, m, dur, vel, dest) => {
  const c = e.ctx, f = mtof(m), stop = t + dur + 0.3;
  const out = lvl(c, vel * 0.2); out.connect(dest);
  const env = c.createGain(); env.connect(out);
  shape(env.gain, t, 0.07, 1, 0.82, 0.2, t + dur, 0.07);
  const o1 = mk(c, 'sine', f, t, stop), o2 = mk(c, 'sine', f * 2, t, stop), o3 = mk(c, 'triangle', f, t, stop);
  o1.connect(env); const h = lvl(c, 0.12); o2.connect(h); h.connect(env); const tr = lvl(c, 0.14); o3.connect(tr); tr.connect(env);
  if (dur > 0.3) vibrato(c, [o1, o2, o3], t, stop, 4.8, 9, 0.18);
  const n = e.noiseSrc(t, stop), bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = Math.min(f * 2.2, 5000); bp.Q.value = 1.1;
  const ng = c.createGain(); ng.gain.setValueAtTime(0.0001, t); ng.gain.linearRampToValueAtTime(0.5, t + 0.03);
  ng.gain.setTargetAtTime(0.11, t + 0.03, 0.08); ng.gain.setTargetAtTime(0.0001, t + dur, 0.05);
  n.connect(bp); bp.connect(ng); ng.connect(out);
  return done(o1, out, stop);
};
/** Soft low hum, used as a drone. */
const hum: NoteFn = (e, t, m, dur, vel, dest) => {
  const c = e.ctx, f = mtof(m), stop = t + dur + 1.2;
  const out = lvl(c, vel * 0.11); out.connect(dest);
  const env = c.createGain(); env.connect(out);
  shape(env.gain, t, 0.5, 1, 0.9, 0.6, t + dur, 0.3);
  const o1 = mk(c, 'sine', f, t, stop), o2 = mk(c, 'sine', f * 1.5, t, stop), o3 = mk(c, 'triangle', f * 2, t, stop, 4);
  o1.connect(env); const a = lvl(c, 0.35); o2.connect(a); a.connect(env); const b = lvl(c, 0.08); o3.connect(b); b.connect(env);
  return done(o1, out, stop);
};
const recorder: NoteFn = (e, t, m, dur, vel, dest) => {
  const c = e.ctx, f = mtof(m), stop = t + dur + 0.25;
  const out = lvl(c, vel * 0.17); out.connect(dest);
  const env = c.createGain(); env.connect(out);
  shape(env.gain, t, 0.035, 1, 0.85, 0.15, t + dur, 0.05);
  const o1 = mk(c, 'sine', f, t, stop), o2 = mk(c, 'sine', f * 3, t, stop), o3 = mk(c, 'triangle', f, t, stop);
  o1.connect(env); const h = lvl(c, 0.07); o2.connect(h); h.connect(env); const tr = lvl(c, 0.22); o3.connect(tr); tr.connect(env);
  if (dur > 0.35) vibrato(c, [o1, o3], t, stop, 5.2, 6, 0.2);
  const n = e.noiseSrc(t, t + 0.12), hp = c.createBiquadFilter(); hp.type = 'bandpass'; hp.frequency.value = Math.min(f * 3, 6000); hp.Q.value = 0.8;
  const ng = c.createGain(); ng.gain.setValueAtTime(0.25, t); ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.1);
  n.connect(hp); hp.connect(ng); ng.connect(out);
  return done(o1, out, stop);
};
/** Plucked string family: lyre, lute, pizzicato, bass. */
function pluckOf(bright: number, decay: number, gain: number, body: OscillatorType = 'triangle'): NoteFn {
  return (e, t, m, _dur, vel, dest) => {
    const c = e.ctx, f = mtof(m), stop = t + decay + 0.05;
    const out = lvl(c, vel * gain); out.connect(dest);
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 1.2;
    lp.frequency.setValueAtTime(Math.min(f * bright, 9000), t);
    lp.frequency.exponentialRampToValueAtTime(Math.max(f * 1.4, 200), t + decay * 0.5);
    const env = c.createGain(); env.gain.setValueAtTime(0.0001, t); env.gain.linearRampToValueAtTime(1, t + 0.004);
    env.gain.exponentialRampToValueAtTime(0.0001, t + decay);
    const o1 = mk(c, body, f, t, stop), o2 = mk(c, 'sawtooth', f, t, stop, 5);
    const s = lvl(c, 0.3); o1.connect(lp); o2.connect(s); s.connect(lp); lp.connect(env); env.connect(out);
    return done(o1, out, stop);
  };
}
const lyre = pluckOf(7, 1.1, 0.27);
const lute = pluckOf(5, 0.7, 0.2);
const pizz = pluckOf(3.5, 0.38, 0.3);
const bassPluck = pluckOf(4, 0.55, 0.3);
/** Nasal double reed. */
const reed: NoteFn = (e, t, m, dur, vel, dest) => {
  const c = e.ctx, f = mtof(m), stop = t + dur + 0.25;
  const out = lvl(c, vel * 0.12); out.connect(dest);
  const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2100; lp.Q.value = 0.6;
  const pk = c.createBiquadFilter(); pk.type = 'peaking'; pk.frequency.value = 1150; pk.Q.value = 2.5; pk.gain.value = 8;
  const env = c.createGain(); shape(env.gain, t, 0.03, 1, 0.8, 0.12, t + dur, 0.05);
  const o1 = mk(c, 'sawtooth', f, t, stop), o2 = mk(c, 'square', f, t, stop, -4);
  const s = lvl(c, 0.35); o1.connect(lp); o2.connect(s); s.connect(lp); lp.connect(pk); pk.connect(env); env.connect(out);
  if (dur > 0.3) vibrato(c, [o1, o2], t, stop, 5.5, 8, 0.15);
  return done(o1, out, stop);
};
/** Concertina / fiddle: two detuned saws. */
const fiddle: NoteFn = (e, t, m, dur, vel, dest) => {
  const c = e.ctx, f = mtof(m), stop = t + dur + 0.3;
  const out = lvl(c, vel * 0.125); out.connect(dest);
  const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2300; lp.Q.value = 0.7;
  const env = c.createGain(); shape(env.gain, t, 0.045, 1, 0.88, 0.2, t + dur, 0.06);
  const o1 = mk(c, 'sawtooth', f, t, stop, -6), o2 = mk(c, 'sawtooth', f, t, stop, 6);
  o1.connect(lp); o2.connect(lp); lp.connect(env); env.connect(out);
  if (dur > 0.28) vibrato(c, [o1, o2], t, stop, 5.8, 11, 0.16);
  return done(o1, out, stop);
};
const piano: NoteFn = (e, t, m, dur, vel, dest) => {
  const c = e.ctx, f = mtof(m), stop = t + dur + 0.5;
  const out = lvl(c, vel * 0.2); out.connect(dest);
  const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 0.5;
  lp.frequency.setValueAtTime(Math.min(f * 6, 8000), t); lp.frequency.setTargetAtTime(Math.max(f * 2, 300), t, 0.3);
  const env = c.createGain(); shape(env.gain, t, 0.005, 1, 0.0001, 0.55, t + dur, 0.09);
  const o1 = mk(c, 'triangle', f, t, stop), o2 = mk(c, 'sine', f * 2, t, stop), o3 = mk(c, 'sine', f, t, stop, 7);
  const a = lvl(c, 0.25), b = lvl(c, 0.4); o1.connect(lp); o2.connect(a); a.connect(lp); o3.connect(b); b.connect(lp);
  lp.connect(env); env.connect(out);
  return done(o1, out, stop);
};
const brassPad: NoteFn = (e, t, m, dur, vel, dest) => {
  const c = e.ctx, f = mtof(m), stop = t + dur + 0.8;
  const out = lvl(c, vel * 0.1); out.connect(dest);
  const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 0.8;
  lp.frequency.setValueAtTime(300, t); lp.frequency.linearRampToValueAtTime(1150, t + 0.22); lp.frequency.setTargetAtTime(750, t + 0.22, 0.4);
  const env = c.createGain(); shape(env.gain, t, 0.16, 1, 0.8, 0.3, t + dur, 0.16);
  const o1 = mk(c, 'sawtooth', f, t, stop, -5), o2 = mk(c, 'sawtooth', f, t, stop, 5);
  o1.connect(lp); o2.connect(lp); lp.connect(env); env.connect(out);
  return done(o1, out, stop);
};
/** Norse war horn: a low, hollow brass call that swells in and bends up into the note. */
const warHorn: NoteFn = (e, t, m, dur, vel, dest) => {
  const c = e.ctx, f = mtof(m), stop = t + dur + 0.5;
  const out = lvl(c, vel * 0.11); out.connect(dest);
  const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 1.4;
  lp.frequency.setValueAtTime(250, t); lp.frequency.linearRampToValueAtTime(900, t + 0.3); lp.frequency.setTargetAtTime(600, t + 0.3, 0.5);
  const env = c.createGain(); shape(env.gain, t, 0.22, 1, 0.85, 0.4, t + dur, 0.2);
  const o1 = mk(c, 'sawtooth', f * 0.97, t, stop), o2 = mk(c, 'triangle', f, t, stop, 4);
  o1.frequency.setTargetAtTime(f, t, 0.08);
  const s2 = lvl(c, 0.6); o1.connect(lp); o2.connect(s2); s2.connect(lp); lp.connect(env); env.connect(out);
  return done(o1, out, stop);
};
/** Jazz Age muted trumpet: a buzzy saw through a narrow, nasal band, with a lazy vibrato. */
const mutedTpt: NoteFn = (e, t, m, dur, vel, dest) => {
  const c = e.ctx, f = mtof(m), stop = t + dur + 0.25;
  const out = lvl(c, vel * 0.13); out.connect(dest);
  const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = Math.min(f * 2.6, 3200); bp.Q.value = 2.2;
  const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2600;
  const env = c.createGain(); shape(env.gain, t, 0.03, 1, 0.75, 0.15, t + dur, 0.06);
  const o1 = mk(c, 'sawtooth', f, t, stop), o2 = mk(c, 'square', f, t, stop, 6);
  const s2 = lvl(c, 0.25); o1.connect(bp); o2.connect(s2); s2.connect(bp); bp.connect(lp); lp.connect(env); env.connect(out);
  if (dur > 0.25) vibrato(c, [o1, o2], t, stop, 5, 14, 0.12);
  return done(o1, out, stop);
};
/** FM voice: epiano (ratio 1) and glass (ratio 3.5). */
function fmOf(ratio: number, index: number, idxTc: number, decTc: number, relTc: number, gain: number, tail: number): NoteFn {
  return (e, t, m, dur, vel, dest) => {
    const c = e.ctx, f = mtof(m), stop = t + dur + tail;
    const out = lvl(c, vel * gain); out.connect(dest);
    const env = c.createGain(); shape(env.gain, t, 0.006, 1, 0.25, decTc, t + dur, relTc);
    const car = mk(c, 'sine', f, t, stop), mod = mk(c, 'sine', f * ratio, t, stop);
    const idx = c.createGain(); idx.gain.setValueAtTime(f * index, t); idx.gain.setTargetAtTime(f * index * 0.12, t, idxTc);
    mod.connect(idx); idx.connect(car.frequency);
    const oct = mk(c, 'sine', f * 2, t, stop, 3), og = lvl(c, 0.1);
    car.connect(env); oct.connect(og); og.connect(env); env.connect(out);
    return done(car, out, stop);
  };
}
const epiano = fmOf(1, 1.3, 0.22, 0.8, 0.1, 0.2, 0.5);
const glass = fmOf(3.5, 0.7, 0.3, 0.9, 0.28, 0.15, 1.2);
const pad: NoteFn = (e, t, m, dur, vel, dest) => {
  const c = e.ctx, f = mtof(m), stop = t + dur + 1.6;
  const out = lvl(c, vel * 0.062); out.connect(dest);
  const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 780; lp.Q.value = 0.5;
  const env = c.createGain(); shape(env.gain, t, 0.5, 1, 0.9, 0.8, t + dur, 0.4);
  const o1 = mk(c, 'sawtooth', f, t, stop, -8), o2 = mk(c, 'sawtooth', f, t, stop, 8), o3 = mk(c, 'triangle', f / 2, t, stop);
  o1.connect(lp); o2.connect(lp); o3.connect(lp); lp.connect(env); env.connect(out);
  return done(o1, out, stop);
};
const blip: NoteFn = (e, t, m, _dur, vel, dest) => {
  const c = e.ctx, f = mtof(m), stop = t + 0.45;
  const out = lvl(c, vel * 0.16); out.connect(dest);
  const env = c.createGain(); shape(env.gain, t, 0.004, 1, 0.0001, 0.09, t + 0.2, 0.05);
  const o1 = mk(c, 'sine', f, t, stop), o2 = mk(c, 'triangle', f, t, stop), g = lvl(c, 0.2);
  o1.connect(env); o2.connect(g); g.connect(env); env.connect(out);
  return done(o1, out, stop);
};
const musicbox: NoteFn = (e, t, m, _dur, vel, dest) => {
  const c = e.ctx, f = mtof(m), stop = t + 1.5;
  const out = lvl(c, vel * 0.2); out.connect(dest);
  const env = c.createGain(); shape(env.gain, t, 0.002, 1, 0.0001, 0.32, t + 0.9, 0.1);
  const o1 = mk(c, 'sine', f, t, stop), o2 = mk(c, 'sine', f * 3.01, t, stop), o3 = mk(c, 'sine', f * 5.4, t, t + 0.3);
  const a = c.createGain(); a.gain.setValueAtTime(0.2, t); a.gain.setTargetAtTime(0.0001, t, 0.12);
  const b = c.createGain(); b.gain.setValueAtTime(0.07, t); b.gain.setTargetAtTime(0.0001, t, 0.04);
  o1.connect(env); o2.connect(a); a.connect(env); o3.connect(b); b.connect(env); env.connect(out);
  return done(o1, out, stop);
};
const subBass: NoteFn = (e, t, m, dur, vel, dest) => {
  const c = e.ctx, f = mtof(m), stop = t + dur + 0.3;
  const out = lvl(c, vel * 0.21); out.connect(dest);
  const env = c.createGain(); shape(env.gain, t, 0.012, 1, 0.6, 0.25, t + dur, 0.07);
  const o1 = mk(c, 'sine', f, t, stop), o2 = mk(c, 'triangle', f, t, stop), g = lvl(c, 0.3);
  o1.connect(env); o2.connect(g); g.connect(env); env.connect(out);
  return done(o1, out, stop);
};

// percussion (midi and dur are ignored)
function drumOf(f0: number, f1: number, dur: number, noiseAmt: number, noiseCut: number, gain: number): NoteFn {
  return (e, t, _m, _d, vel, dest) => {
    const c = e.ctx, stop = t + dur + 0.03;
    const out = lvl(c, vel * gain); out.connect(dest);
    const o = c.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur * 0.6);
    const env = c.createGain(); env.gain.setValueAtTime(0.0001, t); env.gain.linearRampToValueAtTime(1, t + 0.003);
    env.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(env); env.connect(out); o.start(t); o.stop(stop);
    if (noiseAmt > 0) {
      const n = e.noiseSrc(t, t + 0.06), lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = noiseCut;
      const ng = c.createGain(); ng.gain.setValueAtTime(noiseAmt, t); ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
      n.connect(lp); lp.connect(ng); ng.connect(out);
    }
    return done(o, out, stop);
  };
}
function noiseHit(type: BiquadFilterType, freq: number, q: number, dur: number, gain: number, attack = 0.002): NoteFn {
  return (e, t, _m, _d, vel, dest) => {
    const c = e.ctx, stop = t + dur + 0.02;
    const out = lvl(c, vel * gain); out.connect(dest);
    const n = e.noiseSrc(t, stop), f = c.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const env = c.createGain(); env.gain.setValueAtTime(0.0001, t); env.gain.linearRampToValueAtTime(1, t + attack);
    env.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    n.connect(f); f.connect(env); env.connect(out);
    return done(n, out, stop);
  };
}
const handDrum = drumOf(150, 85, 0.22, 0.35, 900, 0.34);
const frameDrum = drumOf(105, 62, 0.34, 0.45, 600, 0.36);
const lowDrum = drumOf(92, 50, 0.4, 0.3, 400, 0.4);
const kick = drumOf(120, 46, 0.2, 0.15, 300, 0.36);
const shaker = noiseHit('highpass', 5200, 0.7, 0.05, 0.1, 0.008);
const tamb = noiseHit('bandpass', 7400, 1.6, 0.1, 0.13);
const tick = noiseHit('bandpass', 3300, 7, 0.02, 0.3);
const tock = noiseHit('bandpass', 2100, 7, 0.025, 0.3);
const snare = noiseHit('bandpass', 1900, 0.8, 0.11, 0.14);
const hat = noiseHit('highpass', 8000, 0.7, 0.03, 0.07);
const brush = noiseHit('bandpass', 4200, 0.6, 0.16, 0.09, 0.02);
const tabor = drumOf(180, 120, 0.16, 0.5, 1400, 0.26);

// ---------------------------------------------------------------- the tune

// [beat, lengthInBeats, midi] in D major. Bars 1, 5 and 8 state the motif A–B–D.
const MEL: [number, number, number][] = [
  [0, 1, 69], [1, 1, 71], [2, 2, 74],
  [4, 1, 71], [5, 1, 74], [6, 1, 76], [7, 1, 74],
  [8, 2, 78], [10, 1, 76], [11, 1, 74],
  [12, 2, 76], [14, 1, 73], [15, 1, 69],
  [16, 1, 69], [17, 1, 71], [18, 2, 74],
  [20, 1, 79], [21, 1, 78], [22, 1, 76], [23, 1, 74],
  [24, 1.5, 76], [25.5, 0.5, 74], [26, 1, 73], [27, 1, 76],
  [28, 0.5, 69], [28.5, 0.5, 71], [29, 3, 74],
];
// D | G | D/F# | A | Bm | G | A | D
const ROOTS = [50, 55, 54, 57, 59, 55, 57, 50];
const CHORDS = [[62, 66, 69], [62, 67, 71], [62, 66, 69], [61, 64, 69], [62, 66, 71], [62, 67, 71], [61, 64, 69], [62, 66, 69]];
const STEPS = 64; // eighth notes

interface Ev { fn: NoteFn; m: number; d: number; v: number; o: number }
interface TrackDef { bpm: number; swing: number; tr: number; ev: Ev[][] }

function buildTrack(id: TrackId): TrackDef {
  const ev: Ev[][] = Array.from({ length: STEPS }, () => []);
  const add = (beat: number, fn: NoteFn, m: number, d: number, v: number) => {
    const st = beat * 2, s = Math.floor(st + 1e-6);
    ev[((s % STEPS) + STEPS) % STEPS].push({ fn, m, d, v, o: st - s });
  };
  const mel = (fn: NoteFn, v: number, oct = 0, legato = 0.95, only?: number[]) => {
    for (const [b, d, m] of MEL) { if (only && !only.includes(Math.floor(b / 4))) continue; add(b, fn, m + oct * 12, d * legato, v); }
  };
  const bars = (cb: (b0: number, root: number, ch: number[], bar: number) => void) => {
    for (let bar = 0; bar < 8; bar++) cb(bar * 4, ROOTS[bar], CHORDS[bar], bar);
  };
  let bpm = 90, swing = 0, tr = 0;
  switch (id) {
    case 'stone':
      bpm = 84; mel(flute, 0.9);
      bars((b, r) => {
        add(b, hum, r, 3.6, 0.9);
        add(b, handDrum, 0, 0, 0.9); add(b + 1.5, handDrum, 0, 0, 0.45); add(b + 2, handDrum, 0, 0, 0.7); add(b + 3.5, handDrum, 0, 0, 0.35);
        for (let i = 0; i < 8; i++) add(b + i / 2, shaker, 0, 0, i % 2 ? 0.75 : 0.4);
      });
      break;
    case 'bronze':
      bpm = 92; tr = 2; mel(lyre, 0.95);
      bars((b, r, ch) => {
        add(b, lyre, r, 1, 0.5); add(b + 1, lyre, ch[1] - 12, 1, 0.32); add(b + 2, lyre, ch[2] - 12, 1, 0.36); add(b + 3, lyre, ch[1] - 12, 1, 0.3);
        add(b, frameDrum, 0, 0, 0.8); add(b + 2, frameDrum, 0, 0, 0.55); add(b + 2.5, frameDrum, 0, 0, 0.3); add(b + 3.5, shaker, 0, 0, 0.6);
      });
      break;
    case 'ancient':
      bpm = 96; tr = -2; mel(reed, 0.8);
      bars((b, r, ch) => {
        add(b, bassPluck, r, 1, 0.8); add(b + 2, bassPluck, r + 7, 1, 0.6); add(b + 3, bassPluck, r + 12, 1, 0.45);
        add(b + 1, lyre, ch[1], 1, 0.28); add(b + 1.5, lyre, ch[2], 1, 0.24);
        add(b, lowDrum, 0, 0, 0.8); add(b + 2, lowDrum, 0, 0, 0.6); add(b + 3, lowDrum, 0, 0, 0.4); add(b + 3.5, lowDrum, 0, 0, 0.35);
      });
      break;
    case 'norse': // low drone and frame drum under a war-horn melody, with horn calls at the turn of the phrase
      bpm = 88; tr = -2; mel(warHorn, 0.75, -1, 0.9);
      bars((b, r, ch, bar) => {
        add(b, hum, r - 12, 3.8, 1); add(b, hum, r - 5, 3.8, 0.5);
        add(b, frameDrum, 0, 0, 0.95); add(b + 1.5, frameDrum, 0, 0, 0.4); add(b + 2, frameDrum, 0, 0, 0.75); add(b + 3, lowDrum, 0, 0, 0.5);
        if (bar === 3 || bar === 7) { add(b + 2.5, warHorn, ch[0] - 12, 0.5, 0.55); add(b + 3, warHorn, ch[2] - 12, 1, 0.6); }
        add(b + 1, lyre, ch[1] - 12, 1, 0.18);
      });
      break;
    case 'renaissance': // a stately pavane: lute arpeggios and recorder over a long-short-short tabor
      bpm = 80; mel(recorder, 0.85, 0, 0.92);
      bars((b, r, ch) => {
        add(b, lute, r - 12, 2, 0.5);
        [ch[0], ch[1], ch[2], ch[1], ch[0] + 12, ch[2]].forEach((m, i) => add(b + i * (2 / 3), lute, m - 12, 0.6, i === 0 ? 0.36 : 0.24));
        add(b, tabor, 0, 0, 0.8); add(b + 2, tabor, 0, 0, 0.45); add(b + 3, tabor, 0, 0, 0.45);
        add(b + 2, bassPluck, r - 12, 1, 0.35);
      });
      break;
    case 'jazz': // swing: walking bass, brushed snare on the off-beats, a muted trumpet lead and piano stabs
      bpm = 126; swing = 0.32; tr = 3; mel(mutedTpt, 0.8, 0, 0.85);
      bars((b, r, ch) => {
        [r - 12, ch[1] - 24, ch[2] - 24, r - 11].forEach((m, i) => add(b + i, bassPluck, m, 0.9, i === 0 ? 0.8 : 0.6));
        for (let i = 0; i < 4; i++) { add(b + i, brush, 0, 0, i % 2 ? 0.8 : 0.4); add(b + i + 0.5, hat, 0, 0, 0.35); }
        for (const m of ch) { add(b + 1.5, piano, m - 12, 0.4, 0.22); add(b + 3, piano, m - 12, 0.3, 0.16); }
      });
      break;
    case 'middle':
      bpm = 104; mel(recorder, 0.9);
      bars((b, r, ch) => {
        const pat = [r, ch[1], ch[2], ch[1], ch[0] + 12, ch[1], ch[2], ch[1]];
        pat.forEach((m, i) => add(b + i / 2, lute, m, 0.5, i === 0 ? 0.5 : 0.28));
        add(b + 1, tamb, 0, 0, 0.7); add(b + 3, tamb, 0, 0, 0.7); add(b + 1.5, tamb, 0, 0, 0.3); add(b + 3.5, tamb, 0, 0, 0.3);
      });
      break;
    case 'sail':
      bpm = 112; swing = 0.18; tr = 5; mel(fiddle, 0.8, 0, 0.9);
      bars((b, r, ch) => {
        add(b, pizz, r - 12, 1, 0.8); add(b + 2, pizz, r - 5, 1, 0.65);
        for (const bb of [1, 3]) for (const m of ch) add(b + bb, fiddle, m, 0.35, 0.22);
        add(b + 1.5, shaker, 0, 0, 0.5); add(b + 3.5, shaker, 0, 0, 0.5);
      });
      break;
    case 'steam':
      bpm = 116; tr = 3; mel(piano, 0.85); mel(piano, 0.3, 1);
      bars((b, r, ch) => {
        for (const m of ch) add(b, brassPad, m - 12, 3.7, 0.5);
        add(b, piano, r - 12, 1.5, 0.6); add(b + 2, piano, r - 5, 1.5, 0.45);
        for (let i = 0; i < 8; i++) add(b + i / 2, i % 2 ? tock : tick, 0, 0, i % 4 === 0 ? 0.5 : 0.28);
      });
      break;
    case 'modern':
      bpm = 100; tr = -2; mel(epiano, 0.9);
      bars((b, r, ch) => {
        for (const m of ch) { add(b, epiano, m - 12, 1.4, 0.26); add(b + 2.5, epiano, m - 12, 1, 0.22); }
        add(b, subBass, r - 12, 1, 0.8); add(b + 1.5, subBass, r - 12, 0.5, 0.6); add(b + 2.5, subBass, r - 5, 0.8, 0.65); add(b + 3.5, subBass, r - 12, 0.4, 0.5);
        add(b, kick, 0, 0, 0.8); add(b + 2, kick, 0, 0, 0.7); add(b + 1, snare, 0, 0, 0.55); add(b + 3, snare, 0, 0, 0.55);
        for (let i = 0; i < 8; i++) add(b + i / 2, hat, 0, 0, i % 2 ? 0.8 : 0.5);
      });
      break;
    case 'future':
      bpm = 96; mel(glass, 0.85);
      bars((b, r, ch) => {
        for (const m of ch) add(b, pad, m - 12, 3.6, 0.6);
        add(b, subBass, r - 12, 3, 0.6);
        const arp = [ch[0], ch[1], ch[2], ch[1]];
        for (let i = 0; i < 16; i++) add(b + i / 4, blip, arp[i % 4] + 12, 0.2, i % 4 === 0 ? 0.3 : 0.18);
      });
      break;
    case 'menu':
      bpm = 72; mel(glass, 0.6, 0, 1, [0, 1, 4, 7]); mel(flute, 0.3, 0, 1, [2, 5]);
      bars((b, r, ch) => {
        for (const m of ch) add(b, pad, m - 12, 3.7, 0.55);
        add(b, lyre, r, 2, 0.4); add(b + 2, lyre, ch[2] - 12, 2, 0.28);
      });
      break;
    case 'chests':
      bpm = 88; mel(musicbox, 0.85, 1);
      bars((b, r, ch) => {
        add(b, musicbox, r, 1, 0.45);
        const arp = [ch[1], ch[2], ch[0] + 12, ch[2], ch[1], ch[2], ch[0] + 12];
        arp.forEach((m, i) => add(b + (i + 1) / 2, musicbox, m, 0.5, 0.22));
      });
      break;
  }
  return { bpm, swing, tr, ev };
}

interface TrackState { id: TrackId; def: TrackDef; gain: GainNode; step: number; next: number }
const defCache: Partial<Record<TrackId, TrackDef>> = {};
let noteCount = 0;

function scheduleStep(e: Engine, ts: TrackState) {
  const d = ts.def, stepDur = 60 / d.bpm / 2, beat = stepDur * 2;
  const base = ts.next + (ts.step % 2 === 1 ? d.swing * stepDur : 0);
  for (const ev of d.ev[ts.step]) {
    ev.fn(e, base + ev.o * stepDur, ev.m + d.tr, ev.d * beat, ev.v, ts.gain);
    noteCount++;
  }
}
function advance(ts: TrackState) { ts.next += 60 / ts.def.bpm / 2; ts.step = (ts.step + 1) % STEPS; }

// ---------------------------------------------------------------- sound effects

interface V { e: Engine; out: GainNode; t: number; k: number; last: AudioScheduledSourceNode | null; end: number }
function reg(v: V, node: AudioScheduledSourceNode, end: number) { if (end > v.end) { v.end = end; v.last = node; } }

/** Oscillator partial: pitch glide f0→f1, quick attack, exponential decay. `at` is seconds after the sound starts. */
function o(v: V, type: OscillatorType, f0: number, f1: number, at: number, dur: number, vol: number, a = 0.004, lp = 0) {
  const c = v.e.ctx, t = v.t + at, d = dur > 0.15 ? dur * v.k : dur;
  const os = c.createOscillator(); os.type = type;
  os.frequency.setValueAtTime(Math.max(20, f0), t);
  if (f1 !== f0) os.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + d);
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + Math.min(a, d * 0.5)); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
  if (lp > 0) { const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = lp; os.connect(f); f.connect(g); } else os.connect(g);
  g.connect(v.out); os.start(t); os.stop(t + d + 0.02);
  os.addEventListener('ended', () => g.disconnect());
  reg(v, os, t + d + 0.02);
}
/** Filtered noise partial with an optional filter sweep. */
function n(v: V, at: number, dur: number, vol: number, type: BiquadFilterType, f0: number, f1: number, q = 1, a = 0.003) {
  const c = v.e.ctx, t = v.t + at, d = dur > 0.15 ? dur * v.k : dur;
  const src = v.e.noiseSrc(t, t + d + 0.02);
  const f = c.createBiquadFilter(); f.type = type; f.Q.value = q;
  f.frequency.setValueAtTime(Math.max(30, f0), t);
  if (f1 !== f0) f.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + d);
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + Math.min(a, d * 0.5)); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
  src.connect(f); f.connect(g); g.connect(v.out);
  src.addEventListener('ended', () => g.disconnect());
  reg(v, src, t + d + 0.02);
}
function inst(v: V, fn: NoteFn, at: number, midi: number, dur: number, vel: number) {
  const s = fn(v.e, v.t + at, midi, dur, vel, v.out); reg(v, s.node, s.end);
}
/** One knock of a building material. s = strength, pm = pitch multiplier. */
function mat(v: V, m: Mat, at: number, s: number, pm: number) {
  switch (m) {
    case 'wood': o(v, 'triangle', 190 * pm, 120 * pm, at, 0.11, 0.3 * s); n(v, at, 0.04, 0.18 * s, 'bandpass', 900 * pm, 700 * pm, 2); break;
    case 'clay': o(v, 'sine', 540 * pm, 380 * pm, at, 0.07, 0.26 * s); o(v, 'sine', 1260 * pm, 1100 * pm, at, 0.04, 0.06 * s); n(v, at, 0.03, 0.13 * s, 'bandpass', 1700 * pm, 1500 * pm, 3); break;
    case 'stone': o(v, 'sine', 115 * pm, 62 * pm, at, 0.2, 0.4 * s); n(v, at, 0.12, 0.2 * s, 'lowpass', 500, 220, 0.7); n(v, at, 0.03, 0.1 * s, 'bandpass', 2100, 1800, 2); break;
    case 'iron': o(v, 'square', 420 * pm, 412 * pm, at, 0.16, 0.06 * s, 0.002, 2400); o(v, 'sine', 633 * pm, 628 * pm, at, 0.22, 0.12 * s); o(v, 'sine', 1190 * pm, 1180 * pm, at, 0.14, 0.06 * s); n(v, at, 0.02, 0.13 * s, 'bandpass', 3000, 2600, 2); break;
    case 'steel': o(v, 'sine', 880 * pm, 878 * pm, at, 0.4, 0.11 * s); o(v, 'sine', 1318 * pm, 1316 * pm, at, 0.3, 0.06 * s); o(v, 'sine', 2093 * pm, 2090 * pm, at, 0.18, 0.03 * s); n(v, at, 0.015, 0.09 * s, 'highpass', 3500, 3500, 1); break;
    case 'tech': o(v, 'sine', 660 * pm, 990 * pm, at, 0.08, 0.16 * s, 0.006); o(v, 'triangle', 1320 * pm, 1320 * pm, at + 0.07, 0.1, 0.09 * s, 0.006); break;
  }
}

const GAP: Partial<Record<SfxName, number>> = {
  shot_sling: 0.06, shot_arrow: 0.06, shot_bolt: 0.07, shot_pot: 0.07, shot_gun: 0.05, shot_steam: 0.07, shot_net: 0.07, shot_laser: 0.07, shot_pulse: 0.1,
  shot_cannon: 0.12, shot_rail: 0.12, shot_axe: 0.06, shot_fire: 0.06, shot_water: 0.08, shot_rocket: 0.1, shot_klaxon: 0.15, shot_sandbag: 0.12, drop: 0.12, hit_soft: 0.055, hit_hard: 0.065, hit_metal: 0.065, splash: 0.08, burn: 0.12, block: 0.07, stun: 0.08, pop: 0.05,
  leak: 0.09, gate_hit: 0.1, chest_tile: 0.04, coin: 0.04, place: 0.05, tap: 0.03,
  click: 0.03, whoosh: 0.08, ding: 0.3, poof: 0.06, zap: 0.06, shot_beam: 0.3, boss_arrive: 1,
};
const PRIORITY = new Set<SfxName>(['drop', 'shot_cannon', 'shot_rail', 'win', 'lose', 'final', 'unlock', 'wave_start', 'wave_clear', 'gate_hit', 'boss_arrive',
  'tap', 'click', 'pop', 'whoosh', 'back', 'invalid', 'ding', 'place', 'upgrade', 'sell', 'star', 'coin',
  'chest_clasp', 'chest_lid', 'chest_wave', 'chest_common', 'chest_rare', 'chest_epic', 'chest_legend', 'equip']);
const MAX_VOICES = 10;
const MOTIF = [69, 71, 74]; // A4 B4 D5

function render(v: V, name: SfxName, op: SfxOpts) {
  const pm = Math.pow(2, (op.pitch ?? 0) / 12) * rnd(0.97, 1.03);
  const m: Mat = op.material ?? 'wood';
  switch (name) {
    case 'tap': case 'click': // soft wooden tick: a short bright knock over a small hollow body
      o(v, 'triangle', 1500 * pm, 1020 * pm, 0, 0.028, 0.11, 0.001); o(v, 'sine', 430 * pm, 310 * pm, 0, 0.055, 0.1, 0.002);
      n(v, 0, 0.012, 0.07, 'bandpass', 3300 * pm, 2700 * pm, 4, 0.001); break;
    case 'pop': // card picked: a round rising pop
      o(v, 'sine', 330 * pm, 780 * pm, 0, 0.06, 0.15, 0.002); o(v, 'sine', 940 * pm, 1350 * pm, 0.014, 0.045, 0.045, 0.002);
      n(v, 0, 0.016, 0.05, 'bandpass', 1900 * pm, 1900 * pm, 2, 0.001); break;
    case 'whoosh': // tab or page: an airy swish that opens upward
      n(v, 0, 0.22, 0.075, 'bandpass', 520 * pm, 2700 * pm, 1.3, 0.09); n(v, 0.05, 0.15, 0.03, 'highpass', 3200, 6500, 0.7, 0.06);
      o(v, 'sine', 250 * pm, 430 * pm, 0, 0.13, 0.03, 0.05); break;
    case 'back': // the whoosh in reverse, closing down
      n(v, 0, 0.18, 0.07, 'bandpass', 2500 * pm, 620 * pm, 1.3, 0.04); o(v, 'sine', 560 * pm, 360 * pm, 0, 0.09, 0.08, 0.004); break;
    case 'ding': { // notification: a small two-note glass bell
      const f = 1318.5 * pm;
      o(v, 'sine', f, f, 0, 0.45, 0.075, 0.002); o(v, 'sine', f * 2.01, f * 2.01, 0, 0.18, 0.022, 0.002);
      o(v, 'sine', f * 1.498, f * 1.498, 0.09, 0.6, 0.075, 0.002); o(v, 'sine', f * 2.996, f * 2.996, 0.09, 0.2, 0.018, 0.002); break;
    }
    case 'invalid': // not available: a soft low double buzz, never harsh
      o(v, 'square', 150, 146, 0, 0.075, 0.06, 0.004, 720); o(v, 'square', 150, 145, 0.11, 0.09, 0.06, 0.004, 720);
      o(v, 'sine', 76, 72, 0, 0.2, 0.13, 0.004); break;
    case 'poof': // enemy defeated (fallback when the sample is missing): a little puff
      n(v, 0, 0.15, 0.09, 'bandpass', 950 * pm, 320 * pm, 0.8, 0.008); o(v, 'sine', 520 * pm, 240 * pm, 0, 0.08, 0.06, 0.002); break;
    case 'zap': o(v, 'sine', 1900 * pm, 420 * pm, 0, 0.1, 0.07, 0.002); n(v, 0, 0.06, 0.06, 'bandpass', 3200 * pm, 1600 * pm, 2, 0.002); break;
    case 'boss_arrive': inst(v, brassPad, 0, 50, 0.4, 1.4); inst(v, brassPad, 0.3, 57, 0.7, 1.5); inst(v, warHorn, 0, 38, 1.1, 1); o(v, 'sine', 70, 40, 0, 0.6, 0.35); break;
    case 'shot_beam': // mirror and searchlight beams: a soft glassy shimmer
      o(v, 'sine', 1320 * pm, 1260 * pm, 0, 0.26, 0.035, 0.05); o(v, 'sine', 1980 * pm, 1910 * pm, 0.02, 0.2, 0.018, 0.05);
      n(v, 0, 0.2, 0.014, 'highpass', 6000, 8000, 0.7, 0.06); break;
    case 'knock': mat(v, m, 0, 0.5, pm); break;
    case 'motif': MOTIF.forEach((x, i) => inst(v, musicbox, 0.08 + i * 0.09, x + 12, 0.4, 0.6)); n(v, 0.1, 0.4, 0.03, 'highpass', 4000, 9000, 0.7, 0.15); break;
    case 'place': mat(v, m, 0, 1, pm); mat(v, m, 0.085, 0.55, pm * 1.12); o(v, 'sine', 95, 55, 0, 0.16, 0.22); n(v, 0.02, 0.18, 0.05, 'lowpass', 900, 300, 0.6, 0.02); break;
    case 'upgrade': mat(v, m, 0, 0.6, pm * 1.2); inst(v, blip, 0.03, 81, 0.2, 0.9); inst(v, blip, 0.12, 86, 0.2, 1); n(v, 0.05, 0.2, 0.03, 'highpass', 5000, 8000, 0.7, 0.06); break;
    case 'final': mat(v, m, 0, 0.9, pm); MOTIF.forEach((x, i) => inst(v, musicbox, 0.06 + i * 0.09, x + 12, 0.4, 0.8)); inst(v, glass, 0.3, 86, 0.5, 0.5); n(v, 0.1, 0.4, 0.035, 'highpass', 4000, 9000, 0.7, 0.15); break;
    case 'sell': o(v, 'sine', 1568, 1560, 0, 0.12, 0.1); o(v, 'sine', 1175, 1170, 0.07, 0.14, 0.1); o(v, 'sine', 880, 876, 0.14, 0.18, 0.09); n(v, 0, 0.2, 0.04, 'bandpass', 1800, 600, 1, 0.03); break;
    case 'undo': n(v, 0, 0.18, 0.09, 'bandpass', 2200, 500, 1.2, 0.02); o(v, 'sine', 620, 310, 0, 0.16, 0.1, 0.01); break;
    case 'link': o(v, 'sine', 587 * pm, 587 * pm, 0, 0.11, 0.13, 0.006); o(v, 'sine', 880 * pm, 880 * pm, 0.09, 0.16, 0.13, 0.006); o(v, 'sine', 884 * pm, 884 * pm, 0.09, 0.16, 0.05, 0.006); break;
    case 'wave_start': inst(v, brassPad, 0, 62, 0.16, 1.2); inst(v, brassPad, 0.17, 69, 0.34, 1.3); o(v, 'sine', 100, 55, 0, 0.3, 0.3); break;
    case 'wave_clear': inst(v, musicbox, 0, 81, 0.3, 0.8); inst(v, musicbox, 0.11, 86, 0.5, 0.9); inst(v, glass, 0.11, 74, 0.4, 0.4); break;
    case 'leak': o(v, 'sine', 240, 110, 0, 0.24, 0.28, 0.006); o(v, 'triangle', 180, 90, 0.02, 0.2, 0.1, 0.006, 700); break;
    case 'gate_hit': o(v, 'sine', 95, 48, 0, 0.3, 0.42); n(v, 0, 0.16, 0.2, 'lowpass', 420, 180, 0.7); mat(v, 'wood', 0.03, 0.5, 0.8); break;
    case 'win':
      MOTIF.forEach((x, i) => { inst(v, musicbox, i * 0.17, x + 12, 0.4, 0.9); inst(v, glass, i * 0.17, x, 0.3, 0.6); });
      [74, 78, 81, 86].forEach((x, i) => inst(v, musicbox, 0.6 + i * 0.075, x + 12, 0.6, 0.7));
      [62, 66, 69].forEach(x => inst(v, pad, 0.55, x, 0.9, 0.9));
      o(v, 'sine', 100, 60, 0.55, 0.3, 0.22); break;
    case 'lose': [74, 70, 69].forEach((x, i) => inst(v, glass, i * 0.3, x - 12, 0.5, 0.8)); [57, 60, 64].forEach(x => inst(v, pad, 0.6, x, 0.7, 0.6)); o(v, 'sine', 80, 45, 0.6, 0.4, 0.2); break;
    case 'star': { // star earned: a rising chime per star, with a sparkle and a soft low thump
      const st = [81, 85, 88][Math.max(0, Math.min(2, Math.round(op.pitch ?? 0)))];
      inst(v, musicbox, 0, st, 0.4, 1); inst(v, glass, 0, st - 12, 0.4, 0.4); inst(v, musicbox, 0.07, st + 7, 0.3, 0.35); inst(v, musicbox, 0.13, st + 12, 0.3, 0.25);
      n(v, 0, 0.3, 0.03, 'highpass', 6000, 9500, 0.7, 0.04); o(v, 'sine', 140, 70, 0, 0.16, 0.12, 0.003); break;
    }
    case 'unlock': [74, 78, 81, 86].forEach((x, i) => inst(v, musicbox, i * 0.07, x, 0.4, 0.85)); inst(v, glass, 0.26, 74, 0.6, 0.5); break;
    case 'project': mat(v, m, 0, 0.8, 1); mat(v, m, 0.14, 0.7, 1.1); mat(v, m, 0.28, 0.9, 0.95); [62, 69, 74].forEach((x, i) => inst(v, lyre, 0.42 + i * 0.05, x, 0.8, 0.7)); break;
    case 'coin': // supplies earned: a bright two-step coin with a metallic overtone
      o(v, 'sine', 1976 * pm, 1976 * pm, 0, 0.05, 0.075, 0.001); o(v, 'sine', 2637 * pm, 2637 * pm, 0.045, 0.2, 0.08, 0.001);
      o(v, 'sine', 2637 * 2.41 * pm, 2637 * 2.41 * pm, 0.045, 0.07, 0.018, 0.001); n(v, 0, 0.01, 0.04, 'highpass', 6500, 6500, 0.7, 0.001); break;
    case 'shot_sling': n(v, 0, 0.13, 0.1, 'bandpass', 500 * pm, 1900 * pm, 1.5, 0.03); break;
    case 'shot_arrow': o(v, 'triangle', 310 * pm, 170 * pm, 0, 0.08, 0.13); n(v, 0.01, 0.09, 0.07, 'bandpass', 3200, 2200, 1.5, 0.01); break;
    case 'shot_bolt': o(v, 'triangle', 185 * pm, 85 * pm, 0, 0.15, 0.2); n(v, 0.01, 0.14, 0.08, 'bandpass', 2400, 1200, 1.2, 0.01); mat(v, 'wood', 0, 0.35, 0.8); break;
    case 'shot_pot': o(v, 'sine', 420 * pm, 300 * pm, 0, 0.06, 0.15); n(v, 0.02, 0.2, 0.07, 'bandpass', 500, 1100, 1, 0.06); break;
    case 'shot_cannon': o(v, 'sine', 125, 36, 0, 0.5, 0.5, 0.003); n(v, 0, 0.32, 0.26, 'lowpass', 1400, 200, 0.6); n(v, 0, 0.04, 0.12, 'bandpass', 2500, 1500, 1); break;
    case 'shot_gun': // musket: a sharp crack, a powder thump and a short smoky tail
      n(v, 0, 0.012, 0.2, 'highpass', 3000, 3000, 0.7, 0.001); n(v, 0, 0.09, 0.16, 'bandpass', 1400 * pm, 520 * pm, 0.8);
      o(v, 'sine', 190 * pm, 62 * pm, 0, 0.1, 0.18); n(v, 0.03, 0.28, 0.035, 'lowpass', 1300, 300, 0.5, 0.03); break;
    case 'shot_steam': n(v, 0, 0.26, 0.1, 'highpass', 2800, 4200, 0.7, 0.02); o(v, 'sine', 78, 52, 0.02, 0.16, 0.26); mat(v, 'iron', 0.02, 0.3, 0.8); break;
    case 'shot_net': n(v, 0, 0.16, 0.11, 'lowpass', 300, 1300, 0.8, 0.04); o(v, 'sine', 240 * pm, 350 * pm, 0, 0.12, 0.1, 0.02); break;
    case 'shot_laser': o(v, 'sine', 1450 * pm, 720 * pm, 0, 0.17, 0.085, 0.008); o(v, 'triangle', 725 * pm, 360 * pm, 0, 0.17, 0.04, 0.008, 1800); break;
    case 'shot_rail': o(v, 'sine', 220, 1500, 0, 0.09, 0.1, 0.03); n(v, 0.09, 0.07, 0.18, 'bandpass', 2600, 1200, 0.8); o(v, 'sine', 70, 40, 0.09, 0.34, 0.45, 0.003); o(v, 'sine', 1200, 300, 0.09, 0.2, 0.06); break;
    case 'shot_pulse': o(v, 'sine', 230 * pm, 105 * pm, 0, 0.32, 0.22, 0.03); o(v, 'sine', 460 * pm, 210 * pm, 0, 0.26, 0.07, 0.03); n(v, 0, 0.3, 0.05, 'bandpass', 700, 300, 1, 0.08); break;
    case 'shot_axe': n(v, 0, 0.16, 0.09, 'bandpass', 700 * pm, 1600 * pm, 1.4, 0.02); o(v, 'triangle', 240 * pm, 150 * pm, 0, 0.07, 0.12); break;
    case 'shot_fire': o(v, 'triangle', 300 * pm, 170 * pm, 0, 0.08, 0.12); n(v, 0, 0.22, 0.07, 'lowpass', 600, 1600, 0.6, 0.03); break;
    case 'shot_water': n(v, 0, 0.3, 0.11, 'bandpass', 1500 * pm, 900 * pm, 0.8, 0.03); n(v, 0.02, 0.24, 0.05, 'highpass', 4000, 3000, 0.7, 0.04); break;
    case 'shot_rocket': n(v, 0, 0.35, 0.09, 'bandpass', 900, 4200, 2, 0.02); o(v, 'sine', 500 * pm, 1600 * pm, 0, 0.32, 0.05, 0.03); break;
    case 'shot_klaxon': o(v, 'sawtooth', 330 * pm, 300 * pm, 0, 0.2, 0.08, 0.01, 1400); o(v, 'sawtooth', 415 * pm, 380 * pm, 0, 0.2, 0.06, 0.01, 1400); o(v, 'sawtooth', 330 * pm, 300 * pm, 0.22, 0.24, 0.08, 0.01, 1400); break;
    case 'shot_sandbag': n(v, 0, 0.4, 0.05, 'bandpass', 2600, 700, 1.2, 0.08); o(v, 'sine', 900, 300, 0, 0.4, 0.04, 0.05); break;
    case 'drop': n(v, 0, 0.12, 0.1, 'lowpass', 260, 200, 0.7, 0.05); o(v, 'sine', 92, 38, 0.1, 0.38, 0.5, 0.003); n(v, 0.1, 0.2, 0.2, 'lowpass', 900, 250, 0.6); n(v, 0.1, 0.05, 0.1, 'bandpass', 2000, 1500, 1.5); break;
    case 'horn': inst(v, brassPad, 0, 62, 0.22, 1.4); inst(v, brassPad, 0.24, 67, 0.45, 1.5); inst(v, reed, 0.24, 55, 0.45, 0.5); break;
    case 'bell': { const b = 880 * pm; o(v, 'sine', b, b, 0, 1.2, 0.16, 0.002); o(v, 'sine', b * 2.0, b * 2.0, 0, 0.8, 0.07, 0.002); o(v, 'sine', b * 2.76, b * 2.76, 0, 0.5, 0.05, 0.002); o(v, 'sine', b * 5.4, b * 5.4, 0, 0.2, 0.025, 0.002); mat(v, 'steel', 0, 0.25, 1.5); break; }
    case 'hit_soft': mat(v, m, 0, 0.42, pm * 1.35); break;
    case 'hit_hard': mat(v, m, 0, 0.7, pm); o(v, 'sine', 120, 60, 0, 0.14, 0.2); break;
    case 'hit_metal': mat(v, op.material ?? 'iron', 0, 0.6, pm * 1.1); n(v, 0, 0.03, 0.06, 'bandpass', 3800, 3000, 2); break;
    case 'splash': n(v, 0, 0.26, 0.14, 'bandpass', 1300, 420, 0.9, 0.01); o(v, 'sine', 700, 1100, 0.06, 0.05, 0.04); o(v, 'sine', 900, 1400, 0.13, 0.04, 0.03); o(v, 'sine', 120, 70, 0, 0.15, 0.12); break;
    case 'burn': n(v, 0, 0.3, 0.06, 'lowpass', 700, 1500, 0.6, 0.08); for (let i = 0; i < 4; i++) n(v, rnd(0, 0.26), 0.012, 0.07, 'highpass', 3500, 3500, 1); break;
    case 'block': o(v, 'sine', 270 * pm, 175 * pm, 0, 0.09, 0.18); n(v, 0, 0.05, 0.12, 'bandpass', 2200, 1700, 2); mat(v, m, 0.01, 0.3, 1.2); break;
    case 'stun': o(v, 'sine', 760 * pm, 420 * pm, 0, 0.22, 0.1, 0.01); o(v, 'sine', 1140 * pm, 640 * pm, 0.04, 0.2, 0.05, 0.01); break;
    case 'chest_clasp': n(v, 0, 0.018, 0.14, 'bandpass', 3600, 3200, 3); o(v, 'sine', 1850, 1250, 0, 0.035, 0.1); n(v, 0.07, 0.018, 0.11, 'bandpass', 2800, 2500, 3); o(v, 'sine', 1400, 980, 0.07, 0.04, 0.09); o(v, 'sine', 180, 120, 0.07, 0.08, 0.12); break;
    case 'chest_lid': o(v, 'sawtooth', 150, 215, 0, 0.3, 0.035, 0.05, 900); o(v, 'sawtooth', 226, 320, 0.04, 0.24, 0.02, 0.05, 1200); n(v, 0, 0.3, 0.035, 'bandpass', 600, 1400, 2, 0.08); mat(v, 'wood', 0.3, 0.7, 0.85); break;
    case 'chest_wave': { const st = Math.max(0, Math.min(2, Math.round(op.pitch ?? 0))); inst(v, musicbox, 0, MOTIF[st] + 12, 0.4, 0.7); inst(v, glass, 0, MOTIF[st], 0.25, 0.25); break; }
    case 'chest_tile': n(v, 0, 0.025, 0.09, 'bandpass', 2600 * pm, 2000 * pm, 2); o(v, 'triangle', 700 * pm, 520 * pm, 0, 0.03, 0.05); break;
    case 'chest_common': mat(v, 'wood', 0, 0.8, 1.25); inst(v, musicbox, 0.04, 86, 0.3, 0.85); break;
    case 'chest_rare': inst(v, glass, 0, 74, 0.9, 0.9); inst(v, glass, 0.02, 81, 0.9, 0.8); inst(v, musicbox, 0, 86, 0.5, 0.6); inst(v, musicbox, 0.02, 93, 0.5, 0.4); break;
    case 'chest_epic':
      n(v, 0, 0.3, 0.06, 'bandpass', 800, 4200, 0.9, 0.1); n(v, 0.08, 0.3, 0.045, 'bandpass', 1200, 5200, 1.2, 0.1); n(v, 0.3, 0.05, 0.05, 'highpass', 5000, 5000, 1);
      MOTIF.forEach((x, i) => { inst(v, musicbox, 0.1 + i * 0.1, x + 12, 0.4, 0.75); inst(v, glass, 0.1 + i * 0.1, x, 0.4, 0.4); });
      [62, 69].forEach(x => inst(v, pad, 0.3, x, 0.5, 0.5)); break;
    case 'chest_legend':
      MOTIF.forEach((x, i) => { inst(v, musicbox, i * 0.28, x + 12, 0.6, 1); inst(v, glass, i * 0.28, x, i === 2 ? 1.4 : 0.3, 0.9); inst(v, brassPad, i * 0.28, x - 12, i === 2 ? 1.2 : 0.24, 0.7); });
      [62, 66, 69, 74].forEach(x => inst(v, pad, 0.56, x, 1.3, 0.8));
      [86, 90, 93, 98].forEach((x, i) => inst(v, musicbox, 0.9 + i * 0.09, x, 0.5, 0.45));
      n(v, 0.5, 0.9, 0.035, 'highpass', 5000, 9000, 0.7, 0.4); o(v, 'sine', 110, 55, 0.56, 0.5, 0.25); break;
    case 'equip': n(v, 0, 0.16, 0.08, 'bandpass', 900, 3200, 1.2, 0.06); mat(v, m, 0.14, 0.7, 1.1); inst(v, lyre, 0.16, 74, 0.6, 0.8); inst(v, lyre, 0.2, 78, 0.6, 0.6); break;
  }
}

// ---------------------------------------------------------------- module state

let E: Engine | null = null;
let live: AudioContext | null = null;
let musicVol = 0.55, sfxVol = 0.8, muted = false, speed = 1, musicOn = true, sfxOn = true;
let wanted: TrackId | null = null;
let cur: TrackState | null = null;
let timer: ReturnType<typeof setInterval> | null = null;
let held = false; // suspended by the page (hidden)
const lastPlay: Partial<Record<SfxName, number>> = {};
let voiceEnds: number[] = [];
const LOOKAHEAD = 0.35;
/** Recorded music sits a little under the effects; the synthesised fallback has its own level. */
const STREAM_K = 0.72;

function applyVolumes() {
  if (!E) return;
  const t = E.ctx.currentTime;
  E.music.gain.setTargetAtTime(musicOn ? musicVol * 0.5 : 0, t, 0.03);
  E.stream.gain.setTargetAtTime(musicOn ? musicVol * STREAM_K : 0, t, 0.03);
  E.sfx.gain.setTargetAtTime(sfxOn ? sfxVol * 0.85 : 0, t, 0.03);
  E.out.gain.setTargetAtTime(muted ? 0 : 1, t, 0.03);
}

// ── synthesised music (fallback) ──────────────────────────────────────────────
function fadeOut(ts: TrackState) {
  if (!E) return;
  const t = E.ctx.currentTime, g = ts.gain;
  try { g.gain.cancelScheduledValues(t); g.gain.setValueAtTime(g.gain.value, t); g.gain.linearRampToValueAtTime(0, t + 0.8); } catch { /* ignore */ }
  setTimeout(() => { try { g.disconnect(); } catch { /* gone */ } }, 2600);
}
function startTrack() {
  if (!E) return;
  if (!wanted) { if (cur) { fadeOut(cur); cur = null; } return; }
  if (cur && cur.id === wanted) return;
  if (cur) fadeOut(cur);
  const def = defCache[wanted] ?? (defCache[wanted] = buildTrack(wanted));
  const t = E.ctx.currentTime, g = E.ctx.createGain();
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(1, t + 0.8);
  g.connect(E.bus);
  cur = { id: wanted, def, gain: g, step: 0, next: t + 0.12 };
  if (!timer) timer = setInterval(pump, 60);
  pump();
}
function pump() {
  if (!E || !cur || !live || live.state !== 'running') return;
  const now = E.ctx.currentTime;
  // Fell behind (throttled tab): skip ahead silently instead of bursting notes.
  if (cur.next < now - 0.03) { let guard = 0; while (cur.next < now + 0.03 && guard++ < 4096) advance(cur); }
  let guard = 0;
  while (cur.next < now + LOOKAHEAD && guard++ < 64) { scheduleStep(E, cur); advance(cur); }
}
function synthPlay(id: TrackId | null) {
  if (wanted === id) return;
  wanted = id;
  if (id) note('synth music ' + id);
  startTrack();
}

// ── debug log ─────────────────────────────────────────────────────────────────
let logOn = false;
const logBuf: string[] = [];
function note(msg: string) {
  const line = (performance.now() / 1000).toFixed(2) + 's ' + msg;
  logBuf.push(line); if (logBuf.length > 300) logBuf.shift();
  if (logOn) console.info('[audio] ' + msg);
}

// ── recorded music ────────────────────────────────────────────────────────────
/** The screens the game reports. Intro, home, menus, chests and the builder share the theme. */
export type ScreenId = 'intro' | 'home' | 'menus' | 'chests' | 'builder' | 'battle';
export type Cue = 'theme' | 'battle_early' | 'battle_mid' | 'battle_late' | 'boss' | 'victory' | 'defeat';
const EARLY: EraId[] = ['stone', 'bronze', 'ancient', 'norse'];
const LATE: EraId[] = ['jazz', 'modern', 'future'];
const battleCue = (e: EraId): Cue => (EARLY.includes(e) ? 'battle_early' : LATE.includes(e) ? 'battle_late' : 'battle_mid');
const ROOT = 'assets/audio/';
const XFADE = 1.2;   // between tracks
const LOOP_X = 2.5;  // a loop's end crossfades into its own start this long before the file ends
const POOL = 6;

interface Deck { el: HTMLAudioElement; g: GainNode; cue: Cue | null; busy: boolean; used: number; tok: number }
interface Loop { cue: Cue; a: Deck; b: Deck | null; crossing: boolean }
let decks: Deck[] = [];
let allowStream = true;   // off under automation unless asked for
let streamBroken = false; // no media elements routed through Web Audio here
let unlocked = false;
/**
 * Cues whose file failed to load or play: { when it failed, how many times }. A failed cue plays the synthesised
 * arrangement, then is tried again after RETRY_MS or on the next screen change (a phone switching networks, a frame
 * hiccup), at most MAX_TRIES times in all.
 */
const failed = new Map<Cue, { at: number; n: number }>();
const RETRY_MS = 60000, MAX_TRIES = 3;
/** The cue should play as synth for now: it failed and is not yet due for another try. */
function isFailed(c: Cue): boolean { const f = failed.get(c); return !!f && (f.n >= MAX_TRIES || performance.now() - f.at < RETRY_MS); }
let loop: Loop | null = null;
let sting: Deck | null = null;
let afterSting = false;
let scr: ScreenId = 'intro', scrEra: EraId = 'stone';
let boss = false, bossOffAt = 0;
let ticker: ReturnType<typeof setInterval> | null = null;
let pagePaused: Deck[] = [];
let tokens = 0;

function silentWav(): string {
  const n = 64, b = new Uint8Array(44 + n), dv = new DataView(b.buffer);
  const str = (o: number, s: string) => { for (let i = 0; i < s.length; i++) b[o + i] = s.charCodeAt(i); };
  str(0, 'RIFF'); dv.setUint32(4, 36 + n, true); str(8, 'WAVE'); str(12, 'fmt '); dv.setUint32(16, 16, true);
  dv.setUint16(20, 1, true); dv.setUint16(22, 1, true); dv.setUint32(24, 8000, true); dv.setUint32(28, 8000, true);
  dv.setUint16(32, 1, true); dv.setUint16(34, 8, true); str(36, 'data'); dv.setUint32(40, n, true); b.fill(128, 44);
  let s = ''; for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
  return 'data:audio/wav;base64,' + btoa(s);
}
function pool(): Deck[] {
  if (decks.length || streamBroken || !E || !live) return decks;
  try {
    if (typeof Audio === 'undefined' || typeof live.createMediaElementSource !== 'function') throw new Error('no media');
    for (let i = 0; i < POOL; i++) {
      const el = new Audio(); el.preload = 'none'; el.setAttribute('playsinline', '');
      const g = live.createGain(); g.gain.value = 0; g.connect(E.stream);
      live.createMediaElementSource(el).connect(g);
      decks.push({ el, g, cue: null, busy: false, used: 0, tok: 0 });
    }
  } catch { streamBroken = true; decks = []; note('recorded music unavailable: synth fallback'); }
  return decks;
}
/** Inside a user gesture: play a silent clip on every element so iOS lets them play later without a tap. */
function unlockDecks() {
  if (unlocked || !allowStream) return;
  const ds = pool(); if (!ds.length) return;
  unlocked = true;
  const quiet = silentWav();
  for (const d of ds) {
    if (d.cue) continue;
    try { d.el.src = quiet; const p = d.el.play(); if (p && p.then) p.then(() => { if (!d.busy) d.el.pause(); }, () => { /* next gesture */ unlocked = false; }); } catch { /* ignore */ }
  }
}
function ramp(d: Deck, to: number, secs: number) {
  if (!live) return;
  const t = live.currentTime, g = d.g.gain;
  try { g.cancelScheduledValues(t); g.setValueAtTime(g.value, t); g.linearRampToValueAtTime(to, t + Math.max(0.02, secs)); } catch { /* ignore */ }
}
function alloc(cue: Cue): Deck | null {
  const free = pool().filter((d) => !d.busy);
  if (!free.length) return null;
  const d = free.find((x) => x.cue === cue) || free.sort((a, b) => a.used - b.used)[0];
  d.busy = true; d.used = performance.now(); d.tok = ++tokens;
  d.el.loop = cue !== 'victory' && cue !== 'defeat';
  if (d.cue !== cue) {
    d.cue = cue;
    d.el.onerror = () => { if (d.cue === cue && d.busy) fail(d); };
    d.el.preload = 'auto'; d.el.src = ROOT + 'music/' + cue + '.mp3';
    note('fetch ' + cue);
  }
  return d;
}
function release(d: Deck, tok?: number) {
  if (tok !== undefined && d.tok !== tok) return;
  d.busy = false; d.tok = ++tokens;
  try { d.el.pause(); } catch { /* ignore */ }
  try { if (live) { d.g.gain.cancelScheduledValues(live.currentTime); d.g.gain.setValueAtTime(0, live.currentTime); } } catch { /* ignore */ }
  pagePaused = pagePaused.filter((x) => x !== d);
}
function start(d: Deck, fade: number) {
  if (!live) return;
  const tok = d.tok;
  try { d.el.currentTime = 0; } catch { /* not loaded yet: starts at 0 anyway */ }
  try { d.g.gain.cancelScheduledValues(live.currentTime); d.g.gain.setValueAtTime(0, live.currentTime); } catch { /* ignore */ }
  const go = () => { if (d.tok !== tok) return; ramp(d, 1, fade); note('play ' + d.cue + ' (fade ' + fade.toFixed(1) + 's)'); };
  try {
    const p = held ? null : d.el.play();
    if (held) { pagePaused.push(d); return; }
    if (p && p.then) p.then(go, (err: { name?: string } | undefined) => {
      if (d.tok !== tok) return;
      if (err && err.name === 'NotAllowedError') { note('blocked ' + d.cue + ': waiting for a tap'); unlocked = false; drop(d); }
      else if (err && err.name === 'AbortError') { /* replaced by a newer request */ }
      else fail(d);
    });
    else go();
  } catch { fail(d); }
}
/** Forget a deck that could not start (the loop is rebuilt on the next sync). */
function drop(d: Deck) {
  if (loop && (loop.a === d || loop.b === d)) { if (loop.a !== d) release(loop.a); if (loop.b && loop.b !== d) release(loop.b); loop = null; }
  if (sting === d) sting = null;
  release(d);
}
function fail(d: Deck) {
  if (d.cue) {
    const f = failed.get(d.cue), n = (f ? f.n : 0) + 1;
    failed.set(d.cue, { at: performance.now(), n });
    note('failed ' + d.cue + ' (' + n + '/' + MAX_TRIES + '): synth fallback' + (n < MAX_TRIES ? ', retry later' : ''));
    // forget the broken source so a retry fetches the file afresh
    d.cue = null; d.el.onerror = null;
    try { d.el.removeAttribute('src'); d.el.load(); } catch { /* ignore */ }
  }
  drop(d); sync();
}
function fadeLoop(l: Loop, secs: number) {
  for (const d of [l.a, l.b]) {
    if (!d) continue;
    const tok = d.tok;
    ramp(d, 0, secs);
    setTimeout(() => release(d, tok), secs * 1000 + 150);
  }
}
function desired(): Cue | null {
  if (!allowStream || muted || !musicOn || musicVol <= 0.001) return null;
  if (afterSting) return 'theme';
  if (scr === 'battle') return boss ? 'boss' : battleCue(scrEra);
  return 'theme';
}
/** Bring the music in line with the screen, the boss state and the settings. */
function sync() {
  if (!E || !live) return;
  try {
    const want = desired();
    // a missing file or no media support: the synthesised arrangement for this screen plays instead
    const synth = !!want && (streamBroken || isFailed(want));
    const synthId: TrackId | null = synth ? (scr === 'battle' && !afterSting ? scrEra : 'menu') : null;
    synthPlay(muted || !musicOn ? null : synthId);
    if (!ticker && want) ticker = setInterval(musicTick, 200);
    if (sting) { if (loop) { fadeLoop(loop, 0.5); loop = null; } return; } // the sting has the floor; the loop returns after it
    const streamWant = synth ? null : want;
    if (loop && loop.cue === streamWant) return;
    const had = !!loop;
    if (loop) { note('crossfade ' + loop.cue + ' -> ' + (streamWant || 'silence')); fadeLoop(loop, XFADE); loop = null; }
    if (!streamWant) return;
    const d = alloc(streamWant); if (!d) return;
    loop = { cue: streamWant, a: d, b: null, crossing: false };
    start(d, had ? XFADE : 0.8);
    if (!ticker) ticker = setInterval(musicTick, 200);
  } catch { /* never throw into game code */ }
}
function musicTick() {
  if (!live || held) return;
  try {
    if (boss && bossOffAt && performance.now() >= bossOffAt) { boss = false; bossOffAt = 0; note('boss off'); sync(); }
    // a failed cue that is due for another try: leave the synth arrangement and fetch the file again
    if (!loop && !sting) { const w = desired(); if (w && failed.has(w) && !isFailed(w)) { note('retry ' + w); sync(); } }
    const l = loop;
    if (!l || l.crossing) return;
    const el = l.a.el, dur = el.duration;
    if (!isFinite(dur) || dur < LOOP_X * 4 || el.paused) return;
    const left = dur - el.currentTime;
    if (left < 9 && !l.b) { l.b = alloc(l.cue); if (l.b) { try { l.b.el.load(); } catch { /* ignore */ } } }
    if (left <= LOOP_X && l.b) {
      l.crossing = true;
      const old = l.a, nu = l.b, tok = old.tok;
      start(nu, LOOP_X); ramp(old, 0, LOOP_X);
      note('loop ' + l.cue + ' (crossfade into its start)');
      setTimeout(() => { release(old, tok); if (loop === l) { l.a = nu; l.b = null; l.crossing = false; } }, LOOP_X * 1000 + 200);
    }
  } catch { /* ignore */ }
}
function playSting(c: 'victory' | 'defeat'): boolean {
  if (!E || !live || !allowStream || streamBroken || isFailed(c) || muted || !musicOn || musicVol <= 0.001) return false;
  const d = alloc(c); if (!d) return false;
  if (sting) release(sting);
  sting = d; afterSting = true;
  if (loop) { note('duck ' + loop.cue + ' under ' + c); fadeLoop(loop, 0.45); loop = null; }
  synthPlay(null);
  const tok = d.tok;
  d.el.onended = () => { if (sting === d && d.tok === tok) { note('sting done: ' + c); release(d); sting = null; sync(); } };
  start(d, 0.04);
  note('sting ' + c);
  return true;
}

// ── recorded sound effects ────────────────────────────────────────────────────
type Smp = 'arrow' | 'boss' | 'build' | 'cannon' | 'chest' | 'gate' | 'hit' | 'poof' | 'reveal' | 'sell' | 'upgrade' | 'wave' | 'zap';
const SMPS: Smp[] = ['build', 'upgrade', 'sell', 'wave', 'gate', 'poof', 'hit', 'arrow', 'cannon', 'zap', 'boss', 'chest', 'reveal'];
/** event → [sample, level, playback rate, most voices of this sample at once] */
const SAMPLE: Partial<Record<SfxName, [Smp, number, number, number]>> = {
  place: ['build', 0.8, 1, 2], upgrade: ['upgrade', 0.72, 1, 2], final: ['upgrade', 0.8, 0.92, 2], sell: ['sell', 0.72, 1, 2],
  wave_start: ['wave', 0.78, 1, 1], gate_hit: ['gate', 0.82, 1, 2], poof: ['poof', 0.34, 1, 3], boss_arrive: ['boss', 0.9, 1, 1],
  chest_lid: ['chest', 0.8, 1, 1], chest_rare: ['reveal', 0.55, 1, 1], chest_epic: ['reveal', 0.7, 0.96, 1], chest_legend: ['reveal', 0.85, 0.9, 1],
  shot_arrow: ['arrow', 0.34, 1, 4], shot_sling: ['arrow', 0.28, 1.18, 4], shot_bolt: ['arrow', 0.36, 0.86, 4], shot_axe: ['arrow', 0.34, 0.78, 4], shot_fire: ['arrow', 0.32, 0.94, 4],
  shot_cannon: ['cannon', 0.46, 1, 3], drop: ['cannon', 0.4, 0.78, 3], shot_rocket: ['cannon', 0.38, 1.14, 3],
  shot_laser: ['zap', 0.3, 1, 4], shot_pulse: ['zap', 0.34, 0.78, 4], shot_rail: ['zap', 0.42, 0.68, 4], zap: ['zap', 0.24, 1.25, 4],
  hit_soft: ['hit', 0.2, 1, 3], hit_hard: ['hit', 0.3, 0.84, 3],
};
/** Synthesised layers kept on top of a sample (era material knocks, the motif, the chest fanfares). */
const LAYER: Partial<Record<SfxName, SfxName>> = { place: 'knock', final: 'motif', chest_rare: 'chest_rare', chest_epic: 'chest_epic', chest_legend: 'chest_legend' };
const MAT_RATE: Record<Mat, number> = { wood: 1, clay: 1.07, stone: 0.9, iron: 1.12, steel: 1.18, tech: 1.26 };
const bank: Partial<Record<Smp, AudioBuffer>> = {};
const smpVoices: Partial<Record<Smp, number>> = {};
let bankAsked = false;
function loadBank() {
  if (bankAsked || !live || typeof fetch !== 'function') return;
  bankAsked = true;
  const ctx = live;
  SMPS.forEach((n, i) => setTimeout(() => {
    fetch(ROOT + 'sfx/' + n + '.mp3')
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
      .then((buf) => new Promise<AudioBuffer>((ok, bad) => { const p = ctx.decodeAudioData(buf, ok, bad); if (p && p.catch) p.catch(bad); }))
      .then((b) => { bank[n] = b; note('sample ready ' + n); }, () => note('sample failed ' + n + ': synth fallback'));
  }, i * 30));
}
/** Plays the sample for a sound if it is loaded. Returns false when the synthesised version should play. */
function playSample(name: SfxName, op: SfxOpts, dest: AudioNode, at: number): number | false {
  const sp = SAMPLE[name]; if (!sp || !live) return false;
  const buf = bank[sp[0]]; if (!buf) return false;
  const k = sp[0];
  if ((smpVoices[k] || 0) >= sp[3]) return 0; // enough of this one already sounding
  const src = live.createBufferSource(); src.buffer = buf;
  const rate = sp[2] * (op.material && (name === 'hit_soft' || name === 'hit_hard') ? MAT_RATE[op.material] : 1) * rnd(0.94, 1.06);
  src.playbackRate.value = rate;
  const g = live.createGain(); g.gain.value = sp[1] * rnd(0.86, 1);
  src.connect(g); g.connect(dest);
  smpVoices[k] = (smpVoices[k] || 0) + 1;
  src.addEventListener('ended', () => { smpVoices[k] = Math.max(0, (smpVoices[k] || 1) - 1); try { g.disconnect(); } catch { /* gone */ } });
  src.start(at);
  return at + buf.duration / rate;
}

// ── public interface ──────────────────────────────────────────────────────────
export const audio = {
  /** Call from any user gesture: creates or resumes the context, unlocks media elements, starts lazy loading. */
  init(): void {
    try {
      if (!E) {
        const w = window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext };
        const AC = w.AudioContext || w.webkitAudioContext;
        if (!AC) return;
        live = new AC();
        E = new Engine(live);
        const t = live.currentTime;
        E.music.gain.setValueAtTime(musicOn ? musicVol * 0.5 : 0, t); E.stream.gain.setValueAtTime(musicOn ? musicVol * STREAM_K : 0, t);
        E.sfx.gain.setValueAtTime(sfxOn ? sfxVol * 0.85 : 0, t); E.out.gain.setValueAtTime(muted ? 0 : 1, t);
        live.addEventListener('statechange', () => { if (live && live.state === 'running') pump(); });
        note('context created');
      }
      if (live && live.state !== 'running' && !held) { const p = live.resume(); if (p && p.catch) p.catch(() => { /* autoplay policy: try again next gesture */ }); }
      unlockDecks();
      loadBank();
      sync();
    } catch { /* never throw into game code */ }
  },
  ready(): boolean { return !!live && live.state === 'running'; },
  /** allow recorded music (off under automation unless asked for) and the console log of audio decisions */
  configure(o: { music?: boolean; log?: boolean }): void {
    if (o.music !== undefined) allowStream = o.music;
    if (o.log !== undefined) logOn = o.log;
    sync();
  },
  setVolumes(music: number, sfx: number): void {
    musicVol = Math.max(0, Math.min(1, music)); sfxVol = Math.max(0, Math.min(1, sfx));
    try { applyVolumes(); } catch { /* ignore */ }
    sync();
  },
  /** Music and Sounds switches from the settings. */
  setEnabled(music: boolean, sounds: boolean): void {
    musicOn = !!music; sfxOn = !!sounds;
    try { applyVolumes(); } catch { /* ignore */ }
    sync();
  },
  setMuted(m: boolean): void { muted = !!m; try { applyVolumes(); } catch { /* ignore */ } sync(); },
  /** Which screen is showing. Battle needs its era (it picks the battle track). Same screen again is a no-op. */
  screen(id: ScreenId, era?: EraId): void {
    const changed = id !== scr || (id === 'battle' && !!era && era !== scrEra);
    if (id === 'battle') {
      // a new battle (or a retry after a loss) cuts a sting short; leaving for the menus lets it finish
      if (sting && (changed || afterSting)) { const d = sting, tok = d.tok; sting = null; ramp(d, 0, 0.6); setTimeout(() => release(d, tok), 750); }
      if (changed || afterSting) { boss = false; bossOffAt = 0; }
    }
    if (!changed && !afterSting) return;
    scr = id; if (era) scrEra = era;
    afterSting = false;
    for (const f of failed.values()) f.at = -Infinity; // a new screen is a good moment to try failed files again
    note('screen ' + id + (id === 'battle' ? ' (' + scrEra + ')' : ''));
    sync();
  },
  /** A boss on the field or a finale's last waves: switches to the boss track at once, back after a few quiet seconds. */
  bossOn(on: boolean): void {
    if (on) { bossOffAt = 0; if (!boss) { boss = true; note('boss on'); sync(); } }
    else if (boss && !bossOffAt) bossOffAt = performance.now() + 5000;
  },
  /** Victory or defeat sting: the loop fades out under it, and the theme returns after it. Falls back to a synthesised fanfare. */
  sting(c: 'victory' | 'defeat'): boolean { try { return playSting(c); } catch { return false; } },
  /** Old entry point, kept for callers: an era plays its battle track, 'menu' / 'chests' the theme. */
  playMusic(track: EraId | 'menu' | 'chests'): void {
    if (track === 'menu') audio.screen('home'); else if (track === 'chests') audio.screen('chests'); else audio.screen('battle', track);
  },
  stopMusic(): void { allowStream = false; sync(); },
  /** Lower the music for a moment (a chest reveal). */
  duck(seconds: number): void {
    if (!E) return;
    try {
      const t = E.ctx.currentTime, s = Math.max(0.1, seconds);
      for (const g of [E.duckG.gain, E.duckS.gain]) {
        g.cancelScheduledValues(t); g.setValueAtTime(g.value, t);
        g.linearRampToValueAtTime(0.32, t + 0.08); g.setValueAtTime(0.32, t + s); g.linearRampToValueAtTime(1, t + s + 0.45);
      }
    } catch { /* ignore */ }
  },
  sfx(name: SfxName, opts?: SfxOpts): void {
    // the result stings are music: they play under the Music switch
    if ((name === 'win' || name === 'lose') && audio.sting(name === 'win' ? 'victory' : 'defeat')) { note('sfx ' + name + ' -> sting'); return; }
    if (!E || !live || muted || !sfxOn || sfxVol <= 0 || live.state !== 'running') return;
    try {
      const now = live.currentTime, op = opts ?? {};
      const gap = GAP[name] ?? 0.03, last = lastPlay[name];
      if (last !== undefined && now - last < gap) return;
      voiceEnds = voiceEnds.filter(x => x > now);
      const pri = PRIORITY.has(name);
      if (voiceEnds.length >= (pri ? MAX_VOICES + 6 : MAX_VOICES)) return;
      lastPlay[name] = now;
      const out = live.createGain(); out.gain.value = Math.max(0, Math.min(1.5, op.vol ?? 1));
      let tail: AudioNode = out;
      if (op.pan && typeof live.createStereoPanner === 'function') {
        const p = live.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, op.pan)); out.connect(p); tail = p;
      }
      tail.connect(E.sfx);
      const at = now + 0.005;
      const smp = playSample(name, op, out, at);
      const v: V = { e: E, out, t: at, k: speed >= 2 ? 0.72 : 1, last: null, end: now };
      if (smp === false) render(v, name, op);
      else if (LAYER[name]) render(v, LAYER[name]!, op);
      const end = Math.max(v.end, smp || 0);
      if (logOn) note('sfx ' + name + (smp === false ? ' [synth]' : smp === 0 ? ' [voice limit]' : ' [sample]'));
      if (end > now) {
        voiceEnds.push(Math.min(end, now + 1.2));
        setTimeout(() => { try { out.disconnect(); if (tail !== out) tail.disconnect(); } catch { /* gone */ } }, (end - now) * 1000 + 300);
      } else { out.disconnect(); if (tail !== out) tail.disconnect(); }
    } catch { /* never throw into game code */ }
  },
  suspend(): void {
    held = true;
    try {
      for (const d of decks) if (d.busy && !d.el.paused) { d.el.pause(); pagePaused.push(d); }
      if (live && live.state === 'running') { const p = live.suspend(); if (p && p.catch) p.catch(() => { /* ignore */ }); }
      note('paused (page hidden)');
    } catch { /* ignore */ }
  },
  resume(): void {
    held = false;
    try {
      if (live && live.state !== 'running') { const p = live.resume(); if (p && p.then) p.then(pump, () => { /* ignore */ }); } else pump();
      const list = pagePaused; pagePaused = [];
      for (const d of list) if (d.busy) { const p = d.el.play(); if (p && p.catch) p.catch(() => { /* ignore */ }); if (d.g.gain.value < 0.01 && d === loop?.a) ramp(d, 1, 0.6); }
      if (live) note('resumed');
      sync();
    } catch { /* ignore */ }
  },
  setSpeed(x: number): void { speed = x >= 2 ? 2 : 1; },
};

/** Development aid: counters and the recent decisions (also printed with ?audiolog). */
export function audioDebug(): { notes: number; voices: number; state: string; track: string | null; music: string | null; sting: string | null; screen: string; boss: boolean; samples: string[]; failed: string[]; log: string[] } {
  return {
    notes: noteCount, voices: voiceEnds.length, state: live ? live.state : 'none', track: cur ? cur.id : null,
    music: loop ? loop.cue : null, sting: sting ? sting.cue : null, screen: scr, boss, samples: Object.keys(bank), failed: [...failed.keys()], log: logBuf.slice(),
  };
}


/** Development aid: jumps the playing loop to a few seconds before its end, to check the loop crossfade. */
export function audioSeekEnd(secondsLeft: number): boolean {
  const l = loop;
  if (!l || !isFinite(l.a.el.duration)) return false;
  try { l.a.el.currentTime = Math.max(0, l.a.el.duration - secondsLeft); return true; } catch { return false; }
}

/** Development aid: renders a few seconds of a track (plus optional sound effects) offline and measures it. */
export async function audioSelfTest(track: EraId | 'menu' | 'chests', seconds = 2, sfx: SfxName[] = []): Promise<{ peak: number; rms: number }> {
  const rate = 44100;
  const off = new OfflineAudioContext(2, Math.floor(rate * seconds), rate);
  const e = new Engine(off);
  e.music.gain.value = 0.7 * 0.5; e.sfx.gain.value = 0.8 * 0.85;
  const g = off.createGain(); g.connect(e.bus);
  const ts: TrackState = { id: track, def: buildTrack(track), gain: g, step: 0, next: 0.05 };
  while (ts.next < seconds) { scheduleStep(e, ts); advance(ts); }
  sfx.forEach((name, i) => {
    const out = off.createGain(); out.connect(e.sfx);
    render({ e, out, t: 0.1 + i * 0.25, k: 1, last: null, end: 0 }, name, {});
  });
  const buf = await off.startRendering();
  let peak = 0, sum = 0, count = 0;
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < d.length; i++) { const a = Math.abs(d[i]); if (a > peak) peak = a; sum += d[i] * d[i]; count++; }
  }
  return { peak, rms: Math.sqrt(sum / Math.max(1, count)) };
}
