/** The player's life: needs, home, job, bills and belongings. */
import { type Cents, clamp, DAY, dateOf, dayKind, hourOf, luck, money, weekday } from './core';
import { calm, type Item } from './goods';
import { incomeTax, Ledger, payslip, Travel } from './money';

export type Need = 'food' | 'drink' | 'energy' | 'clean' | 'mood' | 'health';
export const NEEDS: Need[] = ['food', 'drink', 'energy', 'clean', 'mood', 'health'];
export interface JobKind { id: string; title: string; where: string; from: number; to: number; days: number[]; monthly: Cents; hourly: Cents; text: string }
export const JOBS: JobKind[] = [
  { id: 'student', title: 'Student with a part-time cafe job', where: 'cafe', from: 16, to: 20, days: [1, 3, 5], monthly: 0, hourly: 1100, text: 'Polytechnic by day, making coffee three evenings a week. Cheap room, tight budget, student fares.' },
  { id: 'office', title: 'Office worker', where: 'office', from: 9, to: 18, days: [1, 2, 3, 4, 5], monthly: 420000, hourly: 0, text: 'A desk job at Raffles Place. Good pay, packed trains.' },
  { id: 'hawker', title: 'Hawker helper', where: 'hawker', from: 7, to: 14, days: [2, 3, 4, 5, 6, 0], monthly: 240000, hourly: 0, text: 'Early mornings at a food stall near home. Busy, friendly, and you eat well.' },
  { id: 'rider', title: 'Delivery rider', where: 'street', from: 10, to: 21, days: [0, 1, 2, 3, 4, 5, 6], monthly: 0, hourly: 0, text: 'Your own hours. Every delivery pays, rain pays more.' },
  { id: 'captain', title: 'Bus captain', where: 'interchange', from: 6, to: 14, days: [1, 2, 3, 4, 5], monthly: 310000, hourly: 0, text: 'Drive a real bus route from Bishan Interchange, stop by stop.' },
];
export interface Home { name: string; town: string; x: number; y: number; z: number; floor: number; rent: Cents; kind: 'room' | 'flat' }
export interface Bill { id: string; name: string; amount: Cents; due: number; paid: boolean; auto: boolean }
export interface Note { at: number; from: string; text: string; read: boolean; mine?: boolean }

/** A journey abroad, from the ticket until one is home again. */
export interface Trip {
  code: string; by: 'air' | 'sea';
  /** The flight out, as numbered by the timetable, and what the player knows about it. */
  flight: string; number: string; leaves: number; gate: string; terminal: number; paid: Cents;
  stage: 'booked' | 'checked' | 'cleared' | 'away' | 'back' | 'done';
  bag: boolean; card: boolean; changed: Cents; since: number; back: string;
}

export class Life {
  readonly ledger = new Ledger();
  readonly travel = new Travel(this.ledger);
  name = 'Alex Tan';
  look = { who: 0, tint: 0, size: 1 };
  need: Record<Need, number> = { food: 72, drink: 70, energy: 88, clean: 85, mood: 70, health: 92 };
  job = JOBS[1];
  home: Home = { name: 'Blk 110 Bishan Street 12', town: 'Bishan', x: 0, y: 0, z: 0, floor: 9, rent: 95000, kind: 'room' };
  bag: { item: Item; left: number }[] = [];
  bills: Bill[] = [];
  notes: Note[] = [];
  friends: Record<string, number> = {};
  licence = false;
  lessons = 0;
  points = 0;
  car: { kind: 'hatch'; x: number; y: number; z: number; h: number; fuel: number } | null = null;
  worked: Record<string, { hours: number; quality: number }> = {};
  hoursThisMonth = 0;
  tips: Cents = 0;
  earned: Cents = 0;
  late = 0;
  slips: { at: number; gross: Cents; net: Cents; cpf: Cents; memo: string }[] = [];
  auto = true;
  easy = false;
  goalSaved: Cents = 200000;
  seen: number[] = [];
  done: string[] = [];
  trips: Trip[] = [];
  stamps: { land: string; at: number; out: boolean }[] = [];
  phone = { battery: 91, cracked: false, on: true, dark: false, name: 'Tembusu One' };
  tell: (from: string, text: string) => void = () => {};

