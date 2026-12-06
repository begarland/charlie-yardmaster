// Makes a random job: an engine, some cars with cargo, and where to load and deliver. Every few jobs it is a
// letter-car job instead: the kid spells a word with the letter cars and that word is the load. The instructions come back as tokens so the kid's screen can read
// and picture each word.
import { q, one } from './db.js';
import { HttpError } from './http.js';

export const DEFAULT_PREFS = { minCars: 1, maxCars: 2, word: 3, wordEvery: 3, places: true, pictures: true, autoRead: true, continueTrip: true };
export const prefsOf = kid => ({ ...DEFAULT_PREFS, ...(kid.prefs || {}) });

// Words the letter cars can carry: each one is something you can picture, so the word is the load.
const WORDS = {
  3: `cat:🐱 dog:🐶 sun:☀️ bus:🚌 hat:🎩 pig:🐷 cup:☕ map:🗺️ fox:🦊 box:📦 bed:🛏️ hen:🐔 net:🥅 pan:🍳 van:🚐 web:🕸️
      log:🪵 car:🚗 cow:🐄 egg:🥚 bee:🐝 ant:🐜 bat:🦇 bag:👜 bug:🐛 jet:✈️ nut:🥜 pen:🖊️ pot:🍲 rat:🐀 toy:🧸 tub:🛁
      owl:🦉 ice:🧊 pie:🥧 key:🔑 ram:🐏 saw:🪚 ape:🦍 gem:💎 elf:🧝`,
  4: `ship:🚢 frog:🐸 milk:🥛 duck:🦆 fish:🐟 cake:🎂 tree:🌳 boat:⛵ bell:🔔 drum:🥁 flag:🚩 gift:🎁 kite:🪁 lamp:💡
      leaf:🍃 lion:🦁 moon:🌙 nest:🪺 ring:💍 rock:🪨 sock:🧦 star:⭐ wolf:🐺 corn:🌽 snow:❄️ bear:🐻 bike:🚲 crab:🦀
      goat:🐐 seal:🦭 worm:🪱 bone:🦴 rose:🌹 sled:🛷 ball:⚽ book:📖 cone:🍦 taco:🌮 pear:🍐 cart:🛒 door:🚪 tent:⛺
      swan:🦢 deer:🦌 dove:🕊️`,
};
for (const n in WORDS) WORDS[n] = WORDS[n].split(/\s+/).filter(Boolean).map(x => { const [w, e] = x.split(':'); return { w, e }; });
const pick = list => list[Math.floor(Math.random() * list.length)];
const shuffle = list => { const a = [...list]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const rand = (min, max) => min + Math.floor(Math.random() * (max - min + 1));

// A word whose letters the family has enough letter cars for.
function pickWord(length, each) {
  const fits = w => [...new Set(w)].every(ch => w.split(ch).length - 1 <= each);
  const list = (WORDS[length] || WORDS[3]).filter(x => fits(x.w));
  return list.length ? pick(list) : null;
}

// Plain words become reading tokens one by one; objects (cargo, cars, cities) stay as one token.
function tokens(...parts) {
  const out = [];
  for (const p of parts) {
    if (typeof p === 'string') for (const w of p.split(/\s+/).filter(Boolean)) out.push(/^[.,!?]$/.test(w) ? { w, k: 'punct' } : { w });
    else if (p) out.push(p);
  }
  return out;
}
const list = items => items.flatMap((item, i) => [item, ...(i < items.length - 2 ? [{ w: ',', k: 'punct' }] : i === items.length - 2 ? [{ w: 'and' }] : [])]);

export async function makeJob(kid) {
  const prefs = prefsOf(kid);
  const cities = await q(`select name, places from cities where active and kind = 'train' order by name`);
  if (cities.length < 2) throw new HttpError(400, 'Switch on at least two cities on the parent page');
  const engines = await q(`select id, name, photo_id from engines where active and kind = 'train'`);
  const types = await q('select * from car_types where active and count > 0 order by sort');
  const letters = (await one(`select value from settings where key = 'letters'`))?.value || { active: false, each: 0 };
  const last = await one(`select engine_id, to_city, to_place from jobs where kid_id = $1 and status = 'done' and mode = 'train' order by finished_at desc limit 1`, [kid.id]);

  // The engine: a different one from last time when there is a choice.
  const engine = engines.length ? pick(engines.length > 1 ? engines.filter(e => e.id !== last?.engine_id) : engines) : null;

  // Every few delivered jobs (3 to start), the letter cars spell a word and carry it as the load.
  const done = (await one(`select count(*)::int as n from jobs where kid_id = $1 and status = 'done' and mode = 'train'`, [kid.id])).n;
  const spell = letters.active && letters.each > 0 && prefs.word && (done + 1) % prefs.wordEvery === 0 ? pickWord(prefs.word, letters.each) : null;

  // Cars: different kinds first, then doubles of the kinds the family has more than one of.
  const want = spell ? 0 : Math.max(1, rand(Math.min(prefs.minCars, prefs.maxCars), prefs.maxCars));
  const kinds = shuffle(types);
  const chosen = [];
  for (let round = 0; chosen.length < want && round < 4; round++)
    for (const t of kinds) if (chosen.length < want && t.count > round) chosen.push(t);
  const usedCargo = new Set();
  const cars = chosen.map(t => {
    const options = t.cargo.filter(c => !usedCargo.has(c.name));
    const cargo = pick(options.length ? options : t.cargo) || { name: 'cargo', emoji: '📦' };
    usedCargo.add(cargo.name);
    return { type: t.id, name: t.name, emoji: t.emoji, photo: t.photo_id, prep: t.prep, cargo: cargo.name, cargoEmoji: cargo.emoji };
  });
  if (spell) cars.push({ type: 'letters', name: 'letter cars', emoji: '🔤', photo: null, prep: 'on', cargo: spell.w, cargoEmoji: spell.e, letters: true });
  const word = spell ? spell.w.toUpperCase() : null;
  if (!cars.length) throw new HttpError(400, 'Switch on at least one kind of car on the parent page');

  // Where from and where to. The train usually starts where the last delivery ended, like a real railway.
  const placeIn = city => prefs.places && city.places.length && Math.random() < 0.6 ? pick(city.places) : null;
  const lastCity = prefs.continueTrip && last ? cities.find(c => c.name === last.to_city) : null;
  const from = lastCity || pick(cities);
  const fromPl = lastCity && last.to_place && from.places.includes(last.to_place) && Math.random() < 0.5 ? last.to_place : placeIn(from);
  const to = pick(cities.filter(c => c.name !== from.name));
  const toPlace = placeIn(to);


  // The instructions.
  const city = name => ({ w: name, k: 'city' });
  const place = name => ({ w: name, k: 'place' });
  const where = (c, p) => p ? [place(p), { w: 'in' }, city(c)] : [city(c)];
  const cargoTok = c => ({ w: c.cargo, k: 'cargo', e: c.cargoEmoji });
  const carTok = c => ({ w: c.name, k: 'car', e: c.emoji, p: c.photo });
  const words = [];
  if (engine) words.push(...tokens('Your engine is', { w: engine.name, k: 'engine', p: engine.photo_id }, '.'));
  if (spell) {
    words.push(...tokens('Spell', { w: word, k: 'word', e: spell.e }, 'with letter cars', '.',
      'Take the', { w: spell.w, k: 'cargo', e: spell.e }, 'from', ...where(from.name, fromPl), 'to', ...where(to.name, toPlace), '.'));
  } else if (cars.length === 1 && !fromPl) {
    const c = cars[0];
    words.push(...tokens('Take the', cargoTok(c), c.prep, 'the', carTok(c), 'from', ...where(from.name), 'to', ...where(to.name, toPlace), '.'));
  } else {
    const loads = cars.map(c => tokens('the', cargoTok(c), c.prep, 'the', carTok(c)));
    words.push(...tokens('Load', ...list(loads).flatMap(x => Array.isArray(x) ? x : [x])));
    if (fromPl) words.push(...tokens('at', ...where(from.name, fromPl), '.', 'Take the train to', ...where(to.name, toPlace), '.'));
    else words.push(...tokens('.', 'Take the train from', ...where(from.name), 'to', ...where(to.name, toPlace), '.'));
  }
  const text = words.reduce((s, t) => t.k === 'punct' ? s + t.w : (s ? s + ' ' : '') + t.w, '');

  return one(`insert into jobs (kid_id, engine_id, engine_name, from_city, from_place, to_city, to_place, cars, word, words, text)
              values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) returning *`,
    [kid.id, engine?.id || null, engine?.name || null, from.name, fromPl, to.name, toPlace, JSON.stringify(cars), word, JSON.stringify(words), text]);
}

// ---------- flights ----------
// What a plane can carry. (Not yet editable on the parent page.)
const PLANE_LOADS = [
  ['passengers', '🧑‍🤝‍🧑'], ['mail', '✉️'], ['packages', '📦'], ['puppies', '🐶'], ['the soccer team', '⚽'], ['Grammy', '👵'],
  ['presents', '🎁'], ['medicine', '💊'], ['fresh fish', '🐟'], ['flowers', '💐'], ['a doctor', '🧑‍⚕️'], ['the band', '🎺'],
].map(([name, emoji]) => ({ name, emoji }));

// A flight: a plane, a call sign, a load, two airports, runways, and sometimes a wait before takeoff.
// The talk with the tower is built on the kid's screen from these.
export async function makeFlight(kid) {
  const prefs = prefsOf(kid);
  const airports = await q(`select name, code from cities where active and kind = 'plane' order by name`);
  if (airports.length < 2) throw new HttpError(400, 'Switch on at least two airports on the parent page');
  const planes = await q(`select id, name, photo_id from engines where active and kind = 'plane'`);
  const last = await one(`select engine_id, to_city from jobs where kid_id = $1 and status = 'done' and mode = 'plane' order by finished_at desc limit 1`, [kid.id]);
  const plane = planes.length ? pick(planes.length > 1 ? planes.filter(p => p.id !== last?.engine_id) : planes) : null;
  const from = (prefs.continueTrip && last && airports.find(a => a.name === last.to_city)) || pick(airports);
  const to = pick(airports.filter(a => a.name !== from.name));
  const load = pick(PLANE_LOADS);
  const callsign = `${kid.name} ${rand(2, 99)}`;
  const runway = () => rand(1, 36);
  const flight = { callsign, fromCode: from.code, toCode: to.code, depRunway: runway(), arrRunway: runway(), hold: Math.random() < 0.35 };
  const cars = [{ type: 'plane', name: 'plane', emoji: '✈️', photo: plane?.photo_id || null, prep: 'on', cargo: load.name, cargoEmoji: load.emoji }];

  const words = [];
  if (plane) words.push(...tokens('Your plane is', { w: plane.name, k: 'engine', p: plane.photo_id }, '.'));
  words.push(...tokens('Your call sign is', { w: callsign, k: 'callsign', e: '📻' }, '.'));
  // "the puppies"; "the soccer team" keeps its own "the" outside the picture; "Grammy" and "a doctor" stand alone.
  const [, article = '', bare] = load.name.match(/^(?:(a|an|the) )?(.*)$/);
  words.push(...tokens('Fly', article || (/^[A-Z]/.test(bare) ? '' : 'the'), { w: bare, k: 'cargo', e: load.emoji },
    'from', { w: from.name, k: 'city', e: '🛫' }, 'to', { w: to.name, k: 'city', e: '🛬' }, '.'));
  const text = words.reduce((s, t) => t.k === 'punct' ? s + t.w : (s ? s + ' ' : '') + t.w, '');

  return one(`insert into jobs (kid_id, mode, engine_id, engine_name, from_city, to_city, cars, words, text, flight)
              values ($1, 'plane', $2, $3, $4, $5, $6, $7, $8, $9) returning *`,
    [kid.id, plane?.id || null, plane?.name || null, from.name, to.name, JSON.stringify(cars), JSON.stringify(words), text, JSON.stringify(flight)]);
}
