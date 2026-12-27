/** What people say. Lines are put together from parts, so the same stranger does not repeat themselves, and directions come from the real planner. */
import { clockText, hourOf, luck, pick } from './core';
import { nowDoing, type Person } from './people';
import { smallTalk, weather } from './weather';

const used = new Map<string, number>();
/** Choose a line that has not been heard lately. */
function fresh(list: string[], k: number): string {
  const order = list.map((s, i) => [s, (used.get(s) ?? 0) + luck(k, i) * 0.9] as const).sort((a, b) => a[1] - b[1]);
  used.set(order[0][0], (used.get(order[0][0]) ?? 0) + 1);
  return order[0][0];
}
const hello = (t: number) => (hourOf(t) < 11.5 ? 'morning' : hourOf(t) < 17 ? 'afternoon' : 'evening');

export function greet(p: Person, t: number, known: number): string {
  const f = p.first.split(' ')[0];
  if (known > 0) return fresh([`Eh, hello again!`, `Oh, it's you! How are you?`, `Hi hi! ${known > 3 ? 'Long time no see, ah?' : 'We meet again.'}`, `${hello(t) === 'morning' ? 'Morning! Eaten already?' : 'Hello! Makan already?'}`], p.seed + t);
  if (p.age < 13) return fresh(['Hello!', 'Hi! My mum is over there.', 'Hello. Do you like dinosaurs?', 'Hi. I have a spelling test tomorrow.'], p.seed + t);
  const style = p.age > 62 ? [`Good ${hello(t)}, young one.`, `Yes? Can I help?`, `Hello, hello. Sit, sit, if you are tired.`, `Good ${hello(t)}. Eaten already?`] : p.group === 'expat' ? [`Hi there!`, `Good ${hello(t)}! I'm still new here myself.`, `Hello! Can I help you?`] : [`Hi! Yes?`, `Hello, can I help you?`, `Hey, what's up?`, `Good ${hello(t)}!`, `Yes, hello?`, `Hi! You looking for something?`];
  const extra = [`I'm ${f}, by the way.`, `Name's ${f}.`, '', `${f} here.`, `Quick one, okay?`, `No rush.`, `Got time, no problem.`, ''];
  return `${fresh(style, p.seed)} ${fresh(extra, p.seed + 1)}`.trim();
}
export function doing(p: Person, t: number): string {
  const now = nowDoing(p, t, weather(t).rain);
  const what = now.what;
  if (/on the way to/.test(what)) return fresh([`I'm ${what}${now.where && now.where !== 'the road' ? `, at ${now.where}` : ''}. The train will be full, as usual.`, `Heading out. I'm a ${p.job}, so no choice, lah.`, `On my way, ${what.replace('on the way to ', 'going to ')}. You?`], p.seed);
  if (/home/.test(what)) return fresh([`Going home to ${p.home}. Long day!`, `Just finished. I want to go back to ${p.home} and shower.`, `Home time, finally.`], p.seed);
  if (/lunch|dinner|breakfast/.test(what)) return fresh([`I'm going for ${what}. ${now.where[0].toUpperCase()}${now.where.slice(1)}, cheap and good.`, `Time for ${what}! Do you know a good stall?`, `Hungry already. ${what[0].toUpperCase()}${what.slice(1)} first, then talk!`], p.seed);
  return fresh([`Just out for ${what}.`, `${what[0].toUpperCase()}${what.slice(1)}, then home. I ${p.household.replace('lives', 'live')}.`, `Nothing much. I like ${p.hobby}, so I'm out most days.`, `Taking a walk around ${now.where === 'home' ? p.home : now.where}.`], p.seed);
}
export function chat(p: Person, t: number): string {
  return fresh([
    smallTalk(t), `I'm a ${p.job}${p.work ? ` at ${p.work.replace(/^the /, 'the ')}` : ''}. It's okay, pays the bills.`, `On weekends I do ${p.hobby}. You should try!`, `I've lived in ${p.home} for ${3 + Math.floor(luck(p.seed, 5) * 30)} years. The food is the best part.`, `The new stations are open, did you hear? You can go to Sungei Bedok now.`, `Bus fares went up again, but still cheaper than a car, right?`,
    `My ${pick(['neighbour', 'cousin', 'colleague', 'aunty'], luck(p.seed, 8))} just moved to ${p.home}. The view is not bad.`, `Remember to return your tray at the hawker centre, or the aunty will scold you.`, `I saw otters at the river last week. A whole family!`, `If the queue is long, the food is good. That's my rule.`, `My phone battery always dies when I need it.`, `The library is the best free air-con in town.`,
  ], p.seed + Math.floor(t));
}
export function clockLine(p: Person, t: number): string {
  const c = clockText(t);
  return fresh([`It's ${c}.`, `${c}. Late already, is it?`, `Let me see... ${c}.`, `${c} by my phone.`], p.seed + 2);
}
export function suggest(p: Person, t: number, place: string | null): string {
  const h = hourOf(t);
  if (!place) return fresh(['Hmm, around here not much. Try the next station.', 'Not my area, sorry. The map app will know.'], p.seed);
  return fresh([`${place} is good. ${h < 11 ? 'Try the kaya toast.' : h < 15 ? 'Go before one, or no seats.' : 'I go there after work.'}`, `You like local food? ${place}, confirm good.`, `${place}! Ask for less sugar in your drink.`, `Go to ${place}. The queue moves fast.`], p.seed + 5);
}
export function byeLine(p: Person, t: number): string {
  return fresh(['Okay, bye!', 'Take care, ah.', 'See you around.', `Bye! ${weather(t).rain > 0.05 ? 'Don\'t get wet.' : 'Stay cool.'}`, 'Okay, I have to go. Bye bye!', 'Nice talking to you.'], p.seed + 9);
}
export function bumped(p: Person): string {
  return fresh(p.age < 13 ? ['Ow!', 'Hey!'] : ['Eh, careful!', 'Sorry, sorry.', 'Aiyo, watch where you walk.', 'Oops! You okay?', 'Hello, see where you are going, please.'], p.seed + 11);
}

