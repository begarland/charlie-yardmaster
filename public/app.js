import { $, esc, api, tz, photoUrl, say, hush, ding, whistle, confetti } from '/shared.js';

const kidParam = new URLSearchParams(location.search).get('kid');   // a parent playing as a kid
const withKid = path => path + (path.includes('?') ? '&' : '?') + `tz=${encodeURIComponent(tz())}` + (kidParam ? `&kid=${encodeURIComponent(kidParam)}` : '');
const body = (extra = {}) => ({ ...extra, kid: kidParam || undefined });

let state = null;      // { kid, job, engines, stats, canExit }
let reading = 0;       // bumps each time reading starts, so an old read stops highlighting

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
  $('getJobText').textContent = job ? 'Back to my job' : 'Get a job!';
  $('exit').hidden = !state.canExit;
  $('grownups').hidden = state.canExit;
  document.title = `${kid.name}'s Yard Master`;
  show('home');
}

// ---------- a job ----------
const place = (p, city = true) => p.place ? `${esc(p.place)}${city ? `<small>in ${esc(p.city)}</small>` : ''}` : esc(p.city);
const picHtml = t => t.p ? `<img src="${photoUrl(t.p)}" alt="">` : t.e ? esc(t.e) : t.k === 'city' ? '📍' : t.k === 'place' ? '🏠' : t.k === 'engine' ? '🚂' : '';

function renderJob() {
  const { job, kid } = state;
  $('route').innerHTML = `<span>${place(job.from)}</span><span class="arrow" aria-label="to">➜</span><span>${place(job.to)}</span>`;
  // The instructions, one tappable word at a time. Offsets let the reading voice light up each word.
  let text = '';
  const parts = [];
  job.words.forEach((t, i) => {
    // A full stop or comma stays on the same line as the word before it.
    if (t.k === 'punct') { text += t.w; if (parts.length) parts[parts.length - 1] = parts.at(-1).replace(/<\/span>$/, esc(t.w) + '</span>'); return; }
    if (text) text += ' ';
    t.at = text.length; text += t.w;
    const pic = picHtml(t);
    parts.push(`<span class="nw">${t.k ? `<span class="w k ${t.k}" data-i="${i}">${pic ? `<span class="pic">${pic}</span>` : ''}${esc(t.w)}</span>`
                : `<span class="w" data-i="${i}">${esc(t.w)}</span>`}</span>`);
  });
  const html = parts.join(' ');
  job.spoken = text;
  $('sentence').innerHTML = html;
  $('sentence').classList.toggle('nopics', !kid.prefs.pictures);
  renderSteps();
  show('job');
}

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
  renderSteps();
  if (!$('deliver').disabled) { whistle(); $('deliver').scrollIntoView({ behavior: 'smooth', block: 'center' }); }
};

// Reading aloud, lighting up each word as it is spoken (where the device can tell us).
async function readJob() {
  const my = ++reading, job = state.job;
  const marks = job.words.filter(t => t.at !== undefined);
  const light = i => document.querySelectorAll('#sentence .w').forEach(el => el.classList.toggle('reading', +el.dataset.i === i));
  await say(job.spoken, { onWord: at => {
    if (my !== reading) return;
    const t = [...marks].reverse().find(m => m.at <= at);
    if (t) light(job.words.indexOf(t));
  } });
  if (my === reading) light(-1);
}
$('readIt').onclick = readJob;
$('sentence').onclick = e => {
  const el = e.target.closest('.w');
  if (!el) return;
  reading++;
  const t = state.job.words[+el.dataset.i];
  el.classList.add('shown', 'reading');
  setTimeout(() => el.classList.remove('reading'), 900);
  say(t.k === 'word' ? `${t.w.toLowerCase()}. ${[...t.w].join(', ')}` : t.w, { rate: .8 });
};

