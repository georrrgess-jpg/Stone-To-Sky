// Stone to Sky audio.
// Music: recorded tracks in assets/audio/music, streamed through media elements (small memory on phones), with
// crossfades between screens and seamless self-crossfaded loops. If a track cannot play, the old synthesised
// arrangement for that screen takes over (one three-note motif, A – B – D, re-arranged per era).
// In a match the music follows the play: a calm between-wave layer (plan_*), a 2 s blend into the battle track when
// a wave starts and back after it is cleared, the boss track over bosses. Each looped track resumes where it last
// stopped rather than from the top, the battle tracks sit a little lower, recorded music runs through a gentle
// high-shelf cut and low-pass, and it dips a few dB under big moments (boss, gate hit, upgrades, wave cleared).
// Sound effects: recorded samples in assets/audio/sfx for the busiest events (decoded once, lazily), with pitch and
// level variation, per-sound gaps, a shared combat budget and a level drop for rapid repeats; rewards layer tuned
// synth sparkles over the samples; everything tuned sits on D major pentatonic. The rest is synthesised.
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
  // a rising tone for defeats in quick succession (pitch = step up the D major pentatonic scale)
  | 'combo'
  // layers used inside other sounds
  | 'knock' | 'motif' | 'l_place' | 'l_upgrade' | 'l_final' | 'l_sell' | 'l_lid' | 'l_poof' | 'l_hit';
export interface SfxOpts {
  pan?: number; pitch?: number; vol?: number; material?: 'wood' | 'clay' | 'stone' | 'iron' | 'steel' | 'tech';
  /** body size of the enemy a defeat or hit belongs to: 0 small, 1 heavy, 2 boss; water = it was a boat */
  size?: number; water?: boolean;
}

type TrackId = EraId | 'menu' | 'chests';
/** Shot sounds for the inserted eras' projectiles (merged into the app's projectile → sound table). */
export const ERA_SHOT_SFX: Record<string, SfxName> = { axe: 'shot_axe', firearrow: 'shot_fire', water: 'shot_water', rocket: 'shot_rocket', horn: 'shot_klaxon', sandbag: 'shot_sandbag' };
type Mat = NonNullable<SfxOpts['material']>;
interface Src { node: AudioScheduledSourceNode; end: number }

const mtof = (m: number) => 440 * Math.pow(2, (m - 69) / 12);
const rnd = (a: number, b: number) => a + Math.random() * (b - a);

// ---------------------------------------------------------------- engine

/**
 * Level of the effects bus after the glue compressor. Every effect is trimmed to a loudness target (TRIM, measured
 * with tools/audio/sfxmeter.cjs: rewards about -26, shots -33, hits -36 LUFS momentary before the master), and this
 * lift places those targets against the music (about -25 LUFS at the default volumes): rewards level with it, combat
 * several dB under, so a long wave never wears and no sound ever jumps out.
 */
const EFFECTS_LIFT = 1.45;

