# Yard Master

A rail-yard job app for a young reader playing with wooden trains. Tap **Get a job!** and the app picks an engine,
some cars with cargo, where to load and where to deliver, and sometimes a word to spell with letter cars:

> Your engine is Red engine. Take the cookies in the box car from Salt Lake City to McCall's Farm in Duluth. Spell CAT with letter cars.

Every word can be tapped to hear it, **Read it to me** reads the whole job (lighting up each word where the device can),
and key words carry a picture (switch pictures off on the parent page as reading grows). The kid ticks off each step,
taps **Delivered!**, and collects city stamps.

**Plane mode** (✈️ Fly a plane): the kid is the pilot of their own pretend plane, with a call sign like "Charlie 27", a load and two of
about 30 major US airports (Charleston, SC included). The flight is a list of steps done in order. For radio calls the kid
reads their line aloud while holding the talk button, and the tower answers in its own voice with radio static
("Charlie 27, cleared for takeoff, runway 9!"). About one flight in three, the tower says to hold short while another
plane lands. With **Copilot on** (a switch on the flight screen, remembered on the device) the copilot reads the radio lines
and the tower answers by itself; the kid only taps Done for what they act out. During the flight the **tower calls the pilot** (`enRoute` in `public/flight.js`): sometimes a climb, then two or three of
bumpy air, other planes, a storm to fly around, geese, a rainbow or strong wind, and always a call to go down before landing.
The kid (or the copilot) answers each one. The mix is picked from the flight's id, so it stays the same if the page is reopened.
Each flight has a departure and an arrival **gate** (`GATES` in `public/flight.js`), on the boarding pass and in the steps
and radio calls. They follow each airport's real concourse letters and rough gate ranges (ATL B12, ORD K14, CHS A4,
LAX 54…), picked from the flight's id. An airport not in the list gets gates 1–20.
A **map** of the flight stays pinned at the top of the screen (`drawMap` in `public/flight.js`): the route as a curve,
zoomed to fit, with the ✈️ moving along it: at the gate until take off, then a share of the way for each thing done in
the air (gliding while a step's timer runs), and at the new airport once landed. The map itself is `public/usmap.js`,
drawn ahead of time from us-atlas (US Census shapes) with Alaska and Hawaii moved in below; an airport not in its
list has no spot, and its flights show no map.
Train jobs get the same map (`public/routemap.js`, shared with flights): the 🚂 waits at the start city and drives
across when "Drive to …" is ticked. Cities not in `CITY_SPOTS` (usmap.js) show no map.
On a sideways iPad the flight and train screens are two columns: boarding pass and map on the left, filling the screen, and the steps
on the right, scrolling on their own. Upright, everything stacks with the map pinned to the top.
Take-off time grows with the distance between the airports (`WHERE` and `flySecs` in `public/flight.js`): about
10 seconds for a short hop up to 40 for the longest.
With **Auto steps on** (a second switch) there are no Done taps either: each step is read out,
a bar fills while the kid does it (about 9–22 seconds, set by `secs` in `public/flight.js`), and the flight moves on.
"✋ Wait" stops the bar; "👍 I'm ready" then moves on. Flight steps live in `public/flight.js`; flights are made by `makeFlight` in `lib/jobs.js`.

The parent page (`/parent.html`) shows progress (deliveries, days, cities, cargo, recent jobs) and is where you add
photos of your own engines and cars, set how many of each car you own, edit cargo, cities and places inside cities,
and change each kid's settings. A kid's device signs in once with its own link (`/play/<token>`) and can only play.

## How it is built

- `public/` plain HTML, CSS and JS: `index.html` + `app.js` + `flight.js` + `words.js` (kid), `parent.html` + `parent.js` (parent), `play.html` (device link)
- `api/index.js` one Vercel function that routes `/api/*` to `lib/routes.js`
- `lib/jobs.js` makes a random job; `lib/seed.js` holds the starting cities, cars and cargo
- `lib/schema.js` Postgres tables (raise `SCHEMA_VERSION` when they change)

Hosted on Vercel with a Neon Postgres database (`DATABASE_URL`). Photos are shrunk on the device and kept in the database.

Locally:

```
npm install
DATABASE_URL=postgres://localhost/yardmaster npm run dev
```
