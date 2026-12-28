/** Journeys: from the ticket on the phone to the seat at the window, the desk of a foreign officer and the way home. Planes and boats keep to their timetables, with or without the player. */
import { Euler, Group, Mesh, PlaneGeometry, Quaternion, Vector3 } from 'three';
import { Mesher } from '../mesher';
import { mood } from '../materials';
import { type BoatPose, REST, type Route, type Sailing, WAIT } from '../sim/boats';
import { type Cents, clamp, clockText, DAY, dateText, dayKind, luck, money, pick, span } from '../sim/core';
import { AIRLINES, type Airport, CITIES, type City, city, type Pose, SKY, type Turn } from '../sim/flights';
import { departure, HOME, OUT, readReturn, type Return } from '../sim/passport';
import type { Trip } from '../sim/life';
import type { Place } from '../sim/planner';
import { sun } from '../sim/sun';
import type { Game } from './game';
import { BODY, Cabin, matrixOf } from './planes';
import { board } from './rooms';
import { cabinLook } from './vehicles';
import type { Standing } from './rooms';
import { dialog, dialogOpen, fade } from './ui';

/** Singaporeans fill in Malaysia's digital arrival card from this day on: 1 January 2027, the seventh day of the game. */
export const CARD_FROM = 6 * DAY;
/** About what one Singapore dollar buys, December 2026. */
export const RATE = { malaysia: [3.22, 'RM'], japan: [124, '¥'] } as const;
export const foreign = (c: Cents, land: 'malaysia' | 'japan'): string => {
  const [r, sign] = RATE[land];
  const v = (c / 100) * r;
  return `${sign}${land === 'japan' ? (Math.round(v / 10) * 10).toLocaleString('en') : v.toFixed(v < 100 ? 2 : 0)}`;
};
/** Addresses of the sister worlds. They stay empty until those games exist: see worlds.js next to the game. */
interface Worlds { malaysia?: string; japan?: string }
const worlds = (): Worlds => (globalThis as { simWorlds?: Worlds }).simWorlds ?? {};
export const WORLD = { malaysia: 'MalaySim', japan: 'JapanSim' } as const;
const SEA: City = { ...CITIES[0]!, code: 'DSU', city: 'Desaru', airport: 'Desaru Coast Ferry Terminal', out: 90, back: 90 };
export const place = (code: string): City => (code === 'DSU' ? SEA : city(code));
const BOOK = 45 * 60; // a flight can be booked until this long before it leaves
const OPEN = 40 * 60; // boarding begins
const SHUT = 8 * 60; // and ends

export type Flying = { at: 'flight'; q: Turn; way: 'out' | 'in'; cabin: Cabin; seat: number; told: string };
export type Sailing_ = { at: 'boat'; sail: Sailing; seat: number; told: string };

export class Travels {
  readonly air: Airport | null;
  /** Where one walks into the terminals and the ferry halls. */
  readonly doors: { name: string; kind: 'terminal' | 'pier'; n: number; x: number; z: number; reach: number }[] = [];
  private readonly pose: Pose = { x: 0, y: 0, z: 0, h: 0, pitch: 0, bank: 0, v: 0 };
  private lastH = 0;
  private readonly signs = new Group();
  private readonly quat = new Quaternion();

  constructor(private readonly g: Game) {
    this.air = g.play.airport;
    const stop = (code: string) => g.play.stops.find((s) => s.code === code);
    for (const [n, code] of [[1, '95029'], [2, '95129'], [3, '95109'], [4, '95209']] as const) {
      const s = stop(code);
      if (s) this.doors.push({ name: `Changi Airport Terminal ${n}`, kind: 'terminal', n, x: s.x, z: s.z, reach: 26 });
    }
    // the station lies between Terminals 2 and 3
    const st = g.play.stations.find((s) => s.name === 'Changi Airport');
    st?.exits.forEach((e, i) => this.doors.push({ name: `Changi Airport Terminal ${i ? 2 : 3}`, kind: 'terminal', n: i ? 2 : 3, x: e.x, z: e.z, reach: 13 }));
    const pier = (name: string, n: number, x: number, z: number) => this.doors.push({ name, kind: 'pier', n, x, z, reach: 45 });
    pier('Tanah Merah Ferry Terminal', 0, 15208, -2945);
    pier('Marina South Pier', 1, 1255, 1790);
    g.world.outside.add(this.signs);
  }

  // ---- signs at the entrances ----
  private signed = false;
  private postSigns(): void {
    if (this.signed) return;
    for (const d of this.doors) if (Math.hypot(d.x - this.g.me.x, d.z - this.g.me.z) < 200) {
      if (this.signs.children.some((c) => c.userData.door === d)) continue;
      // beside the footpath, where people come by
      const near = this.g.city.nearestLink(d, 60, (l) => l.kind === 0 || l.kind === 2);
      if (!near) continue;
      const at = { x: 0, y: 0, z: 0 };
      const h = near.link.track.place(near.d, at);
      const [sx, sz] = [at.x + Math.cos(h) * 3.1, at.z + Math.sin(h) * 3.1];
      const y = this.g.world.land(sx, sz);
      const m = new Mesher();
      for (const s of [-1.5, 1.5]) m.box(s, -0.4, 0, 0.06, 0.06, 3.4, 0, 0x7d888c);
      const o = new Group();
      o.add(new Mesh(m.geometry()!, cabinLook));
      const text = d.kind === 'terminal' ? `Terminal ${d.n}\nDepartures` : `${d.name}\nFerries`;
      for (const s of [0, Math.PI]) {
        const p = new Mesh(new PlaneGeometry(3.4, 0.95), board(text, '#e0a83a', '#1a1c1d', 3.6));
        p.position.set(0, 2.55, s ? -0.07 : 0.07);
        p.rotation.y = s;
        o.add(p);
      }
      o.position.set(sx, y, sz);
      o.rotation.y = -h;
      o.userData.door = d;
      this.signs.add(o);
    }
  }

