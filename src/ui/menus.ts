// Towers, Chests, Challenges, Settings and Timeline panels shown over the valley.
import type { EraId, Role, Tier } from '../types';
import { ERA_ORDER } from '../types';
import { audio } from '../audio';
import { ENEMY, ERAS, ITEM, itemsOfEra } from '../data/eras';
import { TEST, WEEKLIES, featuredWeekly, previewConfig, testConfig, weeklyConfig } from '../data/challenges';
import { TOWER } from '../data/towers';
import { MAPS } from '../data/maps';
import {
  Pending, Save, chestOdds, chestSources, cleared, equip, eraIsNew, eraOpen, eraseSave, eraStars, hasBadge, hasBanner, interruptedReveal, isEquipped, isPick,
  liveRandom, markViewed, newSave, openChest, runsOpen, startRun, unowned, equipOn, skinOf, skinsFor,
} from '../meta/save';
import { bgPath, spriteEl, spriteRect, image, towerSprite } from '../render/assets';
import { skinPreview } from '../render/skinart';
import { ERA_LANDMARK, ERA_NAME, ROLE_TEXT, finalLine, finalName, itemName, itemPlace, mapName, t, towerLine, towerName } from '../strings';
import { roleBadges } from '../sim/battle';
import { TIER_COLOR, chestSVG, playReveal, tierSymbol } from './chestart';
import { altBoss, badgeIcons, btn, clear, foeName, h, icon, roleChip, roleTag, scrollTabs, setSkin, showOnTab, towerRoles } from './dom';
import type { HomeScreen } from './home';
import { deltaChips } from './battle';
import { TOURS, TourId, queueTour, tourSeen } from './tour';

/** A menu page: back button, the title ribbon with one line saying what the page is for, then the scrolling body.
 *  The page carries a soft drift of era-coloured motes behind its content (CSS only, off with reduced motion). */
function page(home: HomeScreen, title: string, cls: string, head: (Node | null)[], body: Node[], sub?: string, ic?: string): HTMLElement {
  // re-rendering the same page (a tab tap) must not replay the page's slide-in
  const same = cls.split(' ')[0], again = !!home.host.querySelector(':scope > .page.' + same + ':not(.out)');
  const keep = again ? (home.host.querySelector(':scope > .page .page-body') as HTMLElement | null)?.scrollTop || 0 : 0;
  clear(home.host);
  const el = h('div', { class: 'page ' + cls + (again ? ' again' : '') },
    h('i', { class: 'page-motes', 'aria-hidden': 'true' }),
    h('div', { class: 'page-head' }, btn(null, 'round small', () => home.close(), 'back', { 'aria-label': t('back') }),
      h('div', { class: 'page-title' }, ic ? h('span', { class: 'pt-emblem', 'aria-hidden': 'true' }, icon(ic, 22)) : null,
        h('div', { class: 'pt-text' }, h('h2', null, title), sub ? h('small', { class: 'page-sub' }, sub) : null)), ...head),
    h('div', { class: 'page-body' }, ...body));
  home.host.append(el);
  showOnTab(el);
  if (keep) (el.querySelector('.page-body') as HTMLElement).scrollTop = keep;
  return el;
}
/** A one-time first-visit hint on a page, pointing at the control it explains. */
function firstHint(home: HomeScreen, id: 'pg_towers' | 'pg_challenges' | 'pg_timeline', sel: string) {
  setTimeout(() => { if (home.host.querySelector(sel)) home.tips.show({ id, anchor: () => home.host.querySelector(sel) }); }, 420);
}
function eraTabs(s: Save, cur: EraId, pick: (e: EraId) => void, note?: (e: EraId) => string): HTMLElement {
  return scrollTabs(h('div', { class: 'tabs era-tabs', role: 'tablist' }, ERA_ORDER.map((e) => h('button', { class: 'tab' + (e === cur ? ' on' : '') + (eraOpen(s, e) ? '' : ' dim'), type: 'button', role: 'tab', 'aria-selected': String(e === cur), 'data-era': e, onclick: () => pick(e) }, eraOpen(s, e) ? null : icon('lock', 12), ERA_NAME[e],
    eraIsNew(s, e) ? h('span', { class: 'new-tag' }, t('tl.new')) : null, note && note(e) ? h('i', { class: 'badge' }, note(e)) : null))));
}

// ── Towers ───────────────────────────────────────────────────────────────────
export function openTowers(home: HomeScreen, era?: EraId) {
  const app = home.app, s = app.save;
  const cur = era && ERAS[era] ? era : home.era;
  const e = ERAS[cur];
  setSkin(cur);
  const lockedBy = (id: string) => { const d = TOWER[id]; if (d.slot <= 1) return ERA_ORDER.indexOf(cur) ? ERAS[ERA_ORDER[ERA_ORDER.indexOf(cur) - 1]].maps[4] : ''; return d.slot === 3 ? e.maps[1] : e.maps[0]; };
  const cards = [...e.towers, e.support].map((id) => {
    const d = TOWER[id], has = s.towers.includes(id);
    const finals = d.finals.map((f, i) => h('div', { class: 'final-row' + (s.proofs[f.id] ? ' used' : '') }, spriteEl(id + (i ? '_b' : '_a'), 46, 42), h('span', null, h('b', null, finalName(id, i)), h('small', null, finalLine(id, i))), h('em', { title: t(s.proofs[f.id] ? 'tw.used' : 'tw.notYet') }, s.proofs[f.id] ? icon('check', 16) : null)));
    const acts = h('div', { class: 'row wrap' }, btn(t('tryTower'), 'ghost', () => app.startBattle(previewConfig(id, (Date.now() & 0xffff) | 1)), 'eye'));
    if (d.kind !== 'support') {
      if (s.tests[id]) acts.append(h('span', { class: 'tag gold' }, icon('challenges', 14), t('tw.mastery')));
      else if (has && hasBanner(s, id)) acts.append(btn(t('towerTest'), 'primary', () => app.startBattle(testConfig(id, (Date.now() & 0xffff) | 1)), 'challenges'));
      if (hasBanner(s, id)) acts.append(h('span', { class: 'tag' }, icon('flag', 14), t('tw.banner')));
      acts.append(btn(s.goal === id ? t('pinned') : t('pin'), 'ghost' + (s.goal === id ? ' on' : ''), () => { s.goal = s.goal === id ? '' : id; app.persist(); openTowers(home, cur); }, 'pin'));
    }
    return h('article', { class: 'tcard' + (has ? '' : ' locked') },
      h('div', { class: 'tcard-top' }, spriteEl(id, 84, 78), h('div', null, h('h3', null, towerName(id)), h('span', { class: 'rtags' }, towerRoles(id).map((r) => roleTag(r))), h('p', null, towerLine(id)), h('span', { class: 'card-cost' }, icon('supplies', 13), String(d.cost)),
        has ? null : h('small', { class: 'lockline' }, icon('lock', 12), lockedBy(id) ? t('tw.lockedBy', { name: mapName(lockedBy(id)) }) : t('locked')))),
      finals.length ? h('div', { class: 'finals' }, finals) : null,
      d.kind !== 'support' && !hasBanner(s, id) ? h('small', { class: 'muted' }, t('tw.testNeedsBanner')) : null,
      acts);
  });
  page(home, t('tw.title'), 'towers', [btn(t('nav.guide'), 'ghost head-b', () => openGuide(home, cur), 'book')], [eraTabs(s, cur, (x) => openTowers(home, x)), h('div', { class: 'tgrid' }, cards)], t('pg.towers'), 'towers');
  firstHint(home, 'pg_towers', '.tcard:not(.locked) .btn.ghost');
}

