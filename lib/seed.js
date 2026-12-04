// What a brand-new household starts with. Everything here can be changed on the parent page.

// Twenty cities spread across the map, matching the Ticket to Ride First Journey (U.S.) board as best we know:
// check them against your board and switch off or add any on the parent page.
export const START_CITIES = [
  'Seattle', 'San Francisco', 'Los Angeles', 'Las Vegas', 'Phoenix', 'Salt Lake City', 'Denver', 'Dallas',
  'Houston', 'New Orleans', 'Kansas City', 'Duluth', 'Chicago', 'St. Louis', 'Nashville', 'Atlanta',
  'Miami', 'Washington', 'New York', 'Boston',
];
const START_PLACES = { 'Salt Lake City': ["Grammy's Bakery"], Duluth: ["McCall's Farm"] };

const c = (name, emoji) => ({ name, emoji });
export const START_CARS = [
  { id: 'box', name: 'box car', emoji: '📦', count: 2, prep: 'in', active: true,
    cargo: [c('cookies', '🍪'), c('toys', '🧸'), c('mail', '✉️'), c('books', '📚'), c('apples', '🍎'), c('presents', '🎁'), c('pizza', '🍕'), c('shoes', '👟')] },
  { id: 'log', name: 'log car', emoji: '🪵', count: 1, prep: 'on', active: true,
    cargo: [c('logs', '🪵'), c('wood', '🪵'), c('Christmas trees', '🎄')] },
  { id: 'passenger', name: 'passenger car', emoji: '🚃', count: 1, prep: 'in', active: true,
    cargo: [c('passengers', '🧑‍🤝‍🧑'), c('school kids', '🎒'), c('band', '🎺'), c('family', '👨‍👩‍👧')] },
  { id: 'tank', name: 'tank car', emoji: '🛢️', count: 1, prep: 'in', active: false,
    cargo: [c('milk', '🥛'), c('water', '💧'), c('juice', '🧃'), c('fuel', '⛽')] },
  { id: 'hopper', name: 'hopper car', emoji: '⛏️', count: 1, prep: 'in', active: false,
    cargo: [c('coal', '🪨'), c('rocks', '🪨'), c('sand', '🏖️'), c('corn', '🌽')] },
  { id: 'flat', name: 'flat car', emoji: '🛤️', count: 1, prep: 'on', active: false,
    cargo: [c('tractors', '🚜'), c('pipes', '🔩'), c('boats', '⛵'), c('cars', '🚗')] },
  { id: 'animal', name: 'animal car', emoji: '🐄', count: 1, prep: 'in', active: false,
    cargo: [c('cows', '🐄'), c('horses', '🐴'), c('pigs', '🐖'), c('sheep', '🐑')] },
  { id: 'crane', name: 'crane car', emoji: '🏗️', count: 1, prep: 'on', active: false,
    cargo: [c('steel beams', '🏗️'), c('bricks', '🧱')] },
];

export async function seed(pool) {
  const { rows } = await pool.query('select count(*)::int as n from cities');
  if (rows[0].n === 0) {
    for (const name of START_CITIES)
      await pool.query('insert into cities (name, places) values ($1, $2) on conflict do nothing', [name, JSON.stringify(START_PLACES[name] || [])]);
  }
  const cars = await pool.query('select count(*)::int as n from car_types');
  if (cars.rows[0].n === 0) {
    let sort = 0;
    for (const t of START_CARS)
      await pool.query('insert into car_types (id, name, emoji, count, cargo, prep, active, sort) values ($1,$2,$3,$4,$5,$6,$7,$8) on conflict do nothing',
        [t.id, t.name, t.emoji, t.count, JSON.stringify(t.cargo), t.prep, t.active, sort++]);
  }
  await pool.query(`insert into settings (key, value) values ('letters', '{"active": true, "each": 3}') on conflict do nothing`);
}
