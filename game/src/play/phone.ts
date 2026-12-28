/** The phone: an original device with its own system. Every app reads the same city, clock and money as the player. */
import { mapFile } from '../data';
import { SearchIndex } from '../search';
import { type Cents, clamp, clockText, DAY, dateOf, dateText, far, holiday, hourOf, longDate, luck, money, pick, span, weekday } from '../sim/core';
import { goodsFor, openAt, shopName } from '../sim/goods';
import { JOBS, type Life, mood, type Need, NEEDS, pct } from '../sim/life';
import { CREDIT_LIMIT } from '../sim/money';
import { type Itinerary, type Place, taxiFare } from '../sim/planner';
import { LINE_COLOUR, LINE_NAME, rush, type Service } from '../sim/transit';
import type { Friend } from '../sim/talk';
import { spells, weather } from '../sim/weather';
import type { Door } from './citydata';
import { CAR_MAKES } from './makes';
import type { Game } from './game';
import { AIRLINES, CITIES } from '../sim/flights';
import { departure } from '../sim/passport';
import { place } from './travel';
import { drawMap, type MapView } from './map2d';
import { $, dialog, el } from './ui';
import { language, tr } from './words';

type View = () => (Node | string | null | false | undefined)[];
interface App { id: string; name: string; colour: string; glyph: string; view: View }
interface Page { app: App; title: string; view: View; live?: boolean }
interface Extra { favourites: string[]; saved: Place[]; notes: string; alarms: { h: number; m: number; on: boolean; rang: number }[]; parcels: { at: number; item: Life['bag'][number]['item'] }[]; stopAlarm: string; budget: Cents; visited: string[]; online: boolean; metres: number }

const btn = (text: string, go: () => void, cls = 'btn', off = false) => el('button', { class: cls, onclick: go, disabled: off }, tr(text));
const row = (a: string | Node, b: string | Node = '', sub = '', go?: () => void, mark?: string) => el(go ? 'button' : 'div', { class: 'row', onclick: go }, mark ? el('i', { class: 'mark', style: `background:${mark}` }) : null, el('span', { class: 'grow' }, typeof a === 'string' ? tr(a) : a, sub ? el('small', {}, sub) : null), el('b', {}, b));
const head = (text: string) => el('h3', {}, tr(text));
const p = (text: string) => el('p', {}, tr(text));

/** Icons are drawn as strokes on a 24-unit grid. */
const G: Record<string, string> = {
  maps: 'M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2zM9 4v14M15 6v14', transport: 'M6 4h12v12H6zM6 11h12M9 20l-2-4M15 20l2-4M9 13.5h.01M15 13.5h.01', bank: 'M4 9l8-5 8 5zM6 9v8M10 9v8M14 9v8M18 9v8M4 20h16', messages: 'M4 5h16v11H11l-5 4v-4H4z', camera: 'M4 8h4l2-3h4l2 3h4v11H4zM12 17a3.5 3.5 0 100-7 3.5 3.5 0 000 7z', photos: 'M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15.5 9h.01',
  rides: 'M4 16v-4l2-5h12l2 5v4zM4 12h16M7 19v-3M17 19v-3', food: 'M4 11h16a8 8 0 01-16 0zM8 8c0-2 1-2 1-4M13 8c0-2 1-2 1-4', jobs: 'M4 8h16v11H4zM9 8V5h6v3M4 13h16', homes: 'M5 20V5h9v15M14 10h5v10M8 8h.01M11 8h.01M8 12h.01M11 12h.01M8 16h.01M11 16h.01M3 20h18', shop: 'M5 8h14l-1 12H6zM9 10V6a3 3 0 016 0v4', weather: 'M7 16a4 4 0 010-8 5 5 0 019.6 1.5A3.4 3.4 0 0117 16zM9 19l-.5 1.5M13 19l-.5 1.5',
  news: 'M5 4h11v16H5zM16 8h3v12h-3M8 8h5M8 12h5M8 16h5', calendar: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4', notes: 'M6 4h9l4 4v12H6zM9 11h6M9 15h6', clock: 'M12 20a8 8 0 100-16 8 8 0 000 16zM12 8v4l3 2', music: 'M9 17V6l9-2v11M9 17a2.5 2.5 0 11-5 0 2.5 2.5 0 015 0zM18 15a2.5 2.5 0 11-5 0 2.5 2.5 0 015 0z', health: 'M12 20s-8-5-8-11a4 4 0 018-1 4 4 0 018 1c0 6-8 11-8 11z', bag: 'M6 9h12l1 11H5zM9 9a3 3 0 016 0', goals: 'M6 21V4M6 5h12l-3 4 3 4H6', settings: 'M4 7h10M18 7h2M4 12h2M10 12h10M4 17h10M18 17h2M16 5v4M8 10v4M16 15v4',
  back: 'M15 5l-7 7 7 7', home: 'M12 19a7 7 0 100-14 7 7 0 000 14z', recent: 'M5 9h11v11H5zM8 9V5h11v11h-3', lock: 'M6 11h12v9H6zM9 11V8a3 3 0 016 0v3', call: 'M6 4l3 5-2 2c1 3 3 5 6 6l2-2 5 3-2 3C10 22 2 14 3 6z', no: 'M6 6l12 12M18 6L6 18',
};
const icon = (g: string) => {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  const q = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  q.setAttribute('d', G[g]);
  s.append(q);
  return s;
};

export class Phone {
  readonly apps: App[];
  extra: Extra = { favourites: [], saved: [], notes: '', alarms: [], parcels: [], stopAlarm: '', budget: 80000, visited: [], online: false, metres: 0 };
  private stack: Page[] = [];
  private recent: App[] = [];
  private locked = true;
  private quick = false;
  private usedAt = 0;
  private call: { f: Friend; line: number; until: number; on: boolean } | null = null;
  private readonly root = $('phone');
  private readonly body = el('div', { class: 'app' });
  private readonly bar = el('button', { class: 'bar', 'aria-label': 'Quick settings and notifications', onclick: () => { this.quick = !this.quick; this.paint(); } });
  private index: SearchIndex<Place> | null = null;
  private map: MapView & { follow: boolean } = { x: 0, z: 0, scale: 3, follow: true };
  private plan: { to: Place; list: Itinerary[]; sort: 'fast' | 'cheap' | 'walk'; sheltered: boolean } | null = null;
  private offers: { door: Door; town: string; rent: Cents; kind: 'room' | 'flat' }[] | null = null;
  private watch = { from: 0, sum: 0 };
  private timer = 0;
  settings: () => void = () => {};

  constructor(private readonly game: Game) {
    const A = (id: string, name: string, colour: string, view: View): App => ({ id, name, colour, glyph: id, view: view.bind(this) });
    this.apps = [
      A('maps', 'Maps', '#2f7d5b', this.maps), A('transport', 'Transport', '#c4431c', this.transport), A('bank', 'Bank', '#20476b', this.bank), A('messages', 'Messages', '#3b8f8a', this.messages),
      A('rides', 'Rides', '#6b4fa0', this.rides), A('travel', 'Travel', '#2a7f9e', this.travel), A('food', 'Food', '#d18a1d', this.food), A('camera', 'Camera', '#39434a', this.camera), A('photos', 'Photos', '#b0507a', this.photos),
      A('jobs', 'Jobs', '#7a5a34', this.jobs), A('homes', 'Homes', '#4c6b8a', this.homes), A('shop', 'Shop', '#a63d50', this.shop), A('bag', 'Bag', '#56733a', this.bag),
      A('weather', 'Weather', '#3a7fb0', this.weather), A('news', 'News', '#4f4a45', this.news), A('calendar', 'Calendar', '#b5472f', this.calendar), A('goals', 'Goals', '#2c6e49', this.goals),
      A('clock', 'Clock', '#2b3b45', this.clock), A('notes', 'Notes', '#a88a1f', this.notes), A('music', 'Music', '#7d3f8c', this.music), A('health', 'Health', '#c2486a', this.health), A('settings', 'Settings', '#5d6a70', this.system),
    ];
    const nav = el('nav', {}, ...(['back', 'home', 'recent'] as const).map((k) => {
      const b = el('button', { 'aria-label': { back: 'Back', home: 'Home screen', recent: 'Recent apps' }[k], onclick: () => this.nav(k) });
      b.append(icon(k));
      return b;
    }));
    this.root.append(el('div', { class: 'glass' }, this.bar, this.body, nav));
    game.onPhone = () => this.paint();
    game.onMap = () => this.openApp('maps');
    game.onSlow = () => this.slow();
    game.finder = () => this.frame();
    game.more = { save: () => this.save(), load: (x) => this.load(x as Extra) };
  }

  get open(): boolean {
    return this.game.phoneOpen;
  }
  private nav(k: string): void {
    this.quick = false;
    this.game.lens = null;
    if (k === 'home') this.stack = [];
    else if (k === 'back') (this.stack.length ? this.stack.pop() : this.game.togglePhone(false));
    else if (this.recent.length) this.stack = [{ app: this.apps[0], title: 'Recent apps', view: () => this.recent.map((a) => this.tile(a, true)) }];
    this.paint();
  }
  openApp(id: string): void {
    const a = this.apps.find((q) => q.id === id)!;
    this.recent = [a, ...this.recent.filter((q) => q !== a)].slice(0, 6);
    this.locked = false;
    this.quick = false;
    this.usedAt = this.game.clock.t;
    if (id === 'maps') Object.assign(this.map, { follow: true, scale: this.map.scale > 20 ? 4 : this.map.scale });
    this.stack = [{ app: a, title: a.name, view: a.view, live: /transport|clock|health|rides|jobs|travel/.test(id) }];
    this.paint();
  }
  private go(title: string, view: View, live = false): void {
    this.stack.push({ app: this.stack[this.stack.length - 1]?.app ?? this.apps[0], title, view: view.bind(this), live });
    this.body.scrollTop = 0;
    this.paint();
  }
  private tile(a: App, wide = false): HTMLElement {
    const unread = a.id === 'messages' ? this.game.life.notes.filter((n) => !n.read && !n.mine).length : 0;
    const leaf = el('i', { style: `background:${a.colour}` });
    leaf.append(icon(a.glyph));
    return el('button', { class: wide ? 'tile wide' : 'tile', onclick: () => this.openApp(a.id) }, leaf, el('span', {}, tr(a.name)), unread ? el('em', {}, String(Math.min(99, unread))) : null);
  }

