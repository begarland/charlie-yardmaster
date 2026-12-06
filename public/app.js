import { $, esc, api, tz, photoUrl, say, hush, ding, whistle, confetti, tone } from '/shared.js';
import { showWords, readWords, tapWords, stopReading } from '/words.js';
import { RouteMap } from '/routemap.js';
import { CITY_SPOTS } from '/usmap.js';
import { openFlight, readFlight, forgetFlight, onFlightEvents } from '/flight.js';

const kidParam = new URLSearchParams(location.search).get('kid');   // a parent playing as a kid
const withKid = path => path + (path.includes('?') ? '&' : '?') + `tz=${encodeURIComponent(tz())}` + (kidParam ? `&kid=${encodeURIComponent(kidParam)}` : '');
const body = (extra = {}) => ({ ...extra, kid: kidParam || undefined });

let state = null;      // { kid, job, engines, stats, canExit }

function show(id) {
  for (const s of document.querySelectorAll('.screen')) s.hidden = s.id !== id;
  scrollTo(0, 0);
}
function toast(text) {
  $('toast').textContent = text; $('toast').hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(() => { $('toast').hidden = true; }, 3500);
}

// ---------- home ----------
function renderHome() {
  const { kid, stats, job } = state;
  $('hello').textContent = `${kid.avatar} Hi ${kid.name}! Ready to work?`;
  $('score').textContent = `⭐ ${stats.done}`;
  $('score').setAttribute('aria-label', `${stats.done} deliveries`);
  $('today').textContent = stats.today ? `${stats.today} ${stats.today === 1 ? 'delivery' : 'deliveries'} today` : '';
  $('trainText').textContent = job?.mode === 'train' ? 'Back to my train' : 'Train job';
  $('planeText').textContent = job?.mode === 'plane' ? 'Back to my flight' : 'Fly a plane';
  $('exit').hidden = !state.canExit;
  $('grownups').hidden = state.canExit;
  document.title = `${kid.name}'s Yard Master`;
  show('home');
}

// ---------- a job ----------
const place = (p, city = true) => p.place ? `${esc(p.place)}${city ? `<small>in ${esc(p.city)}</small>` : ''}` : esc(p.city);

function renderJob() {
  const { job, kid } = state;
  $('route').innerHTML = `<span>${place(job.from)}</span><span class="arrow" aria-label="to">➜</span><span>${place(job.to)}</span>`;
  showWords($('sentence'), job.words, { pictures: kid.prefs.pictures });
  renderSteps();
  // The map: the train waits at the start, and drives across when "Drive to …" is ticked.
  trainMap.at = doneSet().has('drive') ? 1 : 0;
  trainMap.draw({ A: CITY_SPOTS[job.from.city], B: CITY_SPOTS[job.to.city], fromName: job.from.city, toName: job.to.city,
    label: `Map of the trip from ${job.from.city} to ${job.to.city}` });
  show('job');
}

const trainMap = new RouteMap($('jobMap'), { vehicle: '🚂', side: true });   // 🚂 faces left; it is flipped to face the way it goes