// ── Chests ───────────────────────────────────────────────────────────────────
/** A skin on the first tower it fits, live (animated while on screen). */
function itemArt(id: string, w: number, hgt: number): HTMLElement { return skinPreview(ITEM[id].towers[0], id, w, hgt); }
function miniature(id: string): HTMLElement {
  const cv = skinPreview(ITEM[id].towers[0], id, 480, 360);
  cv.style.cssText = 'width:100%;height:100%;object-fit:contain;display:block';
  return cv;
}
const TIER_FX: Record<Tier, string> = { common: 'sk.d.common', rare: 'sk.d.rare', epic: 'sk.d.epic', legendary: 'sk.d.legendary' };
/** Tower Skins: every tower of an age with the skin it wears; tap a skin to wear it on that tower. */
function openLoadout(home: HomeScreen, cur: EraId, done: () => void) {
  const app = home.app, s = app.save, e = ERAS[cur];
  const body = h('div', { class: 'col lo-list' });
  const sheet = h('div', { class: 'overlay center', onclick: (ev: Event) => { if (ev.target === sheet) { sheet.remove(); done(); } } }, h('div', { class: 'sheet loadout', role: 'dialog' },
    h('div', { class: 'sheet-title' }, t('sk.loadout'), h('small', null, t('sk.pick'))), body, h('div', { class: 'row end' }, btn(t('close'), 'primary', () => { sheet.remove(); done(); }, 'check'))));
  const paint = () => {
    clear(body);
    for (const tw of [...e.towers, e.support]) {
      const worn = skinOf(s, tw), owned = skinsFor(s, tw);
      const opt = (id: string) => h('button', { class: 'lo-opt t-' + (id ? ITEM[id].tier : 'plain') + (worn === id ? ' on' : ''), type: 'button', title: id ? itemName(cur, ITEM[id].index) : t('sk.plain'), onclick: () => { equipOn(s, tw, id); app.persist(); app.sfx('equip'); paint(); } },
        skinPreview(tw, id, 52, 52, 2, true), h('small', null, id ? itemName(cur, ITEM[id].index) : t('sk.plain')));
      body.append(h('div', { class: 'lo-row t-' + (worn ? ITEM[worn].tier : 'plain') },
        h('div', { class: 'lo-big' }, skinPreview(tw, worn, 104, 96)),
        h('div', { class: 'lo-info' }, h('b', null, towerName(tw)), h('small', null, worn ? itemName(cur, ITEM[worn].index) : t('sk.plain')),
          h('div', { class: 'lo-opts' }, opt(''), owned.map((i) => opt(i.id))))));
    }
  };
  paint();
  home.host.append(sheet);
}
const ERA_MAT: Partial<Record<EraId, 'wood' | 'clay' | 'stone' | 'iron' | 'steel' | 'tech'>> = { stone: 'stone', bronze: 'clay', ancient: 'stone', norse: 'iron', middle: 'iron', renaissance: 'wood', sail: 'wood', steam: 'steel', modern: 'steel', jazz: 'iron', future: 'tech' };
const TIER_SFX: Record<Tier, 'chest_common' | 'chest_rare' | 'chest_epic' | 'chest_legend'> = { common: 'chest_common', rare: 'chest_rare', epic: 'chest_epic', legendary: 'chest_legend' };