  paint(): void {
    const g = this.game;
    const L = g.life;
    this.root.hidden = !g.phoneOpen;
    document.body.classList.toggle('phone-open', g.phoneOpen);
    if (!g.phoneOpen) {
      this.game.lens = null;
      return;
    }
    if (g.clock.t - this.usedAt > 900) {
      this.locked = true;
      this.stack = [];
    }
    this.usedAt = g.clock.t;
    this.root.classList.toggle('dark', L.phone.dark);
    this.root.classList.toggle('cracked', L.phone.cracked);
    this.root.classList.toggle('lens', !!this.game.lens);
    const deep = g.world.deep;
    this.bar.replaceChildren(el('b', {}, clockText(g.clock.t)), el('span', {}, `${this.game.silent ? 'Silent  ' : ''}${deep ? '4G ▂▃' : '5G ▂▄▆'}  ${Math.round(L.phone.battery)}%`));
    const focus = document.activeElement as HTMLInputElement | null;
    const typing = focus && this.body.contains(focus) && /INPUT|TEXTAREA/.test(focus.tagName);
    if (typing) return;
    const page = this.stack[this.stack.length - 1];
    const at = this.body.scrollTop;
    const title = page && el('h2', {}, tr(page.title));
    const list = this.call ? this.calling() : this.quick ? this.shade() : this.locked && !page ? this.lock() : page ? [title!, ...page.view()] : this.homeScreen();
    this.body.className = `app ${this.call ? 'calling' : this.quick ? 'shade' : this.locked && !page ? 'lock' : page ? `in-${page.app.id}` : 'start'}`;
    this.body.replaceChildren(...list.filter((c): c is Node | string => !!c));
    this.body.scrollTop = at;
  }
  private lock(): Node[] {
    const g = this.game;
    const news = g.life.notes.filter((n) => !n.read && !n.mine).slice(-4).reverse();
    return [el('div', { class: 'big' }, clockText(g.clock.t)), el('p', { class: 'day' }, longDate(g.clock.t)), ...news.map((n) => el('button', { class: 'note', onclick: () => { this.locked = false; this.openApp('messages'); this.thread(n.from); } }, el('b', {}, this.nameOf(n.from)), el('span', {}, n.text))), btn('Unlock', () => { this.locked = false; this.paint(); }, 'unlock')];
  }
  private homeScreen(): Node[] {
    const w = weather(this.game.clock.t);
    return [el('div', { class: 'big' }, clockText(this.game.clock.t)), el('p', { class: 'day' }, `${dateText(this.game.clock.t)}  ·  ${tr(w.name)}, ${Math.round(w.temp)}°`), el('div', { class: 'grid' }, this.apps.map((a) => this.tile(a)))];
  }
  private shade(): Node[] {
    const L = this.game.life;
    const flip = (name: string, on: boolean, go: () => void) => el('button', { class: 'flip', 'aria-pressed': String(on), onclick: () => { go(); this.paint(); } }, tr(name));
    const news = L.notes.filter((n) => !n.read && !n.mine).slice(-8).reverse();
    const bank = L.bag.find((b) => b.item.kind === 'power bank' && b.left > 0);
    return [
      el('div', { class: 'flips' }, flip('Dark mode', L.phone.dark, () => (L.phone.dark = !L.phone.dark)), flip('Silent', this.game.silent, () => (this.game.silent = !this.game.silent)), flip(bank ? 'Use power bank' : 'No power bank', false, () => { if (bank) { L.phone.battery = clamp(L.phone.battery + 60, 0, 100); bank.left -= 0.34; if (bank.left < 0.1) bank.left = 0.1; } }), flip('Turn off', false, () => { L.phone.on = false; this.game.togglePhone(false); this.game.hud.toast('Phone off. Press the phone key to turn it on.'); })),
      head('Notifications'), ...(news.length ? news.map((n) => el('button', { class: 'note', onclick: () => { this.quick = false; this.openApp('messages'); this.thread(n.from); } }, el('b', {}, this.nameOf(n.from)), el('span', {}, n.text))) : [p('Nothing new.')]),
      news.length ? btn('Mark all as read', () => { for (const n of L.notes) n.read = true; this.paint(); }) : p(''),
    ];
  }

  // ---- maps ----
  private find(q: string): Place[] {
    if (!this.index) {
      const g = this.game;
      const at = mapFile.part('placeAt');
      const near: { label: string; also?: string; weight: number; item: Place }[] = [];
      for (const s of g.play.stations) if (s.open) near.push({ label: s.name, also: `mrt station ${s.codes.join(' ')}`, weight: 900, item: { name: `${s.name} station`, x: s.exits[0]?.x ?? s.x, z: s.exits[0]?.z ?? s.z } });
      for (const s of g.play.stops) near.push({ label: s.name, also: s.code, weight: 10, item: { name: `${s.name} (${s.code})`, x: s.x, z: s.z } });
      for (const s of g.play.places) if (s.name) near.push({ label: s.name, also: s.kind, weight: 200, item: { name: s.name, x: s.x, z: s.z } });
      (mapFile.header.places ?? '').split('\n').forEach((n, i) => n && near.push({ label: n, also: 'block', weight: 20, item: { name: n, x: at[i * 2], z: at[i * 2 + 1] } }));
      for (const s of mapFile.header.streets) near.push({ label: s[0], weight: 100, item: { name: s[0], x: s[1], z: s[2] } });
      this.index = new SearchIndex(near);
    }
    const t = this.game.clock.t;
    const word = q.trim().toLowerCase();
    const kinds: Record<string, string[]> = { food: ['hawker', 'food'], eat: ['hawker', 'food'], hawker: ['hawker'], supermarket: ['supermarket'], groceries: ['supermarket'], clinic: ['clinic'], doctor: ['clinic'], cafe: ['cafe'], coffee: ['cafe', 'hawker'], toilet: ['toilets', 'mall'], atm: ['atm'], cinema: ['cinema'], gym: ['gym'], library: ['library'], park: ['park'], mall: ['mall'], pharmacy: ['pharmacy'], umbrella: ['convenience'], petrol: ['petrol'], museum: ['museum'], hospital: ['hospital'] };
    const out: Place[] = [];
    if (kinds[word]) {
      const me = this.game.outdoors();
      out.push(...this.game.play.places.filter((s) => kinds[word].includes(s.kind) && openAt(s.kind, s.id, t)).sort((a, b) => Math.hypot(a.x - me.x, a.z - me.z) - Math.hypot(b.x - me.x, b.z - me.z)).slice(0, 5).map((s) => ({ name: shopName(s.kind, s.id, s.name), x: s.x, z: s.z })));
    }
    return [...out, ...this.index.find(q, 9).map((e) => e.item)].slice(0, 10);
  }
  /** A box to look for a place. Results call `go`. */
  private box(go: (to: Place) => void, hint = 'Where to?'): Node[] {
    const list = el('div', { class: 'list' });
    const me = this.game.outdoors();
    const show = (l: Place[]) => list.replaceChildren(...l.map((q) => row(q.name, far(Math.hypot(q.x - me.x, q.z - me.z)), '', () => { (document.activeElement as HTMLElement)?.blur(); go(q); })));
    const h = this.game.life.home;
    const usual: Place[] = [{ name: `${tr('Home')}: ${h.name}`, x: h.x, z: h.z }, ...this.extra.saved];
    show(usual);
    return [el('input', { type: 'search', placeholder: tr(hint), 'aria-label': tr(hint), autocomplete: 'off', oninput: (e: Event) => { const q = (e.target as HTMLInputElement).value; show(q.trim() ? this.find(q) : usual); } }), list];
  }
  private canvas(tall: number, draw: (g: CanvasRenderingContext2D, w: number, h: number) => void, drag = false): HTMLElement {
    const c = el('canvas', { class: 'map', 'aria-label': 'Map' });
    c.style.height = `${tall}px`;
    const paint = () => {
      const w = c.clientWidth || 300;
      const r = Math.min(2, devicePixelRatio);
      [c.width, c.height] = [w * r, tall * r];
      const g = c.getContext('2d')!;
      g.scale(r, r);
      draw(g, w, tall);
    };
    requestAnimationFrame(paint);
    if (drag) {
      const at = new Map<number, { x: number; y: number }>();
      c.addEventListener('pointerdown', (e) => { at.set(e.pointerId, { x: e.clientX, y: e.clientY }); c.setPointerCapture(e.pointerId); });
      c.addEventListener('pointermove', (e) => {
        const o = at.get(e.pointerId);
        if (!o) return;
        const other = [...at].find(([k]) => k !== e.pointerId)?.[1];
        if (other) this.map.scale = clamp((this.map.scale * Math.hypot(o.x - other.x, o.y - other.y)) / (Math.hypot(e.clientX - other.x, e.clientY - other.y) || 1), 0.4, 90);
        else {
          this.map.x -= (e.clientX - o.x) * this.map.scale;
          this.map.z -= (e.clientY - o.y) * this.map.scale;
        }
        this.map.follow = false;
        at.set(e.pointerId, { x: e.clientX, y: e.clientY });
        paint();
      });
      for (const k of ['pointerup', 'pointercancel']) c.addEventListener(k, (e) => at.delete((e as PointerEvent).pointerId));
      c.addEventListener('wheel', (e) => { e.preventDefault(); this.map.scale = clamp(this.map.scale * (e.deltaY > 0 ? 1.25 : 0.8), 0.4, 90); paint(); }, { passive: false });
      this.repaintMap = paint;
    }
    return c;
  }
  private repaintMap: (() => void) | null = null;
  private drawHere(g: CanvasRenderingContext2D, w: number, h: number, small = false): void {
    const G2 = this.game;
    const me = G2.outdoors();
    if (this.map.follow) [this.map.x, this.map.z] = [me.x, me.z];
    const pins = [{ x: G2.life.home.x, z: G2.life.home.z, colour: '#2f7d5b', text: tr('Home') }, ...(G2.guide ? [{ x: G2.guide.to.x, z: G2.guide.to.z, colour: '#c43d17', text: G2.guide.to.name }] : []), ...this.extra.saved.map((s) => ({ x: s.x, z: s.z, colour: '#6b4fa0', text: s.name })), ...G2.parked.map((c) => ({ x: c.x, z: c.z, colour: '#39434a', text: c.kind === 'bike' ? 'Bike' : 'Car' }))];
    drawMap(g, w, h, this.map, G2.play, { dark: G2.life.phone.dark, me: { ...me, h: G2.cam.yaw }, pins, route: G2.guide?.path ? [G2.guide.path] : [], small });
  }
  private maps(): Node[] {
    const zoom = (k: number) => () => { this.map.scale = clamp(this.map.scale * k, 0.4, 90); this.repaintMap?.(); };
    const G2 = this.game;
    return [
      ...this.box((to) => this.options(to)), this.canvas(G2.guide ? 300 : 330, (g, w, h) => this.drawHere(g, w, h), true),
      el('div', { class: 'tools' }, btn('+', zoom(0.6)), btn('−', zoom(1.6)), btn('Me', () => { Object.assign(this.map, { follow: true, scale: 2.5 }); this.repaintMap?.(); }), btn('Island', () => { Object.assign(this.map, { follow: false, x: 0, z: -7500, scale: 155 }); this.map.scale = 90; this.repaintMap?.(); }), btn('Save this place', () => { const w = G2.where(); this.extra.saved = [...this.extra.saved, { name: w, x: G2.outdoors().x, z: G2.outdoors().z }].slice(-6); this.paint(); })),
      ...(G2.guide ? [row('Going to', G2.guide.to.name), btn('End guidance', () => { G2.guideTo(null); this.paint(); })] : []),
    ];
  }
  options(to: Place): void {
    const g = this.game;
    const me = g.outdoors();
    const list = g.planner.plan({ name: 'Here', x: me.x, z: me.z }, to, g.clock.t, g.life.travel.card);
    this.plan = { to, list, sort: 'fast', sheltered: false };
    if (this.stack[0]?.app.id !== 'maps') this.openApp('maps');
    this.go(to.name, this.trips);
  }
  private trips(): Node[] {
    const o = this.plan!;
    const g = this.game;
    const list = [...o.list].sort((a, b) => (o.sort === 'fast' ? a.arrive - b.arrive : o.sort === 'cheap' ? a.cost - b.cost || a.arrive - b.arrive : a.walk - b.walk || a.arrive - b.arrive));
    const chip = (s: Itinerary['steps'][number]) => (s.kind === 'train' ? el('em', { style: `background:${LINE_COLOUR[s.service!.line]}` }, s.service!.line) : s.kind === 'bus' ? el('em', { style: 'background:#2c6e49' }, s.service!.line) : s.metres > 60 || o.list.length === 1 ? el('span', {}, `${tr(s.kind[0].toUpperCase() + s.kind.slice(1))} ${far(s.metres)}`) : null);
    const late = hourOf(g.clock.t) > 23.4 || hourOf(g.clock.t) < 5;
    return [
      el('div', { class: 'seg' }, (['fast', 'cheap', 'walk'] as const).map((k) => el('button', { 'aria-pressed': String(o.sort === k), onclick: () => { o.sort = k; this.paint(); } }, tr({ fast: 'Fastest', cheap: 'Cheapest', walk: 'Least walking' }[k])))),
      late && !list.some((q) => q.steps.some((s) => s.service)) ? p('Trains and buses have stopped for the night. The first ones run from about 5:30.') : p(`${tr('Leave now')}, ${clockText(g.clock.t)}`),
      ...list.map((q) => el('button', { class: 'trip', onclick: () => this.go('Your journey', () => this.trip(q)) }, el('b', {}, `${Math.max(1, Math.round((q.arrive - g.clock.t) / 60))} min`), el('span', { class: 'legs' }, q.steps.map(chip)), el('small', {}, `${tr('Arrive')} ${clockText(q.arrive)}  ·  ${q.cost ? money(q.cost) : tr('Free')}`))),
      btn('Save this place', () => { this.extra.saved = [...this.extra.saved.filter((s) => s.name !== o.to.name), o.to].slice(-6); g.hud.toast('Place saved.'); }),
    ].filter((x) => !!x) as Node[];
  }
  private trip(q: Itinerary): Node[] {
    const g = this.game;
    const o = this.plan!;
    const taxi = q.steps.some((s) => s.kind === 'taxi');
    const bike = q.steps.some((s) => s.kind === 'cycle');
    return [
      ...q.steps.filter((s) => s.service || s.metres > 25).map((s) => row(s.service ? `${s.kind === 'train' ? LINE_NAME[s.service.line] : `Bus ${s.service.line}`} to ${s.service.to.replace(' (loop)', '')}` : `${s.kind[0].toUpperCase()}${s.kind.slice(1)} to ${s.to.name}`, clockText(s.start), s.service ? `${g.stopName(s.service, s.a!)} to ${g.stopName(s.service, s.b!)}, ${s.b! - s.a!} stops` : far(s.metres), undefined, s.service ? (s.kind === 'train' ? LINE_COLOUR[s.service.line] : '#2c6e49') : '#9aa7a6')),
      row('Arrive', clockText(q.arrive)), row('Cost', q.cost ? money(q.cost) : tr('Free')),
      btn(taxi ? 'Book this ride' : bike ? 'Find a shared bike' : 'Start', () => {
        if (taxi) return this.book(o.to);
        if (bike) void g.deliverCar('bike', false, 3).then((ok) => g.hud.toast(ok ? 'A shared bike is waiting at the roadside. See the map.' : 'No bike near here.'));
        g.guideTo(o.to, q);
        g.togglePhone(false);
      }, 'btn main'),
    ];
  }

