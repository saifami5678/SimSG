/** Every cent in the game. Money only ever moves from one account to another. */
import { type Cents, dayKind, hourOf } from './core';

export interface Entry { at: number; from: string; to: string; amount: Cents; memo: string; category: string }
/** The player's own accounts. Everything else ("shop", "work", "home"...) is the outside world. */
export const MINE = ['cash', 'bank', 'savings', 'credit', 'card', 'cpf', 'loan'] as const;
export type Mine = (typeof MINE)[number];
export const CREDIT_LIMIT = 300000;

export class Ledger {
  entries: Entry[] = [];
  accounts: Record<string, Cents> = {};
  onPost: (e: Entry) => void = () => {};

  balance(a: string): Cents {
    return this.accounts[a] ?? 0;
  }
  /** Could this much leave the account? Credit and loans go below zero, up to a limit. */
  can(from: string, amount: Cents): boolean {
    if (!(MINE as readonly string[]).includes(from) || from === 'loan') return true;
    return this.balance(from) - amount >= (from === 'credit' ? -CREDIT_LIMIT : 0);
  }
  post(e: Entry): boolean {
    if (!Number.isInteger(e.amount) || e.amount < 0) throw new Error(`Bad amount ${e.amount}`);
    if (e.amount === 0) return true;
    if (e.from === e.to) return false;
    if (!this.can(e.from, e.amount)) return false;
    this.accounts[e.from] = this.balance(e.from) - e.amount;
    this.accounts[e.to] = this.balance(e.to) + e.amount;
    this.entries.push(e);
    if (this.entries.length > 4000) this.fold();
    this.onPost(e);
    return true;
  }
  refund(e: Entry, at: number): boolean {
    return this.post({ at, from: e.to, to: e.from, amount: e.amount, memo: `Refund: ${e.memo}`, category: e.category });
  }
  /** Old entries are replaced by one opening balance for each account, so that a statement always adds up. */
  opening: Record<string, Cents> = {};
  private fold(): void {
    for (const e of this.entries.splice(0, 1000)) {
      this.opening[e.from] = (this.opening[e.from] ?? 0) - e.amount;
      this.opening[e.to] = (this.opening[e.to] ?? 0) + e.amount;
    }
  }
  statement(a: string): { opening: Cents; rows: { e: Entry; change: Cents }[]; closing: Cents } {
    const rows = this.entries.filter((e) => e.from === a || e.to === a).map((e) => ({ e, change: e.to === a ? e.amount : -e.amount }));
    const opening = this.opening[a] ?? 0;
    return { opening, rows, closing: rows.reduce((s, r) => s + r.change, opening) };
  }
  total(): Cents {
    return Object.values(this.accounts).reduce((a, b) => a + b, 0);
  }
  worth(): Cents {
    return MINE.reduce((s, a) => s + this.balance(a), 0);
  }
  spent(since: number): Record<string, Cents> {
    const out: Record<string, Cents> = {};
    for (const e of this.entries) if (e.at >= since && (MINE as readonly string[]).includes(e.from) && !(MINE as readonly string[]).includes(e.to)) out[e.category] = (out[e.category] ?? 0) + e.amount;
    return out;
  }
  save() {
    return { entries: this.entries, accounts: this.accounts, opening: this.opening };
  }
  load(s: ReturnType<Ledger['save']>): void {
    Object.assign(this, { entries: s.entries, accounts: { ...s.accounts }, opening: { ...s.opening } });
  }
}

export type Card = 'adult' | 'student' | 'senior';
export type Mode = 'train' | 'trunk' | 'feeder' | 'express';
/** Public Transport Council, fares from 26 December 2026. */
const ADULT = [140, 151, 162, 172, 181, 188, 195, 199, 203, 207, 211, 215, 220, 224, 228, 233, 237, 240, 243, 246, 249, 251, 253, 255, 256, 257, 258, 259, 260, 261, 262, 263, 264, 265, 266, 267, 268, 269, 270];
const STUDENT = [57, 65, 71, 76, 79, 83];
const SENIOR = [74, 84, 92, 99, 105, 112];
const FEEDER = { adult: 140, student: 57, senior: 74 };
export const band = (km: number): number => Math.max(0, Math.min(38, Math.ceil((Math.round(km * 10) - 32) / 10)));
export const early = (t: number): boolean => dayKind(t) === 0 && hourOf(t) < 7.75;

export function fare(km: number, card: Card, mode: Mode, tapInAt: number): Cents {
  if (mode === 'feeder') return FEEDER[card];
  const b = band(km);
  const base = card === 'adult' ? ADULT[b] : (card === 'student' ? STUDENT : SENIOR)[Math.min(5, b)];
  if (mode === 'express') return base + 100;
  return mode === 'train' && early(tapInAt) ? base - 50 : base;
}