// Steps to tick off. Ticks are kept on this device so a reload does not lose them.
const doneKey = () => 'ym.steps.' + state.job.id;
const doneSet = () => new Set(JSON.parse(localStorage.getItem(doneKey()) || '[]'));
function stepsOf(job) {
  const engine = job.engine && state.engines.find(e => e.id === job.engine.id);
  const steps = [];
  steps.push(job.engine
    ? { key: 'engine', pics: engine?.photo ? `<img src="${photoUrl(engine.photo)}" alt="">` : '🚂', label: `Get <b>${esc(job.engine.name)}</b>`, say: `Get ${job.engine.name}.` }
    : { key: 'engine', pics: '🚂', label: 'Pick any engine', say: 'Pick any engine.' });
  const letterStep = (word, emoji) => ({
    key: 'word', pics: `🔤${emoji ? `<span>${esc(emoji)}</span>` : ''}`,
    label: `Spell <b>${esc(word)}</b> with letter cars.<div class="letters">${[...word].map(ch => `<span class="letter" data-letter="${ch}">${ch}</span>`).join('')}</div>`,
    say: `Spell ${word.toLowerCase()}. ${[...word].join(', ')}.`,
  });
  job.cars.forEach((c, i) => steps.push(c.letters ? letterStep(job.word, c.cargoEmoji) : {
    key: 'car' + i,
    pics: `${c.photo ? `<img src="${photoUrl(c.photo)}" alt="">` : esc(c.emoji)}<span>${esc(c.cargoEmoji)}</span>`,
    label: `Hook up the <b>${esc(c.name)}</b>.<br>Load the <b>${esc(c.cargo)}</b>.`,
    say: `Hook up the ${c.name}. Load the ${c.cargo}.`,
  }));
  // Jobs made before letter-car loads had the word as an extra step.
  if (job.word && !job.cars.some(c => c.letters)) steps.push(letterStep(job.word));
  steps.push({ key: 'drive', pics: '🏁', label: `Drive to <b>${place(job.to, false)}</b>${job.to.place ? ` in <b>${esc(job.to.city)}</b>` : ''}!`,
    say: `Drive to ${job.to.place ? job.to.place + ' in ' : ''}${job.to.city}!` });
  return steps;
}
function renderSteps() {
  const done = doneSet();
  const steps = stepsOf(state.job);
  $('steps').innerHTML = steps.map(s => `<li class="step${done.has(s.key) ? ' done' : ''}" data-key="${s.key}" role="checkbox" aria-checked="${done.has(s.key)}">
      <span class="pics" aria-hidden="true">${s.pics}</span><span class="label">${s.label}</span><span class="check" aria-hidden="true"></span></li>`).join('');
  $('deliver').disabled = steps.some(s => !done.has(s.key));
  $('steps').steps = steps;
}
$('steps').onclick = e => {
  const letter = e.target.closest('.letter');
  if (letter) { say(letter.dataset.letter.toLowerCase(), { rate: .8 }); return; }
  const li = e.target.closest('.step');
  if (!li) return;
  const done = doneSet(), key = li.dataset.key;
  const step = $('steps').steps.find(s => s.key === key);
  if (done.has(key)) done.delete(key);
  else { done.add(key); ding(); say(step.say); }
  localStorage.setItem(doneKey(), JSON.stringify([...done]));
  if (key === 'drive') trainMap.move(done.has(key) ? 1 : 0, done.has(key) ? 4 : 1.5);
  renderSteps();
  if (!$('deliver').disabled) { whistle(); $('deliver').scrollIntoView({ behavior: 'smooth', block: 'center' }); }
};

$('readIt').onclick = () => readWords($('sentence'));
tapWords($('sentence'));

const showJob = () => state.job.mode === 'plane' ? (openFlight(state.job, state.kid, state.engines), show('flight')) : renderJob();
// A flight reads its own boarding pass when it opens, before the first step starts (see flight.js).
const readNew = () => state.job.mode === 'plane' ? null : readWords($('sentence'));

// Back to the open job of this kind, or a new one. (A new job of the other kind replaces an open one.)
async function getJob(mode, button) {
  if (state.job?.mode === mode) { showJob(); return; }
  say(mode === 'plane' ? 'Here comes your flight!' : 'Here comes your job!');   // speaking inside the tap lets the iPad talk later too
  if (button) button.disabled = true;
  try {
    const { job } = await api(withKid('jobs'), { method: 'POST', body: body({ mode }) });
    state.job = job;
    showJob();
    if (state.kid.prefs.autoRead) setTimeout(readNew, 400);
  } catch (err) { toast(err.message); }
  finally { if (button) button.disabled = false; }
}
$('trainJob').onclick = e => getJob('train', e.currentTarget);
$('planeJob').onclick = e => getJob('plane', e.currentTarget);