  /** A fair start for each kind of life. */
  begin(job: JobKind, name: string, t: number): void {
    this.job = job;
    this.name = name;
    const give = { student: [62000, 5000, 1500, 90000], office: [260000, 8000, 2000, 700000], hawker: [150000, 9000, 1500, 260000], rider: [120000, 7000, 1500, 200000], captain: [180000, 6000, 1500, 420000] }[job.id]!;
    const L = this.ledger;
    L.post({ at: t, from: 'world', to: 'bank', amount: give[0], memo: 'Opening balance', category: 'Start' });
    L.post({ at: t, from: 'world', to: 'cash', amount: give[1], memo: 'Cash in your wallet', category: 'Start' });
    L.post({ at: t, from: 'world', to: 'card', amount: give[2], memo: 'Value on your transport card', category: 'Start' });
    L.post({ at: t, from: 'world', to: 'cpf', amount: give[3], memo: 'CPF so far', category: 'Start' });
    if (job.id === 'student') {
      this.travel.card = 'student';
      this.home.rent = 60000;
    }
    this.licence = job.id === 'captain';
    this.makeBills(t);
  }

  /** `load` is how hard the body works: 0 asleep, 1 resting, 2 walking, 4 running. */
  step(dt: number, load: number, hot: number, wet: number): void {
    const h = dt / 3600;
    const n = this.need;
    if (this.easy) return;
    const asleep = load === 0;
    n.food = calm(n.food - h * (asleep ? 2.4 : 4.6 + load * 0.5));
    n.drink = calm(n.drink - h * (asleep ? 2.6 : 5.4 + load * 0.7 + Math.max(0, hot - 30) * 0.6));
    n.energy = calm(n.energy + (asleep ? h * 12.5 : -h * (3.6 + load * 0.55)));
    n.clean = calm(n.clean - h * (1.6 + load * 0.5 + Math.max(0, hot - 30) * 0.35 + wet * 4));
    const low = NEEDS.filter((k) => k !== 'mood' && k !== 'health' && n[k] < 22).length;
    n.mood = calm(n.mood + h * (low ? -3.5 * low : (62 - n.mood) * 0.05));
    n.health = calm(n.health + h * (low >= 2 ? -1.6 * low : n.food > 35 && n.energy > 35 ? 0.5 : 0) - (wet > 0.4 ? h * 1.2 : 0));
  }
  use(i: Item): void {
    const n = this.need;
    n.food = calm(n.food + (i.food ?? 0));
    n.drink = calm(n.drink + (i.drink ?? 0));
    n.mood = calm(n.mood + (i.mood ?? 0));
    n.health = calm(n.health + (i.health ?? 0));
    n.energy = calm(n.energy + (i.energy ?? 0));
  }
  /** Pay from the first account that has enough. Returns how it was paid, or null. */
  pay(amount: Cents, to: string, memo: string, category: string, at: number, how: string[] = ['bank', 'cash', 'credit']): string | null {
    for (const from of how) if (this.ledger.can(from, amount) && this.ledger.post({ at, from, to, amount, memo, category })) return from;
    return null;
  }
  buy(i: Item, shop: string, at: number, how?: string[]): string | null {
    const paid = this.pay(i.price, shop, i.name, i.food || i.drink ? 'Food' : 'Shopping', at, how);
    if (!paid) return null;
    if (i.keep) {
      const same = this.bag.find((b) => b.item.id === i.id);
      if (same) same.left += 1;
      else this.bag.push({ item: i, left: 1 });
      if (i.mood) this.need.mood = calm(this.need.mood + i.mood);
    } else if (i.kind === 'repair') this.phone.cracked = false;
    else if (i.kind === 'petrol') this.car && (this.car.fuel = 100);
    else this.use(i);
    return paid;
  }
  has(kind: string): boolean {
    return this.bag.some((b) => b.item.kind === kind && b.left > 0);
  }
  /** Cook at home with what is in the cupboard. */
  cook(): string {
    const f = this.bag.filter((b) => b.item.kind === 'food' && b.left > 0);
    if (!f.length) return 'The cupboard is empty. Buy groceries at a supermarket.';
    let food = 0;
    const used: string[] = [];
    for (const b of f) {
      if (food >= 45) break;
      const part = Math.min(b.left, 45 / (b.item.food || b.item.drink || 45));
      food += (b.item.food ?? 0) * part;
      this.need.drink = calm(this.need.drink + (b.item.drink ?? 0) * part);
      this.need.health = calm(this.need.health + (b.item.health ?? 0) * part);
      b.left -= part;
      used.push(b.item.name.split(' (')[0].toLowerCase());
    }
    this.bag = this.bag.filter((b) => b.left > 0.01);
    this.need.food = calm(this.need.food + food);
    this.need.mood = calm(this.need.mood + 4);
    return `You cook with ${used.join(', ')}.`;
  }

