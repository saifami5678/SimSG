/** What can be bought, and what it does. Prices start from published averages of 2026 (REFERENCE.md, section 4) or are design values. */
import { type Cents, clamp, DAY, dayKind, hourOf, luck, pick } from './core';

export interface Item { id: string; name: string; price: Cents; food?: number; drink?: number; mood?: number; health?: number; energy?: number; clean?: number; keep?: boolean; kind?: string }
const I = (id: string, name: string, price: Cents, o: Partial<Item> = {}): Item => ({ id, name, price, ...o });
const EAT: Item[] = [
  I('chicken-rice', 'Hainanese chicken rice', 425, { food: 48, mood: 5 }), I('char-kway-teow', 'Char kway teow', 480, { food: 50, mood: 7, health: -1 }), I('laksa', 'Laksa', 520, { food: 46, mood: 7, drink: 5 }), I('nasi-lemak', 'Nasi lemak', 430, { food: 47, mood: 6 }), I('mee-rebus', 'Mee rebus', 400, { food: 42, mood: 5 }),
  I('prata', 'Prata (two, plain)', 260, { food: 32, mood: 6 }), I('fish-soup', 'Sliced fish soup', 600, { food: 40, mood: 4, health: 2, drink: 12 }), I('yong-tau-foo', 'Yong tau foo', 550, { food: 40, mood: 4, health: 2 }), I('biryani', 'Chicken biryani', 650, { food: 55, mood: 7 }), I('satay', 'Satay (ten sticks)', 800, { food: 38, mood: 9 }),
  I('popiah', 'Popiah', 220, { food: 16, mood: 4, health: 1 }), I('ice-kachang', 'Ice kachang', 300, { food: 10, drink: 12, mood: 9 }), I('cendol', 'Chendol', 280, { food: 12, drink: 10, mood: 8 }), I('veg-rice', 'Vegetable rice (three dishes)', 450, { food: 46, mood: 3, health: 1 }),
];
const DRINK: Item[] = [
  I('kopi', 'Kopi', 145, { drink: 14, energy: 9, mood: 5 }), I('kopi-o', 'Kopi O kosong', 125, { drink: 14, energy: 9, mood: 4 }), I('teh', 'Teh', 145, { drink: 14, energy: 6, mood: 5 }), I('teh-tarik', 'Teh tarik', 180, { drink: 15, energy: 6, mood: 7 }), I('milo-ice', 'Iced malt drink', 220, { drink: 18, energy: 6, food: 4, mood: 6 }), I('lime', 'Iced lime juice', 200, { drink: 24, mood: 5 }), I('sugarcane', 'Sugarcane juice', 220, { drink: 26, energy: 5, mood: 6 }), I('barley', 'Barley water', 180, { drink: 24, mood: 3, health: 1 }),
];
const TOAST: Item[] = [I('kaya-toast', 'Kaya toast set with eggs', 560, { food: 30, drink: 14, energy: 9, mood: 8 }), I('half-boiled', 'Two soft-boiled eggs', 200, { food: 14, mood: 3 })];
const SHOPS: Record<string, Item[]> = {
  hawker: [...EAT, ...DRINK], kopitiam: [...TOAST, ...DRINK, ...EAT.slice(0, 7)], food: [I('set-lunch', 'Set meal', 1290, { food: 55, drink: 15, mood: 9 }), I('noodles', 'House noodles', 1080, { food: 48, mood: 8 }), I('grill', 'Grilled fish with rice', 1680, { food: 55, mood: 10, health: 2 }), I('salad', 'Large salad', 1150, { food: 32, mood: 4, health: 3 }), I('dessert', 'Dessert of the day', 780, { food: 14, mood: 10 }), I('iced-tea', 'Iced tea', 450, { drink: 24, mood: 4 })],
  cafe: [I('flat-white', 'Flat white', 620, { drink: 14, energy: 12, mood: 7 }), I('iced-latte', 'Iced latte', 680, { drink: 20, energy: 12, mood: 7 }), I('matcha', 'Matcha latte', 720, { drink: 18, energy: 7, mood: 8 }), I('croissant', 'Butter croissant', 480, { food: 18, mood: 7 }), I('cake', 'Pandan cake slice', 790, { food: 20, mood: 10 }), I('brunch', 'Big brunch plate', 1980, { food: 55, mood: 11 })],
  bakery: [I('bun', 'Red bean bun', 180, { food: 14, mood: 4 }), I('curry-puff', 'Curry puff', 200, { food: 18, mood: 6 }), I('loaf', 'Wholemeal loaf', 340, { food: 60, keep: true, kind: 'food' }), I('egg-tart', 'Egg tart', 210, { food: 12, mood: 6 })],
  supermarket: [I('eggs', 'Eggs (ten)', 325, { food: 60, keep: true, kind: 'food' }), I('milk', 'Fresh milk (1 litre)', 370, { drink: 45, food: 12, keep: true, kind: 'food' }), I('rice', 'Rice (5 kg)', 1429, { food: 300, keep: true, kind: 'food' }), I('greens', 'Kai lan', 220, { food: 18, health: 3, keep: true, kind: 'food' }), I('chicken', 'Whole chicken', 890, { food: 110, keep: true, kind: 'food' }), I('fish', 'Barramundi fillet', 780, { food: 60, health: 2, keep: true, kind: 'food' }), I('fruit', 'Papaya', 310, { food: 22, health: 4, keep: true, kind: 'food' }), I('instant', 'Instant noodles (five)', 295, { food: 90, health: -2, keep: true, kind: 'food' }), I('soap', 'Shower gel', 650, { clean: 1, keep: true, kind: 'home' }), I('tissue', 'Tissue packets (ten)', 260, { keep: true, kind: 'home' })],
  convenience: [I('onigiri', 'Rice ball', 240, { food: 16, mood: 2 }), I('water', 'Bottled water', 160, { drink: 30 }), I('isotonic', 'Isotonic drink', 210, { drink: 30, energy: 4 }), I('sandwich', 'Egg sandwich', 390, { food: 26, mood: 2 }), I('snack', 'Salted egg chips', 520, { food: 14, mood: 7, health: -1 }), I('umbrella', 'Folding umbrella', 990, { keep: true, kind: 'umbrella' }), I('plaster', 'Plasters', 290, { health: 2, keep: true, kind: 'home' }), I('charger', 'Power bank', 2990, { keep: true, kind: 'power bank' })],
  clothes: [I('tee', 'Cotton T-shirt', 1990, { mood: 4, keep: true, kind: 'clothes' }), I('shirt', 'Office shirt', 4590, { mood: 4, keep: true, kind: 'clothes' }), I('shorts', 'Running shorts', 2490, { mood: 4, keep: true, kind: 'clothes' }), I('dress', 'Batik print top', 5900, { mood: 7, keep: true, kind: 'clothes' }), I('shoes', 'Walking shoes', 8900, { mood: 6, keep: true, kind: 'shoes' })],
  electronics: [I('earphones', 'Wireless earphones', 7900, { mood: 6, keep: true, kind: 'earphones' }), I('charger', 'Power bank', 2990, { keep: true, kind: 'power bank' }), I('repair', 'Phone screen repair', 14900, { kind: 'repair' }), I('camera', 'Clip-on camera lens', 4900, { mood: 5, keep: true, kind: 'lens' }), I('fan', 'Desk fan', 3900, { mood: 4, keep: true, kind: 'home' })],
  pharmacy: [I('paracetamol', 'Fever and pain tablets', 680, { health: 6, keep: true, kind: 'medicine' }), I('vitamins', 'Vitamin C', 1290, { health: 4, keep: true, kind: 'medicine' }), I('sunblock', 'Sunblock', 1590, { health: 2, keep: true, kind: 'medicine' }), I('mask', 'Masks (ten)', 490, { health: 1, keep: true, kind: 'medicine' })],
  books: [I('novel', 'Paperback novel', 2290, { mood: 8, keep: true, kind: 'book' }), I('map', 'Walking guide to the city', 1890, { mood: 5, keep: true, kind: 'book' }), I('stationery', 'Notebook and pens', 890, { mood: 3, keep: true, kind: 'home' })],
  'home goods': [I('plant', 'Pandan plant in a pot', 690, { mood: 6, keep: true, kind: 'plant' }), I('lamp', 'Reading lamp', 3490, { mood: 4, keep: true, kind: 'home' }), I('pan', 'Non-stick pan', 2990, { keep: true, kind: 'home' }), I('pillow', 'Better pillow', 3990, { energy: 1, mood: 4, keep: true, kind: 'pillow' })],
  petrol: [I('petrol', 'Petrol, full tank', 9800, { kind: 'petrol' }), I('water', 'Bottled water', 180, { drink: 30 }), I('bun', 'Hot bun', 220, { food: 14, mood: 2 })],
  // abroad: prices in Singapore dollars, after changing
  'food malaysia': [I('nasi-kandar', 'Nasi kandar', 420, { food: 55, mood: 9 }), I('assam-laksa', 'Penang laksa', 380, { food: 44, mood: 9, drink: 5 }), I('hokkien-mee-kl', 'Dark Hokkien mee', 480, { food: 52, mood: 9 }), I('roti-canai', 'Roti canai with dhal', 150, { food: 30, mood: 7 }), I('teh-ais', 'Iced milk tea', 110, { drink: 20, energy: 6, mood: 6 }), I('apam', 'Apam balik', 130, { food: 18, mood: 8 })],
  'food japan': [I('ramen', 'Ramen', 980, { food: 55, drink: 8, mood: 11 }), I('soba', 'Cold buckwheat noodles', 820, { food: 46, mood: 8, health: 2 }), I('curry-rice', 'Curry rice', 850, { food: 58, mood: 9 }), I('onigiri-jp', 'Rice ball with salmon', 180, { food: 20, mood: 5 }), I('green-tea', 'Hot green tea', 160, { drink: 24, energy: 5, mood: 5, health: 1 }), I('taiyaki', 'Fish-shaped cake with red beans', 220, { food: 18, mood: 9 })],
  bar: [I('mocktail', 'Calamansi soda', 980, { drink: 22, mood: 9 }), I('wings', 'Chicken wings', 1290, { food: 30, mood: 8 }), I('nuts', 'Spiced nuts', 690, { food: 10, mood: 4 })],
};
SHOPS['restaurant'] = SHOPS.food;

