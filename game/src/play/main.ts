/** Start of the game: title, new life, saves, settings. */
import playUrl from '../../data/play.bin?inline';
import { fromBase64, Tile, unzip } from '../tilefile';
import type { Look } from './bodies';
import { Game } from './game';
import { type Action, LABEL } from './input';
import { Phone } from './phone';
import { read, SLOTS, type Store, unpack } from './saves';
import { $, dialog, dialogOpen, el } from './ui';
import { setLanguage, tr } from './words';
import { Work } from './work';
import { type Level, LEVELS } from './world';
import { JOBS } from '../sim/life';
import { mood } from '../materials';
import { weather } from '../sim/weather';

// ---- the addresses of the sister worlds, if there are any yet ----
const sister = document.createElement('script');
sister.src = 'worlds.js';
document.head.append(sister);

// ---- storage that also works where the browser allows none ----
const memory = new Map<string, string>();
const store: Store = (() => {
  try {
    localStorage.setItem('simsg-test', '1');
    localStorage.removeItem('simsg-test');
    return localStorage;
  } catch {
    return { getItem: (k) => memory.get(k) ?? null, setItem: (k, v) => void memory.set(k, v), removeItem: (k) => void memory.delete(k) };
  }
})();
interface Options { language: 'en' | 'ja'; text: number; level: string; all: number; city: number; voices: number; music: number; look: number; invert: boolean; calm: boolean; colours: boolean; easy: boolean; subtitles: boolean; hand: 'both' | 'left' | 'right'; keys: Record<string, string> }
const options: Options = { language: /^ja/.test(navigator.language) ? 'ja' : 'en', text: 1, level: '', all: 0.7, city: 0.8, voices: 0.8, music: 0.4, look: 1, invert: false, calm: matchMedia('(prefers-reduced-motion: reduce)').matches, colours: false, easy: false, subtitles: true, hand: 'both', keys: {} };
try {
  Object.assign(options, JSON.parse(store.getItem('simsg-options') ?? '{}'));
} catch {
  /* start with the usual settings */
}
const link = new URLSearchParams(location.search);

/** A first guess at what this computer can draw. The game then adapts by itself. */
function guess(): string {
  const g = document.createElement('canvas').getContext('webgl2');
  const e = g?.getExtension('WEBGL_debug_renderer_info');
  const name = String(e ? g!.getParameter(e.UNMASKED_RENDERER_WEBGL) : '');
  g?.getExtension('WEBGL_lose_context')?.loseContext();
  if (/RTX|RX [67]\d|Apple M[2-9]|Arc/i.test(name)) return 'High';
  if (/GTX|Radeon (Pro|RX)|Apple|Iris|Xe|Quadro/i.test(name)) return 'Medium';
  return 'Low';
}
const level = (): Level => LEVELS.find((l) => l.name === (link.get('level') ?? options.level)) ?? LEVELS.find((l) => l.name === guess())!;

function fail(text: string): never {
  $('fade').classList.add('on');
  $('fade').textContent = text;
  throw new Error(text);
}
if (!document.createElement('canvas').getContext('webgl2')) fail('This browser cannot draw 3D pictures (WebGL 2). Please try a current version of Chrome, Edge or Firefox, with hardware acceleration switched on.');

const bin = new Tile('0_0', await unzip(fromBase64(playUrl.slice(playUrl.indexOf(',') + 1))));
const game = new Game(bin, $('view') as HTMLCanvasElement, level(), store);
const phone = new Phone(game);
const work = new Work(game);
Object.assign(globalThis, { simsg: { game, phone, work, options, jobs: JOBS, mood, weather, setLanguage } });
await game.bodies.start().catch(() => fail('The people were not found. Keep the folders "people", "map_tiles" and "city_data" next to this page, and unzip everything first.'));

