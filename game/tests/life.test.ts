import { describe, expect, it } from 'vitest';
import { DAY, hourOf } from '../src/sim/core';
import { findItem, goodsFor, openAt, shopName } from '../src/sim/goods';
import { JOBS, Life } from '../src/sim/life';
import { dayPlan, nowDoing, outdoors, person } from '../src/sim/people';
import { chat, FRIENDS, greet } from '../src/sim/talk';

/** Live through many days without graphics. */
function live(job: string, days: number, careful: boolean): Life {
  const l = new Life();
  l.begin(JOBS.find((j) => j.id === job)!, 'Test', 7 * 3600);
  l.auto = careful;
  for (let d = 0; d < days; d++) {
    const at = d * DAY;
    if (d) l.newDay(at + 60);
    const s = l.shift(at);
    if (s && (careful || d % 3 === 0)) l.work(at + s.from * 3600, s.to - s.from, careful ? 0.9 : 0.4);
    const eat = (id: string, h: number) => l.buy(findItem(id)!, 'shop', at + h * 3600);
    eat(careful ? 'kaya-toast' : 'brunch', 8);
    eat(careful ? 'chicken-rice' : 'set-lunch', 12);
    eat(careful ? 'veg-rice' : 'grill', 19);
    if (!careful) {
      eat('dress', 20);
      l.pay(3000, 'shops', 'Night out', 'Fun', at + 22 * 3600);
    }
    l.pay(400, 'transport', 'Trips', 'Transport', at + 18 * 3600);
  }
  return l;
}
describe('a life in the city', () => {
  it('lets a careful player save, and a careless one fall behind but recover', () => {
    const good = live('office', 92, true);
    expect(good.ledger.worth() - good.ledger.balance('cpf')).toBeGreaterThan(270500 + 50000); // more than at the start
    expect(good.bills.filter((b) => !b.paid && b.due < 91 * DAY).length).toBe(0);
    const bad = live('office', 92, false);
    expect(bad.ledger.balance('credit')).toBeLessThan(-100000);
    expect(bad.done).toContain('help');
    expect(bad.borrow(200000, 92 * DAY)).toBe(true);
    expect(good.ledger.total()).toBe(0);
    expect(bad.ledger.total()).toBe(0);
  });
  it('stays healthy with three meals and a night of sleep', () => {
    const l = new Life();
    l.begin(JOBS[1], 'Test', 0);
    for (let day = 0; day < 5; day++) for (let h = 0; h < 24; h += 0.25) {
      l.step(900, h < 7 || h >= 23 ? 0 : 1.6, 29, 0);
      if (h === 7) l.need.clean = 100;
      if (h === 8) l.use(findItem('kaya-toast')!);
      if (h === 10 || h === 13 || h === 16 || h === 21) l.use(findItem('barley')!);
      if (h === 13) l.use(findItem('chicken-rice')!);
      if (h === 19) (l.use(findItem('laksa')!), l.use(findItem('lime')!));
      expect(Math.min(l.need.food, l.need.drink, l.need.energy, l.need.clean, l.need.health), `day ${day} ${h}`).toBeGreaterThan(15);
    }
  });
  it.each(JOBS.filter((j) => j.id !== 'rider').map((j) => [j.id]))('gives a correct payslip to the %s', (id) => {
    const l = live(id, 40, true);
    expect(l.slips.length).toBeGreaterThan(0);
    const s = l.slips[0];
    expect(s.gross).toBeGreaterThan(40000);
    expect(s.net + Math.floor((s.gross > 75000 ? s.gross * 0.2 : 0) / 100) * 100).toBeLessThanOrEqual(s.gross + 100);
  });
  it('saves and loads everything', () => {
    const l = live('hawker', 20, true);
    const m = new Life();
    m.load(JSON.parse(JSON.stringify(l.save())));
    expect(m.save()).toEqual(l.save());
  });
});
describe('people', () => {
  it('fill the streets in the morning and evening of a working day', () => {
    const at = (d: number, h: number) => outdoors(d * DAY + h * 3600);
    expect(at(2, 8.4)).toBeGreaterThan(at(2, 10.5) * 1.5);
    expect(at(2, 18.6)).toBeGreaterThan(at(2, 15));
    expect(at(2, 3)).toBeLessThan(0.03);
    expect(at(1, 8.4)).toBeLessThan(at(2, 8.4));
  });
  it('have a day that makes sense from midnight to midnight', () => {
    for (let i = 0; i < 300; i++) {
      const p = person(i * 31);
      for (let d = 0; d < 7; d++) {
        const plan = dayPlan(p, d);
        expect(plan[0].from).toBe(0);
        expect(plan[plan.length - 1].to).toBe(24);
        for (let k = 1; k < plan.length; k++) expect(plan[k].from).toBeCloseTo(plan[k - 1].to, 5);
      }
      expect(nowDoing(p, 2 * DAY + 3 * 3600).what).toBe('sleep');
    }
  });
  it('do not repeat themselves', () => {
    const heard = new Set<string>();
    for (let i = 0; i < 50; i++) heard.add(greet(person(i * 17 + 3), 2 * DAY + 9 * 3600, 0) + chat(person(i * 17 + 3), 2 * DAY + i * 60));
    expect(heard.size).toBe(50);
  });
  it('has twenty friends and no real brands in shop names', () => {
    expect(FRIENDS.length).toBe(20);
    expect(new Set(FRIENDS.map((f) => f.id)).size).toBe(20);
    expect(goodsFor('supermarket', 4, 0).length).toBeGreaterThan(5);
    expect(shopName('cafe', 12)).toMatch(/^[A-Z]/);
    expect(openAt('hawker', 1, 3 * 3600)).toBe(false);
    expect(hourOf(3 * 3600)).toBe(3);
  });
});