  // ---- transport ----
  private transport(): Node[] {
    const g = this.game;
    const L = g.life;
    const me = g.outdoors();
    const near = g.play.stops.map((s, i) => ({ s, i, d: Math.hypot(s.x - me.x, s.z - me.z) })).filter((q) => q.d < 600 && g.play.transit.calls.bus.has(q.i)).sort((a, b) => a.d - b.d).slice(0, 5);
    const st = g.play.stations.map((s, i) => ({ s, i, d: Math.min(...(s.exits.length ? s.exits : [s]).map((e) => Math.hypot(e.x - me.x, e.z - me.z))) })).filter((q) => g.play.transit.calls.train.has(q.i)).sort((a, b) => a.d - b.d).slice(0, 3);
    const spot = g.spot;
    const riding = spot.at === 'ride' ? spot.m : null;
    const slow = g.play.transit.late.size ? 'Some buses are running a little late.' : 'All lines are running normally.';
    return [
      el('div', { class: 'cardface' }, el('small', {}, tr(L.travel.pass ? 'Monthly pass' : 'Transport card')), el('b', {}, money(L.ledger.balance('card'))), btn('Top up', () => g.topUp())),
      p(hourOf(g.clock.t) > 0.6 && hourOf(g.clock.t) < 5.2 ? 'Trains have stopped for the night.' : slow),
      ...(riding ? [head('Alarm before my stop'), el('div', { class: 'list' }, riding.service.stops.map((q, k) => ({ q, k })).filter(({ k }) => k >= Math.max(riding.at.at, riding.at.next)).slice(0, 14).map(({ k }) => {
        const name = g.stopName(riding.service, k);
        return row(name, this.extra.stopAlarm === name ? '⏰' : clockText(g.play.transit.eta(riding.trip, k)), '', () => { this.extra.stopAlarm = this.extra.stopAlarm === name ? '' : name; this.paint(); });
      }))] : []),
      ...(this.extra.favourites.length ? [head('Favourites'), ...this.extra.favourites.map((c) => { const i = g.play.stops.findIndex((s) => s.code === c); return i < 0 ? p('') : row(g.play.stops[i].name, c, '', () => this.go(g.play.stops[i].name, () => this.stop(i), true)); })] : []),
      head('Stations near you'), ...st.map((q) => row(q.s.name, far(q.d), q.s.codes.join(' / '), () => this.go(q.s.name, () => this.station(q.i), true), LINE_COLOUR[g.play.platforms[q.s.platforms[0]]?.line] ?? '#888')),
      head('Bus stops near you'), ...near.map((q) => row(q.s.name, far(q.d), `${q.s.code}  ${q.s.road}`, () => this.go(q.s.name, () => this.stop(q.i), true))),
      head('Look up a stop'), ...this.box((to) => { const i = g.play.stops.findIndex((s) => to.name.includes(`(${s.code})`)); const k = g.play.stations.findIndex((s) => `${s.name} station` === to.name); i >= 0 ? this.go(to.name, () => this.stop(i), true) : k >= 0 ? this.go(to.name, () => this.station(k), true) : this.options(to); }, 'Stop code, stop or station').slice(0, 2),
    ];
  }
  /** Which cars drive in Singapore, by LTA's count, and which are around the player now. */
  private makes(): Node[] {
    const all = CAR_MAKES.reduce((n, m) => n + m[1], 0);
    const near = new Map<string, number>();
    for (const c of this.game.traffic.cars) if (c.make) near.set(c.make, (near.get(c.make) ?? 0) + 1);
    return [head('Cars in Singapore'), p('Share of private cars by make. Source: Land Transport Authority, end of 2025.'), ...CAR_MAKES.slice(0, 10).map(([m, n]) => row(m, `${((n / all) * 100).toFixed(1)}%`, near.get(m) ? `${near.get(m)} around you now` : ''))];
  }
  private when(eta: number): string {
    return eta < 45 ? tr('Arriving') : `${Math.round(eta / 60)} min`;
  }
  private stop(i: number): Node[] {
    const g = this.game;
    const s = g.play.stops[i];
    const list = g.play.transit.arrivals('bus', i, g.clock.t, 60);
    const by = new Map<Service, typeof list>();
    for (const a of list) by.set(a.service, [...(by.get(a.service) ?? []), a]);
    const load = { seats: '#2f7d5b', standing: '#d18a1d', full: '#c43d17' };
    const fav = this.extra.favourites.includes(s.code);
    return [
      p(`${s.code}  ${s.road}`), el('div', { class: 'keyline' }, ['seats', 'standing', 'full'].map((k) => el('span', {}, el('i', { style: `background:${load[k as 'seats']}` }), tr(k)))),
      ...(by.size ? [...by].sort((a, b) => a[0].line.localeCompare(b[0].line, 'en', { numeric: true })).map(([v, a]) => row(el('strong', {}, v.line), el('span', { class: 'etas' }, a.slice(0, 3).map((q) => el('i', { style: `border-color:${load[q.load]}` }, this.when(q.eta)))), `to ${v.to}. ${g.movers.tell(v, a[0]!.trip.dep)}`)) : [p('No bus in the next hour.')]),
      btn(fav ? 'Remove from favourites' : 'Add to favourites', () => { this.extra.favourites = fav ? this.extra.favourites.filter((c) => c !== s.code) : [...this.extra.favourites, s.code]; this.paint(); }), btn('Walk here', () => { g.guideTo({ name: s.name, x: s.x, z: s.z }); g.togglePhone(false); }),
    ];
  }
  private station(i: number): Node[] {
    const g = this.game;
    const s = g.play.stations[i];
    const out: Node[] = [p(`${s.codes.join(' / ')}  ${s.zh}  ${s.ta}`)];
    for (const id of s.platforms) {
      const pl = g.play.platforms[id];
      const next = g.play.transit.arrivals('train', i, g.clock.t, 3, id);
      out.push(row(next.length ? `To ${[...new Set(next.map((a) => a.service.to.replace(' (loop)', '')))].join(' / ')}` : 'No more trains now', el('span', { class: 'etas' }, next.map((a) => el('i', { style: `border-color:${a.load === 'full' ? '#c43d17' : a.load === 'standing' ? '#d18a1d' : '#2f7d5b'}` }, this.when(a.eta)))), LINE_NAME[pl.line], undefined, LINE_COLOUR[pl.line]));
    }
    const e = s.exits[0] ?? s;
    out.push(p(`Crowding now: ${rush(g.clock.t) > 0.75 ? 'busy' : rush(g.clock.t) > 0.4 ? 'some seats' : 'plenty of seats'}.`), btn('Directions', () => this.options({ name: `${s.name} station`, x: e.x, z: e.z })));
    return out;
  }