/** About twenty people with a story, who live in the city and remember the player. */
export interface Friend { id: string; seed: number; name: string; role: string; home: string; age: number; sex: 'm' | 'f'; story: string; likes: string; lines: string[]; invite: string; place: string }
export const FRIENDS: Friend[] = [
  { id: 'mei', seed: 101, name: 'Aunty Mei', role: 'neighbour', home: 'Bishan', age: 64, sex: 'f', story: 'Has lived on your floor since the block was new. Knows everyone. Cooks too much on purpose.', likes: 'groceries', lines: ['I cooked too much curry again. Come and take some.', 'Your laundry pole is loose, ah. Careful.', 'My son says I should use the lift less. I say the lift should use me less!'], invite: 'Come for dinner tonight, I make chicken curry.', place: 'home' },
  { id: 'hafiz', seed: 102, name: 'Hafiz', role: 'friend from school', home: 'Tampines', age: 27, sex: 'm', story: 'Funny, loyal, always late. Saving for a motorcycle trip through Malaysia.', likes: 'food', lines: ['Bro, supper later?', 'I am five minutes away. Okay, fifteen.', 'Guess who passed his Class 2B? ME.'], invite: 'Satay tonight? My treat, for once.', place: 'hawker' },
  { id: 'priya', seed: 103, name: 'Priya', role: 'colleague', home: 'Serangoon', age: 29, sex: 'f', story: 'Sharp, fast, honest. Runs at the reservoir before work and wants to start her own firm.', likes: 'exercise', lines: ['Meeting moved to 3. You are welcome.', 'I ran 10 km today. Ask me how I feel. Terrible!', 'If you need a second pair of eyes on anything, tell me.'], invite: 'Run at the park tomorrow morning? Slow, I promise.', place: 'park' },
  { id: 'weiming', seed: 104, name: 'Wei Ming', role: 'cousin', home: 'Ang Mo Kio', age: 24, sex: 'm', story: 'Final-year student. Games all night, sleeps all day, kinder than he lets on.', likes: 'games', lines: ['Eh, lend me notes. Kidding. Unless...', 'Ah Ma asks when you are visiting.', 'I beat the last level at 4 am. No regrets.'], invite: 'Badminton at the community club? I booked a court.', place: 'community' },
  { id: 'ahma', seed: 105, name: 'Ah Ma', role: 'grandmother', home: 'Toa Payoh', age: 81, sex: 'f', story: 'Sold vegetables for forty years. Remembers the kampong, forgets where her glasses are.', likes: 'visits', lines: ['Eaten already?', 'You are too thin. Come, I boil soup.', 'Last time, here all trees. Now all lifts.'], invite: 'Sunday lunch at my place. Bring nothing, only yourself.', place: 'home' },
  { id: 'kumar', seed: 106, name: 'Uncle Kumar', role: 'coffee shop regular', home: 'Bishan', age: 68, sex: 'm', story: 'Retired bus captain. Drove service 88 for twenty years and still corrects the timetable.', likes: 'talking', lines: ['In my time, we did that route in 52 minutes.', 'Kopi C, less sweet. The rest is noise.', 'You see that bus? Two minutes early. Not good.'], invite: 'Kopi downstairs? I tell you about the flood of seventy-eight.', place: 'hawker' },
  { id: 'nurul', seed: 107, name: 'Nurul', role: 'nurse next door', home: 'Bishan', age: 31, sex: 'f', story: 'Works shifts at the hospital and grows chillies on the corridor. Always calm.', likes: 'plants', lines: ['Night shift again. Please water my chillies?', 'Drink water. I am serious.', 'I have too many chillies. Take some.'], invite: 'Free tomorrow? I want to see the gardens at Marina Bay.', place: 'attraction' },
  { id: 'darren', seed: 108, name: 'Darren', role: 'team leader', home: 'Clementi', age: 38, sex: 'm', story: 'Two children, one deadline. Fair boss who sends messages at strange hours and says sorry.', likes: 'work', lines: ['No need to reply tonight.', 'Good work this week. I mean it.', 'Can you cover for Jun Jie on Friday?'], invite: 'Team lunch on Friday, company pays.', place: 'food' },
  { id: 'xinyi', seed: 109, name: 'Xin Yi', role: 'barista', home: 'Hougang', age: 23, sex: 'f', story: 'Draws every customer she likes on the back of receipts. Applying to art school.', likes: 'art', lines: ['I drew you. You look serious.', 'New beans today. They taste like jam.', 'I got an interview at the art school!'], invite: 'There is a small art show at the library. Come?', place: 'library' },
  { id: 'gopal', seed: 110, name: 'Gopal', role: 'prata man', home: 'Yishun', age: 52, sex: 'm', story: 'Flips prata without looking. Coaches a boys\' football team on Sundays.', likes: 'football', lines: ['Two plain, one egg, right? I remember.', 'My boys lost 4 to 0. But they ran!', 'Come early. After ten, no more curry.'], invite: 'My team plays on Sunday. They need someone to cheer.', place: 'park' },
  { id: 'claire', seed: 111, name: 'Claire', role: 'photographer', home: 'Tiong Bahru', age: 34, sex: 'f', story: 'Photographs the city before it changes. Knows every rooftop that is open to the public.', likes: 'photos', lines: ['Golden hour at 6:50 today. Do not miss it.', 'Send me your best picture of a void deck.', 'That building will be gone next year.'], invite: 'Photo walk at Marina Bay at sunset?', place: 'attraction' },
  { id: 'junjie', seed: 112, name: 'Jun Jie', role: 'gym friend', home: 'Sengkang', age: 26, sex: 'm', story: 'Counts protein, forgets birthdays. Will help anyone move house.', likes: 'exercise', lines: ['Leg day. Pray for me.', 'You coming or not?', 'I can carry your fridge. Just say when.'], invite: 'Gym at seven? I spot you.', place: 'gym' },
  { id: 'rohana', seed: 113, name: 'Mdm Rohana', role: 'librarian', home: 'Bedok', age: 57, sex: 'f', story: 'Has read everything and recommends exactly the book you need.', likes: 'books', lines: ['Your book is three days late. I will pretend I did not see.', 'I kept one aside for you.', 'Quiet reading corner, second floor. Our secret.'], invite: 'Story night at the library this week. Grown-ups welcome.', place: 'library' },
  { id: 'kaiwen', seed: 114, name: 'Kai Wen', role: 'little neighbour', home: 'Bishan', age: 10, sex: 'm', story: 'Ten years old, asks a hundred questions, collects bus numbers.', likes: 'buses', lines: ['Did you know bus 410 goes in a circle?', 'What is the longest bus route?', 'I saw a double-decker with NO passengers.'], invite: 'My block has a party on Saturday. There is a bouncy castle!', place: 'community' },
  { id: 'dewi', seed: 115, name: 'Dewi', role: 'helper upstairs', home: 'Bishan', age: 36, sex: 'f', story: 'Sends money home to her daughter and studies English on Sundays.', likes: 'learning', lines: ['My daughter got full marks in science!', 'Is it "fewer" or "less"? I always forget.', 'Ma\'am says the curry was very nice.'], invite: 'Picnic at the Botanic Gardens on Sunday with my friends?', place: 'park' },
  { id: 'desmond', seed: 116, name: 'Desmond', role: 'property agent', home: 'Bukit Timah', age: 42, sex: 'm', story: 'Talks fast, dresses sharp, and quietly finds homes for old folks for free.', likes: 'homes', lines: ['High floor, unblocked view. You must see it.', 'I have a room in Toa Payoh. Before it is gone!', 'No pressure. Little bit pressure.'], invite: 'Coffee? I show you two flats, no strings.', place: 'cafe' },
  { id: 'siewlan', seed: 117, name: 'Siew Lan', role: 'market stall owner', home: 'Bishan', age: 59, sex: 'f', story: 'Wakes at three, sells fish until eleven, dances in the park at seven.', likes: 'dancing', lines: ['This one fresh. That one also fresh, but this one better.', 'Come and dance, no need to be good.', 'My knees say no, my heart says yes.'], invite: 'Line dancing at the park tonight. Bring shoes.', place: 'park' },
  { id: 'arjun', seed: 118, name: 'Arjun', role: 'train enthusiast', home: 'Woodlands', age: 33, sex: 'm', story: 'Rides every new station on its first day. Has opinions about door chimes.', likes: 'trains', lines: ['Sungei Bedok on opening day. I cried a little.', 'Third car, second door. Trust me, best transfer.', 'The Circle Line is finally a circle!'], invite: 'Want to ride the whole Circle Line on Sunday? It takes about an hour.', place: 'station' },
  { id: 'valerie', seed: 119, name: 'Valerie', role: 'old classmate', home: 'Punggol', age: 28, sex: 'f', story: 'Moved to a new flat with too many boxes. Laughs loudest at her own jokes.', likes: 'friends', lines: ['I found your old school photo. Your HAIR.', 'My sofa arrives today between 9 and forever.', 'We are not old. We are experienced.'], invite: 'Housewarming this weekend! Bring a plant.', place: 'home' },
  { id: 'tom', seed: 120, name: 'Tom', role: 'new in town', home: 'Novena', age: 30, sex: 'm', story: 'Arrived last month, still surprised by the rain. Wants to try every hawker dish.', likes: 'food', lines: ['Is durian supposed to smell like that?', 'I said "kopi" and they asked me four questions.', 'It rained for ten minutes and I lost an umbrella.'], invite: 'Teach me how to order at a hawker centre? Lunch is on me.', place: 'hawker' },
];
export const friendWord = (v: number): string => (v >= 75 ? 'close friend' : v >= 45 ? 'friend' : v >= 20 ? 'getting to know' : v > 0 ? 'met' : 'not met yet');