// ---- settings ----
function apply(): void {
  setLanguage(options.language);
  const r = document.documentElement;
  r.style.setProperty('--text', String(options.text));
  document.body.classList.toggle('calm', options.calm);
  document.body.classList.toggle('colours', options.colours);
  document.body.classList.toggle('quiet', !options.subtitles);
  document.body.dataset.hand = options.hand;
  Object.assign(game.sound.volume, { all: options.all, city: options.city, voices: options.voices, music: options.music });
  game.input.speed = options.look;
  game.input.invert = options.invert;
  Object.assign(game.input.keys, options.keys);
  game.calm = options.calm;
  game.life.easy = options.easy;
  try {
    store.setItem('simsg-options', JSON.stringify(options));
  } catch {
    /* fine */
  }
}
game.input.onMode = () => {
  document.body.dataset.input = game.input.mode;
};
document.body.dataset.input = matchMedia('(pointer: coarse)').matches ? 'touch' : 'keys';
if (document.body.dataset.input === 'touch') game.input.mode = 'touch';

const menu = $('menu');
const show = (...c: (Node | null)[]) => {
  menu.hidden = false;
  menu.replaceChildren(...c.filter((x): x is Node => !!x));
  menu.querySelector<HTMLElement>('button, input')?.focus({ preventScroll: true });
};
const item = (text: string, go: () => void, sub = '', cls = '') => el('button', { class: `item ${cls}`, onclick: () => { game.sound.start(); game.sound.play('click'); go(); } }, el('span', {}, tr(text)), sub ? el('small', {}, tr(sub)) : null);

function settings(back: () => void): void {
  const pickOne = <K extends keyof Options>(name: string, key: K, all: [string, Options[K]][], after?: () => void) => el('div', { class: 'set' }, el('span', {}, tr(name)), el('div', { class: 'seg' }, all.map(([t, v]) => el('button', { 'aria-pressed': String(options[key] === v), onclick: () => { options[key] = v; apply(); after?.(); settings(back); } }, tr(t)))));
  const slide = (name: string, key: 'all' | 'city' | 'voices' | 'music' | 'look' | 'text', min = 0, max = 1) => el('label', { class: 'set' }, el('span', {}, tr(name)), el('input', { type: 'range', min: String(min), max: String(max), step: '0.05', value: String(options[key]), oninput: (e: Event) => { options[key] = Number((e.target as HTMLInputElement).value); apply(); } }));
  const yes: [string, boolean][] = [['On', true], ['Off', false]];
  show(el('section', { class: 'sheet' }, el('h2', {}, tr('Settings')),
    pickOne('Language', 'language', [['English', 'en'], ['日本語', 'ja']]), slide('Text size', 'text', 0.85, 1.5), pickOne('Picture quality', 'level', [['Auto', ''], ['Low', 'Low'], ['Medium', 'Medium'], ['High', 'High'], ['Ultra', 'Ultra']], () => game.hud.toast('The new picture quality starts when you open the game again.')),
    el('h3', {}, tr('Sound')), slide('All sound', 'all'), slide('City', 'city'), slide('Voices', 'voices'), slide('Music', 'music'), pickOne('Subtitles', 'subtitles', yes),
    el('h3', {}, tr('Comfort')), pickOne('Reduce motion', 'calm', yes), pickOne('Colour-blind friendly colours', 'colours', yes), pickOne('Needs (hunger, thirst, sleep)', 'easy', [['On', false], ['Off', true]]), pickOne('One-hand mode', 'hand', [['Off', 'both'], ['Left', 'left'], ['Right', 'right']]),
    el('h3', {}, tr('Controls')), slide('Look speed', 'look', 0.3, 2.5), pickOne('Invert up and down', 'invert', yes),
    el('div', { class: 'keys' }, (Object.keys(LABEL) as Action[]).map((a) => el('div', { class: 'set' }, el('span', {}, tr(LABEL[a])), el('button', { onclick: (e: Event) => { const b = e.currentTarget as HTMLElement; b.textContent = tr('Press a key'); void game.input.rebind(a).then(() => { options.keys = { ...game.input.keys }; apply(); settings(back); }); } }, game.input.keys[a].replace(/^Key|^Digit/, ''))))),
    item('Back', back, '', 'main')));
}