  // ---- bank ----
  private bank(): Node[] {
    const g = this.game;
    const L = g.life;
    const B = L.ledger;
    const month = g.clock.t - (dateOf(g.clock.t).getUTCDate() - 1) * DAY - (g.clock.t % DAY);
    const spent = Object.entries(B.spent(month)).filter(([k]) => k !== 'Cash').sort((a, b) => b[1] - a[1]);
    const sum = spent.reduce((s, [, v]) => s + v, 0);
    const due = L.bills.filter((b) => !b.paid);
    return [
      el('div', { class: 'cardface deep' }, el('small', {}, 'Harbour Bank'), el('b', {}, money(B.balance('bank'))), el('small', {}, `${tr('Cash')} ${money(B.balance('cash'))}`)),
      ...(['savings', 'credit', 'cpf', 'loan', 'card'] as const).filter((a) => a !== 'loan' || B.balance('loan')).map((a) => row({ savings: 'Savings', credit: 'Credit card', cpf: 'CPF', loan: 'Loan', card: 'Transport card' }[a], money(B.balance(a)), a === 'credit' ? `Limit ${money(CREDIT_LIMIT)}` : a === 'savings' ? '1.8% a year' : '', () => this.go({ savings: 'Savings', credit: 'Credit card', cpf: 'CPF', loan: 'Loan', card: 'Transport card' }[a], () => this.statement(a)))),
      el('div', { class: 'tools' }, btn('Move money', () => this.go('Move money', this.move)), btn('Statement', () => this.go('Statement', () => this.statement('bank'))), btn('Loan', () => this.go('Loan', this.loan))),
      head('Bills'), ...(due.length ? due.map((b) => row(b.name, money(b.amount), `Due ${dateText(b.due)}${b.due < g.clock.t ? ', late' : ''}`, () => dialog(b.name, `${money(b.amount)}, due ${dateText(b.due)}.`, [{ text: 'Pay now', go: () => { g.hud.toast(L.payBill(b, g.clock.t) ? 'Bill paid.' : 'Not enough money for that.'); this.paint(); } }, { text: 'Pay in two weeks (payment plan)', go: () => { b.due += 14 * DAY; this.paint(); } }]))) : [p('No bills waiting.')]),
      row('Automatic payment', L.auto ? tr('On') : tr('Off'), 'Bills are paid two days before they are due', () => { L.auto = !L.auto; for (const b of L.bills) b.auto = L.auto; this.paint(); }),
      head('Spending this month'), ...spent.slice(0, 7).map(([k, v]) => el('div', { class: 'meter' }, el('span', {}, k), el('i', { style: `--v:${Math.round((v / (sum || 1)) * 100)}%` }), el('b', {}, money(v)))), row('Total', money(sum), `Budget ${money(this.extra.budget)}`, () => dialog('Monthly budget', 'You get a message when you pass it. Rent and bills count too.', [60000, 100000, 200000, 350000].map((c) => ({ text: money(c), go: () => { this.extra.budget = c; this.paint(); } })))),
      head('Savings goal'), el('div', { class: 'meter' }, el('span', {}, 'Emergency fund'), el('i', { style: `--v:${clamp((B.balance('savings') / L.goalSaved) * 100, 0, 100)}%` }), el('b', {}, `${money(B.balance('savings'))} of ${money(L.goalSaved)}`)),
      ...(L.slips.length ? [head('Payslips'), ...L.slips.slice(0, 6).map((s) => row(dateText(s.at), money(s.net), `Gross ${money(s.gross)}, CPF ${money(s.cpf)}, ${s.memo}`))] : []),
    ];
  }
  private statement(a: string): Node[] {
    const s = this.game.life.ledger.statement(a);
    const rows = [...s.rows].reverse().slice(0, 60);
    return [row('Balance', money(s.closing)), ...rows.map(({ e, change }) => row(e.memo, `${change > 0 ? '+' : ''}${money(change)}`, `${dateText(e.at)} ${clockText(e.at)}`)), s.rows.length > 60 ? p(`${s.rows.length - 60} older entries`) : row('Opening balance', money(s.opening))];
  }
  private move(): Node[] {
    const g = this.game;
    const B = g.life.ledger;
    const way: [string, string, string][] = [['bank', 'savings', 'To savings'], ['savings', 'bank', 'From savings'], ['bank', 'card', 'To transport card'], ['bank', 'credit', 'Pay back credit card'], ['bank', 'loan', 'Pay back loan']];
    return way.filter(([, to]) => (to !== 'loan' && to !== 'credit') || B.balance(to) < 0).map(([from, to, name]) => el('div', { class: 'block' }, el('b', {}, `${tr(name)}  (${money(B.balance(from))})`), el('div', { class: 'tools' }, [1000, 5000, 20000, 100000].map((c) => {
      const max = to === 'credit' || to === 'loan' ? Math.min(c, -B.balance(to)) : c;
      return btn(money(max), () => { if (B.post({ at: g.clock.t, from, to, amount: max, memo: name, category: 'Transfer' })) g.sound.play('coin'); this.paint(); }, 'btn', !B.can(from, max));
    }))));
  }
  private loan(): Node[] {
    const g = this.game;
    return [p('6% a year, up to $5,000. Interest is added every month. Borrow only what you need.'), row('You owe', money(-g.life.ledger.balance('loan'))), el('div', { class: 'tools' }, [50000, 100000, 200000].map((c) => btn(`Borrow ${money(c)}`, () => { g.hud.toast(g.life.borrow(c, g.clock.t) ? 'The money is in your account.' : 'That is over your limit.'); this.paint(); })))];
  }

  // ---- messages and calls ----
  private nameOf(id: string): string {
    return this.game.social.friend(id)?.name ?? id;
  }
  private messages(): Node[] {
    const g = this.game;
    const last = new Map<string, { at: number; text: string; un: number }>();
    for (const n of g.life.notes) last.set(n.from, { at: n.at, text: (n.mine ? 'You: ' : '') + n.text, un: (last.get(n.from)?.un ?? 0) + (n.read || n.mine ? 0 : 1) });
    for (const f of g.social.known()) if (!last.has(f.id)) last.set(f.id, { at: 0, text: f.role, un: 0 });
    return [...last].filter(([k]) => !g.social.blocked.includes(k)).sort((a, b) => b[1].at - a[1].at).map(([id, m]) => el('button', { class: `row chat${m.un ? ' unread' : ''}`, onclick: () => this.thread(id) }, this.face(id), el('span', { class: 'grow' }, this.nameOf(id), el('small', {}, m.text)), el('b', {}, m.at ? (g.clock.t - m.at < DAY ? clockText(m.at) : dateText(m.at)) : '')));
  }
  private face(id: string): HTMLElement {
    const n = this.nameOf(id).replace(/^(Aunty|Uncle|Mdm|Mr) /, '');
    return el('i', { class: 'face', style: `background:hsl(${Math.floor(luck(n.length, n.charCodeAt(0), n.charCodeAt(1) || 0) * 360)} 38% 42%)` }, /^\+/.test(n) ? '?' : n[0]);
  }
  thread(id: string): void {
    this.go(this.nameOf(id), () => this.chat(id));
    queueMicrotask(() => (this.body.scrollTop = 1e6));
  }
  private chat(id: string): Node[] {
    const g = this.game;
    const L = g.life;
    const f = g.social.friend(id);
    const list = L.notes.filter((n) => n.from === id);
    for (const n of list) n.read = true;
    const say = (text: string) => {
      L.notes.push({ at: g.clock.t, from: id, text, read: true, mine: true });
      if (f) setTimeout(() => { if (g.running) { L.notes.push({ at: g.clock.t, from: id, text: g.social.reply(id, text, g.clock.t), read: this.open }); g.sound.play('message'); this.paint(); this.body.scrollTop = 1e6; } }, 1200 + Math.random() * 2500);
      this.paint();
      this.body.scrollTop = 1e6;
    };
    const ask = g.social.meetings.find((m) => m.id === id && m.state === 'asked');
    const yes = g.social.meetings.find((m) => m.id === id && m.state === 'yes');
    const send = (from: string, text: string) => { L.notes.push({ at: g.clock.t, from, text, read: true }); };
    const bubbles = list.slice(-40).map((n) => el('div', { class: `bubble${n.mine ? ' mine' : ''}` }, n.text.startsWith('data:') ? el('img', { src: n.text, alt: 'Photo' }) : n.text, el('small', {}, `${g.clock.t - n.at > DAY ? `${dateText(n.at)} ` : ''}${clockText(n.at)}`)));
    const out: Node[] = f ? [el('p', { class: 'about' }, `${f.role[0].toUpperCase()}${f.role.slice(1)}, ${f.home}. ${f.story}`), ...bubbles] : bubbles;
    if (ask) out.push(el('div', { class: 'tools' }, btn(`Yes! ${dateText(ask.at)}, ${clockText(ask.at)}`, () => { say('Yes, count me in!'); g.social.answer(ask, true, send); this.paint(); }, 'btn main'), btn('Sorry, cannot', () => { say('Sorry, cannot this time.'); g.social.answer(ask, false, send); this.paint(); })));
    if (yes) {
      const where = this.meeting(yes.place, f!);
      out.push(row('Meeting', clockText(yes.at), `${dateText(yes.at)}, ${where?.name ?? yes.place}`), where ? btn('Take me there', () => this.options(where)) : p(''));
    }
    if (f) {
      const lines = [pick(['How are you?', 'What are you doing?', 'How is work?'], luck(list.length, f.seed)), pick(['Good morning! Eaten already?', 'Thinking of you. Take care!', 'Today so hot, right?'], luck(list.length, f.seed, 1)), pick(['Want to meet soon?', 'Any good food lately?', 'Tell me something good.'], luck(list.length, f.seed, 2))];
      out.push(el('div', { class: 'tools say' }, lines.map((l) => btn(l, () => say(l)))));
      out.push(el('div', { class: 'tools' }, btn('Call', () => this.ring(f, true)), btn('Invite for a meal', () => this.invite(f)), btn('Send $20', () => dialog(`Send $20 to ${f.name}?`, null, [{ text: 'Send', go: () => { if (L.pay(2000, `friend ${f.name}`, `To ${f.name}`, 'Friends', g.clock.t, ['bank'])) { g.social.like(f.id, 4); send(f.id, 'Wah, thank you! You are too kind.'); } else g.hud.toast('Not enough money for that.'); this.paint(); } }]))));
      const v = L.friends[f.id] ?? 0;
      out.push(p(v > 75 ? 'You are very close.' : v > 45 ? 'Good friends.' : v > 20 ? 'You know each other a little.' : 'You have only just met.'));
    } else if (/^\+65/.test(id)) out.push(el('div', { class: 'tools' }, btn('Block and report', () => { g.social.blocked.push(id); g.hud.toast('Blocked and reported. Never send money or codes to strangers.'); this.stack.pop(); this.paint(); }, 'btn main'), btn('Reply', () => dialog('Are you sure?', 'This number is not in your contacts. Banks and couriers never ask for a PIN or a payment by message.', [{ text: 'Do not reply', go: () => {} }, { text: 'Pay $2.10', go: () => { L.pay(2100 * 9, 'unknown', 'Card payment to an unknown shop', 'Scam', g.clock.t, ['bank']); g.message('Harbour Bank', 'A payment of $189.00 to an unknown shop was made with your card. If this was not you, block the sender. We are sorry: money sent to scammers is hard to get back.'); this.paint(); } }]))));
    return out;
  }
  private invite(f: Friend): void {
    const g = this.game;
    const h = hourOf(g.clock.t);
    const at = Math.floor(g.clock.t / DAY) * DAY + (h < 11 ? 12.5 : h < 17.5 ? 19 : 36.5) * 3600;
    const yes = luck(f.seed, at) < 0.45 + (g.life.friends[f.id] ?? 0) / 160 && !g.social.meetings.some((m) => m.state === 'yes' && Math.abs(m.at - at) < 7200);
    g.life.notes.push({ at: g.clock.t, from: f.id, text: `Makan? ${dateText(at)}, ${clockText(at)}. Hawker centre near your place.`, read: true, mine: true });
    if (yes) g.social.meetings.push({ id: f.id, at, place: 'hawker', text: '', state: 'yes' });
    g.life.notes.push({ at: g.clock.t + 1, from: f.id, text: yes ? 'Can! See you there.' : pick(['Cannot, working. Next time!', 'Aiya, that day I am busy.'], luck(at)), read: true });
    this.paint();
    this.body.scrollTop = 1e6;
  }
  /** Where a meeting takes place. */
  private meeting(kind: string, f: Friend): Place | null {
    const g = this.game;
    if (kind === 'home') return { name: `${tr('Home')}: ${g.life.home.name}`, x: g.life.home.x, z: g.life.home.z };
    const s = g.closest(kind === 'community' ? ['community', 'sports'] : [kind], kind === 'attraction' ? g.play.station('Bayfront') : g.life.home, 9000, false);
    void f;
    return s ? { name: shopName(s.kind, s.id, s.name), x: s.x, z: s.z } : null;
  }
  ring(f: Friend, mine = false): void {
    this.call = { f, line: 0, until: this.game.clock.t + 25, on: mine };
    if (!mine) this.game.sound.play('ring');
    if (this.open) this.paint();
    else if (!mine) this.game.hud.toast(`${f.name} is calling. Open your phone to answer.`, 9000);
  }
  private calling(): Node[] {
    const c = this.call!;
    const g = this.game;
    const end = () => { this.call = null; this.paint(); };
    if (!c.on) return [this.face(c.f.id), el('div', { class: 'big' }, c.f.name), p('is calling'), el('div', { class: 'tools' }, btn('Answer', () => { c.on = true; g.social.like(c.f.id, 2); this.paint(); }, 'btn main'), btn('Decline', () => { g.social.like(c.f.id, -1); end(); }))];
    const lines = [`Hello! ${hourOf(g.clock.t) < 12 ? 'Good morning!' : 'How are you?'}`, ...c.f.lines, weather(g.clock.t).rain > 0.1 ? 'Raining there or not? Here very heavy.' : 'Weather is not bad today, right?', 'Okay, talk again soon. Bye bye!'];
    const last = c.line >= lines.length - 1;
    return [this.face(c.f.id), el('div', { class: 'big' }, c.f.name), el('p', { class: 'spoken' }, `“${lines[Math.min(c.line, lines.length - 1)]}”`), el('div', { class: 'tools' }, last ? null : btn(pick(['Haha, really?', 'I am fine! And you?', 'Tell me more.', 'Of course.'], luck(c.line, c.f.seed)), () => { c.line++; g.social.like(c.f.id, 0.8); g.life.need.mood = clamp(g.life.need.mood + 1, 0, 100); this.paint(); }, 'btn main'), btn('Hang up', end))];
  }

