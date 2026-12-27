/** Short jobs that are really played: drinks and dishes to make, and a desk full of small tasks. */
import { clamp, luck, money, pick } from '../sim/core';
import type { Game } from './game';
import { closeDialog, dialog, el } from './ui';
import { tr } from './words';

interface Order { ask: string; who: string; want: Record<string, string>; note?: string }
/** How drinks are really ordered at a coffee shop. */
const KOPI: { ask: string; base: string; milk: string; sugar: string; ice: string; note: string }[] = [
  { ask: 'Kopi', base: 'Coffee', milk: 'Condensed', sugar: 'Normal', ice: 'Hot', note: 'Kopi comes with condensed milk.' }, { ask: 'Kopi O', base: 'Coffee', milk: 'None', sugar: 'Normal', ice: 'Hot', note: 'O means no milk, with sugar.' }, { ask: 'Kopi C', base: 'Coffee', milk: 'Evaporated', sugar: 'Normal', ice: 'Hot', note: 'C means evaporated milk.' },
  { ask: 'Kopi O kosong', base: 'Coffee', milk: 'None', sugar: 'None', ice: 'Hot', note: 'Kosong means nothing added.' }, { ask: 'Kopi siew dai', base: 'Coffee', milk: 'Condensed', sugar: 'Less', ice: 'Hot', note: 'Siew dai means less sugar.' }, { ask: 'Kopi C siew dai', base: 'Coffee', milk: 'Evaporated', sugar: 'Less', ice: 'Hot', note: 'Evaporated milk, less sugar.' },
  { ask: 'Kopi peng', base: 'Coffee', milk: 'Condensed', sugar: 'Normal', ice: 'Ice', note: 'Peng means with ice.' }, { ask: 'Teh', base: 'Tea', milk: 'Condensed', sugar: 'Normal', ice: 'Hot', note: 'Teh is tea with condensed milk.' }, { ask: 'Teh O peng', base: 'Tea', milk: 'None', sugar: 'Normal', ice: 'Ice', note: 'Tea, no milk, with ice.' },
  { ask: 'Teh C kosong', base: 'Tea', milk: 'Evaporated', sugar: 'None', ice: 'Hot', note: 'Evaporated milk, no sugar.' }, { ask: 'Teh C peng siew dai', base: 'Tea', milk: 'Evaporated', sugar: 'Less', ice: 'Ice', note: 'Everything at once!' }, { ask: 'Teh O kosong', base: 'Tea', milk: 'None', sugar: 'None', ice: 'Hot', note: 'Plain tea.' },
];
const CAFE: Record<string, string[]> = { Shots: ['One', 'Two'], Milk: ['Dairy', 'Oat', 'None'], Foam: ['Flat', 'Thick', 'None'], Cup: ['Here', 'Takeaway'] };
const DRINKS: [string, Record<string, string>][] = [['flat white', { Shots: 'Two', Milk: 'Dairy', Foam: 'Flat' }], ['cappuccino', { Shots: 'One', Milk: 'Dairy', Foam: 'Thick' }], ['latte', { Shots: 'One', Milk: 'Dairy', Foam: 'Flat' }], ['oat latte', { Shots: 'One', Milk: 'Oat', Foam: 'Flat' }], ['long black', { Shots: 'Two', Milk: 'None', Foam: 'None' }], ['oat cappuccino', { Shots: 'One', Milk: 'Oat', Foam: 'Thick' }]];
const NAMES = ['Uncle Tan', 'a student', 'Mdm Siti', 'a taxi driver', 'Rajesh', 'a nurse', 'the postman', 'Aunty Lim', 'a runner', 'Farah', 'a man in a tie', 'two old friends'];

export class Work {
  constructor(private readonly game: Game) {
    game.onWork = (kind, done) => (kind === 'office' ? this.desk(done) : this.counter(kind, done));
  }
  private seed(): number {
    return Math.floor(this.game.clock.t / 60);
  }