  /** Is there work today, and when? */
  shift(t: number): { from: number; to: number } | null {
    if (!this.job.days.includes(weekday(t)) || (dayKind(t) === 2 && !['hawker', 'rider'].includes(this.job.id) && weekday(t) !== 0)) return null;
    return { from: this.job.from, to: this.job.to };
  }
  /** Hours worked with a quality from 0 to 1. */
  work(t: number, hours: number, quality: number): Cents {
    const key = String(Math.floor(t / DAY));
    const w = (this.worked[key] ??= { hours: 0, quality: 0 });
    w.quality = (w.quality * w.hours + quality * hours) / (w.hours + hours);
    w.hours += hours;
    const perDay = this.job.monthly ? this.job.monthly / 22 : this.job.hourly * (this.job.to - this.job.from);
    const add = Math.round((perDay * hours * (0.85 + quality * 0.2)) / (this.job.to - this.job.from));
    this.earned += add;
    this.hoursThisMonth += hours;
    return add;
  }
  payday(t: number): void {
    if (this.earned <= 0) return;
    const s = payslip(this.earned);
    this.ledger.post({ at: t, from: 'employer', to: 'bank', amount: s.net, memo: `Salary, ${this.job.title}`, category: 'Salary' });
    if (s.cpfMine + s.cpfBoss) this.ledger.post({ at: t, from: 'employer', to: 'cpf', amount: s.cpfMine + s.cpfBoss, memo: 'CPF contribution', category: 'CPF' });
    this.slips.unshift({ at: t, gross: s.gross, net: s.net, cpf: s.cpfMine + s.cpfBoss, memo: `${Math.round(this.hoursThisMonth)} hours` });
    this.tell('Payroll', `Payslip: ${money(s.gross)} earned, ${money(s.cpfMine)} to CPF, ${money(s.net)} to your bank. Your employer added ${money(s.cpfBoss)} to CPF.`);
    this.earned = 0;
    this.hoursThisMonth = 0;
  }