  // ---- camera and photos ----
  private camera(): Node[] {
    const g = this.game;
    const l = (g.lens ??= { zoom: 1, selfie: false, night: false });
    return [el('div', { class: 'finder' }), el('div', { class: 'tools' }, [1, 2, 4].map((z) => btn(`${z}×`, () => { l.zoom = z; this.paint(); }, l.zoom === z ? 'btn on' : 'btn')), btn('Selfie', () => { l.selfie = !l.selfie; this.paint(); }, l.selfie ? 'btn on' : 'btn'), btn('Night', () => { l.night = !l.night; this.paint(); }, l.night ? 'btn on' : 'btn')), el('button', { class: 'shutter', 'aria-label': 'Take a photo', onclick: () => void g.photo() })];
  }
  /** The part of the picture that the phone's screen shows. */
  frame(): DOMRect | null {
    return this.game.lens && this.open ? (this.body.querySelector('.finder')?.getBoundingClientRect() ?? null) : null;
  }
  private photos(): Node[] {
    const g = this.game;
    if (!g.photos.length) return [p('No photos yet. Open Camera and take one.')];
    return [el('div', { class: 'album' }, [...g.photos].reverse().map((f) => el('button', { onclick: () => this.go(f.place, () => [el('img', { class: 'full', src: f.url, alt: f.place }), p(`${dateText(f.at)}, ${clockText(f.at)}`), head('Send to'), ...g.social.known().map((q) => row(q.name, '', '', () => {
      g.life.notes.push({ at: g.clock.t, from: q.id, text: f.url, read: true, mine: true });
      g.social.like(q.id, 2);
      setTimeout(() => { g.message(q.id, pick(['Wah, nice! Where is this?', 'So pretty!', 'Next time bring me along.', 'Good one. Frame it!'], luck(f.at, q.seed))); }, 2200);
      this.thread(q.id);
    })), btn('Delete', () => { g.photos.splice(g.photos.indexOf(f), 1); this.stack.pop(); this.paint(); })]) }, el('img', { src: f.url, alt: f.place }))))];
  }

