// App shell: owns the save, the canvas world, the frame loop and screen switching.
import type { EraId } from './types';
import { audio, audioDebug, audioSeekEnd, audioSfxMeter, ERA_SHOT_SFX, SfxName, SfxOpts } from './audio';
import { ERA_COLOR, FINISH_COLOR, MAP_ERA } from './data/eras';
import { MAPS, fullRiverCamp, BuiltMap, savedSitesFit, validateMaps } from './data/maps';
import { SAVE_KEY, Save, cleared, equippedIn, loadSave, persist, interruptedReveal } from './meta/save';
import { INSERTED_ERAS } from './types';
import { ERA_NAME } from './strings';
import { World } from './render/world';
import { Battle, BattleConfig, DT, SimEvent, State } from './sim/battle';
import { h } from './ui/dom';
import { t } from './strings';
import type { BattleScreen } from './ui/battle';

export interface SavedBattle { cfg: BattleConfig; st: State; snapshot: string | null; mid: string | null }
export interface Screen { el: HTMLElement; frame?(now: number, dt: number): void; resize?(): void; destroy?(): void }

const SHOT_SFX: Record<string, SfxName> = { stone: 'shot_sling', arrow: 'shot_arrow', javelin: 'shot_arrow', musket: 'shot_gun', ball: 'shot_cannon', shell: 'shot_cannon', net: 'shot_net', rock: 'drop', pot: 'shot_pot', boulder: 'drop', press: 'shot_steam', pulse: 'shot_pulse', signal: 'bell', bolt: 'shot_bolt', railshot: 'shot_rail', chainhit: 'zap', ...ERA_SHOT_SFX };
/** Beams fire every step: one sound per beam at most every BEAM_GAP seconds. */
const BEAM_SFX: Record<string, SfxName> = { laser: 'shot_laser', sunbeam: 'shot_beam', light: 'shot_beam' };
const BEAM_GAP = 0.9;
/** Anything that reads as a button gets the global click sound. */
const PRESSABLE = 'button, [role="button"], [role="switch"], [role="tab"], a[href], .btn, .tab, .tile, .card, .chip, .dock-b';
/** Which interface sound a press makes: cards pop, tabs and the dock whoosh, everything else ticks. */
function pressKind(target: EventTarget | null | undefined): SfxName {
  const el = target instanceof Element ? target : null;
  if (!el) return 'click';
  if (el.closest('.card, .tcard, .pc-card, .playcard')) return 'pop';
  if (el.closest('.tab, [role="tab"], .dock-b, .dock button, .era-card, .seg-b')) return 'whoosh';
  return 'click';
}
const INPUT_EVENT = /^(click|pointer|mouse|touch|key)/;
const UI_SFX = new Set<SfxName>(['tap', 'click', 'pop', 'whoosh', 'back', 'invalid', 'equip', 'coin', 'unlock', 'chest_lid', 'chest_clasp', 'star', 'final', 'upgrade', 'place', 'sell', 'ding']);

export class App {
  save: Save;
  world: World;
  ui: HTMLElement;
  screen: Screen | null = null;
  battle: BattleScreen | null = null;
  problems: string[];
  /** True while automated browser checks drive the game: the opening plays instantly and one-time tips stay off.
   *  Add ?real to the address to get the player experience under automation. */
  auto: boolean;
  private last = 0;
  private sfxAt: Record<string, number> = {};
  /** when the code last played an interface sound inside a user input event (the global click stands aside) */
  private uiSfxAt = -1e9;
  private beamAt: Record<number, number> = {};
  /** battle music state: last phase group, boss presence, next check */
  private musicPhase = '';
  private bossSeen = false;
  private musicCheckAt = 0;
  /** defeats in quick succession: when the last one fell and how long the run is (a rising tone past the second) */
  private killAt = -9;
  private killRun = 0;
  private toastEl: HTMLElement | null = null;
  /** A one-time note for a player whose save came from before the Norse Age, Renaissance and Jazz Age were added. */
  news = '';
  /** Whether the stored save predates the three inserted eras and holds progress (read before migration). */
  private static migrationNews(): boolean {
    try {
      const raw = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null') as { v?: number; maps?: Record<string, { wins?: number }> } | null;
      return !!raw && typeof raw === 'object' && (raw.v || 1) < 5 && !!raw.maps && Object.values(raw.maps).some((m) => m && (m.wins || 0) > 0);
    } catch { return false; }
  }
  /** Show the new-ages note once, after the valley has opened. */
  showNews() {
    if (!this.news) return;
    const text = this.news;
    this.news = ''; this.save.seen['news:eras'] = true; this.persist();
    setTimeout(() => this.toast(text, 5200, true), 700);
  }
  makers!: { home: (app: App, open?: string) => Screen; battle: (app: App, b: Battle) => BattleScreen };