/** Prices creep up by about 2% a year. */
export const priceNow = (c: Cents, t: number): Cents => Math.round((c * (1 + (0.02 * t) / (365 * DAY))) / 5) * 5;
export const goodsFor = (kind: string, id: number, t: number): Item[] => (SHOPS[kind] ?? []).filter((_, i) => kind !== 'hawker' || luck(id, i) < 0.8).map((g) => ({ ...g, price: priceNow(g.price, t) }));
export const isShop = (kind: string): boolean => kind in SHOPS;
export const findItem = (id: string): Item | undefined => Object.values(SHOPS).flat().find((i) => i.id === id);

/** Opening and closing hours for each kind of place, on working days, Saturdays, Sundays. */
const HOURS: Record<string, [number, number]> = {
  hawker: [6, 22], kopitiam: [6, 23], food: [11, 22], cafe: [8, 21], supermarket: [7, 23], convenience: [0, 24], clothes: [10.5, 21.5], electronics: [10.5, 21.5], pharmacy: [10, 21.5], clinic: [8.5, 21], cinema: [10, 24], gym: [6, 23], library: [10, 21], atm: [0, 24], hotel: [0, 24], park: [0, 24], school: [7, 18], community: [9, 22], petrol: [0, 24], bakery: [8, 21], books: [10.5, 21.5],
  mall: [10, 22], museum: [10, 19], attraction: [9, 20], worship: [7, 21], police: [0, 24], hospital: [0, 24], bar: [17, 24], salon: [10, 20.5], sports: [7, 22], toilets: [0, 24], 'home goods': [10, 21.5], office: [8, 20], 'food malaysia': [0, 24], 'food japan': [0, 24], station: [5.3, 24.4],
};
export function openAt(kind: string, id: number, t: number): boolean {
  const [a, b] = HOURS[kind] ?? [9, 21];
  const h = hourOf(t);
  if (b - a >= 24) return true;
  if (kind === 'school' && dayKind(t)) return false;
  if (kind === 'clinic' && dayKind(t) === 2) return h >= 9 && h < 12.5;
  if (kind === 'hawker' && luck(id, Math.floor(t / DAY / 90), 3) < 0.01) return false; // spring cleaning
  return (h >= a && h < b) || (b > 24 && h < b - 24);
}
export const hoursText = (kind: string): string => {
  const [a, b] = HOURS[kind] ?? [9, 21];
  const f = (h: number) => `${((Math.floor(h) + 11) % 12) + 1}${h % 1 ? ':30' : ''} ${h % 24 < 12 ? 'am' : 'pm'}`;
  return b - a >= 24 ? 'Open 24 hours' : `${f(a)} to ${f(b)}`;
};