  // ---- rides and food ----
  // ---- travel ----
  private travel(): Node[] {
    const g = this.game;
    const T = g.travels;
    const t = T.trip;
    const now = g.clock.t;
    if (!T.air) return [p('Nothing to book yet.')];
    const L = g.life;
    const stamps = L.stamps.length ? [head('Passport'), row(L.name, 'Singapore'), ...[...L.stamps].reverse().slice(0, 8).map((s) => row({ singapore: 'Singapore', malaysia: 'Malaysia', japan: 'Japan' }[s.land] ?? s.land, tr(s.out ? 'Left' : 'Entered'), `${dateText(s.at)}, ${clockText(s.at)}`))] : [head('Passport'), row(L.name, 'Singapore', 'No stamps yet')];
    if (t) {
      const c = place(t.code);
      const to = T.goal();
      const ways: Record<string, string> = { booked: 'Next: check in at the airport', checked: 'Next: immigration and security', cleared: `Next: gate ${t.gate}`, away: `You are in ${c.city}`, back: 'On the way home' };
      return [
        el('div', { class: 'cardface' }, el('small', {}, t.by === 'sea' ? 'Ferry ticket' : `Boarding pass  ·  ${t.number}`), el('b', {}, `Singapore → ${c.city}`), el('small', {}, `${dateText(t.leaves)}, ${clockText(t.leaves)}${t.gate ? `  ·  Terminal ${t.terminal}  ·  Gate ${t.gate}  ·  Seat ${T.seatName(t)}` : ''}`)),
        p(ways[t.stage]),
        ...(['booked', 'checked'].includes(t.stage) && to ? [btn(`Directions to ${to.name}`, () => this.options(to))] : []),
        ...(c.land === 'malaysia' && ['booked', 'checked', 'cleared'].includes(t.stage) ? [row('Malaysia digital arrival card', t.card ? '✓' : T.cardNeeded(t) ? tr('Needed') : tr('Not needed yet'), 'From 1 January 2027, within three days before you arrive. Free.', t.card ? undefined : () => { T.fillCard(); this.paint(); })] : []),
        ...(c.land === 'japan' && t.stage !== 'back' ? [row('Japan', 'No visa', 'Up to 90 days with a Singapore passport')] : []),
        row('Money', `S$1 = ${c.land === 'japan' ? '¥124' : 'RM 3.22'}`, 'About, December 2026'),
        ...(['booked', 'checked', 'cleared'].includes(t.stage) && t.by === 'air' ? [btn('Cancel this ticket', () => dialog('Cancel this ticket?', 'Taxes come back in full, and half of the fare.', [{ text: 'Cancel the ticket', go: () => { T.cancel(); this.paint(); } }], { cancel: 'Keep it' }))] : []),
        ...stamps,
      ];
    }
    return [
      p('Return tickets from Changi. The price has all taxes in it. The way back is open: you choose your flight home when you are there.'),
      ...(['malaysia', 'japan'] as const).flatMap((land) => [head(land === 'malaysia' ? 'Malaysia' : 'Japan'), ...CITIES.filter((c) => c.land === land).map((c) => {
        const list = T.next(c.code);
        const low = Math.min(...list.map((q) => T.price(q, now)));
        return row(c.city, list.length ? `from ${money(low)}` : '–', `${c.airport}  ·  ${span(c.out * 60)}`, () => this.go(c.city, () => this.flights(c.code)));
      })]),
      head('By sea'),
      ...g.play.harbour.routes.filter((r) => r.ride && !r.ends[0].startsWith('St') && !r.ends[0].startsWith('Kusu')).map((r) => {
        const [dep] = g.play.harbour.next(r, 0, now, 1);
        const at = { x: 0, y: 0, z: 0 };
        r.track.place(0, at);
        return row(`${r.ends[0]} → ${r.ends[1]}`, r.hull === 'bumboat' ? money(r.price) : r.abroad ? money(10800) : money(r.price), dep === undefined ? '' : `${tr('Next')}: ${dateText(dep)}, ${clockText(dep)}${r.hull === 'bumboat' ? '  ·  cash only' : r.abroad ? '  ·  there and back' : '  ·  day ticket'}`, () => this.options({ name: r.abroad ? 'Tanah Merah Ferry Terminal' : r.ends[0], x: at.x, z: at.z }));
      }),
      ...stamps,
    ];
  }
  private flights(code: string): Node[] {
    const g = this.game;
    const T = g.travels;
    const now = g.clock.t;
    const c = place(code);
    let day = '';
    return [p(`${c.airport}, ${c.country}. ${far(c.km * 1000)}. ${c.ahead ? `${c.ahead} h ahead of Singapore.` : ''}`), ...T.next(code).flatMap((q) => {
      const d = dateText(q.off);
      const { ref, terminal } = T.gate(q);
      const first = d !== day ? [head(d)] : [];
      day = d;
      return [...first, row(`${clockText(q.off)}  ·  ${AIRLINES[q.line].name}`, money(T.price(q, now)), `${q.number}  ·  Terminal ${terminal}, gate ${ref}`, () => dialog(`Fly to ${c.city}?`, `${q.number}, ${d}, ${clockText(q.off)}, from Terminal ${terminal}. ${money(T.price(q, now))} there and back, with all taxes. The fees for leaving Changi, ${money(departure(q.off, c.land))}, are part of it.`, [{ text: 'Buy the ticket', go: () => { if (T.book(q)) this.openApp('travel'); } }]))];
    })];
  }
  private rides(): Node[] {
    const g = this.game;
    const taxi = g.taxi;
    if (taxi) return [p(taxi.here ? 'Your ride is waiting at the roadside. Get in!' : `Your driver is on the way to you. ${span(Math.max(0, taxi.at - g.clock.t))}`), row('Going to', taxi.to?.name ?? ''), this.canvas(220, (c, w, h) => { this.map.follow = true; this.map.scale = 5; this.drawHere(c, w, h, true); }), btn('Cancel the ride', () => { g.taxi = null; g.parked = g.parked.filter((q) => q.kind !== 'taxi'); this.paint(); })];
    return [p('A driver comes to the road nearest to you.'), ...this.box((to) => this.book(to)), head('Drive yourself'), row('Shared car', '$0.38 a minute', g.life.licence ? 'Waits at the roadside for an hour' : 'You need a driving licence', () => this.shared('hatch')), row('Shared electric bike', '$0.12 a minute', 'Waits at the roadside for an hour', () => this.shared('bike')), ...(g.life.car ? [row('Bring my car here', '$15.00', 'A driver brings it', () => void this.fetchCar())] : [])];
  }
  private async fetchCar(): Promise<void> {
    const g = this.game;
    if (!g.life.pay(1500, 'car service', 'Car brought to you', 'Car', g.clock.t)) return g.hud.toast('Not enough money for that.');
    g.parked = g.parked.filter((q) => !q.mine);
    g.hud.toast((await g.deliverCar('hatch', true, 2)) ? 'Your car is at the roadside.' : 'No road near here.');
  }
  private shared(kind: 'hatch' | 'bike'): void {
    const g = this.game;
    if (kind === 'hatch' && !g.life.licence) return g.hud.toast('You need a driving licence. Take lessons in the Jobs app.');
    void g.deliverCar(kind, false, kind === 'bike' ? 3 : 5).then((ok) => {
      g.hud.toast(ok ? 'It is waiting at the roadside. Look at the map.' : 'Nothing near here. Walk to a bigger road.');
      this.openApp('maps');
    });
  }
  private book(to: Place): void {
    const g = this.game;
    const me = g.outdoors();
    const m = Math.hypot(to.x - me.x, to.z - me.z) * 1.35 + 300;
    if (m < 400) return g.hud.toast('That is close enough to walk.');
    const w = weather(g.clock.t);
    const surge = 1 + rush(g.clock.t) * 0.25 + w.rain * 0.4;
    const cost = Math.round((taxiFare(m, g.clock.t) * surge) / 10) * 10;
    const wait = 120 + Math.floor((0.4 + luck(Math.floor(g.clock.t / 60)) * 0.9 + w.rain) * 200);
    dialog(to.name, `${money(cost)}${surge > 1.2 ? ', more than usual because demand is high' : ''}. Your driver arrives in about ${Math.round(wait / 60)} minutes. The trip is about ${far(m)}.`, [{ text: 'Book', go: () => { g.taxi = { at: g.clock.t + wait, to: { ...to }, cost, here: false }; g.hud.toast('A driver has accepted. Wait near the road.'); this.openApp('rides'); } }, { text: 'Skip the wait and go', hint: 'The clock moves on', go: () => { g.togglePhone(false); g.clock.t += wait; void g.takeTaxi(to, cost); } }]);
  }
  private food(): Node[] {
    const g = this.game;
    const t = g.clock.t;
    if (g.food) return [p(`${g.food.name} is on the way.`), row('Arrives', clockText(g.food.at), 'Delivered to your home'), p('If you are not home, the rider leaves it at your door.')];
    const h = g.life.home;
    const near = g.play.places.filter((s) => /^(food|cafe|hawker|bakery)$/.test(s.kind) && openAt(s.kind, s.id, t)).map((s) => ({ s, d: Math.hypot(s.x - h.x, s.z - h.z) })).sort((a, b) => a.d - b.d).slice(0, 12);
    if (!near.length) return [p('No kitchen near your home is open now.')];
    return [p('Delivered to your home.'), ...near.map(({ s, d }) => row(shopName(s.kind, s.id, s.name), far(d), s.kind === 'hawker' ? 'Hawker food' : s.kind, () => this.go(shopName(s.kind, s.id, s.name), () => goodsFor(s.kind, s.id, t).filter((i) => i.food).map((i) => row(i.name, money(i.price + 390), `${money(i.price)} and $3.90 delivery`, () => {
      if (!g.life.pay(i.price + 390, 'food delivery', i.name, 'Food', g.clock.t)) return g.hud.toast('Not enough money for that.');
      g.food = { at: g.clock.t + 1300 + d * 0.35 + rush(t) * 500, name: i.name, food: i.food ?? 0, mood: i.mood ?? 0 };
      g.sound.play('coin');
      this.openApp('food');
    })))))];
  }

  // ---- work and home ----
  workplace(): Place | null {
    const g = this.game;
    const j = g.life.job;
    const near = (k: string[]) => { const s = g.closest(k, g.life.home, 9000, false); return s ? { name: shopName(s.kind, s.id, s.name), x: s.x, z: s.z } : null; };
    if (j.id === 'office') { const e = g.play.station('Raffles Place').exits[0]; return { name: 'Raffles Place, any office tower', x: e.x, z: e.z }; }
    if (j.id === 'captain') { const s = g.play.stops.find((q) => q.name === 'Bishan Int')!; return { name: 'Bishan Bus Interchange', x: s.x, z: s.z }; }
    return j.id === 'rider' ? null : near([j.where]);
  }
  private jobs(): Node[] {
    const g = this.game;
    const L = g.life;
    const t = g.clock.t;
    const s = L.shift(t);
    const w = L.worked[String(Math.floor(t / DAY))];
    const to = this.workplace();
    const near = to && Math.hypot(to.x - g.outdoors().x, to.z - g.outdoors().z) < 130;
    return [
      el('div', { class: 'cardface wood' }, el('small', {}, tr('Your job')), el('b', {}, L.job.title), el('small', {}, w ? `Today: ${w.hours.toFixed(1)} hours, quality ${Math.round(w.quality * 100)}%` : s ? `Today ${clockText(s.from * 3600)} to ${clockText(s.to * 3600)}` : 'Day off')),
      p(L.job.text), row('Earned so far this month', money(L.earned), `${Math.round(L.hoursThisMonth)} hours, paid on the last day of the month`),
      to ? row('Workplace', near ? tr('Here') : far(Math.hypot(to.x - g.outdoors().x, to.z - g.outdoors().z)), to.name, () => this.options(to)) : p('Work anywhere: go online and orders come to you.'),
      L.job.id === 'captain' ? btn('Start driving', () => { if (!near) return g.hud.toast('Go to Bishan Bus Interchange first.'); g.togglePhone(false); g.startCaptain(); }, 'btn main') : null,
      L.job.id === 'rider' ? btn(g.order ? 'Cancel this order' : 'Get an order', () => { if (g.order) { g.order = null; g.guideTo(null); return this.paint(); } g.togglePhone(false); void g.newOrder().then((ok) => ok || g.hud.toast('No orders near here. Go where the food is.')); }, 'btn main') : null,
      head('Driving licence'), L.licence ? row('Class 3', tr('Valid'), `${L.points} demerit points of 24`) : row(`Lessons done: ${L.lessons} of 5`, '$78.00', L.lessons >= 5 ? 'Ready for the test' : 'Two hours each', () => {
        if (!L.pay(L.lessons >= 5 ? 25000 : 7800, 'driving school', L.lessons >= 5 ? 'Driving test' : 'Driving lesson', 'Learning', t)) return g.hud.toast('Not enough money for that.');
        g.togglePhone(false);
        void g.pass(2 * 3600, 1.4, L.lessons >= 5 ? 'The driving test' : 'Mirror, signal, blind spot', () => { if (L.lessons >= 5) { L.licence = true; g.hud.toast('You passed! You can drive now.'); g.sound.play('good'); } else L.lessons++; });
      }),
      head('Change job'), ...JOBS.filter((j) => j !== L.job).map((j) => row(j.title, j.monthly ? `${money(j.monthly)} a month` : j.hourly ? `${money(j.hourly)} an hour` : tr('Per delivery'), j.text, () => {
        if (j.id === 'captain' && !L.licence) return g.hud.toast('You need a driving licence for this job.');
        dialog(j.title, `${j.text} You leave your present job; what you earned is paid now.`, [{ text: 'Take this job', go: () => { L.payday(g.clock.t); L.job = j; L.travel.card = j.id === 'student' ? 'student' : 'adult'; this.paint(); } }]);
      })),
    ].filter((x) => !!x) as Node[];
  }
  private homes(): Node[] {
    const g = this.game;
    const L = g.life;
    const week = Math.floor(g.clock.t / DAY / 7);
    if (!this.offers) {
      const towns = ['Punggol', 'Tampines', 'Bishan', 'Queenstown', 'Jurong East', 'Woodlands', 'Toa Payoh', 'Tiong Bahru', 'Bedok', 'Ang Mo Kio', 'Clementi', 'Yishun'];
      const four = towns.map((n, i) => [n, luck(week, i)] as const).sort((a, b) => a[1] - b[1]).slice(0, 4).map(([n]) => n);
      this.offers = [];
      void Promise.all(four.map(async (town, k) => {
        const s = g.play.station(town);
        await g.city.around(s, 650);
        const doors = [...g.city.near('doors', s, 650)].filter((d) => d.style <= 1 && d.storeys > 8 && d.name);
        const d = doors[Math.floor(luck(week, k, 7) * doors.length)];
        const flat = k % 2 === 1;
        const mid = { Queenstown: 1.25, 'Tiong Bahru': 1.3, Bishan: 1.15, 'Toa Payoh': 1.15 }[town] ?? 1;
        if (d) this.offers!.push({ door: { ...d }, town, kind: flat ? 'flat' : 'room', rent: Math.round((flat ? 245000 : 82000) * mid * (0.94 + luck(week, k, 8) * 0.12) / 5000) * 5000 });
      })).then(() => this.paint());
    }
    return [row(L.home.kind === 'flat' ? 'Your flat' : 'Your room', `${money(L.home.rent)} a month`, `${L.home.name}, floor ${L.home.floor}`), btn('Directions home', () => this.options({ name: L.home.name, x: L.home.x, z: L.home.z })), head('For rent this week'), this.offers.length ? null : p('Looking for homes…'), ...this.offers.map((o) => row(`${o.kind === 'flat' ? 'Whole flat' : 'Room'}, ${o.town}`, money(o.rent), o.door.name, () => dialog(`${o.kind === 'flat' ? 'Whole flat' : 'Room'} in ${o.town}`, `${o.door.name}. ${money(o.rent)} a month, plus one month as a deposit. Your things are moved for you.`, [{ text: `Move in for ${money(o.rent * 2)}`, off: !L.ledger.can('bank', o.rent * 2), go: () => {
      L.pay(o.rent * 2, 'landlord', `Deposit and first month, ${o.door.name}`, 'Home', g.clock.t, ['bank']);
      Object.assign(L.home, { name: o.door.name, town: o.town, x: o.door.x, y: o.door.y, z: o.door.z, floor: clamp(Math.round(o.door.storeys * 0.6), 3, 20), rent: o.rent, kind: o.kind });
      g.message('Landlord', `Welcome to ${o.door.name}. Your key is in the letter box.`);
      this.offers = null;
      this.paint();
    } }]))), head('Own a car?'), row('Small used car', '$98,000.00', 'About $1,150 a month over ten years, with permit (COE), loan, tax, insurance and parking. The bus costs $2.', () => dialog('A car of your own', L.car ? 'You already have one.' : `You pay $9,000.00 now, and about $1,150 a month with your bills. ${L.licence ? '' : 'You need a driving licence first.'}`, L.car ? [{ text: 'Sell it for $6,000.00', go: () => { L.car = null; g.parked = g.parked.filter((q) => !q.mine); L.ledger.post({ at: g.clock.t, from: 'car dealer', to: 'bank', amount: 600000, memo: 'Car sold', category: 'Car' }); } }] : [{ text: 'Buy', off: !L.licence || !L.ledger.can('bank', 900000), go: () => { L.pay(900000, 'car dealer', 'Car, down payment', 'Car', g.clock.t, ['bank']); L.car = { kind: 'hatch', x: 0, y: 0, z: 0, h: 0, fuel: 60 }; void g.deliverCar('hatch', true, 2).then(() => g.hud.toast('Your car is at the roadside.')); } }])), ...this.makes()].filter((x) => !!x) as Node[];
  }