// Finishing a job: save it, then cheer.
async function finish(button) {
  hush(); stopReading();
  if (button) button.disabled = true;
  const job = state.job;
  try {
    const { stats } = await api(withKid(`jobs/${job.id}/done`), { method: 'POST', body: body() });
    if (job.mode === 'plane') forgetFlight(); else localStorage.removeItem(doneKey());
    state.stats = stats; state.job = null; lastMode = job.mode;
    const load = job.cars[0], where = job.to.place || job.to.city;
    const cheer = job.mode === 'plane'
      ? [`Great flying, Captain ${state.kid.name}!`, `You flew ${/^[A-Z]/.test(load.cargo) || /^(a|the) /.test(load.cargo) ? '' : 'the '}${load.cargo} to ${where}!`]
      : ['Great job, Yard Master!', `You took the ${load.cargo} to ${where}!`];
    $('hoorayText').textContent = cheer[0];
    $('hooraySub').textContent = `${cheer[1]} That's ⭐ ${stats.done}.`;
    $('again').textContent = job.mode === 'plane' ? '✈️ Next flight' : '🚂 Next job';
    $('hooray').hidden = false;
    confetti(document.body, ['⭐', '🎉', load.cargoEmoji, job.mode === 'plane' ? '✈️' : '🚂', '🎈']);
    if (job.mode === 'plane') { tone(523, .2); tone(659, .2, { at: .15 }); tone(784, .35, { at: .3 }); } else whistle();
    say(cheer.join(' '));
  } catch (err) { toast(err.message); }
  finally { if (button) button.disabled = false; }
}
let lastMode = 'train';
$('deliver').onclick = e => finish(e.currentTarget);
onFlightEvents({
  onLanded: () => finish($('landed')),
  onHome: renderHome,
  onReroll: () => { $('confirm').hidden = false; },
});

$('again').onclick = () => { $('hooray').hidden = true; getJob(lastMode); };
$('hoorayHome').onclick = () => { $('hooray').hidden = true; hush(); renderHome(); };
$('jobHome').onclick = () => { hush(); stopReading(); renderHome(); };

$('reroll').onclick = () => { $('confirm').hidden = false; };
$('noReroll').onclick = () => { $('confirm').hidden = true; };
$('yesReroll').onclick = () => {
  $('confirm').hidden = true;
  const mode = state.job.mode;
  if (mode === 'plane') forgetFlight(); else localStorage.removeItem(doneKey());
  state.job = null;   // the server marks the old one skipped when it makes the new one
  getJob(mode);
};

// ---------- trips ----------
async function openTrips() {
  const { stats } = state;
  $('tripCount').textContent = `⭐ ${stats.done}`;
  const all = [...new Set([...stats.cities, ...Object.keys(stats.visited)])].sort();
  $('stamps').innerHTML = all.map(c => stats.visited[c]
    ? `<div class="city-stamp got"><span class="n">🚉</span>${esc(c)}<br>×${stats.visited[c]}</div>`
    : `<div class="city-stamp"><span class="n">❔</span>${esc(c)}</div>`).join('');
  $('airportStamps').innerHTML = stats.airports.map(a => stats.flown[a.name]
    ? `<div class="city-stamp got air"><span class="n">${esc(a.code)}</span>${esc(a.name)}<br>×${stats.flown[a.name]}</div>`
    : `<div class="city-stamp air"><span class="n">${esc(a.code)}</span>${esc(a.name)}</div>`).join('');
  $('tripList').innerHTML = '<li>Loading…</li>';
  show('trips');
  try {
    const { trips } = await api(withKid('trips'));
    const engine = id => state.engines.find(e => e.id === id);
    $('tripList').innerHTML = trips.length ? trips.map(t => {
      const e = t.engine && engine(t.engine.id);
      const when = new Date(t.finishedAt).toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' });
      return `<li>${e?.photo ? `<img src="${photoUrl(e.photo)}" alt="">` : `<span aria-hidden="true">${t.mode === 'plane' ? '✈️' : '🚂'}</span>`}
        <span>${t.cars.map(c => esc(c.cargoEmoji)).join(' ')} ${esc(t.from.city)} ➜ ${esc(t.to.place || t.to.city)}<span class="when">${when}</span></span></li>`;
    }).join('') : '<li>No deliveries yet. Get a job!</li>';
  } catch (err) { $('tripList').innerHTML = `<li>${esc(err.message)}</li>`; }
}
$('openTrips').onclick = openTrips;
$('tripsHome').onclick = renderHome;
// City stamps say their name when tapped.
for (const id of ['stamps', 'airportStamps'])
  $(id).onclick = e => { const s = e.target.closest('.city-stamp'); if (s) say(s.childNodes[1]?.textContent || ''); };

// ---------- start ----------
try {
  state = await api(withKid('play'));
  renderHome();
} catch (err) {
  if (err.status === 401 || err.code === 'nokid') show('nosign');
  else { $('loading').querySelector('p').textContent = 'Cannot reach the rail yard. Check the internet, then reload.'; }
}