  /** Orders arrive one after another. Make each one from its parts. */
  private counter(kind: string, done: (q: number) => void): void {
    const seed = this.seed();
    const kopi = kind !== 'cafe';
    const parts: Record<string, string[]> = kopi ? { Drink: ['Coffee', 'Tea'], Milk: ['None', 'Condensed', 'Evaporated'], Sugar: ['None', 'Less', 'Normal'], Serve: ['Hot', 'Ice'] } : CAFE;
    const orders: Order[] = Array.from({ length: 6 }, (_, i): Order => {
      const who = pick(NAMES, luck(seed, i, 1));
      if (kopi) {
        const k = pick(i < 2 ? KOPI.slice(0, 3) : KOPI, luck(seed, i, 2));
        return { ask: k.ask, who, want: { Drink: k.base, Milk: k.milk, Sugar: k.sugar, Serve: k.ice }, note: k.note };
      }
      const [name, w] = pick(DRINKS, luck(seed, i, 2));
      const cup = luck(seed, i, 3) < 0.5 ? 'Here' : 'Takeaway';
      return { ask: `One ${name}, ${cup === 'Here' ? 'having it here' : 'to go'}`, who, want: { ...w, Cup: cup } };
    });
    let at = 0;
    let right = 0;
    let began = performance.now();
    let took = 0;
    const next = (last = '') => {
      if (at >= orders.length) {
        const pace = took / orders.length;
        const q = clamp((right / orders.length) * 0.85 + clamp((22 - pace) / 14, 0, 1) * 0.15, 0, 1);
        return void dialog('The rush is over', `${last} ${right} of ${orders.length} orders were right, about ${Math.round(pace)} seconds each. The quiet hours pass by themselves.`.trim(), [{ text: 'Finish the shift', go: () => done(q) }], { cancel: null });
      }
      const o = orders[at];
      const mine: Record<string, string> = {};
      const list = el('div', { class: 'maker' });
      const serve = el('button', { class: 'btn main', disabled: true, onclick: () => {
        const ok = Object.entries(o.want).every(([k, v]) => mine[k] === v);
        took += (performance.now() - began) / 1000;
        this.game.sound.play(ok ? 'good' : 'bad');
        if (ok) right++;
        at++;
        next(ok ? `${o.who[0].toUpperCase()}${o.who.slice(1)} smiles.` : `Not quite: ${o.note ?? Object.values(o.want).join(', ').toLowerCase()}`);
      } }, tr('Serve'));
      for (const [k, all] of Object.entries(parts)) list.append(el('fieldset', {}, el('legend', {}, tr(k)), all.map((v) => el('button', { class: 'btn', 'aria-pressed': 'false', onclick: (e: Event) => {
        mine[k] = v;
        for (const b of (e.currentTarget as HTMLElement).parentElement!.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b === e.currentTarget));
        this.game.sound.play('click');
        serve.disabled = Object.keys(mine).length < Object.keys(parts).length;
      } }, tr(v)))));
      began = performance.now();
      dialog(`“${o.ask}${kopi ? ', please' : ''}.”`, el('div', {}, el('p', {}, `${last ? `${last} ` : ''}Order ${at + 1} of ${orders.length}, for ${o.who}.`), list, serve), [], { wide: true, cancel: 'Leave work', closed: undefined });
    };
    next();
  }

  /** Eight small office tasks: sums, dates, and which message to answer first. */
  private desk(done: (q: number) => void): void {
    const seed = this.seed();
    let [at, right] = [0, 0];
    const began = performance.now();
    const tasks = Array.from({ length: 7 }, (_, i) => this.task(seed, i));
    const next = (last = '') => {
      if (at >= tasks.length) {
        const secs = (performance.now() - began) / 1000;
        const q = clamp((right / tasks.length) * 0.88 + clamp((110 - secs) / 70, 0, 1) * 0.12, 0, 1);
        return void dialog('Inbox zero', `${last} ${right} of ${tasks.length} done right. The meetings pass by themselves.`.trim(), [{ text: 'Finish the day', go: () => done(q) }], { cancel: null });
      }
      const q = tasks[at];
      dialog(q.title, el('div', {}, last ? el('p', {}, last) : null, ...q.body, el('p', { class: 'fine' }, `Task ${at + 1} of ${tasks.length}`)), q.options.map((o, k) => ({ text: o, go: () => {
        const ok = k === q.answer;
        if (ok) right++;
        this.game.sound.play(ok ? 'good' : 'bad');
        at++;
        next(ok ? 'Good.' : `It was: ${q.options[q.answer]}.`);
      } })), { cancel: 'Leave work' });
    };
    next();
  }
  private task(seed: number, i: number): { title: string; body: Node[]; options: string[]; answer: number } {
    const r = (k: number) => luck(seed, i, k);
    const mixUp = (list: string[]): [string[], number] => {
      const o = list.map((s, k) => [s, r(50 + k)] as const).sort((a, b) => a[1] - b[1]).map(([s]) => s);
      return [o, o.indexOf(list[0])];
    };
    const kind = i % 4;
    if (kind === 0) {
      const lines = Array.from({ length: 3 }, (_, k) => [pick(['Printer paper', 'Team lunch', 'Taxi to client', 'Whiteboard', 'Coffee beans', 'Train tickets'], r(k)), Math.round(500 + r(k + 10) * 6000) * 5] as const);
      const sum = lines.reduce((s, [, c]) => s + c, 0);
      const [options, answer] = mixUp([sum, sum + 1000, sum - 500].map((c) => money(c)));
      return { title: 'Check this claim', body: [el('table', {}, lines.map(([n, c]) => el('tr', {}, el('td', {}, n), el('td', {}, money(c))))), el('p', {}, 'What is the total?')], options, answer };
    }
    if (kind === 1) {
      const free = 9 + Math.floor(r(1) * 8);
      const busy = [9, 10, 11, 14, 15, 16, 17].filter((h) => h !== free).slice(0, 5);
      const goal = [9, 10, 11, 12, 13, 14, 15, 16, 17].find((h) => !busy.includes(h) && h !== 12 && h !== 13) ?? 17;
      const say = (h: number) => `${((h + 11) % 12) + 1}:00 ${h < 12 ? 'am' : 'pm'}`;
      const [options, answer] = mixUp([goal, busy[0], busy[2]].map(say));
      return { title: 'Find a meeting time', body: [el('p', {}, `Priya is busy at ${busy.map(say).join(', ')}. Nobody meets at lunch, 12 to 2. When is everybody free?`)], options, answer };
    }
    if (kind === 2) {
      const [options, answer] = mixUp(['A customer cannot log in and has a deadline today', 'Someone asks who took the blue mug', 'The newsletter for next month needs a title']);
      return { title: 'What comes first?', body: [el('p', {}, 'Three messages are waiting.')], options, answer };
    }
    const [options, answer] = mixUp(pick([['Report it and delete it', 'Open the file to check', 'Send it to the whole team'], ['Call the number on the bank\'s own card', 'Reply with the staff password', 'Click the link quickly']], r(3)));
    return { title: 'A strange email', body: [el('p', {}, '“Dear staff, your salary is on hold. Open the attached file within 10 minutes.”')], options, answer };
  }
}
export { closeDialog };
