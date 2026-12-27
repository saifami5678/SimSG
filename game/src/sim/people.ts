/** Invented people. Everything about a person follows from one number, so nobody has to be stored. */
import { clamp, DAY, dayKind, hourOf, luck, pick } from './core';

export interface Person { seed: number; name: string; first: string; group: 'Chinese' | 'Malay' | 'Indian' | 'Eurasian' | 'expat'; sex: 'm' | 'f'; age: number; job: string; work: string; home: string; mood: number; hobby: string; pay: number; household: string }

const NAMES = {
  Chinese: { last: ['Tan', 'Lim', 'Lee', 'Ng', 'Ong', 'Wong', 'Goh', 'Chua', 'Chan', 'Koh', 'Teo', 'Ang', 'Yeo', 'Tay', 'Ho', 'Low', 'Sim', 'Toh', 'Chia', 'Quek'], m: ['Wei Ming', 'Jun Jie', 'Zhi Hao', 'Kai Wen', 'Boon Kiat', 'Ah Seng', 'Darren', 'Jason', 'Marcus', 'Kok Leong', 'Yong Sheng', 'Ryan', 'Desmond', 'Chee Keong'], f: ['Hui Min', 'Xin Yi', 'Jia Hui', 'Mei Ling', 'Siew Lan', 'Li Ting', 'Rachel', 'Cheryl', 'Yan Ling', 'Bee Hoon', 'Shu Fen', 'Joanne', 'Pei Shan', 'Wan Ting'] },
  Malay: { last: ['bin Rahman', 'bin Ismail', 'bin Yusof', 'bin Osman', 'bin Hassan', 'bin Salleh'], m: ['Faizal', 'Hafiz', 'Azman', 'Irfan', 'Zulkifli', 'Syafiq', 'Rizwan', 'Hakim'], f: ['Nurul', 'Siti Aisyah', 'Farhana', 'Nadia', 'Rohana', 'Haslinda', 'Amira', 'Zubaidah'] },
  Indian: { last: ['Kumar', 'Raj', 'Nair', 'Pillai', 'Singh', 'Menon', 'Subramaniam', 'Krishnan', 'Devi'], m: ['Arjun', 'Prakash', 'Suresh', 'Vikram', 'Karthik', 'Ravi', 'Gopal', 'Harpreet'], f: ['Priya', 'Lakshmi', 'Kavitha', 'Deepa', 'Anita', 'Shanti', 'Meena', 'Revathi'] },
  Eurasian: { last: ['de Souza', 'Pereira', 'Oliveiro', 'Shepherdson', 'Rozario'], m: ['Adrian', 'Kevin', 'Brian', 'Gerard'], f: ['Michelle', 'Denise', 'Claire', 'Valerie'] },
  expat: { last: ['Santos', 'Sato', 'Miller', 'Nguyen', 'Park', 'Dubois', 'Hidayat', 'Rossi'], m: ['Daniel', 'Kenji', 'Tom', 'Minh', 'Paolo', 'Budi'], f: ['Maria', 'Yuki', 'Emma', 'Linh', 'Dewi', 'Sophie'] },
};
const JOBS: [string, string, number, number, number, number][] = [
  // job, place, share, starts, ends, monthly pay in dollars
  ['office worker', 'Raffles Place', 0.2, 9, 18, 5200], ['engineer', 'one-north', 0.08, 9, 18, 6400], ['nurse', 'a hospital', 0.05, 7, 15.5, 4300], ['teacher', 'a school', 0.06, 7.3, 16, 5200], ['shop assistant', 'a mall', 0.09, 10.5, 20, 2400], ['cook', 'a hawker centre', 0.05, 7, 15, 2600],
  ['technician', 'Jurong', 0.07, 8, 17, 3300], ['cleaner', 'the estate', 0.03, 6.5, 14.5, 1900], ['driver', 'the road', 0.05, 6, 16, 2900], ['civil servant', 'Bugis', 0.07, 8.5, 18, 5100], ['banker', 'Marina Bay', 0.05, 8.5, 19, 9800], ['designer', 'Tanjong Pagar', 0.05, 9.5, 18.5, 4700], ['barista', 'a cafe', 0.05, 8, 16, 2300], ['delivery rider', 'the road', 0.05, 11, 20, 2500], ['accountant', 'Tampines', 0.05, 9, 18, 5400],
];
const HOBBIES = ['badminton', 'running at the reservoir', 'photography', 'mobile games', 'cooking', 'cycling', 'karaoke', 'gardening', 'football', 'watching dramas', 'board games', 'yoga', 'fishing', 'reading', 'cafe hopping', 'mahjong'];
export const TOWNS = ['Bishan', 'Ang Mo Kio', 'Toa Payoh', 'Tampines', 'Bedok', 'Yishun', 'Woodlands', 'Jurong East', 'Clementi', 'Hougang', 'Sengkang', 'Punggol', 'Serangoon', 'Queenstown', 'Bukit Batok', 'Choa Chu Kang', 'Pasir Ris'];