  // ---- tickets ----
  get trip(): Trip | null {
    return this.g.life.trips.find((t) => t.stage !== 'done') ?? null;
  }
  /** Price of a return ticket with taxes: dearer on busy days and at the last minute. */
  price(q: Turn, now: number): Cents {
    const c = q.to;
    const days = (q.off - now) / DAY;
    const k = (0.82 + luck(Math.floor(q.off / 3600), c.km) * 0.5) * (dayKind(q.off) ? 1.18 : 1) * (days < 0.5 ? 1.35 : days < 2 ? 1.12 : 1) * (q.line === 'SM' ? 0.78 : q.line === 'ST' ? 1.15 : 1);
    return Math.round(((c.price ?? 0) * k + departure(q.off, c.land)) / 100) * 100;
  }
  next(code: string): Turn[] {
    // not every plane has seats left: one about every hour and a half, for the next two days
    const out: Turn[] = [];
    for (const q of this.air?.leaving_(code, this.g.clock.t + BOOK, 220) ?? []) if (out.length < 24 && (!out.length || q.off - out.at(-1)!.off > 80 * 60)) out.push(q);
    return out;
  }
  gate(q: Turn): { ref: string; terminal: number } {
    const s = this.air!.air.stands[q.stand]!;
    return { ref: s.ref, terminal: s.terminal };
  }
  book(q: Turn): boolean {
    const { g } = this;
    if (this.trip) return g.hud.toast('You already have a ticket. Finish that journey first.'), false;
    const cost = this.price(q, g.clock.t);
    if (!g.life.pay(cost, 'airline', `${AIRLINES[q.line]!.name} to ${q.to.city} and back`, 'Travel', g.clock.t, ['bank', 'credit'])) return g.sound.play('deny'), g.hud.toast('Not enough money for this ticket.'), false;
    const { ref, terminal } = this.gate(q);
    g.life.trips.push({ code: q.to.code, by: 'air', flight: q.id, number: q.number, leaves: q.off, gate: ref, terminal, paid: cost, stage: 'booked', bag: false, card: false, changed: 0, since: 0, back: '' });
    if (g.life.trips.length > 20) g.life.trips.shift();
    g.sound.play('coin');
    g.message(AIRLINES[q.line]!.name, `Your ticket: ${q.number} to ${q.to.city}, ${dateText(q.off)}, ${clockText(q.off)}, Changi Airport Terminal ${terminal}, gate ${ref}. Please be at the airport two hours before. The gate closes ${SHUT / 60} minutes before departure. The way back is open: choose your flight home when you are there.`);
    return true;
  }
  /** Give the ticket back. Taxes come back in full, half of the rest. */
  cancel(): void {
    const t = this.trip;
    if (!t || t.stage === 'away' || t.stage === 'back' || t.by === 'sea') return;
    const tax = departure(t.leaves, place(t.code).land);
    const back = tax + Math.round((t.paid - tax) / 2);
    this.g.life.ledger.post({ at: this.g.clock.t, from: 'airline', to: 'bank', amount: back, memo: `Refund, ${t.number}`, category: 'Travel' });
    t.stage = 'done';
    this.g.hud.toast(`Ticket cancelled. ${money(back)} came back.`);
  }
  cardNeeded(t: Trip): boolean {
    return place(t.code).land === 'malaysia' && !t.card && t.leaves >= CARD_FROM - 12 * 3600;
  }
  fillCard(): void {
    const t = this.trip;
    if (!t) return;
    if (t.leaves - this.g.clock.t > 3 * DAY) return this.g.hud.toast('The arrival card opens three days before you arrive.');
    t.card = true;
    this.g.sound.play('good');
    this.g.hud.toast('Arrival card sent. It is free, and you show the code to the officer.');
  }
  /** The terminal that belongs to the ticket, as a goal for the map. */
  goal(): Place | null {
    const t = this.trip;
    if (!t) return null;
    const d = this.doors.find((q) => (t.by === 'sea' ? q.kind === 'pier' && q.n === 0 : q.kind === 'terminal' && q.n === t.terminal));
    return d ? { name: d.name, x: d.x, z: d.z } : null;
  }

  // ---- what can be used outdoors ----
  look(add: (x: number, z: number, reach: number, text: string, go: () => void, weight?: number) => void): void {
    const { g } = this;
    const me = g.me;
    this.postSigns();
    for (const d of this.doors) if (Math.hypot(d.x - me.x, d.z - me.z) < d.reach) {
      const back = { x: me.x, y: me.y, z: me.z, h: g.cam.yaw + Math.PI };
      add(me.x, me.z, 3, `Enter ${d.name}`, () => void fade(() => (d.kind === 'terminal' ? this.terminal(d.n, back) : this.pier(d.name, d.n, back))), 0.55);
      break;
    }
    // small boats are boarded at the pier itself
    for (const o of g.play.harbour.at(me.x, me.z, 60)) {
      if (o.route.abroad) continue;
      const to = o.route.ends[o.dir ? 0 : 1];
      const [dep] = g.play.harbour.next(o.route, o.dir, g.clock.t - 1, 1);
      if (dep === undefined) continue;
      const gap = dep - g.clock.t;
      const cost = this.fare(o.route);
      if (gap < WAIT - 20) add(me.x, me.z, 3, `Board the ${o.route.hull === 'bumboat' ? 'bumboat' : 'ferry'} to ${to}${cost ? ` (${money(cost)})` : ''}`, () => this.embark({ route: o.route, dir: o.dir, dep }), 1.2);
      else add(me.x, me.z, 3, `Next boat to ${to}: ${dep - g.clock.t > 12 * 3600 ? `${dateText(dep)}, ` : ''}${clockText(dep)}. Wait for it`, () => void g.pass(gap - WAIT + 60, 1, 'Waiting by the sea', () => void g.arrive({ x: me.x, y: me.y, z: me.z })), 0.4);
    }
  }
  private boards(n: number): string[] {
    const t = this.g.clock.t;
    const list = [...(this.air?.day(Math.floor(t / DAY)) ?? []), ...(this.air?.day(Math.floor(t / DAY) + 1) ?? [])].filter((q) => q.off > t && this.gate(q).terminal === n).sort((a, b) => a.off - b.off).slice(0, 4);
    return list.map((q) => `${clockText(q.off)}   ${q.number}   ${q.to.city}   ${this.gate(q).ref}`);
  }
  terminal(n: number, back: { x: number; y: number; z: number; h: number }): void {
    this.g.enter({ kind: 'terminal', id: n, name: `Changi Airport  ·  Terminal ${n}`, extra: { lines: this.boards(n) } }, back);
    const t = this.trip;
    if (t?.by === 'air' && t.stage !== 'away' && t.terminal !== n) this.g.hud.toast(`Your flight leaves from Terminal ${t.terminal}. You can check in here all the same: the Skytrain and a free bus join the terminals.`, 7000);
  }
  private airside(): void {
    const t = this.trip!;
    const s = this.g.spot;
    const back = s.at === 'room' ? s.back : { ...this.g.me };
    this.g.enter({ kind: 'airside', id: 40 + t.terminal, name: `Terminal ${t.terminal}  ·  Airside`, extra: { lines: [`${t.number}  ${place(t.code).city}`, `Gate ${t.gate}   ${clockText(t.leaves)}`, `Boarding from ${clockText(t.leaves - OPEN)}`] } }, back);
  }
  private lounge(): void {
    const t = this.trip!;
    const { g } = this;
    const s = g.spot;
    const back = s.at === 'room' ? s.back : { ...g.me };
    const q = this.air!.turn(t.flight)!;
    const p = this.air!.air.stands[q.stand]!;
    const [fx, fz] = [Math.sin(p.h), -Math.cos(p.h)];
    // in front of the nose, on the side away from the bridge
    const at = { x: Math.round(p.x + fx * 13.5 - fz * 12), y: g.world.land(p.x, p.z) + 4.3, z: Math.round(p.z + fz * 13.5 + fx * 12) };
    const dots = [-fz, fx, fz, -fx]; // how much each wall faces the building: north, east, south, west
    const solid = dots.indexOf(Math.max(...dots));
    g.enter({ kind: 'lounge', id: q.stand + 100, name: `Gate ${t.gate}`, extra: { lines: [`${t.number}   ${place(t.code).city}`, `Boarding ${clockText(t.leaves - OPEN)}   Departure ${clockText(t.leaves)}`], solid, at } }, back, true);
  }
  /** Before every step: the walls of the real building are not drawn inside the lounge. */
  frame(): void {
    const s = this.g.spot;
    if (s.at === 'room' && s.info.kind === 'lounge') {
      mood.uBoxA.value.set(s.o.x - s.room.w / 2 - 0.4, s.o.y - 0.6, s.o.z - s.room.d / 2 - 0.4);
      mood.uBoxB.value.set(s.o.x + s.room.w / 2 + 0.4, s.o.y + s.room.h + 0.5, s.o.z + s.room.d / 2 + 0.4);
    } else mood.uBoxA.value.set(1e9, 1e9, 1e9);
  }