  // ---- shopping, bag ----
  private shop(): Node[] {
    const g = this.game;
    const t = g.clock.t;
    return [p('Delivered to your home the next day.'), ...this.extra.parcels.map((q) => row(q.item.name, clockText(q.at), `On the way, ${dateText(q.at)}`)), ...(['clothes', 'electronics', 'home goods', 'books', 'pharmacy', 'supermarket'] as const).flatMap((k) => [head(k[0].toUpperCase() + k.slice(1)), ...goodsFor(k, 1, t).filter((i) => i.keep).map((i) => row(i.name, money(Math.round((i.price * 0.95) / 5) * 5), '', () => {
      const price = Math.round((i.price * 0.95) / 5) * 5;
      dialog(i.name, `${money(price)}, with free delivery tomorrow.`, [{ text: 'Buy', go: () => { if (!g.life.pay(price, 'online shop', i.name, 'Shopping', g.clock.t)) return g.hud.toast('Not enough money for that.'); this.extra.parcels.push({ at: (Math.floor(g.clock.t / DAY) + 1) * DAY + (11 + luck(price) * 6) * 3600, item: i }); g.sound.play('coin'); this.paint(); } }]);
    }))])];
  }
  private bag(): Node[] {
    const L = this.game.life;
    if (!L.bag.length) return [p('Your bag is empty. Things you buy to keep are listed here.')];
    return [...L.bag].map((b) => {
      const use = /food|medicine|book/.test(b.item.kind ?? '');
      return row(b.item.name, b.left > 1.01 ? `× ${b.left % 1 ? b.left.toFixed(1) : b.left}` : '', use ? (b.item.kind === 'book' ? 'Tap to read' : 'Tap to use one') : '', use ? () => {
        const part = b.item.kind === 'food' ? Math.min(b.left, 40 / Math.max(40, b.item.food || b.item.drink || 40)) : Math.min(1, b.left);
        if (b.item.kind === 'book') { this.game.togglePhone(false); return void this.game.pass(1800, 1, 'Reading', () => (L.need.mood = clamp(L.need.mood + 6, 0, 100))); }
        L.use({ ...b.item, food: (b.item.food ?? 0) * part, drink: (b.item.drink ?? 0) * part, health: (b.item.health ?? 0) * part });
        b.left -= part;
        L.bag = L.bag.filter((q) => q.left > 0.01);
        this.paint();
      } : undefined);
    });
  }