function credits(back: () => void): void {
  show(el('section', { class: 'sheet' }, el('h2', {}, tr('Credits')),
    el('p', {}, 'Map: © OpenStreetMap contributors, Open Database Licence (openstreetmap.org/copyright). Heights: Copernicus GLO-30 © DLR and Airbus, provided under Copernicus by the European Union and ESA.'),
    el('p', {}, 'Bus stops and routes: contains information from LTA DataMall, Land Transport Authority. Building and land use: contains information from data.gov.sg (HDB, URA, SLA and others) under the Singapore Open Data Licence.'),
    el('p', {}, 'People: Microsoft Rocketbox Avatar Library © Microsoft, MIT licence. Drawing: three.js, MIT licence. Fares: published table of the Public Transport Council, from 26 December 2026.'),
    el('p', {}, 'SimSG is an independent project. It is not endorsed by any agency or company. Train and bus times are made from published frequencies, not from a live feed. Shops, brands, friends and phone apps are invented.'),
    el('p', {}, 'Nothing you do leaves this device. There are no accounts, no tracking and no payments with real money.'),
    el('p', {}, el('a', { href: 'map.html' }, tr('Open the map viewer')), '   ', el('a', { href: 'LICENCES.md' }, tr('All licences'))), item('Back', back, '', 'main')));
}

function saves(back: () => void, load: boolean): void {
  const list = SLOTS.filter((s) => load || s !== 'auto').map((s) => {
    const r = read(store, s);
    return el('button', { class: 'item', disabled: load && !r, onclick: () => {
      if (load) return void start(async () => { const m = await game.load(s); if (m) game.hud.toast(m, 7000); });
      game.hud.toast(game.save(s) ? 'Game saved.' : 'This browser has no room for a save. Use Export instead.');
      saves(back, load);
    } }, el('span', {}, s === 'auto' ? tr('Autosave') : `${tr('Slot')} ${s}`), el('small', {}, r ? r.save.label : tr('Empty')));
  });
  show(el('section', { class: 'sheet' }, el('h2', {}, tr(load ? 'Load a save' : 'Save game')), ...list,
    load ? el('label', { class: 'item file' }, el('span', {}, tr('Import a save file')), el('input', { type: 'file', accept: '.json,.simsg', onchange: async (e: Event) => {
      const f = (e.target as HTMLInputElement).files?.[0];
      if (!f) return;
      try {
        const s = unpack(await f.text());
        void start(() => game.restore(s.data));
      } catch (x) {
        game.hud.toast(x instanceof Error && /save/.test(x.message) ? x.message : 'This file is not a save of this game.');
      }
    } })) : item('Export save file', () => {
      game.save('5');
      const text = store.getItem('simsg-save-5') ?? '';
      const a = el('a', { href: URL.createObjectURL(new Blob([text], { type: 'application/json' })), download: 'my-life.simsg.json' });
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    }, 'To play on another computer. It also goes into slot 5'), item('Back', back, '', 'main')));
}

let busy = false;
async function start(work: () => Promise<unknown>): Promise<void> {
  if (busy) return;
  busy = true;
  $('fade').textContent = tr('Loading the city…');
  $('fade').classList.add('on');
  await new Promise((r) => setTimeout(r, 300));
  try {
    await work();
    menu.hidden = true;
    menu.replaceChildren();
    document.body.classList.remove('title');
    $('hud').hidden = false;
    apply();
    await new Promise((r) => setTimeout(r, 500));
  } catch (e) {
    console.error(e);
    game.hud.toast('This save could not be opened.');
    title();
  }
  $('fade').classList.remove('on');
  busy = false;
}