export function openChests(home: HomeScreen, era?: EraId, autoOpen = false) {
  const app = home.app, s = app.save;
  const interrupted = interruptedReveal(s);
  const cur: EraId = interrupted ? interrupted.era : era && ERAS[era] ? era : ERA_ORDER.find((x) => s.chests[x].unopened > 0) || home.era;
  const c = s.chests[cur];
  const items = itemsOfEra(cur);
  setSkin(cur);
  let busy = false;
  audio.playMusic('chests');
  const again = () => openChests(home, cur);

  const reveal = (p: Pending, then: () => void) => {
    const it = ITEM[p.item];
    const host = h('div', { class: 'reveal-host' });
    app.ui.append(host);
    audio.duck(2.2);
    const ctl = playReveal(host, {
      era: cur, tier: it.tier, miniature: miniature(it.id), itemName: itemName(cur, it.index), tierName: t(it.tier), destination: itemPlace(cur, it.index) + '. ' + t(TIER_FX[it.tier]),
      labels: { skip: t('skip'), equip: t('equip'), later: t('later') }, reducedMotion: s.settings.reduced,
      onBeat: (beat) => {
        if (beat === 'drop') app.sfx('place', { vol: 1.15, material: ERA_MAT[cur] || 'wood' });
        else if (beat.startsWith('esc')) { const i = parseInt(beat.slice(3), 10); if (i >= 3) app.sfx('ding'); else app.sfx('chest_wave', { pitch: i }); }
        else if (beat === 'clasp') app.sfx('chest_clasp'); else if (beat === 'lid') app.sfx('chest_lid'); else if (beat === 'tile') app.sfx('chest_tile');
        else if (beat.startsWith('wave')) app.sfx('chest_wave', { pitch: parseInt(beat.slice(4), 10) - 1 }); else if (beat === 'tier') app.sfx(TIER_SFX[it.tier]);
      },
      onChoice: (choice) => { if (choice === 'equip') { equip(s, it.id); app.sfx('equip'); } markViewed(s, cur); ctl.destroy(); host.remove(); busy = false; then(); },
    });
  };
  const pickSheet = (then: () => void) => {
    let chosen = c.pin && unowned(s, cur).some((i) => i.id === c.pin) ? c.pin : '';
    const grid = h('div', { class: 'pick-grid' });
    const confirm = btn(t('choose'), 'primary big', () => { if (!chosen) { app.sfx('invalid'); app.toast(t('pickAny')); return; } const p = openChest(s, cur, liveRandom, chosen); if (p) { sheet.remove(); reveal(p, then); } }, 'check');
    const prev = h('div', { class: 'pick-prev' });
    const paint = () => {
      clear(grid); clear(prev);
      for (const it of unowned(s, cur)) grid.append(h('button', { class: 'tile t-' + it.tier + (chosen === it.id ? ' on' : '') + (c.pin === it.id ? ' pinned' : ''), type: 'button', onclick: () => { chosen = it.id; app.sfx('tap'); paint(); } }, itemArt(it.id, 60, 52), h('small', null, itemName(cur, it.index))));
      if (chosen) { const it = ITEM[chosen]; prev.className = 'pick-prev has t-' + it.tier; prev.style.setProperty('--tc', TIER_COLOR[it.tier]); prev.append(h('span', { class: 'pp-tier' }, tierSymbol(it.tier, 18), t(it.tier)), h('div', { class: 'pp-art' }, itemArt(chosen, 150, 130)), h('b', null, itemName(cur, it.index)), h('small', null, itemPlace(cur, it.index))); }
      else { prev.className = 'pick-prev'; prev.append(h('div', { class: 'pp-empty' }, h('span', { class: 'pp-q' }, '?'), h('p', null, t('pickAny')))); }
      confirm.classList.toggle('poor', !chosen);
    };
    const sheet = h('div', { class: 'overlay center' }, h('div', { class: 'sheet pick', role: 'dialog' }, h('div', { class: 'sheet-title' }, t('yourPick'), h('small', null, t('pickAny'))), h('div', { class: 'pick-cols' }, grid, prev), h('div', { class: 'row end' }, btn(t('later'), 'ghost', () => { sheet.remove(); busy = false; again(); }), confirm)));
    home.host.append(sheet);
    paint();
  };
  const openOne = (then: () => void) => {
    if (busy) return; // lock repeat taps
    busy = true;
    if (c.pending && !c.pending.viewed) { reveal(c.pending, then); return; }
    if (c.unopened <= 0) { busy = false; return; }
    if (isPick(s, cur)) { pickSheet(then); return; }
    const p = openChest(s, cur, liveRandom);
    if (p) reveal(p, then); else busy = false;
  };
  const openAll = () => {
    if (busy) return;
    const got: string[] = [];
    while (c.unopened > 0 && !isPick(s, cur)) { const p = openChest(s, cur, liveRandom); if (!p) break; got.push(p.item); markViewed(s, cur); }
    app.sfx('chest_lid');
    const sheet = h('div', { class: 'overlay center' }, h('div', { class: 'sheet pick', role: 'dialog' }, h('div', { class: 'sheet-title' }, t('summary'), h('small', null, t('youFound'))),
      h('div', { class: 'pick-grid' }, got.map((id) => h('button', { class: 'tile t-' + ITEM[id].tier, type: 'button', onclick: (ev: Event) => { equip(s, id, !isEquipped(s, id)); app.persist(); (ev.currentTarget as HTMLElement).classList.toggle('on', isEquipped(s, id)); app.sfx('equip'); } }, itemArt(id, 60, 52), h('small', null, itemName(cur, ITEM[id].index)), h('em', null, t('equip'))))),
      h('div', { class: 'row end' }, btn(c.unopened > 0 ? t('yourPick') : t('ok'), 'primary big', () => { sheet.remove(); if (c.unopened > 0) openOne(again); else again(); }, 'check'))));
    home.host.append(sheet);
  };
  const showOdds = () => {
    const rows = chestOdds(s, cur);
    const body = c.owned.length >= 12 ? [h('p', null, t('allCollected'))] : isPick(s, cur) ? [h('p', null, t('oddsPick')), h('p', { class: 'muted' }, t('pickAny'))] : rows.length === 1 && rows[0].items.length === 1 ? [h('p', null, t('oddsLast'))]
      : rows.map((r) => h('div', { class: 'odds-row t-' + r.tier }, tierSymbol(r.tier, 26), h('b', null, t(r.tier)), h('span', { class: 'num' }, (r.p * 100).toFixed(1) + '%'), h('small', null, r.items.map((id) => itemName(cur, ITEM[id].index)).join(', ') + ' · ' + (r.each * 100).toFixed(2) + '% ' + 'each')));
    const sheet = h('div', { class: 'overlay center', onclick: (ev: Event) => { if (ev.target === sheet) sheet.remove(); } }, h('div', { class: 'sheet', role: 'dialog' }, h('div', { class: 'sheet-title' }, t('odds'), h('small', null, t('oddsNote'))), h('div', { class: 'col' }, body), h('div', { class: 'row end' }, btn(t('close'), 'ghost', () => sheet.remove()))));
    home.host.append(sheet);
  };
  const detail = (id: string) => {
    const it = ITEM[id], own = c.owned.includes(id);
    const sheet = h('div', { class: 'overlay center', onclick: (ev: Event) => { if (ev.target === sheet) sheet.remove(); } }, h('div', { class: 'sheet item', role: 'dialog' },
      h('div', { class: 'item-art t-' + it.tier + (own ? '' : ' missing') }, itemArt(id, 170, 150)),
      h('div', { class: 'col' }, h('div', { class: 'sheet-title' }, itemName(cur, it.index), h('small', { style: 'color:' + TIER_COLOR[it.tier] }, t(it.tier))), h('small', { class: 'label' }, t('ch.where')), h('p', null, itemPlace(cur, it.index)), h('p', { class: 'muted fx-line' }, t(TIER_FX[it.tier])), h('div', { class: 'fits' }, it.towers.map((tw) => h('div', { class: 'fit' }, skinPreview(tw, id, 78, 72), h('small', null, towerName(tw))))),
        h('div', { class: 'row wrap' },
          own ? btn(isEquipped(s, id) ? t('unequip') : t('equip'), 'primary', () => { equip(s, id, !isEquipped(s, id)); app.persist(); app.sfx('equip'); sheet.remove(); again(); }, 'check') : null,
          own ? btn(t('ch.replayAnim'), 'ghost', () => { sheet.remove(); busy = true; reveal({ n: 0, item: id, viewed: true }, again); }, 'play') : btn(c.pin === id ? t('unpin') : t('pin'), 'ghost', () => { c.pin = c.pin === id ? '' : id; app.persist(); sheet.remove(); again(); }, 'pin'),
          btn(t('close'), 'ghost', () => sheet.remove())))));
    home.host.append(sheet);
  };
  const nextSource = chestSources(s, cur).find((x) => !x.done);
  const goal = c.owned.length + c.unopened >= 12 ? (c.owned.length >= 12 ? t('ch.onDisplay') : '') : !nextSource ? t('ch.goalReplay')
    : nextSource.kind === 'map' ? t('ch.goalMap', { name: mapName(nextSource.ref) }) : nextSource.kind === 'test' ? t('ch.goalTest', { name: towerName(nextSource.ref) }) : nextSource.kind === 'other' ? t('ch.goalOther') : nextSource.kind === 'run' ? t('ch.goalRun') : t('ch.goalStars');
  const chest = h('div', { class: 'chest-box' + (c.unopened ? ' ready' : '') }, chestSVG(cur, c.owned.length >= 12 ? 'open' : 'closed'));
  const left = h('div', { class: 'chest-left' + (c.unopened ? ' is-ready' : '') }, h('div', { class: 'chest-stage', 'aria-hidden': 'true' }, h('i', { class: 'cs-spot' }), h('i', { class: 'cs-rays' }), h('i', { class: 'cs-motes' }, [0, 1, 2, 3, 4, 5, 6, 7].map((i) => h('b', { style: `--i:${i}` }))), h('i', { class: 'cs-ped' }, h('i', { class: 'cs-ring' })), chest),
    h('b', { class: 'chest-count' }, c.unopened ? t('ready', { n: c.unopened }) : t('ch.empty')),
    h('div', { class: 'col' },
      btn(isPick(s, cur) && c.unopened ? t('yourPick') : t('openChest'), 'primary big' + (c.unopened || (c.pending && !c.pending.viewed) ? '' : ' poor'), () => { if (!c.unopened && !(c.pending && !c.pending.viewed)) { app.sfx('invalid'); app.toast(t('why.noChest') + (goal ? ' ' + goal : ''), 2600, true); return; } openOne(again); }, 'chests', { id: 'open-chest' }),
      h('div', { class: 'chest-sub' + (c.unopened > 1 ? '' : ' one') }, c.unopened > 1 ? btn(t('openAll'), 'ghost', openAll, 'chests') : null,
        btn(t('sk.loadout'), 'ghost', () => openLoadout(home, cur, again), 'towers'), btn(t('seeOdds'), 'ghost', showOdds, 'eye'))),
    hasBadge(s, cur) && c.owned.length + c.unopened < 12 ? h('div', { class: 'track', title: t('ch.replayTrack') }, [0, 1, 2].map((i) => { const w = icon('wave', 22); w.classList.add(i < c.replay ? 'on' : 'off'); return w; }), h('small', null, t('nextChestIn', { n: 3 - c.replay }))) : null,
    h('small', { class: 'muted' }, goal));
  const grid = h('div', { class: 'coll' }, h('div', { class: 'coll-head' }, h('b', null, t('collection')), h('span', { class: 'coll-meter', title: t('nOfTwelve', { n: c.owned.length }) }, h('span', { class: 'coll-bar' }, h('i', { style: `width:${Math.round((c.owned.length / 12) * 100)}%` })), h('small', null, t('nOfTwelve', { n: c.owned.length })))),
    c.owned.length ? null : h('p', { class: 'empty-note' }, icon('info', 16), t('empty.coll')),
    h('div', { class: 'coll-grid' }, items.map((it) => { const own = c.owned.includes(it.id); return h('button', { class: 'tile t-' + it.tier + (own ? '' : ' missing') + (isEquipped(s, it.id) ? ' on' : '') + (c.pin === it.id ? ' pinned' : ''), type: 'button', onclick: () => detail(it.id) }, h('i', { class: 'tile-tier', 'aria-hidden': 'true' }, tierSymbol(it.tier, 14)), itemArt(it.id, 64, 56), h('small', null, itemName(cur, it.index)), c.pin === it.id ? icon('pin', 14) : null); })));
  page(home, t('ch.title'), 'chests', [], [eraTabs(s, cur, (x) => openChests(home, x), (x) => (s.chests[x].unopened ? String(s.chests[x].unopened) : '')), h('div', { class: 'chest-cols' }, left, grid)], t('pg.chests'), 'chests');
  if (interrupted || autoOpen) setTimeout(() => openOne(again), 50);
}

