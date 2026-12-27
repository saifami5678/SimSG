/** Friends who write, call, invite, and remember whether you came. */
import { clamp, DAY, hourOf, luck, pick } from '../sim/core';
import type { Life, Note } from '../sim/life';
import { type Friend, FRIENDS } from '../sim/talk';

export interface Meeting { id: string; at: number; place: string; text: string; state: 'asked' | 'yes' | 'no' | 'met' | 'missed' }
const SCAMS = ['Your parcel is held at customs. Pay $2.10 here to release it: sg-parcel-help.example', 'Congratulations! You have won $8,000 in a lucky draw. Reply with your bank PIN.', 'This is your bank. Your account is locked. Tap this link within 10 minutes.', 'Hi, this is my new number. Guess who I am? Can you lend me $500?'];

export class Social {
  meetings: Meeting[] = [];
  blocked: string[] = [];
  private last = 0;
  constructor(private readonly life: Life) {}

  friend(id: string): Friend | undefined {
    return FRIENDS.find((f) => f.id === id);
  }
  like(id: string, by: number): void {
    this.life.friends[id] = clamp((this.life.friends[id] ?? 0) + by, 0, 100);
  }
  /** People whose number you have. */
  known(): Friend[] {
    return FRIENDS.filter((f) => (this.life.friends[f.id] ?? 0) > 0);
  }
  begin(): void {
    for (const [id, v] of [['mei', 30], ['hafiz', 55], ['weiming', 50], ['ahma', 70], ['darren', 25], ['kumar', 12]] as const) this.life.friends[id] = v;
  }
  /** Send whatever is due between the last call and now. */
  step(t: number, send: (from: string, text: string) => void): void {
    const slot = Math.floor(t / 1800);
    if (slot === this.last) return;
    const skipped = slot - this.last > 8;
    this.last = slot;
    const h = hourOf(t);
    for (const m of this.meetings) if (m.state === 'yes' && t > m.at + 2.2 * 3600) {
      m.state = 'missed';
      this.like(m.id, -9);
      send(m.id, pick(['I waited for an hour. Everything okay?', 'You forgot, right? Next time tell me first.', 'Never mind. Hope you are fine.'], luck(m.at)));
    }
    if (h < 8 || h > 22.6 || skipped) return;
    const known = this.known().filter((f) => !this.blocked.includes(f.id));
    if (known.length && luck(slot, 1) < 0.13) {
      const f = known[Math.floor(luck(slot, 2) * known.length)];
      const v = this.life.friends[f.id];
      const free = !this.meetings.some((m) => m.state === 'asked' || (m.state === 'yes' && Math.abs(m.at - t) < DAY));
      if (free && v > 20 && luck(slot, 3) < 0.4) {
        const at = this.when(t, f);
        this.meetings.push({ id: f.id, at, place: f.place, text: f.invite, state: 'asked' });
        send(f.id, f.invite);
      } else send(f.id, v > 60 && luck(slot, 5) < 0.12 && this.life.ledger.balance('bank') < 15000 ? 'Heard things are tight. I sent you $50. Pay me back in curry puffs.' : pick(f.lines, luck(slot, 4)));
      if (v > 60 && luck(slot, 5) < 0.12 && this.life.ledger.balance('bank') < 15000) this.life.ledger.post({ at: t, from: `friend ${f.name}`, to: 'bank', amount: 5000, memo: `From ${f.name}`, category: 'Friends' });
    } else if (luck(slot, 6) < 0.012) send('+65 0000 1' + Math.floor(luck(slot, 7) * 900 + 100), pick(SCAMS, luck(slot, 8)));
    // friendships fade slowly when nothing happens
    if (Math.floor(h * 2) === 24) for (const f of this.known()) if (this.life.friends[f.id] > 15 && f.id !== 'ahma') this.like(f.id, -0.6);
  }
  private when(t: number, f: Friend): number {
    const day = Math.floor(t / DAY) * DAY;
    const h = /tonight|later/.test(f.invite) ? 19 : /Sunday/.test(f.invite) ? 11 : /morning/.test(f.invite) ? 8 : /lunch|Lunch/.test(f.invite) ? 12.5 : 18.5;
    const sunday = /Sunday|weekend|Saturday/.test(f.invite);
    let at = day + h * 3600;
    if (sunday) while (((Math.floor(at / DAY) + 6) % 7) !== (/Saturday/.test(f.invite) ? 6 : 0) || at < t) at += DAY;
    else if (at < t + 5400) at += DAY;
    return at;
  }
  answer(m: Meeting, yes: boolean, send: (from: string, text: string) => void): void {
    m.state = yes ? 'yes' : 'no';
    this.like(m.id, yes ? 1.5 : -1);
    send(m.id, yes ? pick(['Great! See you there.', 'Steady! Don\'t be late.', 'Yay! I will wait for you.'], luck(m.at)) : pick(['No problem, next time.', 'Okay, another day then.', 'Aiya. Okay, take care.'], luck(m.at)));
  }
  /** What a friend writes back. */
  reply(id: string, text: string, t: number): string {
    const f = this.friend(id)!;
    this.like(id, this.recent(id, t) < 3 ? 1.2 : 0.1);
    if (/\?$/.test(text)) return pick(['Good question. Let me think.', `Hmm, ask me when we meet.`, 'Yes! I mean, probably.', 'Not bad, not bad. You?'], luck(t, 1));
    return pick([...f.lines, 'Haha!', 'Okay lah.', 'True, true.', `You always say that.`, 'Miss you. Come and visit.'], luck(t, 2));
  }
  private recent(id: string, t: number): number {
    return this.life.notes.filter((n: Note) => n.from === id && n.mine && n.at > t - DAY / 2).length;
  }
  due(t: number): Meeting | null {
    return this.meetings.find((m) => m.state === 'yes' && t > m.at - 2700 && t < m.at + 2.2 * 3600) ?? null;
  }
  save() {
    return { meetings: this.meetings, blocked: this.blocked, last: this.last };
  }
  load(s: ReturnType<Social['save']>): void {
    Object.assign(this, structuredClone(s));
  }
}