function newLife(): void {
  const folk = game.bodies.who((f) => f.age !== 'child' && !/cook|staff|guard|chef|hotel/.test(f.dress));
  const me = { name: 'Alex Tan', who: Math.max(0, folk.findIndex((i) => /shirt|casual|street/.test(game.bodies.folk[i].dress))), tint: 0.55, size: 1, job: 1, easy: options.easy };
  const look = (): Look => ({ who: folk[me.who], tint: me.tint, size: me.size });
  const draw = () => {
    const face = el('canvas', { class: 'you', width: 320, height: 560, 'aria-label': 'Your character' });
    preview(face, look());
    const step = (text: string, k: 'who' | 'tint' | 'size') => el('div', { class: 'set' }, el('span', {}, tr(text)), el('div', { class: 'seg' }, el('button', { 'aria-label': `${text}: previous`, onclick: () => turn(k, -1) }, '‹'), el('button', { 'aria-label': `${text}: next`, onclick: () => turn(k, 1) }, '›')));
    const turn = (k: 'who' | 'tint' | 'size', d: number) => {
      if (k === 'who') me.who = (me.who + d + folk.length) % folk.length;
      else if (k === 'tint') me.tint = (me.tint + d * 0.12 + 1) % 1;
      else me.size = Math.max(0.92, Math.min(1.06, me.size + d * 0.02));
      draw();
    };
    show(el('section', { class: 'sheet life' }, el('h2', {}, tr('New life')),
      el('div', { class: 'cols' }, el('div', { class: 'who' }, face, step('Person', 'who'), step('Clothes', 'tint'), step('Height', 'size')),
        el('div', { class: 'what' }, el('label', { class: 'name' }, tr('Name'), el('input', { value: me.name, maxLength: 24, autocomplete: 'off', oninput: (e: Event) => (me.name = (e.target as HTMLInputElement).value) })),
          el('div', { class: 'jobs', role: 'radiogroup', 'aria-label': tr('Choose a life') }, JOBS.map((j, i) => el('button', { class: 'item', role: 'radio', 'aria-checked': String(i === me.job), onclick: () => { me.job = i; draw(); } }, el('span', {}, tr(j.title)), el('small', {}, tr(j.text)))))),
      ), el('div', { class: 'ends' }, item('Back', title), item('Start', () => void start(() => game.begin({ name: me.name.trim() || 'Alex Tan', look: look(), job: JOBS[me.job], easy: me.easy })), '', 'main'))));
  };
  draw();
}
/** The chosen person, drawn by the same engine on a small canvas. */
function preview(c: HTMLCanvasElement, look: Look): void {
  void game.portrait(look, c);
}

function title(): void {
  document.body.classList.add('title');
  $('hud').hidden = true;
  game.running = false;
  game.attract = true;
  if (game.phoneOpen) game.togglePhone(false);
  const auto = read(store, 'auto');
  show(el('section', { class: 'cover' }, el('h1', {}, 'SimSG'), el('p', {}, tr('A life in Singapore')),
    auto ? item('Continue', () => void start(async () => { const m = await game.load('auto'); if (m) game.hud.toast(m, 7000); }), auto.save.label, 'main') : null,
    item('New life', newLife, '', auto ? '' : 'main'), item('Load a save', () => saves(title, true)), item('Settings', () => settings(title)), item('Credits', () => credits(title))),
  el('footer', {}, 'Map © OpenStreetMap contributors. Contains information from LTA DataMall and data.gov.sg. An independent project.'));
}
function pause(): void {
  game.paused = true;
  document.exitPointerLock?.();
  const back = () => {
    menu.hidden = true;
    menu.replaceChildren();
    game.paused = false;
    apply();
  };
  const again = () => pause();
  show(el('section', { class: 'cover paused' }, el('h2', {}, tr('Paused')), item('Resume', back, '', 'main'), item('Save game', () => saves(again, false)), item('Load a save', () => saves(again, true)), item('Settings', () => settings(again)), item('Controls', () => help(again)), item('Credits', () => credits(again)), item('Quit to title', () => { game.save('auto'); title(); }, 'Saves first')));
}
function help(back: () => void): void {
  show(el('section', { class: 'sheet' }, el('h2', {}, tr('Controls')), el('div', { class: 'keys' }, (Object.keys(LABEL) as Action[]).map((a) => el('div', { class: 'set' }, el('span', {}, tr(LABEL[a])), el('kbd', {}, game.input.hint(a))))), el('p', {}, tr('Click the picture to look around with the mouse. Esc lets the mouse go.')), item('Back', back, '', 'main')));
}
game.onMenu = pause;
phone.settings = () => {
  game.paused = true;
  settings(() => {
    menu.hidden = true;
    menu.replaceChildren();
    game.paused = false;
    apply();
  });
};
addEventListener('keydown', (e) => {
  if (e.code === 'Escape' && !menu.hidden && game.running && game.paused && !dialogOpen()) {
    e.stopImmediatePropagation();
    menu.hidden = true;
    menu.replaceChildren();
    game.paused = false;
    apply();
  }
}, true);
addEventListener('beforeunload', () => {
  if (game.running && !game.attract) game.save('auto');
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden && game.running && !game.paused) game.save('auto');
});
void dialog;

apply();
title();
$('fade').classList.remove('on');
void game.bodies.preload();