// ── Field Guide ──────────────────────────────────────────────────────────────
const FOES: Role[] = ['runner', 'scout', 'guard', 'heavy', 'courier', 'boss'];
/** How to play, then every tower of an age (painted, name, role, what it does) and its enemies (painted, the age's
 *  name for them, badges, how to stop them). Reached from the book button on the valley and from the Towers page. */
let guideTab = 'play';
export function openGuide(home: HomeScreen, era?: EraId, tab?: string) {
  const app = home.app, s = app.save;
  if (tab) guideTab = tab;
  const cur = era && ERAS[era] ? era : home.era;
  const e = ERAS[cur];
  setSkin(cur);
  const sec = (ic: string, label: string, ...kids: (Node | null)[]) => h('section', { class: 'gd-sec' }, h('small', { class: 'label' }, icon(ic, 14), label), ...kids);
  const how: [string, string][] = [['towers', 'guide.h.build'], ['play', 'guide.h.wave'], ['up', 'guide.h.upgrade'], ['sell', 'guide.h.sell'], ['gate', 'guide.h.gate'], ['flag', 'guide.h.project'], ['star', 'guide.h.stars'], ['info', 'guide.h.hold']];
  const tours = (Object.keys(TOURS) as TourId[]).map((id) => h('button', { class: 'gd-tour', type: 'button', onclick: () => { if (id === 'valley') home.runTour('valley'); else { queueTour(id); app.startBattle(previewConfig('sling', (Date.now() & 0xffff) | 1)); } } },
    h('span', { class: 'gd-tour-ic' }, icon(TOURS[id].ic, 22)), h('span', { class: 'gd-tour-t' }, h('b', null, TOURS[id].name), h('small', null, TOURS[id].blurb + (tourSeen(app, id) ? '' : ' New!'))), h('span', { class: 'gd-tour-go' }, icon('play', 16), 'Replay')));
  const ids = [...e.towers, e.support];
  const towers = ids.map((id) => {
    const d = TOWER[id], has = s.towers.includes(id);
    return h('article', { class: 'gd-card' + (has ? '' : ' locked') },
      h('div', { class: 'gd-art' }, spriteEl(id, 70, 66)),
      h('div', { class: 'gd-text' }, h('b', null, towerName(id)), h('span', { class: 'rtags' }, towerRoles(id).map((r) => roleTag(r))), h('p', null, towerLine(id)),
        h('span', { class: 'gd-meta' }, h('span', { class: 'card-cost' }, icon('supplies', 13), String(d.cost)), has ? null : h('span', { class: 'tag' }, icon('lock', 11), t('guide.locked'))),
        d.finals.length ? h('small', null, t('guide.finals') + ': ' + finalName(id, 0) + ' · ' + finalName(id, 1)) : null));
  });
  // upgrades: what each step changes, before -> after, with the sprite of every stage
  const ups = ids.filter((id) => TOWER[id].kind !== 'support').map((id) => {
    const d = TOWER[id];
    const stage = (spr: string, label: string, cost?: number) => h('span', { class: 'gd-stage' }, spriteEl(spr, 44, 40), h('small', null, label, cost ? h('em', null, icon('supplies', 11), String(cost)) : null));
    return h('article', { class: 'gd-up' },
      h('b', null, towerName(id)),
      h('div', { class: 'gd-up-row' }, stage(towerSprite(id, 0, -1), 'Level 1'), h('i', { class: 'gd-arrow' }, icon('up', 14)), stage(towerSprite(id, 1, -1), 'Level 2', d.upCost), deltaChips(id, 0, -1, 1, -1, 4)),
      h('div', { class: 'gd-up-row two' }, [0, 1].map((br) => h('div', { class: 'gd-final ' + (br ? 'fb' : 'fa') }, stage(towerSprite(id, 2, br), finalName(id, br), d.finalCost), h('small', null, finalLine(id, br)), deltaChips(id, 1, -1, 2, br, 3)))));
  });
  const fin = MAPS[e.maps[e.maps.length - 1]], rule = fin ? fin.rule : undefined; // the age's only story boss is on its finale
  const foes = FOES.map((r) => {
    const bd = roleBadges(r), leak = ENEMY[r].leak;
    return h('article', { class: 'gd-card gd-foe' },
      h('div', { class: 'gd-art' }, roleChip(r, cur, r === 'boss' ? 66 : 56, r === 'boss' && altBoss(rule))),
      h('div', { class: 'gd-text' }, h('b', null, foeName(cur, r, rule)),
        h('span', { class: 'gd-meta' }, bd.map((x) => h('span', { class: 'tag' }, badgeIcons([x], 12), t('badge.' + x))), h('span', { class: 'tag' }, icon('gate', 12), t('guide.costsGate', { n: leak }))),
        h('p', null, ROLE_TEXT[r] ? ROLE_TEXT[r][2] : '')));
  });
  const ages = ERA_ORDER.map((x) => h('article', { class: 'gd-card gd-age' + (eraOpen(s, x) ? '' : ' locked') },
    h('div', { class: 'gd-art' }, icon(eraOpen(s, x) ? 'timeline' : 'lock', 28)),
    h('div', { class: 'gd-text' }, h('b', null, ERA_NAME[x]), h('small', null, ERAS[x].year + ' · 5 maps'),
      h('p', null, [...ERAS[x].towers, ERAS[x].support].map((id) => towerName(id)).join(', ')),
      h('small', null, eraStars(s, x) + '/15 ' + t('stars').toLowerCase()))));
  const skinRows = (['common', 'rare', 'epic', 'legendary'] as const).map((r) => h('div', { class: 'gd-step gd-skin ' + r }, icon('chests', 18), h('span', null, h('b', null, r[0].toUpperCase() + r.slice(1)), ' ', t('sk.d.' + r))));
  const tabs: [string, string, string][] = [['play', 'How to play', 'info'], ['towers', t('guide.towers'), 'towers'], ['ups', 'Upgrades', 'up'], ['foes', t('guide.enemies'), 'skull'], ['ages', 'Ages', 'timeline'], ['skins', 'Chests & skins', 'chests']];
  const tabBar = scrollTabs(h('div', { class: 'tabs gd-tabs', role: 'tablist' }, tabs.map(([id, label, ic]) => h('button', { class: 'tab' + (guideTab === id ? ' on' : ''), type: 'button', role: 'tab', 'aria-selected': String(guideTab === id), onclick: () => openGuide(home, cur, id) }, icon(ic, 15), label))));
  const eraBar = ['towers', 'ups', 'foes'].includes(guideTab) ? eraTabs(s, cur, (x) => openGuide(home, x)) : null;
  const body: Node[] = [tabBar];
  if (eraBar) body.push(eraBar);
  if (guideTab === 'play') body.push(sec('info', t('guide.how'), h('div', { class: 'gd-how' }, how.map(([ic, k], i) => h('div', { class: 'gd-step' }, h('b', { class: 'gd-num' }, String(i + 1)), icon(ic, 18), h('span', null, t(k)))))), sec('book', 'Guided tours', h('div', { class: 'gd-tours' }, tours)));
  else if (guideTab === 'towers') body.push(sec('towers', t('guide.towers') + ' · ' + ERA_NAME[cur], h('div', { class: 'gd-grid' }, towers)));
  else if (guideTab === 'ups') body.push(sec('up', 'Upgrades · ' + ERA_NAME[cur], h('p', { class: 'muted' }, 'Upgrade a tower once, then pick one of two final upgrades. Green numbers show what improves.'), h('div', { class: 'gd-grid gd-ups' }, ups)));
  else if (guideTab === 'foes') body.push(sec('skull', t('guide.enemies') + ' · ' + ERA_NAME[cur], h('div', { class: 'gd-grid' }, foes), h('small', { class: 'muted' }, t('guide.boat'))));
  else if (guideTab === 'ages') body.push(sec('timeline', 'Ages', h('p', { class: 'muted' }, 'Each age has its own towers, enemies and five maps. Win maps for stars to open the next age.'), h('div', { class: 'gd-grid' }, ages)));
  else body.push(sec('chests', 'Chests & skins', h('p', { class: 'muted' }, 'Winning maps and passing tests earns chests. Each chest holds a tower skin. Skins only change looks, never power. Wear them from the Towers page.'), h('div', { class: 'gd-how' }, skinRows)));
  page(home, t('guide.title'), 'guide', [btn(t('nav.settings'), 'ghost head-b', () => home.open('settings'), 'settings')], body, 'Help and how to play', 'book');
}