async function getJob() {
  if (state.job) { renderJob(); return; }
  say('Here comes your job!');   // speaking right away, inside the tap, lets the iPad talk later too
  $('getJob').disabled = true;
  try {
    const { job } = await api(withKid('jobs'), { method: 'POST', body: body() });
    state.job = job;
    renderJob();
    if (state.kid.prefs.autoRead) setTimeout(readJob, 400);
  } catch (err) { toast(err.message); }
  finally { $('getJob').disabled = false; }
}
$('getJob').onclick = getJob;

$('deliver').onclick = async () => {
  hush();
  $('deliver').disabled = true;
  const job = state.job;
  try {
    const { stats } = await api(withKid(`jobs/${job.id}/done`), { method: 'POST', body: body() });
    localStorage.removeItem(doneKey());
    state.stats = stats; state.job = null;
    const firstCargo = job.cars[0];
    $('hoorayText').textContent = `Great job, Yard Master!`;
    $('hooraySub').textContent = `You took the ${firstCargo.cargo} to ${job.to.place || job.to.city}! That's ⭐ ${stats.done}.`;
    $('hooray').hidden = false;
    confetti(document.body, ['⭐', '🎉', firstCargo.cargoEmoji, '🚂', '🎈']);
    whistle();
    say(`Great job, Yard Master! You took the ${firstCargo.cargo} to ${job.to.place || job.to.city}!`);
  } catch (err) { toast(err.message); $('deliver').disabled = false; }
};
$('again').onclick = () => { $('hooray').hidden = true; getJob(); };
$('hoorayHome').onclick = () => { $('hooray').hidden = true; hush(); renderHome(); };
$('jobHome').onclick = () => { hush(); reading++; renderHome(); };

$('reroll').onclick = () => { $('confirm').hidden = false; };
$('noReroll').onclick = () => { $('confirm').hidden = true; };
$('yesReroll').onclick = () => {
  $('confirm').hidden = true;
  localStorage.removeItem(doneKey());
  state.job = null;   // the server marks the old one skipped when it makes the new one
  getJob();
};

// ---------- trips ----------
async function openTrips() {
  const { stats } = state;
  $('tripCount').textContent = `⭐ ${stats.done}`;
  const all = [...new Set([...stats.cities, ...Object.keys(stats.visited)])].sort();
  $('stamps').innerHTML = all.map(c => stats.visited[c]
    ? `<div class="city-stamp got"><span class="n">🚉</span>${esc(c)}<br>×${stats.visited[c]}</div>`
    : `<div class="city-stamp"><span class="n">❔</span>${esc(c)}</div>`).join('');
  $('tripList').innerHTML = '<li>Loading…</li>';
  show('trips');
  try {
    const { trips } = await api(withKid('trips'));
    const engine = id => state.engines.find(e => e.id === id);
    $('tripList').innerHTML = trips.length ? trips.map(t => {
      const e = t.engine && engine(t.engine.id);
      const when = new Date(t.finishedAt).toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' });
      return `<li>${e?.photo ? `<img src="${photoUrl(e.photo)}" alt="">` : '<span aria-hidden="true">🚂</span>'}
        <span>${t.cars.map(c => esc(c.cargoEmoji)).join(' ')} ${esc(t.from.city)} ➜ ${esc(t.to.place || t.to.city)}<span class="when">${when}</span></span></li>`;
    }).join('') : '<li>No deliveries yet. Get a job!</li>';
  } catch (err) { $('tripList').innerHTML = `<li>${esc(err.message)}</li>`; }
}
$('openTrips').onclick = openTrips;
$('tripsHome').onclick = renderHome;
// City stamps say their name when tapped.
$('stamps').onclick = e => { const s = e.target.closest('.city-stamp'); if (s) say(s.textContent.replace(/[🚉❔×\d]/gu, '').trim()); };

// ---------- start ----------
try {
  state = await api(withKid('play'));
  renderHome();
} catch (err) {
  if (err.status === 401 || err.code === 'nokid') show('nosign');
  else { $('loading').querySelector('p').textContent = 'Cannot reach the rail yard. Check the internet, then reload.'; }
}
