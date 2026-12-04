# Yard Master

A rail-yard job app for a young reader playing with wooden trains. Tap **Get a job!** and the app picks an engine,
some cars with cargo, where to load and where to deliver, and sometimes a word to spell with letter cars:

> Your engine is Red engine. Take the cookies in the box car from Salt Lake City to McCall's Farm in Duluth. Spell CAT with letter cars.

Every word can be tapped to hear it, **Read it to me** reads the whole job (lighting up each word where the device can),
and key words carry a picture (switch pictures off on the parent page as reading grows). The kid ticks off each step,
taps **Delivered!**, and collects city stamps.

The parent page (`/parent.html`) shows progress (deliveries, days, cities, cargo, recent jobs) and is where you add
photos of your own engines and cars, set how many of each car you own, edit cargo, cities and places inside cities,
and change each kid's settings. A kid's device signs in once with its own link (`/play/<token>`) and can only play.

## How it is built

- `public/` plain HTML, CSS and JS: `index.html` + `app.js` (kid), `parent.html` + `parent.js` (parent), `play.html` (device link)
- `api/index.js` one Vercel function that routes `/api/*` to `lib/routes.js`
- `lib/jobs.js` makes a random job; `lib/seed.js` holds the starting cities, cars and cargo
- `lib/schema.js` Postgres tables (raise `SCHEMA_VERSION` when they change)

Hosted on Vercel with a Neon Postgres database (`DATABASE_URL`). Photos are shrunk on the device and kept in the database.

Locally:

```
npm install
DATABASE_URL=postgres://localhost/yardmaster npm run dev
```