// ── Challenges ───────────────────────────────────────────────────────────────
let challengeTab = 'tests';
let runPick: string[] = [];
export function openChallenges(home: HomeScreen, tab?: string) {
  const app = home.app, s = app.save;
  if (tab) challengeTab = tab;
  const seed = () => (Date.now() & 0xffff) | 1;
  const tabs = h('div', { class: 'tabs cl-tabs' }, [['tests', t('cl.tests'), 'towers'], ['runs', t('cl.runs'), 'flag'], ['weekly', t('weekly'), 'star']].map(([id, label, ic]) => h('button', { class: 'tab' + (challengeTab === id ? ' on' : ''), type: 'button', role: 'tab', 'aria-selected': String(challengeTab === id), onclick: () => openChallenges(home, id) }, icon(ic, 16), label)));
  const intro = h('p', { class: 'page-intro' }, icon('info', 16), t(challengeTab === 'tests' ? 'pg.tests' : challengeTab === 'runs' ? 'pg.runs' : 'pg.weekly'));
  let body: Node;
  if (challengeTab === 'tests') {
    // playable tests get a full row; the locked ones of an age fold into one line with their towers in a small stack
    body = h('div', { class: 'list' }, ERA_ORDER.filter((e) => eraOpen(s, e)).flatMap((e) => {
      const ids = ERAS[e].towers, isOpen = (id: string) => s.towers.includes(id) && hasBanner(s, id);
      const shut = ids.filter((id) => !isOpen(id));
      const rows: Node[] = ids.filter(isOpen).map((id) => {
        const tt = TEST[id];
        return h('div', { class: 'lrow' + (s.tests[id] ? ' done' : ' ready') }, spriteEl(id, 50, 46), h('span', null, h('b', null, towerName(id)), h('small', null, mapName(tt.map) + ' · ' + t('cl.budget', { n: tt.budget }))),
          s.tests[id] ? h('span', { class: 'tag gold' }, icon('check', 14), t('cl.solved')) : null,
          btn(s.tests[id] ? t('replay') : t('play'), s.tests[id] ? 'ghost' : 'primary', () => app.startBattle(testConfig(id, seed())), 'play'));
      });
      if (shut.length) rows.push(h('div', { class: 'lrow locked-group' }, h('span', { class: 'lg-stack' }, shut.map((id) => spriteEl(id, 34, 30))),
        h('span', null, h('b', null, t('cl.groupN', { n: shut.length })), h('small', null, shut.map(towerName).join(' · '))),
        h('small', { class: 'muted' }, icon('lock', 12), shut.every((id) => s.towers.includes(id)) ? t('cl.groupBanner') : t('cl.groupTower'))));
      return [h('h3', null, ERA_NAME[e]), ...rows];
    }));
    if (!(body as HTMLElement).querySelector('.lrow.ready, .lrow.done')) (body as HTMLElement).prepend(h('p', { class: 'empty-note' }, icon('lock', 16), t('empty.tests')));
  } else if (challengeTab === 'runs') {
    if (!runsOpen(s)) body = h('p', { class: 'empty' }, icon('lock', 18), t('cl.runLocked'));
    else {
      const eras = ERA_ORDER.filter((e) => hasBadge(s, e));
      const era = eras.includes(home.era) ? home.era : eras[0];
      const e = ERAS[era], rec = s.runs[era];
      runPick = runPick.filter((m) => e.maps.includes(m));
      const run = s.run;
      const startLeg = () => { const r = s.run!; app.startBattle({ mapId: r.maps[r.leg], mode: 'run', seed: seed(), roster: [...ERAS[r.era].towers, ERAS[r.era].support], boons: r.boons.slice(-1), noProject: r.maps[r.leg] === 'river_camp', leg: r.leg }); };
      body = h('div', { class: 'list' },
        run ? h('div', { class: 'lrow' }, icon('challenges', 22), h('span', null, h('b', null, ERA_NAME[run.era] + ' · ' + t('cl.runLeg', { a: run.leg + 1 })), h('small', null, run.maps.map(mapName).join(' → '))), btn(t('resume'), 'primary', startLeg, 'play'), btn(t('close'), 'ghost', () => { s.run = null; app.persist(); openChallenges(home); })) : null,
        h('div', { class: 'tabs' }, eras.map((x) => h('button', { class: 'tab' + (x === era ? ' on' : ''), type: 'button', onclick: () => { home.setEra(x); openChallenges(home); } }, ERA_NAME[x]))),
        h('p', { class: 'muted' }, t('cl.runPick')),
        h('div', { class: 'chips' }, e.maps.slice(0, 4).map((m) => h('button', { class: 'chip pickable' + (runPick.includes(m) ? ' on' : '') + (cleared(s, m) ? '' : ' dim'), type: 'button', onclick: () => { if (!cleared(s, m)) return; runPick = runPick.includes(m) ? runPick.filter((x) => x !== m) : [...runPick, m].slice(-2); openChallenges(home); } }, h('b', null, mapName(m)))), h('span', { class: 'chip on' }, icon('flag', 14), h('b', null, mapName(e.maps[4])))),
        h('div', { class: 'row' }, btn(t('cl.runStart'), 'primary big' + (runPick.length === 2 ? '' : ' poor'), () => { if (runPick.length !== 2) { app.sfx('invalid'); app.toast(t('why.pickTwo')); return; } if (startRun(s, era, [runPick[0], runPick[1]])) { app.persist(); startLeg(); } }, 'play')),
        h('p', null, rec && rec.best ? t('cl.best', { h: rec.best.health, s: rec.best.spent }) + ' · ' + rec.best.date : t('cl.noBest')),
        rec && rec.clean ? h('p', { class: 'muted' }, t('cl.noRetry') + ': ' + t('cl.best', { h: rec.clean.health, s: rec.clean.spent })) : null);
    }
  } else {
    const okW = (w: (typeof WEEKLIES)[number]) => cleared(s, ERAS[TOWER[w.roster[0]].era].maps[0]) || TOWER[w.roster[0]].era === 'stone';
    // the featured challenge is the week's pick; while its age is still locked, feature one the player can enter
    let feat = featuredWeekly();
    if (!okW(feat)) { const open = WEEKLIES.filter(okW); if (open.length) feat = open[Math.floor(Date.now() / 604800000) % open.length]; }
    const row = (w: typeof feat, big: boolean) => {
      const ok = okW(w);
      const best = s.weekly.best[w.id];
      return h('div', { class: 'lrow' + (big ? ' feat' : '') + (s.weekly.stamps.includes(w.id) ? ' done' : '') }, h('div', { class: 'chips' }, w.roster.map((id) => spriteEl(id, 40, 36))),
        h('span', null, h('b', null, mapName(w.map)), h('small', null, w.twist + ' · ' + t('cl.budget', { n: w.budget }) + (best ? ' · ' + t('cl.best', { h: best.health, s: best.spent }) : ''))),
        s.weekly.stamps.includes(w.id) ? h('span', { class: 'tag gold' }, icon('check', 14), t('cl.solved')) : null,
        ok ? btn(t('play'), big ? 'primary' : 'ghost', () => app.startBattle(weeklyConfig(w.id, seed())), 'play') : h('small', { class: 'muted' }, icon('lock', 12), ERA_NAME[TOWER[w.roster[0]].era]));
    };
    const n = s.weekly.stamps.length;
    body = h('div', { class: 'list' }, h('h3', null, t('cl.weeklyNow')), row(feat, true),
      h('h3', null, t('cl.stamps')), h('div', { class: 'stamps' }, Array.from({ length: Math.ceil(WEEKLIES.length / 4) }, (_, g) => h('div', { class: 'stamp-set' }, WEEKLIES.slice(g * 4, g * 4 + 4).map((w, j) => h('span', { class: 'stamp' + (s.weekly.stamps.includes(w.id) ? ' on' : '') }, s.weekly.stamps.includes(w.id) ? icon('check', 16) : h('b', null, String(g * 4 + j + 1))))))), h('small', { class: 'muted' }, t('cl.stampSet', { n: n % 4 })),
      h('h3', null, t('cl.archive')), ...WEEKLIES.filter((w) => w.id !== feat.id).map((w) => row(w, false)));
  }
  page(home, t('cl.title'), 'challenges', [], [tabs, intro, body], t('pg.challenges'), 'challenges');
  firstHint(home, 'pg_challenges', '.cl-tabs');
}