export interface Leg { mode: Mode; service: string; inAt: number; outAt: number; km: number; from: string; to: string }
/** Bus and train rides joined into one journey, under the transfer rules. */
export class Travel {
  legs: Leg[] = [];
  paid: Cents = 0;
  open: { mode: Mode; service: string; inAt: number; from: string } | null = null;
  pass = false;
  constructor(readonly ledger: Ledger, public card: Card = 'adult') {}

  /** Is a new ride still part of the last journey? */
  joins(mode: Mode, service: string, at: number, from: string): boolean {
    const last = this.legs[this.legs.length - 1];
    if (!last || this.legs.length > 5 || at - this.legs[0].inAt > 7200) return false;
    const rail = mode === 'train' && last.mode === 'train';
    if (rail) return at - last.outAt <= 900 && last.to !== from;
    return at - last.outAt <= 2700 && !(mode !== 'train' && last.mode !== 'train' && last.service === service);
  }
  /** Returns null when the gate opens, or the reason why it stays shut. */
  tapIn(mode: Mode, service: string, from: string, at: number): string | null {
    if (this.open) return 'This card is already in use on another ride.';
    if (!this.pass && this.ledger.balance('card') < (this.card === 'adult' ? 140 : 80)) return 'Not enough value on the card. Please top up.';
    if (!this.joins(mode, service, at, from)) {
      this.legs = [];
      this.paid = 0;
    }
    this.open = { mode, service, inAt: at, from };
    return null;
  }
  quote(km: number): Cents {
    const o = this.open!;
    if (this.pass) return 0;
    const legs = [...this.legs, { ...o, km }];
    const total = legs.reduce((s, l) => s + l.km, 0);
    if (o.mode === 'train' && legs.length === 1 && km < 0.05) return fare(0, this.card, 'train', o.inAt); // in and out at the same station
    let f: Cents;
    if (legs.every((l) => l.mode === 'feeder')) f = fare(0, this.card, 'feeder', o.inAt);
    else {
      f = fare(total, this.card, 'trunk', o.inAt) + (legs.some((l) => l.mode === 'express') ? 100 : 0);
      const first = legs.find((l) => l.mode === 'train');
      if (first && early(first.inAt)) f -= 50;
    }
    return Math.max(0, f - this.paid);
  }
  /** Returns what was charged, or null when there is not enough value: then the gate stays shut. */
  tapOut(km: number, to: string, at: number): Cents | null {
    const o = this.open;
    if (!o) return 0;
    const f = this.quote(km);
    const memo = o.mode === 'train' ? `MRT ${o.from} to ${to}` : `Bus ${o.service}`;
    if (!this.ledger.post({ at, from: 'card', to: 'transport', amount: f, memo, category: 'Transport' })) return null;
    this.paid += f;
    this.legs.push({ ...o, outAt: at, km, to });
    this.open = null;
    return f;
  }
  save() {
    return { legs: this.legs, paid: this.paid, open: this.open, pass: this.pass, card: this.card };
  }
  load(s: ReturnType<Travel['save']>): void {
    Object.assign(this, s);
  }
}

/** Pay for age 55 and below: 20% from you and 17% from the employer go to CPF, on at most $8,000 a month. */
export function payslip(gross: Cents): { gross: Cents; cpfMine: Cents; cpfBoss: Cents; net: Cents } {
  if (gross <= 5000) return { gross, cpfMine: 0, cpfBoss: 0, net: gross };
  const base = Math.min(gross, 800000);
  const boss = Math.round(base * 0.17);
  const mine = gross <= 50000 ? 0 : gross <= 75000 ? Math.round((gross - 50000) * 0.6) : Math.floor((base * 0.2) / 100) * 100;
  return { gross, cpfMine: mine, cpfBoss: boss, net: gross - mine };
}
/** Yearly income tax for residents (rates from 2024 on), after a flat $1,000 relief. */
export function incomeTax(year: Cents): Cents {
  const steps: [number, number][] = [[20000, 0], [10000, 2], [10000, 3.5], [40000, 7], [40000, 11.5], [40000, 15], [40000, 18], [40000, 19]];
  let left = Math.max(0, year / 100 - 1000);
  let tax = 0;
  for (const [size, rate] of steps) {
    const part = Math.min(left, size);
    tax += (part * rate) / 100;
    left -= part;
  }
  return Math.round((tax + left * 0.195) * 100);
}