/** Every shop name is invented. */
const FRONT = ['Lucky', 'Golden', 'Orchid', 'Merdeka', 'Kampong', 'Sunrise', 'Happy', 'Rainbow', 'Tembusu', 'Straits', 'Lantern', 'Ixora', 'Pandan', 'Harbour', 'Garden', 'Mynah', 'Otter', 'Banyan', 'Jade', 'Coral', 'Equator', 'Monsoon', 'Nutmeg', 'Rambutan'];
const BACK: Record<string, string[]> = {
  hawker: ['Food Corner', 'Eating House'], food: ['Kitchen', 'Table', 'Noodle House', 'Claypot', 'Dining Room', 'Curry House', 'Grill', 'Dim Sum'], cafe: ['Coffee', 'Roasters', 'Tea Room', 'Beans'], supermarket: ['Fresh Mart', 'Grocer', 'Super'], convenience: ['24', 'Express', 'Corner Shop', 'Mini Mart'], clothes: ['Threads', 'Wardrobe', 'Tailor', 'Closet'], electronics: ['Gadgets', 'Digital', 'Tech'], pharmacy: ['Pharmacy', 'Health'], clinic: ['Family Clinic', 'Medical'], cinema: ['Pictures', 'Screens'], gym: ['Fitness', 'Strength Club'], hotel: ['Hotel', 'Inn'], petrol: ['Fuel', 'Energy'], bakery: ['Bakery', 'Bakes'], books: ['Books', 'Reading Room'], bar: ['Taproom', 'Lounge'], salon: ['Hair Studio', 'Salon'], 'home goods': ['Home', 'Household'], sports: ['Sports Hall'],
};
export const shopName = (kind: string, id: number, real = ''): string => real || (kind === 'atm' ? 'Cash machine' : kind === 'toilets' ? 'Toilets' : kind === 'police' ? 'Neighbourhood police post' : kind === 'worship' ? 'Place of worship' : kind === 'school' ? 'School' : BACK[kind] ? `${pick(FRONT, luck(id, 41))} ${pick(BACK[kind], luck(id, 42))}` : kind[0].toUpperCase() + kind.slice(1));
export const calm = (v: number): number => clamp(v, 0, 100);