// ── Settings ─────────────────────────────────────────────────────────────────
export function openSettings(home: HomeScreen) {
  const app = home.app, st = app.save.settings;
  // every row: an icon badge, the option's name with one line on what it does, then its control
  const lab = (ic: string, label: string | Node, desc: string) => h('span', { class: 'srow-lab' }, h('span', { class: 'srow-ic' }, icon(ic, 18)), h('span', { class: 'srow-txt' }, typeof label === 'string' ? h('b', null, label) : label, h('small', null, desc)));
  const toggle = (label: string, key: 'mute' | 'reduced' | 'contrast' | 'fast' | 'haptics', ic: string, desc: string, invert = false) => {
    const on = () => (invert ? !st[key] : st[key]);
    const b = h('button', { class: 'switch' + (on() ? ' on' : ''), type: 'button', role: 'switch', 'aria-checked': String(on()), 'aria-label': label, onclick: () => { st[key] = !st[key]; app.applySettings(); app.persist(); b.classList.toggle('on', on()); b.setAttribute('aria-checked', String(on())); app.sfx('tap'); if (key === 'haptics' && st.haptics) app.buzz(20); } }, h('i'));
    return h('label', { class: 'srow' }, lab(ic, label, desc), b);
  };
  // Music and Sounds: each has its own switch and volume slider
  const audioRow = (label: string, volLabel: string, key: 'music' | 'sfx', onKey: 'musicOn' | 'sfxOn', id: string, ic: string, desc: string) => {
    const on = () => st[onKey] && !st.mute;
    const range = h('input', { type: 'range', id, min: 0, max: 100, value: Math.round(st[key] * 100), 'aria-label': volLabel, style: 'width:min(170px, 26vw)' + (on() ? '' : ';opacity:.45'),
      oninput: (e: Event) => { st[key] = parseInt((e.target as HTMLInputElement).value, 10) / 100; app.applySettings(); },
      onchange: () => { app.persist(); if (key === 'sfx') app.sfx('coin'); } }) as HTMLInputElement;
    const sw = h('button', { class: 'switch' + (on() ? ' on' : ''), type: 'button', role: 'switch', 'aria-checked': String(on()), 'aria-label': label, 'data-audio': onKey,
      onclick: () => {
        const next = !on(); st[onKey] = next;
        if (next && st.mute) { st.mute = false; } // an old full mute gives way to the switch that was turned on
        app.applySettings(); app.persist();
        sw.classList.toggle('on', on()); sw.setAttribute('aria-checked', String(on())); range.style.opacity = on() ? '' : '.45';
        app.sfx('tap');
      } }, h('i'));
    return h('div', { class: 'srow srow-audio' }, lab(ic, h('label', { for: id }, label), desc), h('span', { class: 'srow-ctl' }, range, sw));
  };
  const erase = h('div', { class: 'srow srow-danger' });
  const ask = () => { clear(erase); erase.append(lab('retry', t('set.reset'), t('set.resetAsk')), h('div', { class: 'row' }, btn(t('set.resetYes'), 'ghost danger', () => { eraseSave(); app.save = newSave(); app.applySettings(); home.app.home(); }), btn(t('back'), 'ghost', idle))); };
  const idle = () => { clear(erase); erase.append(lab('retry', t('set.reset'), t('set.d.reset')), btn(t('set.reset'), 'ghost danger', ask)); };
  idle();
  const tips = h('div', { class: 'srow' }, lab('info', t('tip.reset'), t('set.d.tips')), btn(t('tip.reset'), 'ghost', () => { for (const k of Object.keys(app.save.seen)) if (k.startsWith('tip:')) delete app.save.seen[k]; app.persist(); app.toast(t('tip.resetDone')); }, 'info'));
  page(home, t('set.title'), 'settings', [], [h('div', { class: 'list narrow' },
    audioRow(t('set.music'), t('set.musicVol'), 'music', 'musicOn', 'set-music', 'note', t('set.d.music')), audioRow(t('set.sounds'), t('set.soundVol'), 'sfx', 'sfxOn', 'set-sfx', 'sound', t('set.d.sounds')), toggle(t('set.haptics'), 'haptics', 'buzz', t('set.d.haptics')),
    toggle(t('set.reduced'), 'reduced', 'wave', t('set.d.reduced')), toggle(t('set.contrast'), 'contrast', 'map', t('set.d.contrast')), toggle(t('set.speed'), 'fast', 'speed', t('set.d.speed')), tips, erase, h('p', { class: 'muted' }, t('set.credits')), h('p', { class: 'muted' }, t('line.speedKept')))], t('pg.settings'), 'settings');
}