  makeBills(t: number): void {
    const d = dateOf(t);
    const id = `${d.getUTCFullYear()}-${d.getUTCMonth() + 1}`;
    if (this.bills.some((b) => b.id.startsWith(id))) return;
    const due = Math.floor(t / DAY) * DAY + 14 * DAY;
    const flat = this.home.kind === 'flat';
    const add = (name: string, amount: Cents, days = 0) => this.bills.push({ id: `${id} ${name}`, name, amount, due: due + days * DAY, paid: false, auto: this.auto });
    add('Rent', this.home.rent, -7);
    add('Electricity, water and gas', Math.round((flat ? 11500 : 4200) * (0.85 + luck(d.getUTCMonth(), 5) * 0.3)));
    add('Phone plan', 1800);
    add('Insurance', 4500, 3);
    if (this.car) {
      add('Car loan', 84000, 2);
      add('Car: season parking, road tax and insurance', 31000, 2);
    }
    if (this.travel.pass) add('Monthly travel pass', 12200, -10);
  }
  payBill(b: Bill, t: number): boolean {
    if (b.paid) return true;
    const fee = t > b.due + DAY ? 1500 : 0;
    if (!this.pay(b.amount + fee, 'bills', b.name + (fee ? ' (late fee included)' : ''), b.name === 'Rent' ? 'Home' : 'Bills', t, ['bank', 'savings'])) return false;
    b.paid = true;
    return true;
  }
  /** Once a day, just after midnight. */
  newDay(t: number): void {
    const d = dateOf(t).getUTCDate();
    const month = dateOf(t).getUTCMonth();
    if (d === 1) {
      this.payday(t - 3600);
      const L = this.ledger;
      const interest = Math.floor((L.balance('savings') * 0.018) / 12) + Math.floor((L.balance('bank') * 0.0005) / 12);
      if (interest > 0) L.post({ at: t, from: 'world', to: 'savings', amount: interest, memo: 'Interest', category: 'Interest' });
      const owed = -L.balance('credit');
      if (owed > 0) {
        this.accounts('credit', Math.round((owed * 0.26) / 12), 'Credit card interest', t);
        this.tell('Harbour Bank', `You owe ${money(-L.balance('credit'))} on your credit card. Interest is 26% a year, so pay it back soon.`);
      }
      const loan = -L.balance('loan');
      if (loan > 0) this.accounts('loan', Math.round((loan * 0.06) / 12), 'Loan interest', t);
      this.makeBills(t);
      this.tell('Harbour Bank', 'Your bills for this month are ready in the Bank app.');
      if (month === 3) {
        const year = this.slips.filter((s) => s.at > t - 365 * DAY).reduce((s, p) => s + p.gross, 0);
        const tax = incomeTax(year);
        if (tax) this.bills.push({ id: `tax ${t}`, name: 'Income tax', amount: tax, due: t + 30 * DAY, paid: false, auto: this.auto });
      }
    }
    for (const b of this.bills) {
      if (b.paid) continue;
      if (b.auto && t >= b.due - 2 * DAY && this.payBill(b, t)) this.tell('Harbour Bank', `${b.name}: ${money(b.amount)} was paid automatically.`);
      else if (t > b.due && Math.floor((t - b.due) / DAY) % 5 === 0) {
        this.late++;
        this.need.mood = calm(this.need.mood - 4);
        this.tell('Harbour Bank', `${b.name} is late: ${money(b.amount)}. A late fee of $15 applies. Need help? Ask in Bank for a payment plan or community support.`);
      }
    }
    this.bills = this.bills.filter((b) => !b.paid || t - b.due < 60 * DAY);
    if (this.ledger.balance('bank') + this.ledger.balance('cash') < 2000 && !this.done.includes('help')) {
      this.done.push('help');
      this.ledger.post({ at: t, from: 'community', to: 'bank', amount: 30000, memo: 'Community support', category: 'Support' });
      this.tell('Social Service Office', 'You are not alone. We have sent $300 for food and transport. Come and see us, and we will work out a plan together.');
    }
    if (weekday(t) === 1 && this.job.id === 'student') this.ledger.post({ at: t, from: 'family', to: 'bank', amount: 12000, memo: 'Allowance from your parents', category: 'Family' });
  }
  private accounts(a: string, amount: Cents, memo: string, at: number): void {
    // interest may go past the limit, so it is written directly
    this.ledger.accounts[a] = this.ledger.balance(a) - amount;
    this.ledger.accounts.world = this.ledger.balance('world') + amount;
    this.ledger.entries.push({ at, from: a, to: 'world', amount, memo, category: 'Interest' });
  }
  borrow(amount: Cents, t: number): boolean {
    if (-this.ledger.balance('loan') + amount > 500000) return false;
    return this.ledger.post({ at: t, from: 'loan', to: 'bank', amount, memo: 'Loan', category: 'Loan' });
  }
  /** The one thing that needs attention first. */
  advice(t: number): string | null {
    const n = this.need;
    if (this.easy) return null;
    if (n.drink < 25) return 'You are thirsty. A drink costs less at a hawker centre.';
    if (n.food < 25) return 'You are hungry. Find a hawker centre or cook at home.';
    if (n.energy < 18) return hourOf(t) > 20 || hourOf(t) < 6 ? 'You are very tired. Go home and sleep.' : 'You are tired. Rest, or have a kopi.';
    if (n.clean < 20) return 'You feel sticky. Take a shower at home.';
    if (n.health < 40) return 'You feel ill. A clinic can help.';
    return null;
  }
  save() {
    const { name, look, need, home, bag, bills, notes, friends, licence, lessons, points, car, worked, hoursThisMonth, tips, earned, late, slips, auto, easy, goalSaved, seen, done, phone, trips, stamps } = this;
    return structuredClone({ name, look, need, home, bag, bills, notes, friends, licence, lessons, points, car, worked, hoursThisMonth, tips, earned, late, slips, auto, easy, goalSaved, seen, done, phone, trips, stamps, job: this.job.id, ledger: this.ledger.save(), travel: this.travel.save() });
  }
  load(s: ReturnType<Life['save']>): void {
    const { ledger, travel, job, ...rest } = structuredClone(s);
    Object.assign(this, rest);
    this.job = JOBS.find((j) => j.id === job) ?? JOBS[1];
    this.ledger.load(ledger);
    this.travel.load(travel);
  }
}
export const mood = (v: number): string => (v > 75 ? 'great' : v > 50 ? 'fine' : v > 28 ? 'low' : 'very low');
export const pct = (v: number): number => Math.round(clamp(v, 0, 100));