  // ---- what people do in the halls ----
  act(act: string, arg: string): void {
    const { g } = this;
    const s = g.spot;
    if (s.at !== 'room') return;
    const t = this.trip;
    const now = g.clock.t;
    const late = t && t.by === 'air' && ['booked', 'checked', 'cleared'].includes(t.stage) && now > t.leaves - SHUT;
    if (late && /checkin|depart|gate|board|waitgate/.test(act)) return this.missed(t);
    switch (act) {
      case 'checkin':
        if (!t || t.by !== 'air' || t.stage === 'away') return void dialog('Check-in', 'You have no ticket yet. Buy one in the Travel app on your phone, or here at the desk.', this.offers(), { wide: true });
        if (t.stage !== 'booked') return g.hud.toast(`You are checked in. Go to gate ${t.gate}.`);
        if (t.leaves - now > 24 * 3600) return g.hud.toast(`Check-in for ${t.number} opens a day before departure.`);
        t.stage = 'checked';
        if (arg === 'machine') {
          g.sound.play('tap');
          return g.hud.toast(`Boarding pass printed. Seat ${this.seatName(t)}, gate ${t.gate}, boarding from ${clockText(t.leaves - OPEN)}.`, 6000);
        }
        t.bag = true;
        g.sound.play('good');
        return void dialog('Check-in', `“Good day! To ${place(t.code).city}? One bag. Seat ${this.seatName(t)}, by the window. Your gate is ${t.gate}, in Terminal ${t.terminal}. Boarding starts at ${clockText(t.leaves - OPEN)}. Have a good flight!”`, [], { cancel: 'Thank you' });
      case 'depart':
        if (!t || t.by !== 'air' || t.stage === 'booked') return (g.sound.play('deny'), g.hud.toast(t ? 'Check in first.' : 'Only people with a boarding pass may go through. Buy a ticket in the Travel app.'));
        return void g.pass(12 * 60, 1.2, 'Passport, belt, keys, water bottle…', () => {
          t.stage = 'cleared';
          this.stamp('singapore', true);
          this.airside();
          g.hud.toast(`Welcome to the other side. ${t.number} boards from ${clockText(t.leaves - OPEN)} at gate ${t.gate}.`, 6000);
        });
      case 'airinfo': return void dialog('Information', `“How can I help?”`, [
        { text: 'What do I need to fly?', go: () => void dialog('Information', '“Your passport and a ticket. Check in at a desk or a machine, go through immigration and security, and be at your gate when boarding starts. Singaporeans need no visa for a short stay in Malaysia (30 days) or Japan (90 days). For Malaysia you fill in the digital arrival card from 1 January 2027.”', []) },
        { text: 'What is in the price of a ticket?', go: () => void dialog('Information', `“Everybody who leaves from Changi today pays ${money(departure(g.clock.t))}, and from 1 January 2027 a little more for greener fuel: $1 to Southeast Asia, $2.80 to Japan. It is part of your ticket already.”`, []) },
        { text: 'Where is the train to the city?', go: () => g.guideTo({ name: 'Changi Airport station', x: 15268, z: -7726 }) }]);
      case 'rest': return void g.pass(3600, 0.6, 'A quiet corner', () => { g.life.need.energy = clamp(g.life.need.energy + 9, 0, 100); });
      case 'gate': return t ? void g.pass(8 * 60, 2, `Along the moving walkways to gate ${t.gate}`, () => this.lounge()) : g.leaveRoom();
      case 'airside': return void g.pass(6 * 60, 2, '', () => this.airside());
      case 'waitgate': {
        if (!t) return;
        const w = t.leaves - OPEN + 60 - now;
        if (w <= 0) return g.hud.toast('Boarding has begun.');
        const here = { ...g.me };
        return void g.pass(w, 0.8, 'Planes come and go', () => Object.assign(g.me, here));
      }
      case 'board': {
        if (!t) return;
        if (now < t.leaves - OPEN) return g.hud.toast(`Boarding starts at ${clockText(t.leaves - OPEN)}.`);
        const q = this.air!.turn(t.flight)!;
        return void g.pass(5 * 60, 1.2, 'Down the bridge and to your seat', () => {
          this.sit(q, 'out');
          g.hud.say(`Welcome on board ${AIRLINES[q.line]!.name} flight ${q.number} to ${q.to.city}.`);
        });
      }
      case 'exchange': return this.exchange(arg === 'japan' || arg === 'malaysia' ? arg : (t && place(t.code).land) || 'malaysia');
      case 'passport': return this.passport();
      case 'bag':
        if (!t?.bag) return g.hud.toast('You have only hand luggage. Walk on.');
        return void g.pass(9 * 60, 1, 'Black suitcase, black suitcase, black suitcase…', () => { t.bag = false; g.hud.toast('There it is!'); });
      case 'city': return s.info.extra?.country === 'singapore' ? this.homeAgain() : this.intoTheCity();
      case 'home': return this.flyHome();
      case 'gohome': return void dialog('Transport', '“The train goes from Terminals 2 and 3, change at Tanah Merah or Expo. Buses 24, 27, 34, 36, 53, 110 and 858 stop at the terminals. Taxis wait outside.”', [{ text: 'Guide me home', go: () => { const h = g.life.home; g.guideTo({ name: 'Home', x: h.x, z: h.z }); } }]);
      case 'ferry': return this.buyFerry();
      case 'sail': return this.goSailing();
    }
  }
  private offers() {
    const now = this.g.clock.t;
    return CITIES.filter((c) => c.price).flatMap((c) => this.next(c.code).slice(0, 2)).sort((a, b) => a.off - b.off).slice(0, 8).map((q) => ({ text: `${q.to.city}, ${clockText(q.off)}`, hint: `${dateText(q.off)}  ·  ${q.number}  ·  ${money(this.price(q, now))} there and back`, go: () => void this.book(q) }));
  }
  private missed(t: Trip): void {
    const { g } = this;
    const list = this.air!.leaving_(t.code, g.clock.t + BOOK, 1);
    const q = list[0];
    dialog('You missed your flight', `Gate ${t.gate} closed at ${clockText(t.leaves - SHUT)}. The airline can put you on the next plane.`, q ? [{ text: `Fly at ${clockText(q.off)}, ${dateText(q.off)}`, hint: 'Change fee $50.00', go: () => {
      if (!g.life.pay(5000, 'airline', 'Change fee', 'Travel', g.clock.t, ['bank', 'credit'])) return g.hud.toast('Not enough money for that.');
      const { ref, terminal } = this.gate(q);
      Object.assign(t, { flight: q.id, number: q.number, leaves: q.off, gate: ref, terminal });
      g.hud.toast(`New flight: ${q.number}, gate ${ref}, ${clockText(q.off)}.`);
      if (g.spot.at === 'room' && g.spot.info.kind === 'lounge') this.airside();
    } }] : [], {});
  }
  seatName(t: Trip): string {
    const wide = place(t.code).wide;
    const n = (wide ? 33 : 20) + Math.floor(luck(t.leaves, 4) * 7); // behind the wing, where one sees the ground
    return `${n + 1}${luck(t.leaves, 5) < 0.5 ? 'A' : wide ? 'K' : 'F'}`;
  }
  private seatId(cabin: Cabin, name: string): number {
    const row_ = parseInt(name, 10) - 1;
    const left = name.endsWith('A');
    return cabin.best.find((k) => cabin.seats[k]!.row === Math.min(row_, cabin.seats.at(-1)!.row) && cabin.seats[k]!.x < 0 === left) ?? cabin.best[0]!;
  }
  private stamp(land: string, out: boolean): void {
    this.g.life.stamps.push({ land, at: this.g.clock.t, out });
    if (this.g.life.stamps.length > 60) this.g.life.stamps.shift();
  }
  private exchange(land: 'malaysia' | 'japan'): void {
    const { g } = this;
    const L = g.life;
    dialog('Money changer', `S$1.00 buys about ${land === 'japan' ? '¥124' : 'RM 3.22'}. Cards work nearly everywhere, but cash is handy at small stalls.`, [2000, 5000, 10000, 20000].map((c) => ({ text: `${money(c)}  →  ${foreign(Math.round(c * 0.985), land)}`, off: !L.ledger.can('bank', c), go: () => {
      const keep = Math.round(c * 0.985);
      L.ledger.post({ at: g.clock.t, from: 'bank', to: 'cash', amount: keep, memo: `Changed to ${land === 'japan' ? 'yen' : 'ringgit'}`, category: 'Cash' });
      L.ledger.post({ at: g.clock.t, from: 'bank', to: 'money changer', amount: c - keep, memo: 'Money changer', category: 'Travel' });
      if (this.trip) this.trip.changed += keep;
      g.sound.play('coin');
      g.hud.toast(`${foreign(keep, land)} in your wallet.`);
    } })));
  }