// ── Timeline ─────────────────────────────────────────────────────────────────
export function openTimeline(home: HomeScreen) {
  const app = home.app, s = app.save;
  const cards = ERA_ORDER.map((e, i) => {
    const open = eraOpen(s, e), er = ERAS[e];
    const nextTower = [...er.towers, er.support].find((id) => !s.towers.includes(id));
    const fresh = eraIsNew(s, e);
    return h('button', { class: 'era-card' + (open ? '' : ' locked') + (e === home.era ? ' on' : '') + (fresh ? ' fresh' : ''), type: 'button', 'data-era': e, style: `--trim:${app.trim(e)};background-image:linear-gradient(180deg, rgba(40,20,50,0) 30%, rgba(40,20,50,0.88) 78%), url(assets/${bgPath(e)})`, onclick: () => { if (!open) { app.toast(t('tl.locked', { name: mapName(ERAS[ERA_ORDER[i - 1]].maps[4]) })); return; } home.setEra(e); home.close(); } },
      h('span', { class: 'era-year' }, er.year), open ? null : h('span', { class: 'era-lock' }, icon('lock', 22)), e === home.era ? h('span', { class: 'era-here' }, icon('pin', 12), t('tl.here')) : null, fresh ? h('span', { class: 'new-tag' }, t('tl.new')) : null,
      h('span', { class: 'era-info' }, h('b', null, ERA_NAME[e]), h('small', null, icon('star', 12), eraStars(s, e) + '/15' + (hasBadge(s, e) ? ' · ' + t('res.badge') : '')),
        // the landmark standing in the valley once the badge is won; until then, what clearing the age builds
        h('small', null, icon(hasBadge(s, e) ? 'check' : 'flag', 12), hasBadge(s, e) ? ERA_LANDMARK[e][1 + (s.landmark[e] || 0)] : t('tl.landmark') + ': ' + ERA_LANDMARK[e][0]),
        nextTower && open ? h('small', null, t('tl.next') + ': ' + towerName(nextTower)) : null));
  });
  const row = h('div', { class: 'era-row' }, cards);
  page(home, t('tl.title'), 'timeline', [], [row], t('pg.timeline'), 'timeline');
  firstHint(home, 'pg_timeline', '.era-card.on');
  // eleven ages do not fit one screen: start the strip on the age being shown
  const on = row.querySelector<HTMLElement>('.era-card.on');
  if (on) { const r = on.getBoundingClientRect(), rr = row.getBoundingClientRect(); row.scrollLeft += r.left - rr.left - (rr.width - r.width) / 2; }
}