class Engine {
  ctx: BaseAudioContext;
  master: GainNode; music: GainNode; sfx: GainNode; bus: GainNode; duckG: GainNode;
  /** recorded music: stream → duckS → out (bypasses the effects compressor, still limited) */
  stream: GainNode; duckS: GainNode; out: GainNode;
  /** send to a small shared room (a generated impulse response) for the effects: rewards get more of it than combat */
  room: GainNode;
  noise: AudioBuffer;
  constructor(ctx: BaseAudioContext) {
    this.ctx = ctx;
    // Web Audio compressors add automatic make-up gain (0.6 x the gain lost at full scale); each stage here cancels it
    // with a fixed gain after it, so the compressor only ever turns peaks down and never lifts quiet sounds or hiss.
    const makeup = (thr: number, ratio: number) => Math.pow(10, (0.6 * -thr * (1 - 1 / ratio)) / 20);
    // effects glue: a gentle 3:1 above -18 dBFS, so a burst of rewards over a busy wave stays rounded
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -18; comp.knee.value = 8; comp.ratio.value = 3;
    comp.attack.value = 0.003; comp.release.value = 0.16;
    const post = ctx.createGain(); post.gain.value = EFFECTS_LIFT / makeup(-18, 3);
    // a limiter on everything: nothing leaves the game above about -2 dBFS, however busy the wave
    const lim = ctx.createDynamicsCompressor();
    lim.threshold.value = -2.5; lim.knee.value = 0; lim.ratio.value = 20;
    lim.attack.value = 0.001; lim.release.value = 0.09;
    const ceil = ctx.createGain(); ceil.gain.value = 1 / makeup(-2.5, 20);
    this.out = ctx.createGain(); this.out.connect(lim); lim.connect(ceil); ceil.connect(ctx.destination);
    // synthesised sound (effects and fallback music): a gentle high-shelf cut keeps long sessions easy on the ears
    this.master = ctx.createGain(); this.master.gain.value = 0.9;
    const shelf = ctx.createBiquadFilter(); shelf.type = 'highshelf'; shelf.frequency.value = 7500; shelf.gain.value = -2;
    this.master.connect(shelf); shelf.connect(comp); comp.connect(post); post.connect(this.out);
    this.duckS = ctx.createGain(); this.duckS.connect(this.out);
    // recorded music: rumble cut, a soft high-shelf cut and a touch of low-pass, so hours of it never feel sharp
    const mHp = ctx.createBiquadFilter(); mHp.type = 'highpass'; mHp.frequency.value = 32; mHp.Q.value = 0.6;
    const mShelf = ctx.createBiquadFilter(); mShelf.type = 'highshelf'; mShelf.frequency.value = 5200; mShelf.gain.value = -3.5;
    const mLp = ctx.createBiquadFilter(); mLp.type = 'lowpass'; mLp.frequency.value = 11500; mLp.Q.value = 0.5;
    this.stream = ctx.createGain(); this.stream.connect(mHp); mHp.connect(mShelf); mShelf.connect(mLp); mLp.connect(this.duckS);
    this.music = ctx.createGain(); this.music.connect(this.master);
    this.sfx = ctx.createGain(); this.sfx.connect(this.master);
    this.room = ctx.createGain();
    try {
      const conv = ctx.createConvolver(); conv.buffer = roomIR(ctx); conv.normalize = true;
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 5200; lp.Q.value = 0.5;
      const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 180; hp.Q.value = 0.5;
      const back = ctx.createGain(); back.gain.value = 0.55;
      this.room.connect(hp); hp.connect(conv); conv.connect(lp); lp.connect(back); back.connect(this.sfx);
    } catch { /* no convolver: the effects stay dry */ }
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

/**
 * A small warm room: 0.9 s of decorrelated stereo noise with an exponential decay, a soft 12 ms onset and a tail that
 * darkens as it fades (a one-pole low-pass closing over time), so effects sit in one space instead of in a vacuum.
 */
function roomIR(ctx: BaseAudioContext): AudioBuffer {
  const fs = ctx.sampleRate, len = Math.floor(fs * 0.9), b = ctx.createBuffer(2, len, fs);
  let seed = 0x1234567;
  const r = () => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return ((seed >>> 0) / 0xffffffff) * 2 - 1; };
  for (let c = 0; c < 2; c++) {
    const d = b.getChannelData(c);
    let lp = 0;
    for (let i = 0; i < len; i++) {
      const t = i / fs, k = 0.55 - 0.45 * Math.min(1, t / 0.7); // the filter closes from bright to dark
      lp += (r() - lp) * k;
      d[i] = lp * Math.exp(-t / 0.2) * Math.min(1, t / 0.012);
    }
  }
  return b;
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
  p.value = 0; // silent before the note starts too (a gain left at its default 1 lets the first noise sample through as a click)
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
  const ng = c.createGain(); ng.gain.value = 0; ng.gain.setValueAtTime(0.0001, t); ng.gain.linearRampToValueAtTime(0.5, t + 0.03);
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
  const ng = c.createGain(); ng.gain.value = 0; ng.gain.setValueAtTime(0.25, t); ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.1);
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
    const env = c.createGain(); env.gain.value = 0; env.gain.setValueAtTime(0.0001, t); env.gain.linearRampToValueAtTime(1, t + 0.004);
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
    const env = c.createGain(); env.gain.value = 0; env.gain.setValueAtTime(0.0001, t); env.gain.linearRampToValueAtTime(1, t + 0.003);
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
    const env = c.createGain(); env.gain.value = 0; env.gain.setValueAtTime(0.0001, t); env.gain.linearRampToValueAtTime(1, t + attack);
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
  const g = c.createGain(); g.gain.value = 0;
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
  const g = c.createGain(); g.gain.value = 0; // silent before it starts: a highpass would pass the first sample as a click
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

/** Shortest gap between two of the same sound (seconds). Combat sounds are spaced wider than they once were: a busy
 *  wave reads as a rhythm, not a buzz. At double speed combat gaps stretch by 1.4x. */
const GAP: Partial<Record<SfxName, number>> = {
  shot_sling: 0.085, shot_arrow: 0.08, shot_bolt: 0.09, shot_pot: 0.09, shot_gun: 0.075, shot_steam: 0.1, shot_net: 0.09, shot_laser: 0.09, shot_pulse: 0.12,
  shot_cannon: 0.14, shot_rail: 0.14, shot_axe: 0.08, shot_fire: 0.08, shot_water: 0.1, shot_rocket: 0.12, shot_klaxon: 0.2, shot_sandbag: 0.14, drop: 0.14,
  hit_soft: 0.09, hit_hard: 0.09, hit_metal: 0.09, splash: 0.1, burn: 0.14, block: 0.09, stun: 0.1, pop: 0.05,
  leak: 0.09, gate_hit: 0.12, chest_tile: 0.04, coin: 0.05, place: 0.05, tap: 0.03, combo: 0.07,
  click: 0.035, whoosh: 0.08, ding: 0.3, poof: 0.08, zap: 0.09, shot_beam: 0.3, boss_arrive: 1, bell: 0.25,
};
const PRIORITY = new Set<SfxName>(['drop', 'shot_cannon', 'shot_rail', 'win', 'lose', 'final', 'unlock', 'wave_start', 'wave_clear', 'gate_hit', 'boss_arrive',
  'tap', 'click', 'pop', 'whoosh', 'back', 'invalid', 'ding', 'place', 'upgrade', 'sell', 'star', 'coin',
  'chest_clasp', 'chest_lid', 'chest_wave', 'chest_common', 'chest_rare', 'chest_epic', 'chest_legend', 'equip']);
const MAX_VOICES = 10;
const MOTIF = [69, 71, 74]; // A4 B4 D5
/**
 * Everything tuned in the interface sits on the D major pentatonic scale (D E F# A B), the key of the calm layers and
 * the theme, so taps, chimes and rewards never clash with the music under them.
 */
const PENT = [0, 2, 4, 7, 9];
/** The i-th note of D major pentatonic counted up from `base` (a D). */
const pent = (i: number, base = 74) => base + 12 * Math.floor(i / 5) + PENT[((i % 5) + 5) % 5];
/** Combat sounds share one budget, so a busy wave stays a texture instead of a wall of noise. */
const COMBAT = new Set<SfxName>(['shot_sling', 'shot_arrow', 'shot_bolt', 'shot_pot', 'shot_cannon', 'shot_gun', 'shot_steam', 'shot_net', 'shot_laser',
  'shot_rail', 'shot_pulse', 'drop', 'shot_axe', 'shot_fire', 'shot_water', 'shot_rocket', 'shot_klaxon', 'shot_sandbag', 'shot_beam',
  'hit_soft', 'hit_hard', 'hit_metal', 'splash', 'burn', 'block', 'stun', 'poof', 'zap', 'bell']);
/** How much of a sound goes to the shared room: combat stays tight and dry, rewards and calls bloom. */
const BLOOM = new Set<SfxName>(['place', 'upgrade', 'final', 'sell', 'star', 'unlock', 'wave_clear', 'project', 'chest_common', 'chest_rare', 'chest_epic', 'chest_legend', 'chest_lid', 'equip', 'coin', 'ding', 'bell']);
const CALL = new Set<SfxName>(['boss_arrive', 'wave_start', 'horn', 'gate_hit', 'leak']);
function roomSend(n: SfxName): number { return BLOOM.has(n) ? 0.32 : CALL.has(n) ? 0.26 : COMBAT.has(n) ? (n === 'poof' ? 0.14 : 0.08) : 0.06; }
const COMBAT_VOICES = 7;      // at once
const COMBAT_PER_SEC = 14;    // started in any one second

function render(v: V, name: SfxName, op: SfxOpts) {
  const pm = Math.pow(2, (op.pitch ?? 0) / 12) * rnd(0.97, 1.03);
  // tuned interface sounds keep their pitch (a hair of drift only, so repeats are not identical)
  const tu = rnd(0.997, 1.003), F = (midi: number) => mtof(midi) * tu;
  const m: Mat = op.material ?? 'wood';
  switch (name) {
    case 'tap': case 'click': // a soft tactile press: a rounded D5 body, a light A5 edge, and a tiny "release" A6 just after
      o(v, 'sine', F(74), F(74) * 0.94, 0, 0.055, 0.085, 0.0015); o(v, 'triangle', F(81), F(81) * 0.97, 0, 0.022, 0.03, 0.001, 3800);
      n(v, 0, 0.007, 0.03, 'bandpass', 4200, 3600, 3, 0.0008); o(v, 'sine', F(93), F(93), 0.042, 0.03, 0.014, 0.002); break;
    case 'pop': // card picked: a round pop that rises D5 -> A5, with a soft sparkle on top
      o(v, 'sine', F(74), F(81), 0, 0.065, 0.13, 0.002); o(v, 'sine', F(93), F(98), 0.016, 0.05, 0.03, 0.002);
      n(v, 0, 0.012, 0.03, 'bandpass', 2400, 2400, 2, 0.001); break;
    case 'whoosh': // tab or page: an airy swish that opens upward onto a faint A
      n(v, 0, 0.2, 0.055, 'bandpass', 520 * pm, 2600 * pm, 1.3, 0.08); n(v, 0.05, 0.14, 0.018, 'highpass', 3200, 6000, 0.7, 0.06);
      o(v, 'sine', F(69), F(74), 0, 0.14, 0.024, 0.05); o(v, 'sine', F(93), F(93), 0.1, 0.12, 0.008, 0.02); break;
    case 'back': // the whoosh in reverse, closing down A5 -> D5
      n(v, 0, 0.16, 0.05, 'bandpass', 2400 * pm, 620 * pm, 1.3, 0.04); o(v, 'sine', F(81), F(74), 0, 0.1, 0.07, 0.004); break;
    case 'combo': { // defeats in quick succession: each one a step higher on the pentatonic scale, soft and round
      const step = Math.max(0, Math.min(11, Math.round(op.pitch ?? 0))), x = pent(step, 81);
      inst(v, musicbox, 0, x, 0.25, 0.24 + step * 0.015); o(v, 'sine', F(x), F(x), 0, 0.16, 0.026, 0.003);
      if (step >= 5) o(v, 'sine', F(x + 12), F(x + 12), 0.03, 0.12, 0.012, 0.003);
      break;
    }
    case 'l_place': // under the build sample: the era's material knock, a low settle and a small tuned sparkle
      mat(v, m, 0, 0.5, pm); o(v, 'sine', 110, 55, 0, 0.16, 0.16, 0.003);
      inst(v, musicbox, 0.11, 81, 0.25, 0.22); inst(v, musicbox, 0.16, 86, 0.3, 0.18); break;
    case 'l_upgrade': // under the upgrade sample: a quick rising D-F#-A arpeggio with a shimmer
      mat(v, m, 0, 0.45, pm * 1.15);
      [86, 90, 93].forEach((x, i) => inst(v, musicbox, 0.05 + i * 0.06, x, 0.3, 0.42 - i * 0.06));
      n(v, 0.08, 0.28, 0.018, 'highpass', 5500, 8500, 0.7, 0.08); break;
    case 'l_final': // the last upgrade: motif, a pentatonic run upward and a warm D chord bloom with a low thump
      mat(v, m, 0, 0.8, pm); o(v, 'sine', 98, 49, 0, 0.35, 0.2, 0.004);
      MOTIF.forEach((x, i) => inst(v, musicbox, 0.06 + i * 0.09, x + 12, 0.4, 0.75));
      [0, 1, 2, 3, 4, 5].forEach((i) => inst(v, musicbox, 0.36 + i * 0.045, pent(i, 86), 0.3, 0.3 - i * 0.03));
      [62, 69, 74].forEach((x) => inst(v, glass, 0.32, x, 0.7, 0.38));
      n(v, 0.3, 0.6, 0.025, 'highpass', 5000, 9000, 0.7, 0.2); break;
    case 'l_sell': // over the sell sample: a falling A-F#-D coin cascade
      [93, 90, 86].forEach((x, i) => { o(v, 'sine', F(x), F(x), i * 0.06, 0.16, 0.055 - i * 0.008, 0.002); o(v, 'sine', F(x) * 2.41, F(x) * 2.41, i * 0.06, 0.05, 0.01, 0.001); });
      break;
    case 'l_lid': // over the chest sample: a faint lift as the lid opens
      inst(v, musicbox, 0.28, 81, 0.3, 0.3); inst(v, musicbox, 0.36, 86, 0.4, 0.28); n(v, 0.25, 0.45, 0.014, 'highpass', 6000, 9000, 0.7, 0.15); break;
    case 'ding': { // notification: a small two-note glass bell
      const f = 1318.5 * pm;
      o(v, 'sine', f, f, 0, 0.45, 0.075, 0.002); o(v, 'sine', f * 2.01, f * 2.01, 0, 0.18, 0.022, 0.002);
      o(v, 'sine', f * 1.498, f * 1.498, 0.09, 0.6, 0.075, 0.002); o(v, 'sine', f * 2.996, f * 2.996, 0.09, 0.2, 0.018, 0.002); break;
    }
    case 'invalid': // not available: a soft low double bump on D, never harsh
      o(v, 'square', F(50), F(50) * 0.98, 0, 0.07, 0.04, 0.004, 600); o(v, 'square', F(50), F(50) * 0.98, 0.11, 0.085, 0.04, 0.004, 600);
      o(v, 'sine', F(38), F(38) * 0.96, 0, 0.2, 0.12, 0.004); break;
    case 'l_poof': { // under the defeat sample: a body that matches the enemy: a round bloop, a heavy thud, a boss boom, a splash
      const z = op.size ?? 0;
      if (op.water) { n(v, 0, 0.32, 0.1, 'bandpass', 1400, 380, 0.9, 0.01); o(v, 'sine', 640, 1050, 0.07, 0.05, 0.03); o(v, 'sine', 820, 1350, 0.15, 0.04, 0.022); o(v, 'sine', 110, 60, 0, 0.2, 0.12); }
      if (z >= 2) { // boss: a deep boom, a falling brass sigh and dust settling
        o(v, 'sine', 82, 34, 0, 0.9, 0.5, 0.004); n(v, 0, 0.7, 0.2, 'lowpass', 900, 140, 0.7, 0.01); inst(v, brassPad, 0.08, 50, 0.6, 0.7); inst(v, brassPad, 0.3, 45, 0.9, 0.6);
        for (let i = 0; i < 5; i++) n(v, 0.15 + i * 0.09 + rnd(0, 0.04), 0.05, 0.04, 'bandpass', rnd(1800, 3200), 1500, 2);
      } else if (z >= 1) { o(v, 'sine', 120 * pm, 52 * pm, 0, 0.3, 0.32, 0.003); n(v, 0, 0.28, 0.12, 'lowpass', 1100, 220, 0.7, 0.006); n(v, 0.06, 0.05, 0.035, 'bandpass', 2400, 2000, 2); }
      else { o(v, 'sine', 600 * pm, 250 * pm, 0, 0.09, 0.1, 0.002); o(v, 'sine', 150 * pm, 90 * pm, 0, 0.1, 0.12, 0.002); n(v, 0.01, 0.06, 0.03, 'highpass', 5000, 7000, 0.7, 0.004); }
      break;
    }
    case 'l_hit': // over the hit sample: a crisp contact click and a little body, so hits read even under music
      n(v, 0, 0.012, 0.05, 'bandpass', 3400 * pm, 2600 * pm, 2.2, 0.0006); o(v, 'sine', 210 * pm, 120 * pm, 0, 0.06, 0.07, 0.0015); break;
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
    case 'sell': o(v, 'sine', F(93), F(93), 0, 0.12, 0.09); o(v, 'sine', F(86), F(86), 0.07, 0.14, 0.09); o(v, 'sine', F(81), F(81), 0.14, 0.18, 0.08); n(v, 0, 0.2, 0.035, 'bandpass', 1800, 600, 1, 0.03); break;
    case 'undo': n(v, 0, 0.18, 0.09, 'bandpass', 2200, 500, 1.2, 0.02); o(v, 'sine', 620, 310, 0, 0.16, 0.1, 0.01); break;
    case 'link': o(v, 'sine', 587 * pm, 587 * pm, 0, 0.11, 0.13, 0.006); o(v, 'sine', 880 * pm, 880 * pm, 0.09, 0.16, 0.13, 0.006); o(v, 'sine', 884 * pm, 884 * pm, 0.09, 0.16, 0.05, 0.006); break;
    case 'wave_start': inst(v, brassPad, 0, 62, 0.16, 1.2); inst(v, brassPad, 0.17, 69, 0.34, 1.3); o(v, 'sine', 100, 55, 0, 0.3, 0.3); break;
    case 'wave_clear': // wave cleared: a bright, unhurried D-F#-A-D arpeggio over a glass bed and a warm low D
      [86, 90, 93, 98].forEach((x, i) => inst(v, musicbox, i * 0.075, x, 0.45, 0.62 - i * 0.07));
      inst(v, glass, 0.02, 74, 0.6, 0.35); inst(v, glass, 0.1, 81, 0.6, 0.28); inst(v, pad, 0.05, 50, 0.6, 0.5);
      n(v, 0.18, 0.5, 0.016, 'highpass', 6000, 9500, 0.7, 0.15); break;
    case 'leak': o(v, 'sine', 240, 110, 0, 0.24, 0.28, 0.006); o(v, 'triangle', 180, 90, 0.02, 0.2, 0.1, 0.006, 700); break;
    case 'gate_hit': o(v, 'sine', 95, 48, 0, 0.3, 0.42); n(v, 0, 0.16, 0.2, 'lowpass', 420, 180, 0.7); mat(v, 'wood', 0.03, 0.5, 0.8); break;
    case 'win':
      MOTIF.forEach((x, i) => { inst(v, musicbox, i * 0.17, x + 12, 0.4, 0.9); inst(v, glass, i * 0.17, x, 0.3, 0.6); });
      [74, 78, 81, 86].forEach((x, i) => inst(v, musicbox, 0.6 + i * 0.075, x + 12, 0.6, 0.7));
      [62, 66, 69].forEach(x => inst(v, pad, 0.55, x, 0.9, 0.9));
      o(v, 'sine', 100, 60, 0.55, 0.3, 0.22); break;
    case 'lose': [74, 70, 69].forEach((x, i) => inst(v, glass, i * 0.3, x - 12, 0.5, 0.8)); [57, 60, 64].forEach(x => inst(v, pad, 0.6, x, 0.7, 0.6)); o(v, 'sine', 80, 45, 0.6, 0.4, 0.2); break;
    case 'star': { // star earned: a rising chime per star, with a sparkle and a soft low thump
      const si = Math.max(0, Math.min(2, Math.round(op.pitch ?? 0))), st = [78, 81, 86][si];
      inst(v, musicbox, 0, st, 0.4, 1); inst(v, glass, 0, st - 12, 0.4, 0.4); inst(v, musicbox, 0.07, [83, 86, 93][si], 0.3, 0.35); inst(v, musicbox, 0.13, st + 12, 0.3, 0.25);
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
let musicVol = 0.5, sfxVol = 0.8, muted = false, speed = 1, musicOn = true, sfxOn = true;
let wanted: TrackId | null = null;
let cur: TrackState | null = null;
let timer: ReturnType<typeof setInterval> | null = null;
let held = false; // suspended by the page (hidden)
const lastPlay: Partial<Record<SfxName, number>> = {};
let voiceEnds: number[] = [];
let combatEnds: number[] = [], combatStarts: number[] = [];
/** recent repeats of each sound (decaying count), for the repetition level drop */
const rep: Partial<Record<SfxName, { n: number; t: number }>> = {};
/** what the effects budget did (shown by audioDebug) */
const stats = { played: 0, gap: 0, voices: 0, combat: 0, sample: 0 };
const LOOKAHEAD = 0.35;
/** Recorded music sits a little under the effects; the synthesised fallback has its own level. */
const STREAM_K = 0.72;
/** Level of the synthesised fallback music (before the glue compressor lost its make-up gain it sat about 5 dB higher). */
const SYNTH_MUSIC = 0.85;

function applyVolumes() {
  if (!E) return;
  const t = E.ctx.currentTime;
  E.music.gain.setTargetAtTime(musicOn ? musicVol * SYNTH_MUSIC : 0, t, 0.03);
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
export type Cue = 'theme' | 'battle_early' | 'battle_mid' | 'battle_late' | 'plan_early' | 'plan_mid' | 'plan_late' | 'boss' | 'victory' | 'defeat';
const EARLY: EraId[] = ['stone', 'bronze', 'ancient', 'norse'];
const LATE: EraId[] = ['jazz', 'modern', 'future'];
const group = (e: EraId): 'early' | 'mid' | 'late' => (EARLY.includes(e) ? 'early' : LATE.includes(e) ? 'late' : 'mid');
const battleCue = (e: EraId): Cue => ('battle_' + group(e)) as Cue;
/** The calm between-wave layer of an era group (D major, 84 BPM, gentle). */
const planCue = (e: EraId): Cue => ('plan_' + group(e)) as Cue;
/**
 * Per-track level, from measured loudness (ffmpeg ebur128, tools/audio/measure.sh): the battle loops sit about
 * 1.5 dB under the calm layers' perceived level so a long wave never wears, the theme (mastered hotter) comes down
 * to match, and the boss track keeps a little more weight.
 *   measured LUFS: theme -14.8, battle -16.0/-14.9/-15.8, boss -15.8, plan -17.5/-17.3/-17.6, victory -15.4, defeat -15.7
 */
const CUE_GAIN: Record<Cue, number> = {
  theme: 0.8, battle_early: 0.78, battle_mid: 0.7, battle_late: 0.77, boss: 0.86,
  plan_early: 0.95, plan_mid: 0.93, plan_late: 0.95, victory: 0.9, defeat: 0.95,
};
const ROOT = 'assets/audio/';
const XFADE = 1.2;   // between screens
const XFADE_IN = 2;  // calm <-> battle <-> boss inside a match: slow enough to feel like one piece of music
/** Where each looped track was when it last faded out: it picks up from there instead of restarting every wave. */
const resumePos = new Map<Cue, number>();
const LOOP_X = 2.5;  // a loop's end crossfades into its own start this long before the file ends
const POOL = 6;

interface Deck { el: HTMLAudioElement; g: GainNode; cue: Cue | null; busy: boolean; used: number; tok: number; fading?: boolean }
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
/** Between waves (the calm layer plays); calmAt delays the return so the wave-cleared chime rings out first. */
let calm = false, calmAt = 0;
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
/**
 * Load a cue into an idle deck ahead of time (the first wave's battle track and the victory sting while planning), so
 * neither starts late on a slow connection. alloc() reuses the deck holding the cue without fetching again.
 */
function warm(cue: Cue) {
  const ds = pool();
  if (!ds.length || ds.some((d) => d.cue === cue)) return;
  const free = ds.filter((d) => !d.busy && !d.fading && (!loop || d.cue !== loop.cue));
  // keep two decks untouched for the loop's own crossfade and a fade-out
  if (free.length < 3) return;
  const d = free.sort((a, b) => a.used - b.used)[0];
  d.cue = cue; d.used = performance.now();
  d.el.onerror = () => { if (d.cue === cue && !d.busy) { d.cue = null; d.el.onerror = null; } };
  try { d.el.loop = cue !== 'victory' && cue !== 'defeat'; d.el.preload = 'auto'; d.el.src = ROOT + 'music/' + cue + '.mp3'; d.el.load(); } catch { d.cue = null; return; }
  note('preload ' + cue);
}
/** In a match, fetch what comes next while the current track plays: the battle track while planning, and the victory sting. */
function warmNext() {
  if (scr !== 'battle' || afterSting || sting || !loop || loop.crossing || streamBroken) return;
  if (loop.a.el.readyState < 3) return; // the playing track first
  const next = calm ? battleCue(scrEra) : null;
  if (next && !isFailed(next)) warm(next);
  else if (!isFailed('victory')) warm('victory');
}
function release(d: Deck, tok?: number) {
  if (tok !== undefined && d.tok !== tok) return;
  // remember where a looped track was, so it resumes there next time instead of from the top
  try { if (d.cue && d.el.loop && !d.el.paused && d.el.currentTime > 1) resumePos.set(d.cue, d.el.currentTime); } catch { /* ignore */ }
  d.busy = false; d.fading = false; d.tok = ++tokens;
  try { d.el.pause(); } catch { /* ignore */ }
  try { if (live) { d.g.gain.cancelScheduledValues(live.currentTime); d.g.gain.setValueAtTime(0, live.currentTime); } } catch { /* ignore */ }
  pagePaused = pagePaused.filter((x) => x !== d);
}
function start(d: Deck, fade: number, from = 0) {
  if (!live) return;
  const tok = d.tok;
  // a resume point too close to the end would trip the loop crossfade at once: start from the top instead
  const dur = d.el.duration;
  if (from > 0 && isFinite(dur) && from > dur - LOOP_X - 6) from = 0;
  try { d.el.currentTime = from; } catch { /* not loaded yet: starts at 0 anyway */ }
  try { d.g.gain.cancelScheduledValues(live.currentTime); d.g.gain.setValueAtTime(0, live.currentTime); } catch { /* ignore */ }
  const lvlTo = d.cue ? CUE_GAIN[d.cue] : 1;
  const go = () => { if (d.tok !== tok) return; ramp(d, lvlTo, fade); note('play ' + d.cue + (from > 0 ? ' from ' + from.toFixed(1) + 's' : '') + ' (fade ' + fade.toFixed(1) + 's)'); };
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
    // where it will be once faded out: a quick return resumes from there
    try { if (d.cue && d.el.loop && !d.el.paused && d.el.currentTime > 1) resumePos.set(d.cue, d.el.currentTime + secs); } catch { /* ignore */ }
    d.fading = true;
    const tok = d.tok;
    ramp(d, 0, secs);
    setTimeout(() => release(d, tok), secs * 1000 + 150);
  }
}
function desired(): Cue | null {
  if (!calm && calmAt && performance.now() >= calmAt) { calm = true; calmAt = 0; }
  if (!allowStream || muted || !musicOn || musicVol <= 0.001) return null;
  if (afterSting) return 'theme';
  if (scr === 'battle') return boss ? 'boss' : calm ? planCue(scrEra) : battleCue(scrEra);
  return 'theme';
}
/** Bring the music in line with the screen, the boss state and the settings. */
function sync() {
  if (!E || !live) return;
  try {
    const want = desired();
    // a missing file or no media support: the synthesised arrangement for this screen plays instead
    const synth = !!want && (streamBroken || isFailed(want));
    // the calm layer falls back to the gentle menu arrangement, battle and boss to the era's own
    const synthId: TrackId | null = synth ? (scr === 'battle' && !afterSting && !calm ? scrEra : 'menu') : null;
    synthPlay(muted || !musicOn ? null : synthId);
    if (!ticker && want) ticker = setInterval(musicTick, 200);
    if (sting) { if (loop) { fadeLoop(loop, 0.5); loop = null; } return; } // the sting has the floor; the loop returns after it
    const streamWant = synth ? null : want;
    if (loop && loop.cue === streamWant) return;
    const had = !!loop;
    // inside a match (calm, battle, boss) the change is a slow 2 s blend; screens change a little quicker
    const inMatch = !!loop && scr === 'battle' && !afterSting && loop.cue !== 'theme';
    const fade = inMatch ? XFADE_IN : XFADE;
    if (loop) { note('crossfade ' + loop.cue + ' -> ' + (streamWant || 'silence') + ' (' + fade + 's)'); fadeLoop(loop, fade); loop = null; }
    if (!streamWant) return;
    // the track asked for is still fading out (a wave called straight after a clear): turn it back up where it is
    const back = decks.find((x) => x.busy && x.fading && x.cue === streamWant && !x.el.paused);
    if (back) {
      back.fading = false; back.tok = ++tokens; ramp(back, CUE_GAIN[streamWant], fade);
      loop = { cue: streamWant, a: back, b: null, crossing: false };
      note('back to ' + streamWant + ' at ' + back.el.currentTime.toFixed(1) + 's (fade ' + fade + 's)');
      return;
    }
    const d = alloc(streamWant); if (!d) return;
    loop = { cue: streamWant, a: d, b: null, crossing: false };
    start(d, had ? fade : 0.8, resumePos.get(streamWant) || 0);
    if (!ticker) ticker = setInterval(musicTick, 200);
  } catch { /* never throw into game code */ }
}
function musicTick() {
  if (!live || held) return;
  try {
    if (boss && bossOffAt && performance.now() >= bossOffAt) { boss = false; bossOffAt = 0; note('boss off'); sync(); }
    if (!calm && calmAt && performance.now() >= calmAt) { calm = true; calmAt = 0; note('calm on (between waves)'); sync(); }
    // a failed cue that is due for another try: leave the synth arrangement and fetch the file again
    if (!loop && !sting) { const w = desired(); if (w && failed.has(w) && !isFailed(w)) { note('retry ' + w); sync(); } }
    warmNext();
    const l = loop;
    if (!l || l.crossing) return;
    const el = l.a.el, dur = el.duration;
    if (!isFinite(dur) || dur < LOOP_X * 4 || el.paused) return;
    const left = dur - el.currentTime;
    if (left < 9 && !l.b) { l.b = alloc(l.cue); if (l.b) { try { l.b.el.load(); } catch { /* ignore */ } } }
    if (left <= LOOP_X && l.b) {
      l.crossing = true;
      const old = l.a, nu = l.b, tok = old.tok;
      start(nu, LOOP_X, 0); ramp(old, 0, LOOP_X);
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

// ── ducking ───────────────────────────────────────────────────────────────────
/** The music dips under big moments (boss, gate hit, upgrades, wave cleared) and swells back on a smooth curve. */
let duckLevel = 1, duckUntil = 0;
function duckMusic(level: number, hold: number) {
  if (!E) return;
  try {
    const t = E.ctx.currentTime, end = t + Math.max(0.1, hold);
    // a deeper or longer dip already under way wins; a new one only deepens or extends it
    if (t < duckUntil && level >= duckLevel && end <= duckUntil) return;
    const lv = t < duckUntil ? Math.min(level, duckLevel) : level;
    duckLevel = lv; duckUntil = Math.max(end, t < duckUntil ? duckUntil : 0);
    for (const g of [E.duckG.gain, E.duckS.gain]) {
      g.cancelScheduledValues(t); g.setValueAtTime(Math.max(0.0001, g.value), t);
      g.setTargetAtTime(lv, t, 0.035);                 // ~0.1 s down
      g.setTargetAtTime(1, duckUntil, 0.22);           // ~0.7 s back up
    }
    note('duck ' + (20 * Math.log10(lv)).toFixed(1) + ' dB for ' + (duckUntil - t).toFixed(1) + 's');
  } catch { /* ignore */ }
}
/** sound → [music level while it sounds, seconds held] */
const DUCK: Partial<Record<SfxName, [number, number]>> = {
  boss_arrive: [0.45, 2.4], gate_hit: [0.7, 0.6], final: [0.6, 1.5], upgrade: [0.78, 0.7], place: [0.85, 0.45],
  wave_clear: [0.7, 1.1], wave_start: [0.75, 0.9], unlock: [0.6, 1.3], star: [0.72, 0.6], horn: [0.7, 1],
  chest_rare: [0.55, 1.2], chest_epic: [0.45, 1.8], chest_legend: [0.35, 2.6], equip: [0.75, 0.7],
};

// ── recorded sound effects ────────────────────────────────────────────────────
type Smp = 'arrow' | 'boss' | 'build' | 'cannon' | 'chest' | 'gate' | 'hit' | 'poof' | 'reveal' | 'sell' | 'upgrade' | 'wave' | 'zap';
const SMPS: Smp[] = ['build', 'upgrade', 'sell', 'wave', 'gate', 'poof', 'hit', 'arrow', 'cannon', 'zap', 'boss', 'chest', 'reveal'];
/**
 * event → [sample, level, playback rate, most voices of this sample at once, low-pass Hz (0 = none)].
 * Levels follow measured loudness (tools/audio/measure.sh): the busiest sounds (hits, defeats, shots) sit well
 * under the rewards. The zap sample is very bright (most of its energy above 5 kHz), so it plays through a low-pass.
 */
const SAMPLE: Partial<Record<SfxName, [Smp, number, number, number, number]>> = {
  place: ['build', 0.85, 1, 2, 0], upgrade: ['upgrade', 0.62, 1, 2, 0], final: ['upgrade', 0.7, 0.92, 2, 0], sell: ['sell', 0.66, 1, 2, 0],
  wave_start: ['wave', 0.62, 1, 1, 6500], gate_hit: ['gate', 0.7, 1, 2, 0], poof: ['poof', 0.24, 1, 3, 5200], boss_arrive: ['boss', 0.72, 1, 1, 7000],
  chest_lid: ['chest', 0.85, 1, 1, 0], chest_rare: ['reveal', 0.55, 1, 1, 0], chest_epic: ['reveal', 0.66, 0.96, 1, 0], chest_legend: ['reveal', 0.78, 0.9, 1, 0],
  shot_arrow: ['arrow', 0.34, 1, 3, 0], shot_sling: ['arrow', 0.27, 1.18, 3, 0], shot_bolt: ['arrow', 0.34, 0.86, 3, 0], shot_axe: ['arrow', 0.32, 0.78, 3, 0], shot_fire: ['arrow', 0.3, 0.94, 3, 0],
  shot_cannon: ['cannon', 0.36, 1, 2, 4200], drop: ['cannon', 0.32, 0.78, 2, 3600], shot_rocket: ['cannon', 0.3, 1.14, 2, 4800],
  shot_laser: ['zap', 0.22, 1, 3, 3400], shot_pulse: ['zap', 0.26, 0.78, 3, 3000], shot_rail: ['zap', 0.32, 0.68, 3, 3200], zap: ['zap', 0.17, 1.25, 3, 3600],
  hit_soft: ['hit', 0.16, 1, 3, 0], hit_hard: ['hit', 0.26, 0.84, 3, 0],
};
/** Per-sound level trims (from tools/audio/sfxmeter.cjs), so each event lands near its category's loudness target. */
const TRIM: Partial<Record<SfxName, number>> = {
  tap: 2.2, back: 2.2, invalid: 1.48, place: 1.08, upgrade: 0.29, final: 0.35, sell: 0.73, undo: 1.42, link: 0.74,
  wave_start: 0.31, wave_clear: 0.46, leak: 1.21, gate_hit: 0.39, star: 0.6, unlock: 0.43, project: 0.51, coin: 1.85,
  shot_sling: 1.84, shot_arrow: 1.58, shot_bolt: 1.61, shot_pot: 2.34, shot_cannon: 0.35, shot_gun: 1.46,
  shot_steam: 0.86, shot_net: 2.13, shot_laser: 0.83, shot_rail: 0.37, shot_pulse: 0.53, drop: 0.36, horn: 0.51,
  bell: 1.38, shot_axe: 1.59, shot_fire: 1.71, shot_water: 1.99, shot_rocket: 0.54, shot_klaxon: 2.06,
  shot_sandbag: 2.67, shot_beam: 2.78, hit_soft: 1.91, hit_hard: 0.78, hit_metal: 1.04, splash: 0.93, burn: 2.87,
  block: 1.41, stun: 1.64, pop: 1.86, chest_clasp: 1.3, chest_lid: 0.67, chest_wave: 0.3, chest_tile: 2.4,
  chest_common: 0.55, chest_rare: 0.32, chest_epic: 0.4, chest_legend: 0.3, equip: 0.6, click: 2.2, whoosh: 2.2,
  ding: 0.67, poof: 0.72, boss_arrive: 0.34, zap: 1.15, combo: 0.93
};
/** Synthesised layers kept on top of a sample: material knocks, tuned sparkles, the motif, the chest fanfares. */
const LAYER: Partial<Record<SfxName, SfxName>> = {
  place: 'l_place', upgrade: 'l_upgrade', final: 'l_final', sell: 'l_sell', chest_lid: 'l_lid', poof: 'l_poof', hit_soft: 'l_hit', hit_hard: 'l_hit',
  chest_rare: 'chest_rare', chest_epic: 'chest_epic', chest_legend: 'chest_legend',
};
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
  // combat sounds vary more in pitch and level, so a hundred arrows never sound like one sample on repeat
  const wide = COMBAT.has(name);
  const big = name === 'poof' && op.size ? (op.size >= 2 ? 0.7 : 0.84) : 1; // bigger bodies fall lower
  const rate = sp[2] * big * (op.material && (name === 'hit_soft' || name === 'hit_hard') ? MAT_RATE[op.material] : 1) * (wide ? rnd(0.9, 1.1) : rnd(0.96, 1.04));
  src.playbackRate.value = rate;
  const g = live.createGain(); g.gain.value = sp[1] * (wide ? rnd(0.75, 1) : rnd(0.9, 1));
  if (sp[4] > 0) {
    const lp = live.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = sp[4]; lp.Q.value = 0.5;
    src.connect(lp); lp.connect(g);
    src.addEventListener('ended', () => { try { lp.disconnect(); } catch { /* gone */ } });
  } else src.connect(g);
  g.connect(dest);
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
        E.music.gain.setValueAtTime(musicOn ? musicVol * SYNTH_MUSIC : 0, t); E.stream.gain.setValueAtTime(musicOn ? musicVol * STREAM_K : 0, t);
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
  /**
   * Between waves (true) or a wave under way (false). The calm layer comes back 1.4 s after a wave is cleared (the
   * chime rings first; a wave called straight away never dips); a wave start blends to the battle track at once.
   * `now` skips the delay (entering a match).
   */
  calm(on: boolean, now = false): void {
    if (on) {
      if (calm) return;
      if (now) { calm = true; calmAt = 0; note('calm on'); sync(); } else if (!calmAt) calmAt = performance.now() + 1400;
    } else {
      calmAt = 0;
      if (calm) { calm = false; note('calm off (wave)'); sync(); }
    }
  },
  /** Victory or defeat sting: the loop fades out under it, and the theme returns after it. Falls back to a synthesised fanfare. */
  sting(c: 'victory' | 'defeat'): boolean { try { return playSting(c); } catch { return false; } },
  /** Old entry point, kept for callers: an era plays its battle track, 'menu' / 'chests' the theme. */
  playMusic(track: EraId | 'menu' | 'chests'): void {
    if (track === 'menu') audio.screen('home'); else if (track === 'chests') audio.screen('chests'); else audio.screen('battle', track);
  },
  stopMusic(): void { allowStream = false; sync(); },
  /** Lower the music for a moment (a chest reveal). */
  duck(seconds: number): void { duckMusic(0.32, seconds); },
  sfx(name: SfxName, opts?: SfxOpts): void {
    // the result stings are music: they play under the Music switch
    if ((name === 'win' || name === 'lose') && audio.sting(name === 'win' ? 'victory' : 'defeat')) { note('sfx ' + name + ' -> sting'); return; }
    if (!E || !live || muted || !sfxOn || sfxVol <= 0 || live.state !== 'running') return;
    try {
      const now = live.currentTime, op = opts ?? {};
      const gap = (GAP[name] ?? 0.03) * (speed >= 2 && COMBAT.has(name) ? 1.4 : 1), last = lastPlay[name];
      if (last !== undefined && now - last < gap) { stats.gap++; return; }
      voiceEnds = voiceEnds.filter(x => x > now);
      const pri = PRIORITY.has(name), combat = COMBAT.has(name);
      if (voiceEnds.length >= (pri ? MAX_VOICES + 6 : MAX_VOICES)) { stats.voices++; if (logOn) note('sfx ' + name + ' [voice budget]'); return; }
      if (combat && !pri) {
        // the combat budget: a few sounding at once, and only so many started each second
        combatEnds = combatEnds.filter(x => x > now); combatStarts = combatStarts.filter(x => x > now - 1);
        if (combatEnds.length >= COMBAT_VOICES || combatStarts.length >= COMBAT_PER_SEC) { stats.combat++; if (logOn) note('sfx ' + name + ' [combat budget]'); return; }
      }
      // the same sound again and again within a moment gets quieter (down to about -7 dB), then recovers
      const rp = rep[name], r = (rp ? rp.n * Math.exp(-(now - rp.t) / 0.7) : 0) + 1;
      rep[name] = { n: r, t: now };
      const tame = combat || name === 'coin' || name === 'combo' ? Math.max(0.45, 1 / (1 + 0.16 * (r - 1))) : 1;
      lastPlay[name] = now;
      const out = live.createGain(); out.gain.value = Math.max(0, Math.min(3, (op.vol ?? 1) * tame * (TRIM[name] ?? 1)));
      let tail: AudioNode = out;
      if (op.pan && typeof live.createStereoPanner === 'function') {
        const p = live.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, op.pan)); out.connect(p); tail = p;
      }
      tail.connect(E.sfx);
      const send = live.createGain(); send.gain.value = roomSend(name); tail.connect(send); send.connect(E.room);
      const at = now + 0.005;
      const smp = playSample(name, op, out, at);
      const v: V = { e: E, out, t: at, k: speed >= 2 ? 0.72 : 1, last: null, end: now };
      if (smp === false) render(v, name, op);
      else if (LAYER[name]) render(v, LAYER[name]!, op);
      const end = Math.max(v.end, smp || 0);
      if (smp === 0 && !LAYER[name]) stats.sample++; else stats.played++;
      if (logOn) note('sfx ' + name + (smp === false ? ' [synth]' : smp === 0 ? ' [sample limit]' : ' [sample]') + (tame < 0.99 ? ' x' + tame.toFixed(2) : ''));
      const dk = DUCK[name]; if (dk && musicOn) duckMusic(dk[0], dk[1]);
      if (end > now) {
        voiceEnds.push(Math.min(end, now + (combat ? 0.6 : 1.2)));
        if (combat) { combatEnds.push(Math.min(end, now + 0.6)); combatStarts.push(now); }
        setTimeout(() => { try { out.disconnect(); if (tail !== out) tail.disconnect(); send.disconnect(); } catch { /* gone */ } }, (end - now) * 1000 + 1200);
      } else { out.disconnect(); if (tail !== out) tail.disconnect(); send.disconnect(); }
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
      for (const d of list) if (d.busy) { const p = d.el.play(); if (p && p.catch) p.catch(() => { /* ignore */ }); if (d.g.gain.value < 0.01 && d === loop?.a) ramp(d, d.cue ? CUE_GAIN[d.cue] : 1, 0.6); }
      if (live) note('resumed');
      sync();
    } catch { /* ignore */ }
  },
  setSpeed(x: number): void { speed = x >= 2 ? 2 : 1; },
};

/** Development aid: counters and the recent decisions (also printed with ?audiolog). */
export function audioDebug(): { notes: number; voices: number; state: string; track: string | null; music: string | null; sting: string | null; screen: string; boss: boolean; calm: boolean; samples: string[]; failed: string[]; resume: Record<string, number>; stats: typeof stats; log: string[] } {
  return {
    notes: noteCount, voices: voiceEnds.length, state: live ? live.state : 'none', track: cur ? cur.id : null,
    music: loop ? loop.cue : null, sting: sting ? sting.cue : null, screen: scr, boss, calm, samples: Object.keys(bank), failed: [...failed.keys()],
    resume: Object.fromEntries(resumePos), stats: { ...stats }, log: logBuf.slice(),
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

/**
 * Development aid: renders each sound effect alone through the effects chain (offline, samples included) and
 * measures it: peak (dBFS) and the loudest 400 ms window, K-weighted (an approximate momentary LUFS, per ITU-R BS.1770).
 * `pre` measures before the master compressor and limiter (the event's own level).
 */
export async function audioSfxMeter(names: SfxName[], vols: Partial<Record<SfxName, number>> = {}, pre = true): Promise<Record<string, { peak: number; lufs: number; len: number }>> {
  const res: Record<string, { peak: number; lufs: number; len: number }> = {};
  const rate = 44100;
  if (!live) { const w = window as unknown as { AudioContext: typeof AudioContext }; live = new w.AudioContext(); }
  loadBank();
  for (let i = 0; i < 80 && SMPS.some((k) => !bank[k]); i++) await new Promise((r) => setTimeout(r, 100));
  for (const name of names) {
    const off = new OfflineAudioContext(2, Math.floor(rate * 4), rate);
    const e = new Engine(off);
    e.sfx.gain.value = 0.85;
    if (pre) { e.sfx.disconnect(); e.sfx.connect(off.destination); }
    const keepL: AudioContext | null = live, keepE: Engine | null = E, keepV = { ...smpVoices };
    live = off as unknown as AudioContext; E = e;
    try {
      const out = off.createGain(); out.gain.value = (vols[name] ?? 1) * (TRIM[name] ?? 1); out.connect(e.sfx);
      const send = off.createGain(); send.gain.value = roomSend(name); out.connect(send); send.connect(e.room);
      const v: V = { e, out, t: 0.05, k: 1, last: null, end: 0 };
      const op: SfxOpts = {};
      const smp = playSample(name, op, out, 0.05);
      if (smp === false) render(v, name, op); else if (LAYER[name]) render(v, LAYER[name]!, op);
    } finally { live = keepL; E = keepE; for (const k of Object.keys(smpVoices) as Smp[]) smpVoices[k] = keepV[k] || 0; }
    const buf = await off.startRendering();
    res[name] = kMeter(buf);
  }
  return res;
}
/** Peak and loudest-400 ms K-weighted loudness of a rendered buffer. */
function kMeter(buf: AudioBuffer): { peak: number; lufs: number; len: number } {
  const fs = buf.sampleRate, N = buf.length;
  // K-weighting: a +4 dB high shelf near 1.7 kHz and a high-pass at 38 Hz (RBJ biquads)
  const shelf = (() => { const A = Math.pow(10, 4 / 40), w = 2 * Math.PI * 1681 / fs, cs = Math.cos(w), al = Math.sin(w) / 2 * Math.SQRT2, sA = 2 * Math.sqrt(A) * al;
    const a0 = (A + 1) - (A - 1) * cs + sA; return [A * ((A + 1) + (A - 1) * cs + sA) / a0, -2 * A * ((A - 1) + (A + 1) * cs) / a0, A * ((A + 1) + (A - 1) * cs - sA) / a0, 2 * ((A - 1) - (A + 1) * cs) / a0, ((A + 1) - (A - 1) * cs - sA) / a0]; })();
  const hp = (() => { const w = 2 * Math.PI * 38 / fs, cs = Math.cos(w), al = Math.sin(w) / (2 * 0.5), a0 = 1 + al;
    return [(1 + cs) / 2 / a0, -(1 + cs) / a0, (1 + cs) / 2 / a0, -2 * cs / a0, (1 - al) / a0]; })();
  const sq = new Float64Array(N);
  let peak = 0, last = 0;
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const d = buf.getChannelData(c);
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0, u1 = 0, u2 = 0, z1 = 0, z2 = 0;
    for (let i = 0; i < N; i++) {
      const x = d[i]; const ax = Math.abs(x); if (ax > peak) peak = ax; if (ax > 0.001 && i > last) last = i;
      const y = shelf[0] * x + shelf[1] * x1 + shelf[2] * x2 - shelf[3] * y1 - shelf[4] * y2; x2 = x1; x1 = x; y2 = y1; y1 = y;
      const z = hp[0] * y + hp[1] * u1 + hp[2] * u2 - hp[3] * z1 - hp[4] * z2; u2 = u1; u1 = y; z2 = z1; z1 = z;
      sq[i] += z * z;
    }
  }
  const W = Math.floor(fs * 0.4), step = Math.floor(fs * 0.05);
  let best = 0, acc = 0;
  for (let i = 0; i < Math.min(W, N); i++) acc += sq[i];
  best = acc;
  for (let s = step; s + W <= N; s += step) {
    for (let i = s - step; i < s; i++) acc -= sq[i];
    for (let i = s + W - step; i < s + W; i++) acc += sq[i];
    if (acc > best) best = acc;
  }
  const lufs = -0.691 + 10 * Math.log10(Math.max(1e-12, best / W));
  return { peak: 20 * Math.log10(Math.max(1e-9, peak)), lufs, len: last / fs };
}