  // ---- in the plane ----
  private sit(q: Turn, way: 'out' | 'in'): void {
    const { g } = this;
    const t = this.trip;
    g.leaveNow();
    const cabin = new Cabin(q.wide);
    g.world.inside.add(cabin.group);
    const seat = this.seatId(cabin, t ? this.seatName(t) : '7A');
    this.air!.pose(q, g.clock.t, this.pose);
    this.lastH = this.pose.h;
    g.cam.first = true;
    // looking out over the wing
    g.cam.yaw = this.pose.h + (cabin.seats[seat]!.x < 0 ? -1.2 : 1.2);
    g.cam.pitch = -0.12;
    g.world.deep = false;
    g.world.indoors = false;
    g.crowd.walkers = [];
    g.traffic.cars = [];
    g.spot = { at: 'flight', q, way, cabin, seat, told: '' };
    this.flight(0);
  }
  /** Put the player back into a flight that was saved. */
  resume(id: string, way: 'out' | 'in'): boolean {
    const q = this.air?.turn(id);
    if (!q) return false;
    this.sit(q, way);
    return true;
  }
  resumeBoat(route: number, dir: 0 | 1, dep: number, seat: number): boolean {
    const r = this.g.play.harbour.routes.find((q) => q.id === route);
    if (!r) return false;
    this.g.leaveNow();
    this.g.spot = { at: 'boat', sail: { route: r, dir, dep }, seat, told: '' };
    this.lastH = this.g.play.harbour.pose({ route: r, dir, dep }, this.g.clock.t, this.boatPose).h;
    this.boat();
    return true;
  }
  private land(p: Pose): number {
    return p.y < 60 ? Math.max(0, this.g.world.land(p.x, p.z)) : 5;
  }
  flight(dt: number): void {
    const { g } = this;
    const s = g.spot;
    if (s.at !== 'flight') return;
    const t = g.clock.t;
    const { q, cabin } = s;
    const p = this.air!.pose(q, t, this.pose);
    matrixOf(p, this.land(p), cabin.group.matrix);
    cabin.group.matrixWorldNeedsUpdate = true;
    const seat = cabin.seats[s.seat]!;
    const w = cabin.world(seat.x, seat.y, seat.z);
    const turned = Math.atan2(Math.sin(p.h - this.lastH), Math.cos(p.h - this.lastH));
    g.cam.yaw += turned;
    this.lastH = p.h;
    Object.assign(g.me, { x: w.x, y: w.y, z: w.z, h: p.h, v: 0, vy: 0 });
    g.setPose('sit');
    void dt;
    this.speak(s, t);
    if (s.way === 'out' && t > q.up + SKY - 14 && !this.busy) this.cruise(s);
    if (s.way === 'in' && t > q.off - 25 * 60 && !this.busy) this.getOff();
  }
  private busy = false;
  private tell(s: { told: string }, key: string, text: string, voice = true): void {
    if (s.told.includes(`|${key}|`)) return;
    s.told += `|${key}|`;
    this.g.sound.play('doors');
    if (voice) this.g.sound.say([['en-SG', text]], text);
    else this.g.hud.say(text);
  }
  private speak(s: Flying, t: number): void {
    const { q } = s;
    const land = place(q.to.code);
    if (s.way === 'out') {
      if (t > q.off - 90 && t < q.off + 20) this.tell(s, 'doors', 'Boarding is complete. Cabin crew, please arm the doors and cross-check.');
      else if (t > q.off + 150 && t < q.up - 60) this.tell(s, 'safe', 'Please fasten your seat belt, put your seat upright and open the window shade. The nearest exit may be behind you.');
      else if (t > q.up - 28 && t < q.up) this.tell(s, 'go', 'Cabin crew, please be seated for take-off.');
      else if (t > q.up + 120) this.tell(s, 'view', `Good ${this.greet(t)} from the flight deck. We are on our way to ${land.city}. The flight takes about ${span((q.to.out - 25) * 60)}.`);
    } else {
      if (t < q.down - 100) this.tell(s, 'down', 'Ladies and gentlemen, we are about to land in Singapore. Please fasten your seat belt and put your table away.');
      else if (t > q.down + 26 && t < q.on) this.tell(s, 'home', `Welcome to Singapore. The local time is ${clockText(t)}. To Singaporeans and residents: a warm welcome home.`);
      else if (t > q.on + 5) this.tell(s, 'off', 'You may now leave the plane. Please take all your things with you.');
    }
  }
  private greet(t: number): string {
    const h = (t % DAY) / 3600;
    return h < 12 ? 'morning' : h < 18 ? 'afternoon' : 'evening';
  }
  flightChoices(s: Flying): { d: number; text: string; go: () => void }[] {
    const { g } = this;
    const { q } = s;
    const t = g.clock.t;
    const out: { d: number; text: string; go: () => void }[] = [];
    if (s.way === 'in' && t > q.on + 8) out.push({ d: 0, text: 'Get off the plane', go: () => this.getOff() });
    else out.push({ d: 0, text: this.skipText(s, t), go: () => this.skip() });
    out.push({ d: 1, text: g.cam.first ? 'Look at the plane from outside' : 'Back to your seat', go: () => (g.cam.first = !g.cam.first) });
    return out;
  }
  private skipText(s: Flying, t: number): string {
    const { q } = s;
    if (s.way === 'out') return t < q.off - 25 ? `Skip to push back (${clockText(q.off)})` : t < q.up - 30 ? 'Skip to the runway' : `Fly on to ${place(q.to.code).city}`;
    return t < q.down - 40 ? 'Skip to the landing' : 'Skip to the gate';
  }
  /** Jump ahead: to the next thing worth seeing. */
  skip(): void {
    const { g } = this;
    const s = g.spot;
    if (this.busy) return;
    const t = g.clock.t;
    if (s.at === 'flight') {
      const { q } = s;
      const to = s.way === 'out' ? (t < q.off - 25 ? q.off - 15 : t < q.up - 30 ? q.up - 14 : 0) : t < q.down - 40 ? q.down - 28 : t < q.on + 8 ? q.on + 10 : 0;
      if (!to) return s.way === 'out' ? this.cruise(s) : this.getOff();
      this.busy = true;
      void g.pass(to - t, 0.8, '').then(() => (this.busy = false));
    } else if (s.at === 'boat') {
      const end = s.sail.dep + g.play.harbour.length(s.sail.route);
      const to = t < s.sail.dep - 8 ? s.sail.dep - 4 : t < end - 45 ? end - 40 : 0;
      if (!to) return;
      this.busy = true;
      void g.pass(to - t, 0.8, '').then(() => (this.busy = false));
    }
  }
  private readonly eye = new Vector3();
  private readonly look_ = new Euler(0, 0, 0, 'YXZ');
  /** The view from the seat tilts with the plane. From outside the plane is seen as a whole. */
  camera(): boolean {
    const { g } = this;
    const s = g.spot;
    if (s.at !== 'flight') return false;
    const cam = g.world.camera;
    const p = this.pose;
    const c = g.cam;
    if (c.first || g.lens) {
      const seat = s.cabin.seats[s.seat]!;
      this.eye.set(seat.x + Math.sign(seat.x) * 0.06, s.cabin.floor + 1.17, seat.z - 0.2).applyMatrix4(s.cabin.group.matrix);
      cam.position.copy(this.eye);
      this.quat.setFromRotationMatrix(s.cabin.group.matrix);
      this.look_.set(c.pitch, -(c.yaw - p.h), 0);
      cam.quaternion.copy(this.quat).multiply(new Quaternion().setFromEuler(this.look_));
    } else {
      const far = (s.q.wide ? 78 : 50) * clamp(c.dist / 3.4, 0.6, 2.6);
      const dir = new Vector3(Math.sin(c.yaw) * Math.cos(c.pitch), Math.sin(c.pitch), -Math.cos(c.yaw) * Math.cos(c.pitch));
      const y = p.y + this.land(p) + BODY[+s.q.wide]!.y;
      cam.position.set(p.x, y + 3, p.z).addScaledVector(dir, -far);
      cam.position.y = Math.max(cam.position.y, g.world.land(cam.position.x, cam.position.z) + 1.6);
      cam.lookAt(p.x, y + 2, p.z);
    }
    const fov = g.lens ? 62 / g.lens.zoom ** 0.92 : 60;
    if (Math.abs(cam.fov - fov) > 0.1) {
      cam.fov = fov;
      cam.updateProjectionMatrix();
    }
    return true;
  }
  /** People in the seats around, and one of the crew in the aisle. */
  *aboard(): Generator<{ x: number; y: number; z: number; h: number; seed: number; role: string; pose: Standing['pose']; pitch: number }> {
    const { g } = this;
    const s = g.spot;
    if (s.at === 'flight' && g.cam.first) {
      const mine = s.cabin.seats[s.seat]!;
      const id = s.q.stand * 211 + Math.floor(s.q.off / 60);
      for (let k = 0; k < s.cabin.seats.length; k++) {
        const q = s.cabin.seats[k]!;
        if (k === s.seat || Math.abs(q.z - mine.z) > 5.2 || luck(id, k) > 0.83) continue;
        const w = s.cabin.world(q.x, q.y, q.z);
        yield { x: w.x, y: w.y, z: w.z, h: this.pose.h, seed: id + k * 13, role: '', pose: 'sit', pitch: this.pose.pitch };
      }
      if (this.pose.v < 2 && this.pose.y < 1) {
        const w = s.cabin.world(s.q.wide ? 0.98 : 0, s.cabin.floor, mine.z - 3.4);
        yield { x: w.x, y: w.y, z: w.z, h: this.pose.h + Math.PI, seed: id + 5, role: 'office', pose: 'idle', pitch: 0 };
      }
    }
    for (const b of g.ships.near) {
      const kind = g.ships.kinds[b.sailing.route.hull];
      const aboard = g.spot.at === 'boat' && g.spot.sail.route === b.sailing.route && g.spot.sail.dep === b.sailing.dep && g.spot.sail.dir === b.sailing.dir;
      const id = b.sailing.dep / 60 + b.sailing.route.id * 7 + b.sailing.dir;
      const waiting = g.clock.t < b.sailing.dep ? 1 - (b.sailing.dep - g.clock.t) / WAIT : 1;
      for (let k = 0; k < kind.seats.length; k++) {
        if ((aboard && g.spot.at === 'boat' && g.spot.seat === k) || luck(id, k) > 0.86 * waiting) continue;
        const q = kind.seats[k]!;
        const w = new Vector3(q.x, q.y, q.z).applyMatrix4(b.m);
        yield { x: w.x, y: w.y, z: w.z, h: b.pose.h + q.turn, seed: Math.floor(id) * 31 + k * 17, role: '', pose: 'sit', pitch: 0 };
      }
      if (b.sailing.route.hull === 'bumboat') {
        const w = new Vector3(0.5, 0.64, 4.9).applyMatrix4(b.m);
        yield { x: w.x, y: w.y, z: w.z, h: b.pose.h, seed: 5000 + b.sailing.route.id, role: 'casual', pose: 'idle', pitch: 0 };
      }
    }
  }
  /** Above the clouds the hours pass. Then the plane is there. */
  private cruise(s: Flying): void {
    const { g } = this;
    const { q } = s;
    const c = place(q.to.code);
    this.busy = true;
    const land = q.off + c.out * 60 + 8 * 60;
    void g.pass(Math.max(600, land - g.clock.t), 0.5, `${span((c.out - 20) * 60)} above the clouds`, () => {
      g.life.need.food = clamp(Math.max(g.life.need.food, c.wide ? 62 : g.life.need.food), 0, 100); // a meal on the long flights
      g.life.need.drink = clamp(Math.max(g.life.need.drink, 55), 0, 100);
      this.arriveAbroad(c.code);
    }).then(() => (this.busy = false));
  }
  private arriveAbroad(code: string): void {
    const { g } = this;
    const t = this.trip;
    const c = place(code);
    const door = this.doors.find((d) => (code === 'DSU' ? d.kind === 'pier' && d.n === 0 : d.kind === 'terminal' && d.n === (t?.terminal || 1)))!;
    if (t) Object.assign(t, { stage: 'away', since: g.clock.t });
    g.cam.first = false;
    g.enter({ kind: 'abroad', id: c.km + 7, name: c.airport, extra: { country: c.land, code, lines: [`${c.city}  ·  ${c.country}`, `Local time ${clockText(g.clock.t + c.ahead * 3600)}`] } }, { x: door.x, y: g.world.land(door.x, door.z), z: door.z, h: 0 });
    g.hud.toast(`${c.airport}. ${c.ahead ? `Clocks here are ${c.ahead} hour ahead of Singapore.` : 'The clock is the same as in Singapore.'}`, 6000);
    g.save('auto');
  }
  private passport(): void {
    const { g } = this;
    const s = g.spot;
    if (s.at !== 'room' || s.paid) return;
    const t = this.trip;
    const land = s.info.extra?.country ?? 'singapore';
    const pass = (minutes: number, text: string, say: string) => void g.pass(minutes * 60, 1, text, () => {
      s.paid = true;
      g.me.z = s.o.z + 2.3;
      g.me.h = g.cam.yaw = 0;
      g.sound.play('tap');
      this.stamp(land, false);
      g.hud.toast(say, 5600);
    });
    if (land === 'singapore') return pass(4, 'Face, thumb, gate', 'Welcome home.');
    if (land === 'malaysia') {
      if (t && this.cardNeeded(t)) return void dialog('Immigration', '“Selamat datang. Your digital arrival card, please? You have not filled it in. Please do it on your phone now.”', [{ text: 'Fill in the arrival card (free)', go: () => { t.card = true; pass(18, 'Name, passport, where you will stay…', 'Stamped. You may stay for 30 days without a visa.'); } }], { cancel: 'Not now' });
      return pass(14, 'In the queue', 'Stamped. You may stay for 30 days without a visa.');
    }
    return pass(22, 'Fingerprints and a photo', 'Stamped. You may stay for 90 days without a visa.');
  }