  constructor(canvas: HTMLCanvasElement, ui: HTMLElement) {
    const fromOld = App.migrationNews();
    this.save = loadSave();
    if (fromOld && !this.save.seen['news:eras']) {
      const open = this.save.newEras, names = (open.length ? open : INSERTED_ERAS).map((e) => ERA_NAME[e]).join(', ');
      this.news = t(open.length ? 'news.erasOpen' : 'news.eras', { names });
    } else this.news = '';
    this.world = new World(canvas);
    this.ui = ui;
    this.problems = validateMaps();
    this.auto = !!(navigator as Navigator & { webdriver?: boolean }).webdriver && !/[?&]real\b/.test(location.search);
    // recorded music stays off under automation (add ?music to hear it there); ?audiolog prints audio decisions
    let logAudio = /[?&]audiolog\b/.test(location.search);
    try { logAudio = logAudio || localStorage.getItem('sts:audiolog') === '1'; } catch { /* storage blocked */ }
    audio.configure({ music: !this.auto || /[?&]music\b/.test(location.search), log: logAudio });
    this.applySettings();
    // any of these counts as the gesture that unlocks audio (iOS needs touchend or click)
    const wake = () => { audio.init(); };
    for (const ev of ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown']) window.addEventListener(ev, wake, { passive: true, capture: true });
    // one click sound for every button, unless the code already played its own sound for this press
    ui.addEventListener('click', (ev) => {
      const el = ev.target instanceof Element ? ev.target.closest(PRESSABLE) : null;
      if (!el || (el as HTMLButtonElement).disabled || el.matches('input, select, textarea')) return;
      const at = performance.now(), kind = pressKind(el);
      if (at - this.uiSfxAt < 140) return;
      setTimeout(() => { if (this.uiSfxAt < at - 140) audio.sfx(kind); }, 0);
    }, true);
    window.addEventListener('resize', () => this.resize());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) { this.stash(); audio.suspend(); if (this.battle) this.battle.pause(true); } else audio.resume();
    });
    window.addEventListener('pagehide', () => this.stash());
  }
  start() {
    this.resize();
    // a chest reveal cut short by closing the game picks up where it stopped
    this.home(interruptedReveal(this.save) ? 'chests' : undefined);
    this.showNews();
    requestAnimationFrame((ts) => this.frame(ts));
  }
  applySettings() {
    const s = this.save.settings;
    audio.setVolumes(s.music, s.sfx); audio.setEnabled(s.musicOn !== false, s.sfxOn !== false); audio.setMuted(s.mute);
    document.documentElement.classList.toggle('reduced', s.reduced);
  }
  persist() { persist(this.save); }
  /** Play a sound. Interface sounds played during a tap or key press replace the global click for that press;
   *  a plain 'tap' takes the press's own sound (cards pop, tabs whoosh). */
  sfx(name: SfxName, opts?: SfxOpts) {
    const now = performance.now();
    const ev = typeof window !== 'undefined' ? (window as Window & { event?: Event }).event : undefined;
    const fromInput = !!ev && INPUT_EVENT.test(ev.type);
    if (fromInput && UI_SFX.has(name)) {
      if (name === 'tap') name = pressKind(ev!.target);
      // a press already sounded by the global click (the code ran just after it): don't stack another tick on it
      if ((name === 'click' || name === 'pop' || name === 'whoosh') && now - this.uiSfxAt < 140) return;
      this.uiSfxAt = now;
    }
    if (now - (this.sfxAt[name] || 0) < 55) return;
    this.sfxAt[name] = now;
    audio.sfx(name, opts);
  }
  buzz(ms = 12) { if (this.save.settings.haptics && navigator.vibrate) { try { navigator.vibrate(ms); } catch { /* not supported */ } } }
  /** A short message at the top centre, placed under the top controls and any hint so it never covers a button. */
  /** Drop the current toast at once (a tower panel opening under it, for example). */
  clearToast() { if (this.toastEl) { this.toastEl.remove(); this.toastEl = null; } }
  toast(text: string, ms = 2200, wide = false) {
    if (this.toastEl) this.toastEl.remove();
    const el = (this.toastEl = h('div', { class: 'toast' + (wide ? ' wide' : ''), role: 'status' }, text));
    this.ui.appendChild(el);
    this.sfx('ding', { vol: 0.7 });
    const box = this.ui.getBoundingClientRect();
    let top = 0;
    this.ui.querySelectorAll('.hud-tl, .hud-tr, .hint:not(.hidden)').forEach((n) => {
      const r = n.getBoundingClientRect();
      if (r.height && r.top - box.top < box.height * 0.4) top = Math.max(top, r.bottom - box.top);
    });
    el.style.top = Math.round(top + 8) + 'px';
    setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 400); }, ms);
  }
  trim(era: EraId): string { return FINISH_COLOR[equippedIn(this.save, era, 'trim')] || ERA_COLOR[era].trim; }
  crew(era: EraId): string { return FINISH_COLOR[equippedIn(this.save, era, 'crew')] || ERA_COLOR[era].crew; }

  // ── screens ────────────────────────────────────────────────────────────────
  private show(s: Screen) {
    if (this.screen) { if (this.screen.destroy) this.screen.destroy(); this.screen.el.remove(); }
    this.screen = s;
    this.ui.appendChild(s.el);
    this.resize();
  }
  home(open?: string) {
    this.battle = null;
    this.inBattle(false);
    this.show(this.makers.home(this, open));
    audio.screen(open === 'chests' ? 'chests' : open ? 'menus' : 'home');
  }
  /** The map definition a config plays on (River Camp is full length after its first win). */
  mapFor(cfg: BattleConfig): BuiltMap {
    if (cfg.mapId === 'river_camp' && (cfg.mode === 'run' || (cfg.mode === 'replay' && cleared(this.save, 'river_camp')))) return fullRiverCamp();
    return MAPS[cfg.mapId];
  }
  startBattle(cfg: BattleConfig, saved?: SavedBattle) {
    const map = this.mapFor(cfg);
    const b = new Battle(map, cfg, saved ? saved.st : undefined);
    if (saved) { b.snapshot = saved.snapshot; b.midSnapshot = saved.mid; }
    const s = this.makers.battle(this, b);
    this.battle = s;
    this.show(s);
    this.musicPhase = 'battle'; this.bossSeen = false; this.musicCheckAt = 0; this.beamAt = {}; this.killRun = 0;
    this.inBattle(true);
    // a match opens on the calm between-wave layer (or straight into the battle track when resuming mid-wave)
    audio.calm(b.st.phase !== 'wave', true);
    audio.screen('battle', MAP_ERA[cfg.mapId]);
  }
  /**
   * Marks the page while a match is being played (not on its result sheet): styles.css stops decorative looping CSS
   * animations (button shines and the like) then, since they repaint every frame and cost frame rate on phones.
   */
  private inBattle(on: boolean) { document.documentElement.classList.toggle('in-battle', on); }
  /** Battle music: the boss track while a boss is on the field or a finale is in its last waves, and back to the
   *  battle track after a retry from the results. Checked a few times a second. */
  private battleMusic(now: number) {
    const bs = this.battle;
    if (!bs || now < this.musicCheckAt) return;
    this.musicCheckAt = now + 0.25;
    const b = bs.b, st = b.st;
    const over = st.phase === 'won' || st.phase === 'lost';
    const phase = over ? 'over' : 'battle';
    if (phase !== this.musicPhase) { this.musicPhase = phase; this.inBattle(!over); if (!over) audio.screen('battle', b.map.era); }
    if (over) { audio.bossOn(false); return; }
    // calm layer between waves, battle track while a wave runs (audio blends them over 2 s and resumes each in place)
    audio.calm(st.phase === 'plan');
    let bossOut = false;
    for (const e of st.enemies) if (e.role === 'boss' && e.hp > 0) { bossOut = true; break; }
    if (bossOut && !this.bossSeen) this.sfx('boss_arrive');
    this.bossSeen = bossOut;
    const finale = b.map.slot === 'finale' && st.phase === 'wave' && st.wave >= b.totalWaves - 2;
    audio.bossOn(bossOut || finale);
  }
  /** Keep an interrupted match so Resume can pick it up (previews are never saved). */
  stash() {
    const b = this.battle;
    if (b && b.b.st.cfg.mode !== 'preview' && (b.b.st.phase === 'plan' || b.b.st.phase === 'wave')) {
      // a copy, so later saves never write a battle that has since ended
      this.save.battle = JSON.parse(JSON.stringify({ cfg: b.b.st.cfg, st: b.b.st, snapshot: b.b.snapshot, mid: b.b.midSnapshot })) as SavedBattle;
    }
    this.persist();
  }
  resumeBattle(): boolean {
    const sb = this.save.battle as SavedBattle | null;
    // v1 and v2 battles load (normalizeState fills new fields); a save whose build spots no longer match the map is dropped
    if (!sb || !sb.st || !sb.cfg || !MAPS[sb.cfg.mapId] || (sb.st.v !== 1 && sb.st.v !== 2) || !savedSitesFit(this.mapFor(sb.cfg), sb.st)) { this.save.battle = null; this.persist(); return false; }
    this.startBattle(sb.cfg, JSON.parse(JSON.stringify(sb)));
    return true;
  }

  resize() {
    this.world.resize();
    if (this.screen && this.screen.resize) this.screen.resize();
  }
  private frame(ts: number) {
    const now = ts / 1000;
    const dt = Math.min(0.1, this.last ? now - this.last : 0.016);
    this.last = now;
    if (this.world.resize() && this.screen && this.screen.resize) this.screen.resize();
    if (this.screen && this.screen.frame) this.screen.frame(now, dt);
    if (this.battle) this.battleMusic(now);
    requestAnimationFrame((x) => this.frame(x));
  }
  /** Turn simulation events into sound and effects. */
  simEvents(events: SimEvent[], now: number, quiet = false) {
    for (const e of events) {
      this.world.event(e, now);
      if (quiet) continue;
      const pan = e.x !== undefined ? Math.max(-0.8, Math.min(0.8, ((e.x - this.world.vx) / (this.world.w / this.world.scale)) * 2 - 1)) : 0;
      switch (e.type) {
        case 'shot': case 'line': if (SHOT_SFX[e.s || '']) this.sfx(SHOT_SFX[e.s!], { pan, vol: 0.7 }); break;
        case 'beam': {
          const snd = BEAM_SFX[e.s || ''], id = e.id || 0;
          if (snd && now - (this.beamAt[id] ?? -9) >= BEAM_GAP) { this.beamAt[id] = now; this.sfx(snd, { pan, vol: 0.5 }); }
          break;
        }
        case 'hit': this.sfx('hit_soft', { pan, vol: 0.5 }); break;
        case 'burst': this.sfx(e.s === 'pot' ? 'burn' : 'hit_hard', { pan, vol: 0.7 }); break;
        case 'kill': {
          this.sfx('poof', { pan, vol: e.s === 'boss' ? 1 : 0.6, size: e.s === 'boss' ? 2 : e.s === 'heavy' || e.s === 'guard' ? 1 : 0, water: this.world.lastKillBoat });
          // a run of defeats close together climbs the pentatonic scale, one soft step per defeat
          this.killRun = now - this.killAt < 0.6 ? this.killRun + 1 : 0; this.killAt = now;
          if (this.killRun >= 2) this.sfx('combo', { pitch: this.killRun - 2, pan: pan * 0.5, vol: 0.65 });
          break;
        }
        case 'leak': this.sfx('leak'); this.sfx('gate_hit'); this.buzz(40); break;
        case 'place': this.sfx('place', { material: e.s as SfxOpts['material'] }); break;
        case 'upgrade': this.sfx('upgrade'); break;
        case 'final': this.sfx('final'); break;
        case 'sell': this.sfx('sell'); break;
        case 'undo': this.sfx('undo'); break;
        case 'link': this.sfx('link'); break;
        case 'block': this.sfx('block', { pan, vol: 0.6 }); break;
        case 'stun': case 'snare': this.sfx('stun', { pan, vol: 0.5 }); break;
        case 'boss_call': case 'boss_split': this.sfx('horn'); break;
        case 'tide': case 'detour': this.sfx('bell', { vol: 0.6 }); break;
        case 'project': this.sfx('project'); break;
        case 'wave_start': this.sfx('wave_start'); break;
        case 'wave_clear': this.killRun = 0; this.sfx('wave_clear'); if (e.a) setTimeout(() => this.sfx('coin', { vol: 0.6 }), 260); break;
        case 'boost': case 'runner': this.sfx('coin', { pan, vol: 0.4 }); break;
        case 'early': this.sfx('coin'); break;
        case 'newRole': this.sfx('bell', { vol: 0.45 }); break;
      }
    }
  }
  text = t;
  /** Test hook: what the audio is doing (music cue, sting, samples loaded, recent decisions). */
  audioDebug = audioDebug;
  audioSeekEnd = audioSeekEnd;
  audioSfxMeter = audioSfxMeter;
}
export { DT };