  // ---- about the world ----
  private weather(): Node[] {
    const t = this.game.clock.t;
    const w = weather(t);
    const h0 = Math.floor(t / 3600) * 3600;
    const days = [0, 1, 2, 3].map((d) => ({ d: Math.floor(t / DAY) + d }));
    return [el('div', { class: 'cardface sky' }, el('small', {}, this.game.where()), el('b', {}, `${Math.round(w.temp)}°`), el('small', {}, tr(w.name))), head('Next hours'), el('div', { class: 'hours' }, Array.from({ length: 14 }, (_, i) => { const q = weather(h0 + i * 3600 + 1800); return el('div', {}, el('small', {}, clockText(h0 + i * 3600).replace(':00', '')), el('i', { style: `height:${Math.round(q.rain * 46) + 2}px` }), el('b', {}, `${Math.round(q.temp)}°`)); })), p('Bars show rain.'), head('Next days'), ...days.map(({ d }) => { const s = spells(d); return row(dateText(d * DAY), `${Math.round(weather(d * DAY + 14 * 3600).temp)}°`, s.length ? s.map((q) => `${q.thunder ? 'Thunderstorm' : 'Rain'} about ${clockText(q.from * 3600)} to ${clockText(q.to * 3600)}`).join('; ') : 'Dry'); })];
  }
  private news(): Node[] {
    const g = this.game;
    const t = g.clock.t;
    const w = weather(t);
    const trains = g.play.services.filter((q) => q.kind === 'train').reduce((n, q) => n + [...g.play.transit.running(q, t)].length, 0);
    const late = g.play.transit.late.size;
    const next = Array.from({ length: 90 }, (_, i) => t + i * DAY).find((d) => holiday(d));
    const story = (title: string, text: string) => el('article', {}, el('h3', {}, title), el('p', {}, text));
    const storm = spells(Math.floor(t / DAY)).find((s) => s.from > hourOf(t));
    return [
      story(w.rain > 0.3 ? 'Heavy rain over the island' : storm ? `Rain expected ${storm.from > 17 ? 'this evening' : storm.from > 12 ? 'this afternoon' : 'this morning'}` : `A ${w.name.toLowerCase()} day ahead`, storm ? `Forecasters expect it from about ${clockText(storm.from * 3600)}. Bring an umbrella, and allow more time on the roads.` : `Temperatures reach about ${Math.round(weather(Math.floor(t / DAY) * DAY + 14 * 3600).temp)}°C. No more rain is expected today.`),
      story(`${trains} trains on the rails right now`, `${rush(t) > 0.7 ? 'It is rush hour: let passengers alight first, and move to the centre of the car.' : 'Trains are running with seats to spare.'} ${late > 3 ? `${late} buses are running late because of traffic.` : 'Buses are close to their timetable.'}`),
      story('New fares are in', 'Since 26 December 2026, adult card fares run from $1.40 to $2.70, and the 50-cent discount for tapping in before 7:45 on weekday mornings stays.'),
      next ? story(`${holiday(next)}: ${dateText(next)}`, next - t < DAY ? 'Today is a public holiday. Buses follow the Sunday timetable.' : `The next public holiday is ${Math.round((next - t) / DAY)} days away.`) : p(''),
      story(pick(['Otter family crosses the road, traffic waits', 'Community garden shares its first chillies', 'Library adds Saturday story hour', 'Neighbours save a hornbill chick', 'Hawker stall celebrates forty years'], luck(Math.floor(t / DAY), 3)), pick(['"They looked left and right," said a cyclist who stopped to watch.', 'Everybody is welcome to take one, and to bring one back.', 'Come early, the cushions go first.', 'The chick is doing well and complains loudly at mealtimes.', 'The recipe has not changed. The queue has: it is longer.'], luck(Math.floor(t / DAY), 3))),
    ];
  }
  private month = 0;
  private calendar(): Node[] {
    const g = this.game;
    const t = g.clock.t;
    const base = new Date(Date.UTC(dateOf(t).getUTCFullYear(), dateOf(t).getUTCMonth() + this.month, 1));
    const first = (base.getTime() - dateOf(0).getTime()) / 1000;
    const n = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() + 1, 0)).getUTCDate();
    const cells: Node[] = ['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d) => el('small', {}, d));
    for (let i = 0; i < weekday(first); i++) cells.push(el('span'));
    for (let i = 0; i < n; i++) {
      const d = first + i * DAY;
      const today = Math.floor(d / DAY) === Math.floor(t / DAY);
      cells.push(el('span', { class: `${holiday(d) ? 'free ' : ''}${today ? 'now ' : ''}${g.life.shift(d) ? 'work' : ''}` }, String(i + 1)));
    }
    const soon: [number, string][] = [...g.social.meetings.filter((m) => m.state === 'yes' && m.at > t - 7200).map((m) => [m.at, `Meet ${this.nameOf(m.id)}`] as [number, string]), ...g.life.bills.filter((b) => !b.paid).map((b) => [b.due, `${b.name}, ${money(b.amount)}`] as [number, string]), ...Array.from({ length: 150 }, (_, i) => (Math.floor(t / DAY) + i) * DAY).filter((d) => holiday(d)).slice(0, 4).map((d) => [d, holiday(d)!] as [number, string])].sort((a, b) => a[0] - b[0]);
    return [el('div', { class: 'tools' }, btn('‹', () => { this.month--; this.paint(); }), el('b', { class: 'grow' }, base.toLocaleDateString(language === 'ja' ? 'ja' : 'en-SG', { month: 'long', year: 'numeric', timeZone: 'UTC' })), btn('›', () => { this.month++; this.paint(); })), el('div', { class: 'days' }, cells), p('Underlined: work. Filled: public holiday.'), head('Coming up'), ...soon.map(([d, s]) => row(s, dateText(d)))];
  }
  private goals(): Node[] {
    const g = this.game;
    const L = g.life;
    const all = g.play.stations.filter((s, i) => s.open && g.play.transit.calls.train.has(i)).length;
    const close = Object.values(L.friends).filter((v) => v > 60).length;
    const bar = (name: string, v: number, of: number, text: string) => el('div', { class: 'meter tall' }, el('span', {}, tr(name)), el('i', { style: `--v:${clamp((v / of) * 100, 0, 100)}%` }), el('b', {}, text));
    const first: [string, boolean][] = [['Take your first train ride', this.extra.visited.length > 0], ['Eat at a hawker centre', L.ledger.entries.some((e) => e.category === 'Food')], ['Finish a shift', Object.keys(L.worked).length > 0 || L.ledger.entries.some((e) => /^Delivery/.test(e.memo))], ['Meet a friend', g.social.meetings.some((m) => m.state === 'met')], ['Take a photo', g.photos.length > 0], ['See another country', L.stamps.some((s) => s.land !== 'singapore')], ['Take a boat to an island', L.ledger.entries.some((e) => /^Bumboat|^Island ferry/.test(e.memo))], ['Put money into savings', L.ledger.balance('savings') > 0]];
    return [head('First steps'), ...first.map(([s, ok]) => row(s, ok ? '✓' : '')), head('Long goals'), bar('Visit every station', this.extra.visited.length, all, `${this.extra.visited.length} of ${all}`), bar('Emergency fund', L.ledger.balance('savings'), L.goalSaved, money(L.ledger.balance('savings'))), bar('Close friends', close, 8, `${close} of 8`), bar('Your own flat', L.home.kind === 'flat' ? 1 : 0, 1, L.home.kind === 'flat' ? '✓' : '')];
  }
  private clock(): Node[] {
    const g = this.game;
    const e = this.extra;
    const run = this.watch.from ? this.watch.sum + g.clock.t - this.watch.from : this.watch.sum;
    const mmss = (s: number) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
    return [
      el('div', { class: 'big' }, clockText(g.clock.t)), p(longDate(g.clock.t)), head('Alarms'), ...e.alarms.map((a, i) => row(clockText(a.h * 3600 + a.m * 60), a.on ? tr('On') : tr('Off'), '', () => dialog('Alarm', null, [{ text: a.on ? 'Turn off' : 'Turn on', go: () => { a.on = !a.on; this.paint(); } }, { text: 'Delete', go: () => { e.alarms.splice(i, 1); this.paint(); } }]))),
      el('div', { class: 'tools' }, [[6, 0], [7, 0], [8, 30], [18, 0]].map(([h, m]) => btn(`+ ${clockText(h * 3600 + m * 60)}`, () => { e.alarms = [...e.alarms, { h, m, on: true, rang: Math.floor(g.clock.t / DAY) - (hourOf(g.clock.t) < h + m / 60 ? 1 : 0) }].slice(-5); this.paint(); }))),
      head('Stopwatch'), row(mmss(run), ''), el('div', { class: 'tools' }, btn(this.watch.from ? 'Stop' : 'Start', () => { if (this.watch.from) this.watch = { from: 0, sum: run }; else this.watch.from = g.clock.t; this.paint(); }), btn('Reset', () => { this.watch = { from: 0, sum: 0 }; this.paint(); })),
      head('Timer'), this.timer ? row(mmss(Math.max(0, this.timer - g.clock.t)), '') : null, el('div', { class: 'tools' }, [1, 5, 15].map((m) => btn(`${m} min`, () => { this.timer = g.clock.t + m * 60; this.paint(); }))),
    ].filter((x) => !!x) as Node[];
  }
  private notes(): Node[] {
    return [el('textarea', { rows: 14, placeholder: tr('Write something…'), 'aria-label': tr('Notes'), value: this.extra.notes, oninput: (e: Event) => (this.extra.notes = (e.target as HTMLTextAreaElement).value) })];
  }
  private music(): Node[] {
    const s = this.game.sound;
    const songs = ['Rain on the void deck', 'Last train to Punggol', 'Kopi, less sweet', 'Causeway at 4 am'];
    return [p('Made by the phone as it plays. No two times are the same.'), ...songs.map((n, i) => row(n, s.playing === i ? '❚❚' : '▶', ['Slow', 'Night', 'Morning', 'Low'][i], () => { s.start(); s.tune(s.playing === i ? -1 : i); this.game.life.need.mood = clamp(this.game.life.need.mood + 0.3, 0, 100); this.paint(); })), el('label', { class: 'slide' }, tr('Volume'), el('input', { type: 'range', min: '0', max: '100', value: String(s.volume.music * 100), oninput: (e: Event) => (s.volume.music = Number((e.target as HTMLInputElement).value) / 100) }))];
  }
  private health(): Node[] {
    const L = this.game.life;
    const name: Record<Need, string> = { food: 'Food', drink: 'Water', energy: 'Sleep', clean: 'Freshness', mood: 'Mood', health: 'Health' };
    return [...NEEDS.map((k) => el('div', { class: 'meter tall' }, el('span', {}, tr(name[k])), el('i', { style: `--v:${pct(L.need[k])}%` }), el('b', {}, tr(mood(L.need[k]))))), row('Walked', far(this.extra.metres), `${Math.round(this.extra.metres / 0.74).toLocaleString('en')} steps`), p(L.advice(this.game.clock.t) ?? 'You are doing well.'), btn('Find a clinic', () => { const s = this.game.closest(['clinic', 'hospital'], this.game.outdoors(), 6000); s ? this.options({ name: shopName(s.kind, s.id, s.name), x: s.x, z: s.z }) : this.game.hud.toast('No clinic is open near here.'); })];
  }
  private system(): Node[] {
    const L = this.game.life;
    return [row('Name', L.phone.name), row('Battery', `${Math.round(L.phone.battery)}%`, 'Charges at home'), row('Dark mode', tr(L.phone.dark ? 'On' : 'Off'), '', () => { L.phone.dark = !L.phone.dark; this.paint(); }), row('Silent', tr(this.game.silent ? 'On' : 'Off'), '', () => { this.game.silent = !this.game.silent; this.paint(); }), row('Screen', L.phone.cracked ? 'Cracked' : 'Fine', L.phone.cracked ? 'An electronics shop can repair it' : ''), row('Game settings', '›', 'Language, picture, sound, controls', () => { this.game.togglePhone(false); this.settings(); }), row('Blocked numbers', String(this.game.social.blocked.length))];
  }

  // ---- things that happen by themselves ----
  private last = 0;
  private at = { x: 0, z: 0 };
  private warned = '';
  private slow(): void {
    const g = this.game;
    const t = g.clock.t;
    const L = g.life;
    const e = this.extra;
    const s = g.spot;
    if (s.at === 'street') {
      const d = Math.hypot(g.me.x - this.at.x, g.me.z - this.at.z);
      if (d < 6) e.metres += d;
    }
    [this.at.x, this.at.z] = [g.me.x, g.me.z];
    if (s.at === 'platform') {
      const name = g.play.stations[s.kit.p.station].name;
      if (!e.visited.includes(name)) e.visited.push(name);
    }
    if (s.at === 'ride' && e.stopAlarm && s.m.at.at < 0) {
      if (g.stopName(s.m.service, s.m.at.next) === e.stopAlarm) {
        e.stopAlarm = '';
        g.sound.play('ring');
        g.hud.toast(`Get ready: your stop is next.`);
      }
    }
    for (const a of e.alarms) if (a.on && a.rang < Math.floor(t / DAY) && hourOf(t) >= a.h + a.m / 60) {
      a.rang = Math.floor(t / DAY);
      if (hourOf(t) < a.h + a.m / 60 + 0.5) (g.sound.play('ring'), g.hud.toast(`Alarm: ${clockText(a.h * 3600 + a.m * 60)}`));
    }
    if (this.timer && t > this.timer) (this.timer = 0, g.sound.play('ring'), g.hud.toast('Your timer has ended.'));
    for (const q of e.parcels.filter((k) => t > k.at)) {
      e.parcels.splice(e.parcels.indexOf(q), 1);
      const same = L.bag.find((b) => b.item.id === q.item.id);
      if (same) same.left++;
      else L.bag.push({ item: q.item, left: 1 });
      if (q.item.mood) L.need.mood = clamp(L.need.mood + q.item.mood, 0, 100);
      g.message('Parcel service', `Your ${q.item.name.toLowerCase()} was delivered. It is in your bag.`);
    }
    const month = String(dateOf(t).getUTCMonth());
    if (this.warned !== month && Object.values(L.ledger.spent(t - (dateOf(t).getUTCDate() - 1) * DAY - (t % DAY))).reduce((a, b) => a + b, 0) > e.budget) {
      this.warned = month;
      g.message('Harbour Bank', `You have passed your budget of ${money(e.budget)} for this month.`);
    }
    if (g.taxi?.here && t > g.taxi.at) {
      g.taxi = null;
      g.parked = g.parked.filter((q) => q.kind !== 'taxi');
      g.message('Rides', 'Your driver waited, but had to go. No charge this time.');
    }
    if (g.taxi && !g.taxi.here && t > g.taxi.at) {
      const ride = g.taxi;
      ride.here = true;
      void g.deliverCar('taxi', false, 1).then((ok) => {
        if (!ok) return (g.taxi = null, g.message('Rides', 'Your driver could not reach you. Walk to a bigger road and book again.'));
        g.message('Rides', `Your ride to ${ride.to?.name} is here. The driver waits for a few minutes.`);
      });
      ride.at = t + 600;
    }
    // now and then, a friend rings
    const slot = Math.floor(t / 1200);
    if (slot !== this.last) {
      this.last = slot;
      const f = pick(g.social.known(), luck(slot, 71));
      if (f && !this.call && hourOf(t) > 9 && hourOf(t) < 21.5 && luck(slot, 70) < 0.035 && g.clock.rate === 1) this.ring(f);
    }
    if (this.call && !this.call.on && t > this.call.until) {
      g.message(this.call.f.id, pick(['I called just now. Nothing urgent!', 'Missed you. Call me back?'], luck(slot)));
      this.call = null;
    }
    if (this.open && (this.stack[this.stack.length - 1]?.live || !this.stack.length || this.call) && ++this.beat % 5 === 0) this.paint();
    else if (this.open && this.beat % 5 === 0 && this.stack[this.stack.length - 1]?.view === this.apps[0].view && this.map.follow) this.repaintMap?.();
  }
  private beat = 0;
  save(): Extra {
    return structuredClone(this.extra);
  }
  load(x?: Extra): void {
    if (x) Object.assign(this.extra, structuredClone(x));
    this.stack = [];
    this.locked = true;
    this.call = null;
  }
}