  // ---- abroad ----
  private intoTheCity(): void {
    const { g } = this;
    const s = g.spot;
    const t = this.trip;
    if (s.at !== 'room' || !t) return;
    const c = place(t.code);
    const land = c.land!;
    const address = worlds()[land];
    const L = g.life;
    const stay = (nights: number, cost: Cents, gain: number, text: string) => ({
      text, hint: `About ${money(cost)} (${foreign(cost, land)}) for ${nights ? 'your room, food and transport' : 'food and transport'}`, off: !L.ledger.can('bank', cost) && !L.ledger.can('credit', cost), go: () => {
        if (!L.pay(cost, 'abroad', `${nights ? `${nights} nights` : 'A day'} in ${c.city}`, 'Travel', g.clock.t, ['bank', 'credit'])) return g.hud.toast('Not enough money for that.');
        const h = (g.clock.t % DAY) / 3600;
        const { mood, health } = L.need;
        const until = nights ? nights * DAY + (16 - h) * 3600 : 8 * 3600;
        void g.pass(until, 1, pick(STORIES[land], luck(t.since, nights)), () => {
          Object.assign(L.need, { food: 82, drink: 80, energy: nights ? 88 : 52, clean: nights ? 90 : 58, mood: clamp(Math.max(45, mood) + gain, 0, 100), health });
          this.save(t);
          g.hud.toast(nights ? `${nights} nights later you are back at the airport, with photos and a full heart.` : 'A good day. Your feet hurt.');
        });
      },
    });
    const [day, night] = land === 'japan' ? [11000, 16500] : [6000, 8200];
    this.save(t);
    dialog(c.city, address ? `${WORLD[land]} is open. You can walk into it from here, and come back to Singapore the same way.` : `${WORLD[land]}, the world you can walk through, is still being built. Until it opens you can spend time in ${c.city} like this.`, [
      ...(address ? [{ text: `Enter ${WORLD[land]}`, hint: 'Your name, money and time come with you', go: () => this.cross(address, t) }] : []),
      stay(0, day, 14, 'A day in the city'), stay(2, day * 2 + night * 2, 26, 'Stay for two nights'), stay(4, day * 4 + night * 4, 36, 'Stay for four nights'),
    ], { wide: true, cancel: 'Stay at the airport' });
  }
  /** What the next world may know about the traveller. Written where a page from the same address can read it. */
  record(t: Trip): Record<string, unknown> {
    const L = this.g.life;
    const c = place(t.code);
    return { version: 1, from: 'SimSG', to: c.land, city: c.city, code: c.code, name: L.name, look: L.look, at: this.g.clock.t, cents: { bank: L.ledger.balance('bank'), cash: L.ledger.balance('cash') }, currency: 'SGD', need: L.need, nationality: 'SG', arrivalCard: t.card, returnOpen: true };
  }
  private save(t: Trip): void {
    try {
      localStorage.setItem(OUT, JSON.stringify(this.record(t)));
    } catch { /* some browsers keep nothing */ }
  }
  /** Back from the sister world: time went on there, and money was spent. */
  welcome(): void {
    const { g } = this;
    const t = this.trip;
    const land = t && t.stage === 'away' ? place(t.code).land : null;
    if (!t || !land) return;
    let r: Return | null = null;
    try {
      r = readReturn(localStorage.getItem(HOME), land, g.clock.t);
      localStorage.removeItem(HOME);
    } catch { /* some browsers keep nothing */ }
    if (!r) return;
    const [L, back, was] = [g.life, r, { ...g.life.need }];
    void g.pass(back.seconds, 0, `Back at the airport from ${WORLD[land]}`, () => {
      // what the bank and the wallet cannot cover goes on the credit card
      let left = back.spent;
      for (const from of ['bank', 'cash', 'credit']) {
        const some = Math.min(left, from === 'credit' ? left : Math.max(0, L.ledger.balance(from)));
        if (some > 0 && L.pay(some, 'abroad', `Spent in ${WORLD[land]}`, 'Travel', g.clock.t, [from])) left -= some;
      }
      for (const k of Object.keys(L.need) as (keyof typeof L.need)[]) L.need[k] = back.need[k] ?? was[k];
      this.save(t);
      g.hud.toast(back.note || `Welcome back from ${WORLD[land]}. You spent ${money(back.spent - left)} there.`);
    });
  }
  private cross(address: string, t: Trip): void {
    this.save(t);
    this.g.save('auto');
    if (/^https?:|^\.{0,2}\//.test(address)) location.href = address;
  }
  private flyHome(): void {
    const { g } = this;
    const t = this.trip;
    if (!t) return;
    const c = place(t.code);
    if (t.code === 'DSU') {
      const r = g.play.harbour.routes.find((q) => q.abroad && q.ride)!;
      const deps = g.play.harbour.next(r, 1, g.clock.t + 900, 2);
      return void dialog('Ferry to Singapore', 'Your ticket is for both ways.', deps.map((dep) => ({ text: `${dateText(dep)}, ${clockText(dep)}`, go: () => void g.pass(dep - g.clock.t + 60 * 60, 0.8, 'On the way home', () => {
        this.stamp('malaysia', true);
        t.stage = 'back';
        this.boardBoat({ route: r, dir: 1, dep });
      }) })));
    }
    const list = this.air!.coming(t.code, g.clock.t + 75 * 60, 6);
    dialog('Flights to Singapore', 'Your ticket is for both ways. Which flight would you like?', list.map((q) => {
      const dep = q.down - c.back * 60 + 15 * 60;
      return { text: `${dateText(dep)}, ${clockText(dep)}`, hint: `${q.numberIn}  ·  lands at ${clockText(q.down)}`, go: () => {
        this.busy = true;
        void g.pass(q.down - SKY + 6 - g.clock.t, 0.6, `${q.numberIn} to Singapore`, () => {
          this.stamp(c.land!, true);
          Object.assign(t, { stage: 'back', back: q.id, number: q.numberIn, terminal: this.gate(q).terminal });
          Object.assign(g.life.need, { food: Math.max(g.life.need.food, 45), drink: Math.max(g.life.need.drink, 50) });
          this.sit(q, 'in');
        }).then(() => (this.busy = false));
      } };
    }), { wide: true });
  }
  private getOff(): void {
    const { g } = this;
    const s = g.spot;
    if (s.at !== 'flight') return;
    const n = this.gate(s.q).terminal || 1;
    const back = this.door(n);
    this.busy = true;
    void g.pass(9 * 60, 1.6, 'Along the travellator', () => {
      g.cam.first = false;
      this.hallHome(n, back);
    }).then(() => (this.busy = false));
  }
  private door(n: number): { x: number; y: number; z: number; h: number } {
    const d = this.doors.find((q) => q.kind === 'terminal' && q.n === n) ?? this.doors[0]!;
    return { x: d.x, y: this.g.world.land(d.x, d.z), z: d.z, h: 0 };
  }
  private hallHome(n: number, back: { x: number; y: number; z: number; h: number }, sea = false): void {
    this.g.enter({ kind: 'arrivals', id: 60 + n, name: sea ? 'Tanah Merah Ferry Terminal  ·  Arrivals' : `Terminal ${n}  ·  Arrivals`, extra: { country: 'singapore', lines: ['Welcome to Singapore', sea ? 'Taxis outside' : 'Train: Terminals 2 and 3'] } }, back);
  }
  private homeAgain(): void {
    const { g } = this;
    const t = this.trip;
    if (t && (t.stage === 'back' || t.stage === 'away')) {
      t.stage = 'done';
      const c = place(t.code);
      g.life.need.mood = clamp(g.life.need.mood + 4, 0, 100);
      g.message('mei', pick([`Wah, back from ${c.city} already! Did you bring me snacks?`, `Welcome home! How was ${c.city}? Come and tell me over kopi.`], luck(t.leaves)));
    }
    const s = g.spot;
    void fade(() => {
      g.leaveRoom();
      if (s.at === 'room') void g.arrive({ x: s.back.x, z: s.back.z });
    });
  }

  // ---- boats ----
  private readonly boatPose: BoatPose = { x: 0, y: 0, z: 0, h: 0, v: 0 };
  /** The island ferries sell one ticket for the whole day. */
  private fare(r: Route): Cents {
    if (r.hull !== 'ferry') return r.price;
    const today = Math.floor(this.g.clock.t / DAY);
    return this.g.life.ledger.entries.some((e) => e.memo === 'Island ferry, day ticket' && Math.floor(e.at / DAY) === today) ? 0 : r.price;
  }
  embark(s: Sailing): void {
    const { g } = this;
    const cost = this.fare(s.route);
    const bum = s.route.hull === 'bumboat';
    if (cost && !g.life.pay(cost, bum ? 'boatman' : 'ferry', bum ? `Bumboat to ${s.route.ends[s.dir ? 0 : 1]}` : 'Island ferry, day ticket', 'Transport', g.clock.t, bum ? ['cash'] : ['bank', 'cash', 'credit'])) return (g.sound.play('deny'), g.hud.toast(bum ? 'The boatman takes only cash. There is a cash machine in Changi Village.' : 'Not enough money for the ticket.'));
    if (cost) g.sound.play('coin');
    this.boardBoat(s);
    g.hud.toast(bum ? 'Mind your step! The boat leaves when it is full.' : `The ferry leaves at ${clockText(s.dep)}.`);
  }
  private boardBoat(s: Sailing): void {
    const { g } = this;
    g.leaveNow();
    const kind = g.ships.kinds[s.route.hull];
    g.world.deep = false;
    g.spot = { at: 'boat', sail: s, seat: kind.seats.indexOf(kind.you), told: '' };
    this.lastH = g.play.harbour.pose(s, g.clock.t, this.boatPose).h;
    g.cam.yaw = this.lastH + (s.route.hull === 'bumboat' ? 0.5 : 0);
    g.cam.pitch = -0.08;
    g.cam.first = s.route.hull === 'bumboat';
    this.boat();
  }
  boat(): void {
    const { g } = this;
    const s = g.spot;
    if (s.at !== 'boat') return;
    const t = g.clock.t;
    const p = g.play.harbour.pose(s.sail, t, this.boatPose);
    const kind = g.ships.kinds[s.sail.route.hull];
    const m = g.ships.afloat(p, t, kind.long, matrixOf({ ...p, pitch: 0, bank: 0 }, 0));
    const q = kind.seats[s.seat]!;
    const w = new Vector3(q.x, q.y, q.z).applyMatrix4(m);
    g.cam.yaw += Math.atan2(Math.sin(p.h - this.lastH), Math.cos(p.h - this.lastH));
    this.lastH = p.h;
    Object.assign(g.me, { x: w.x, y: w.y, z: w.z, h: p.h + q.turn, v: 0, vy: 0 });
    g.setPose('sit');
    if (this.busy) return;
    const end = s.sail.dep + g.play.harbour.length(s.sail.route);
    if (s.sail.route.abroad && s.sail.dir === 0 && t > s.sail.dep + 1500) return this.farOut(s);
    if (t > end + REST - 10) this.ashore();
  }
  boatChoices(s: Sailing_): { d: number; text: string; go: () => void }[] {
    const { g } = this;
    const t = g.clock.t;
    const end = s.sail.dep + g.play.harbour.length(s.sail.route);
    if (t >= end - 1) return [{ d: 0, text: 'Step ashore', go: () => this.ashore() }];
    if (s.sail.route.abroad && s.sail.dir === 0 && t > s.sail.dep + 60) return [{ d: 0, text: 'Sail on to Desaru', go: () => this.farOut(s) }];
    return [{ d: 0, text: t < s.sail.dep - 8 ? `Skip to the departure (${clockText(s.sail.dep)})` : 'Skip to the arrival', go: () => this.skip() }];
  }
  private farOut(s: Sailing_): void {
    const { g } = this;
    this.busy = true;
    const end = s.sail.dep + g.play.harbour.length(s.sail.route) + 600;
    void g.pass(Math.max(300, end - g.clock.t), 0.7, 'Along the coast of Johor', () => this.arriveAbroad('DSU')).then(() => (this.busy = false));
  }
  private ashore(): void {
    const { g } = this;
    const s = g.spot;
    if (s.at !== 'boat') return;
    const { route, dir } = s.sail;
    if (route.abroad) {
      const d = this.doors.find((q) => q.kind === 'pier' && q.n === 0)!;
      return void fade(() => this.hallHome(0, { x: d.x, y: g.world.land(d.x, d.z), z: d.z, h: 0 }, true));
    }
    const q = { x: 0, y: 0, z: 0 };
    route.track.place(dir ? 0 : route.track.length, q);
    const name = route.ends[dir ? 0 : 1];
    this.busy = true;
    g.cam.first = false;
    void fade(async () => {
      await g.city.around(q, 260);
      g.leaveNow();
      const n = g.city.nearestLink(q, 160, (l) => l.kind !== 5 && l.kind !== 8);
      const at = { x: q.x, y: 1.5, z: q.z };
      if (n) n.link.track.place(n.d, at);
      Object.assign(g.me, { x: at.x, y: Math.max(at.y, g.world.land(at.x, at.z)) + 0.5, z: at.z, v: 0, vy: 0 });
      g.crowd.walkers = [];
    }).then(() => {
      this.busy = false;
      g.hud.toast(`Welcome to ${name}.`);
    });
  }
  /** The hall of a ferry terminal, with the next sailings on the board. */
  private pier(name: string, n: number, back: { x: number; y: number; z: number; h: number }): void {
    const { g } = this;
    const lines = g.play.harbour.routes.filter((r) => r.ride && r.ends[0] === (n ? 'Marina South Pier' : 'Tanah Merah')).flatMap((r) => g.play.harbour.next(r, 0, g.clock.t, 3).map((dep) => `${dateText(dep)}  ${clockText(dep)}   ${r.ends[1]}`)).slice(0, 3);
    g.enter({ kind: 'pier', id: 80 + n, name, extra: { lines } }, back);
  }
  private route(): { r: Route; name: string } | null {
    const s = this.g.spot;
    if (s.at !== 'room') return null;
    const from = s.info.id === 81 ? 'Marina South Pier' : 'Tanah Merah';
    const r = this.g.play.harbour.routes.find((q) => q.ride && q.ends[0] === from);
    return r ? { r, name: r.ends[1] } : null;
  }
  private buyFerry(): void {
    const { g } = this;
    const o = this.route();
    if (!o) return;
    const { r } = o;
    if (!r.abroad) return void dialog('Island ferry', `Marina South Pier, St John's Island, Kusu Island and back. ${money(r.price)} for the whole day. There are no shops on the islands: bring food and water.`, [{ text: this.fare(r) ? `Buy a day ticket, ${money(r.price)}` : 'You have a ticket for today', off: !this.fare(r), go: () => (g.life.pay(r.price, 'ferry', 'Island ferry, day ticket', 'Transport', g.clock.t) ? (g.sound.play('coin'), g.hud.toast('Day ticket bought.')) : g.hud.toast('Not enough money for that.')) }]);
    if (this.trip) return g.hud.toast(this.trip.by === 'sea' ? 'You have a ticket. Go on board when the ferry is here.' : 'You have a ticket for a flight. Finish that journey first.');
    const deps = g.play.harbour.next(r, 0, g.clock.t + 600, 3);
    dialog('Ferry to Desaru, Malaysia', 'Ninety minutes across the sea. $108.00 there and back, with all fees. You need your passport.', deps.map((dep) => ({ text: `${dateText(dep)}, ${clockText(dep)}`, hint: money(10800), go: () => {
      if (!g.life.pay(10800, 'ferry', 'Ferry to Desaru and back', 'Travel', g.clock.t, ['bank', 'credit'])) return g.hud.toast('Not enough money for that.');
      g.life.trips.push({ code: 'DSU', by: 'sea', flight: '', number: 'Ferry', leaves: dep, gate: '', terminal: 0, paid: 10800, stage: 'checked', bag: false, card: false, changed: 0, since: 0, back: '' });
      g.sound.play('coin');
      g.hud.toast(`Your ferry leaves on ${dateText(dep)} at ${clockText(dep)}.`);
    } })));
  }
  private goSailing(): void {
    const { g } = this;
    const o = this.route();
    if (!o) return;
    const t = this.trip;
    const { r } = o;
    let dep: number | undefined;
    if (r.abroad) {
      if (!t || t.by !== 'sea') return g.hud.toast('Buy a ticket first.');
      if (g.clock.t > t.leaves) {
        const [next] = g.play.harbour.next(r, 0, g.clock.t, 1);
        t.leaves = next!;
        return g.hud.toast(`You missed the ferry. Your ticket is good for the next one: ${dateText(next!)}, ${clockText(next!)}.`, 6000);
      }
      dep = t.leaves;
    } else {
      if (this.fare(r)) return g.hud.toast('Buy a day ticket first.');
      [dep] = g.play.harbour.next(r, 0, g.clock.t, 1);
    }
    if (dep === undefined) return;
    const gap = dep - g.clock.t;
    const go = () => {
      if (r.abroad) this.stamp('singapore', true);
      this.boardBoat({ route: r, dir: 0, dep: dep! });
      g.hud.say('Welcome on board.');
    };
    if (gap < WAIT) return void fade(go);
    dialog('The next boat', `It leaves ${gap > 14 * 3600 ? `on ${dateText(dep)} ` : ''}at ${clockText(dep)}. That is in ${span(gap)}.`, [{ text: 'Wait for it here', off: gap > 5 * 3600, go: () => void g.pass(gap - WAIT + 90, 0.9, 'Waiting for the boat', go) }]);
  }
  /** Is it dark outside the window? For the lamps of the cabin. */
  dim(): number {
    return sun(this.g.clock.t).up < 0.02 ? 0.7 : 0.95;
  }
  gone(): void {
    const s = this.g.spot;
    if (s.at === 'flight') s.cabin.dispose();
  }
  where(): string {
    const s = this.g.spot;
    if (s.at === 'flight') return `${s.way === 'out' ? s.q.number : s.q.numberIn}  ·  ${this.pose.y > 60 ? `${Math.round(this.pose.y / 10) * 10} m` : { 'air in': 'landing', landing: 'landing', 'taxi in': 'rolling to the gate', parked: `gate ${this.gate(s.q).ref}`, pushback: 'push back', 'taxi out': 'rolling to the runway', 'take-off': 'take-off', 'air out': 'take-off' }[this.air!.phase(s.q, this.g.clock.t)]}`;
    if (s.at === 'boat') return `${s.sail.route.hull === 'bumboat' ? 'Bumboat' : 'Ferry'} to ${s.sail.route.ends[s.sail.dir ? 0 : 1]}`;
    return '';
  }
  speed(): number {
    const s = this.g.spot;
    return s.at === 'flight' ? Math.abs(this.pose.v) : s.at === 'boat' ? this.boatPose.v : 0;
  }
  get dialogOpen(): boolean {
    return dialogOpen();
  }
}
const STORIES = {
  malaysia: ['Night markets, old shophouses, one more plate of noodles', 'Limestone caves, a tall tower, durian at midnight', 'Street art, trishaws and a very good curry'],
  japan: ['Temples in the morning, neon in the evening', 'A quiet garden, a loud arcade, ramen at two in the morning', 'Fast trains, slow tea, a mountain far away'],
} as const;