/** Shares follow the published make-up of the population in broad strokes. They say nothing about any job, wealth or character. */
export function person(seed: number, town = ''): Person {
  const L = (k: number) => luck(seed, k);
  const g = L(1);
  const group = g < 0.68 ? 'Chinese' : g < 0.8 ? 'Malay' : g < 0.87 ? 'Indian' : g < 0.89 ? 'Eurasian' : 'expat';
  const sex = L(2) < 0.51 ? 'f' : 'm';
  const u = L(3);
  const age = Math.floor(u < 0.13 ? 5 + (u / 0.13) * 12 : u < 0.83 ? 18 + ((u - 0.13) / 0.7) * 46 : 65 + ((u - 0.83) / 0.17) * 22);
  const N = NAMES[group];
  const first = pick(N[sex], L(4));
  const last = pick(N.last, L(5));
  const name = group === 'Chinese' ? (/^[A-Z][a-z]+$/.test(first) ? `${first} ${last}` : `${last} ${first}`) : group === 'Malay' ? `${first} ${sex === 'f' ? last.replace('bin', 'binte') : last}` : `${first} ${last}`;
  let k = L(6) * JOBS.reduce((s, j) => s + j[2], 0);
  const job = JOBS.find((j) => (k -= j[2]) <= 0) ?? JOBS[0];
  const [what, where] = age < 17 ? ['student', 'school'] : age < 22 && L(7) < 0.75 ? ['student', 'polytechnic'] : age > 66 ? ['retired', ''] : L(7) > 0.93 ? ['homemaker', ''] : [job[0], job[1]];
  return { seed, name, first, group, sex, age, job: what, work: where, home: town || pick(TOWNS, L(8)), mood: L(9), hobby: pick(HOBBIES, L(10)), pay: what === job[0] ? Math.round((job[5] * (0.75 + L(11) * 0.6 + clamp((age - 25) / 60, 0, 0.4))) / 50) * 50 : 0, household: pick(['lives alone', 'lives with family', 'lives with parents', 'shares a flat', 'lives with a spouse and two children'], L(12)) };
}

export interface Plan { from: number; to: number; what: string; where: string; out: boolean }
/** What a person does on one day, from getting up to going to sleep. Rain and holidays change it. */
export function dayPlan(p: Person, day: number, rain = 0): Plan[] {
  const L = (k: number) => luck(p.seed, day, k);
  const kind = dayKind(day * DAY + 1);
  const job = JOBS.find((j) => j[0] === p.job);
  const out: Plan[] = [];
  const add = (from: number, to: number, what: string, where: string, open = false) => to > from && out.push({ from, to, what, where, out: open });
  const busy = p.job === 'student' ? kind === 0 : job ? (kind === 0 ? true : L(1) < (/shop|cook|driver|nurse|barista|rider|cleaner/.test(p.job) ? 0.6 : 0.03)) : false;
  const [start, end] = p.job === 'student' ? [p.age < 17 ? 7.5 : 9, p.age < 17 ? 14.5 + L(2) * 2 : 17] : job ? [job[3], job[4] + (L(3) < 0.25 ? 1 : 0)] : [0, 0];
  const travel = 0.45 + luck(p.seed, 60) * 0.7;
  let h: number;
  if (busy) {
    const up = start - travel - 0.9 - luck(p.seed, 61) * 0.5;
    add(0, up, 'sleep', 'home');
    add(up, start - travel, 'get ready', 'home');
    add(start - travel, start, 'on the way to ' + (p.job === 'student' ? 'school' : 'work'), p.work, true);
    add(start, Math.min(12.2, end), p.job === 'student' ? 'lessons' : 'work', p.work);
    add(12.2, 13, 'lunch', 'a hawker centre', rain < 0.4);
    add(13, end, p.job === 'student' ? 'lessons' : 'work', p.work);
    h = end;
    if (L(4) < 0.45) add(h, (h += 1.2), 'dinner', L(5) < 0.7 ? 'a hawker centre' : 'a restaurant', true);
    add(h, (h += travel), 'on the way home', p.home, true);
    if (L(6) < 0.35 && h < 21 && rain < 0.3) add(h, (h += 1), p.hobby, 'the neighbourhood', true);
  } else {
    const up = 6.5 + luck(p.seed, 62) * 2.5 + (kind ? 0.8 : 0) - (p.age > 65 ? 1.5 : 0);
    add(0, up, 'sleep', 'home');
    add(up, up + 0.8, 'get ready', 'home');
    h = up + 0.8;
    if (L(7) < 0.75) add(h, (h += 1), 'breakfast', 'a kopitiam', true);
    if (L(8) < 0.5 && rain < 0.3) add(h, (h += 1.4), p.age > 60 ? 'morning exercise' : p.hobby, 'the park', true);
    if (L(9) < 0.6) add(h, (h += 1), 'marketing', 'the wet market', true);
    add(h, (h = Math.max(h, 12.3)), 'rest', 'home');
    add(h, (h += 0.9), 'lunch', L(10) < 0.5 ? 'home' : 'a hawker centre', L(10) >= 0.5);
    const long = 1.5 + L(11) * 3;
    add(h, (h += long), L(12) < 0.5 ? 'shopping' : 'meeting friends', L(12) < 0.5 ? 'a mall' : 'town', true);
    add(h, (h = Math.max(h, 18.5)), 'rest', 'home');
    add(h, (h += 1), 'dinner', L(13) < 0.5 ? 'home' : 'a restaurant', L(13) >= 0.5);
  }
  const bed = Math.min(23.95, Math.max(h + 0.2, 21.8 + luck(p.seed, 63) * 2));
  add(h, bed, 'rest', 'home');
  add(bed, 24, 'sleep', 'home');
  return out;
}
export const nowDoing = (p: Person, t: number, rain = 0): Plan => dayPlan(p, Math.floor(t / DAY), rain).find((a) => hourOf(t) < a.to) ?? { from: 0, to: 24, what: 'rest', where: 'home', out: false };

/** Share of people who are outdoors now, worked out from a sample of real plans. */
const share = new Map<number, number>();
export function outdoors(t: number): number {
  const key = Math.floor(t / 1200);
  let v = share.get(key);
  if (v === undefined) {
    v = 0;
    for (let i = 0; i < 240; i++) if (nowDoing(person(i * 7919 + 13), t).out) v += 1 / 240;
    share.set(key, v);
  }
  return v;
}
