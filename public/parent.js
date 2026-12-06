import { $, esc, api, tz, photoUrl, shrinkPhoto } from '/shared.js';

let house = null;          // kids, engines, cars, cities, letters
let kidId = localStorage.getItem('ym.parentKid');
const kid = () => house.kids.find(k => k.id === kidId) || house.kids[0];

function toast(text) {
  $('toast').textContent = text; $('toast').hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(() => { $('toast').hidden = true; }, 2600);
}
const saved = () => toast('Saved ✓');
async function act(fn, ok = saved) {
  try { const r = await fn(); if (ok) ok(r); return r; }
  catch (err) { if (err.status === 401) return start(); toast(err.message); throw err; }
}
const show = id => ['setup', 'signin', 'main'].forEach(s => { $(s).hidden = s !== id; });

// ---------- signing in ----------
async function start() {
  const st = await api('status');
  if (!st.setup) return show('setup');
  if (st.role !== 'parent') return show('signin');
  await load();
  show('main');
  openTab(location.hash.slice(1) || 'progress');
}
$('setupForm').onsubmit = async e => {
  e.preventDefault();
  const f = new FormData(e.target);
  if (f.get('password') !== f.get('password2')) { $('setupErr').textContent = 'The two passwords are different'; return; }
  try { await api('setup', { method: 'POST', body: { kidName: f.get('kidName'), password: f.get('password') } }); location.hash = 'engines'; start(); }
  catch (err) { $('setupErr').textContent = err.message; }
};
$('signinForm').onsubmit = async e => {
  e.preventDefault();
  try { await api('login', { method: 'POST', body: { password: new FormData(e.target).get('password') } }); e.target.reset(); start(); }
  catch (err) { $('signinErr').textContent = err.message; }
};
$('signout').onclick = async () => { await api('logout', { method: 'POST' }); show('signin'); };
$('pwForm').onsubmit = async e => {
  e.preventDefault();
  const f = new FormData(e.target);
  await act(() => api('password', { method: 'POST', body: { old: f.get('old'), password: f.get('password') } }), () => { toast('Password changed. Please sign in again.'); show('signin'); });
};

// ---------- loading and tabs ----------
async function load() {
  house = await api('household');
  if (!house.kids.some(k => k.id === kidId)) kidId = house.kids[0]?.id;
  $('kidPick').hidden = house.kids.length < 2;
  $('kidPick').innerHTML = house.kids.map(k => `<option value="${k.id}"${k.id === kidId ? ' selected' : ''}>${esc(k.avatar)} ${esc(k.name)}</option>`).join('');
  $('playHere').href = `/?kid=${kidId}`;
  $('playHere').textContent = `▶ Play as ${kid().name}`;
  renderEngines(); renderCars(); renderCities(); renderSettings();
}
$('kidPick').onchange = () => { kidId = $('kidPick').value; localStorage.setItem('ym.parentKid', kidId); load().then(() => openTab(current)); };

let current = 'progress';
function openTab(name) {
  if (!$('tab-' + name)) name = 'progress';
  current = name;
  document.querySelectorAll('.tabs button').forEach(b => b.setAttribute('aria-selected', b.dataset.tab === name));
  document.querySelectorAll('.tab').forEach(t => { t.hidden = t.id !== 'tab-' + name; });
  history.replaceState(null, '', '#' + name);
  if (name === 'progress') renderProgress();
}
document.querySelector('.tabs').onclick = e => { const b = e.target.closest('button'); if (b) openTab(b.dataset.tab); };

// ---------- progress ----------
const mins = s => s == null ? '–' : s < 60 ? `${Math.round(s)} sec` : `${Math.round(s / 60)} min`;
async function renderProgress() {
  const p = await act(() => api(`kids/${kidId}/progress?tz=${encodeURIComponent(tz())}`), null);
  const t = p.totals;
  const visitedCount = Object.keys(p.visited).length;
  $('tiles').innerHTML = [
    [t.done - t.flights, 'train deliveries'], [t.flights, 'flights'], [t.week, 'jobs in the last 7 days'], [`${visitedCount} / ${p.cities.length}`, 'cities visited'],
    [`${Object.keys(p.flown).length} / ${p.airports.length}`, 'airports flown to'],
    [t.cars, 'cars hooked up'], [t.words, 'words spelled'], [mins(t.median_sec), 'typical job'], [t.skipped, 'jobs skipped'],
  ].map(([v, l]) => `<div class="tile"><div class="v">${esc(v)}</div><div class="l">${esc(l)}</div></div>`).join('');

  // Last 14 days: one bar per day, each with its own hover label.
  const max = Math.max(1, ...p.days.map(d => d.n));
  const day = s => new Date(s + 'T12:00');
  const top = p.days.reduce((best, d) => d.n > best.n ? d : best, p.days[0]);
  $('chartTitle').textContent = `${p.kid.name}'s finished jobs (trains and flights), last 14 days`;
  $('chart').setAttribute('aria-label', `Deliveries per day for the last 14 days: ${p.days.map(d => `${day(d.day).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} ${d.n}`).join(', ')}`);
  $('chart').innerHTML = p.days.map(d => `<div class="col" tabindex="0" data-tip="${esc(day(d.day).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }))}: ${d.n} ${d.n === 1 ? 'delivery' : 'deliveries'}">
      <span class="val">${d.n && (d === top || d === p.days.at(-1)) ? d.n : ''}</span><div class="bar" style="height:${(d.n / max) * 85}%"></div></div>`).join('')
    + '';
  let axis = $('chart').nextElementSibling;
  if (!axis?.classList.contains('axis')) { axis = document.createElement('div'); axis.className = 'axis'; $('chart').after(axis); }
  axis.innerHTML = p.days.map((d, i) => `<span>${i % 2 === 1 || i === 13 ? day(d.day).toLocaleDateString(undefined, { weekday: 'narrow' }) + day(d.day).getDate() : ''}</span>`).join('');

  const all = [...new Set([...p.cities, ...Object.keys(p.visited)])].sort((a, b) => (p.visited[b] || 0) - (p.visited[a] || 0) || a.localeCompare(b));
  $('visited').innerHTML = all.map(c => p.visited[c] ? `<span class="chip">${esc(c)} <b>${p.visited[c]}</b></span>` : `<span class="chip off">${esc(c)}</span>`).join('');
  $('flown').innerHTML = p.airports.map(a => p.flown[a.name] ? `<span class="chip">${esc(a.code)} ${esc(a.name)} <b>${p.flown[a.name]}</b></span>` : '').join('')
    || '<span class="muted">No flights yet</span>';
  $('cargo').innerHTML = p.cargo.length ? p.cargo.map(c => `<span class="chip">${esc(c.emoji)} ${esc(c.cargo)} <b>${c.n}</b></span>`).join('') : '<span class="muted">Nothing yet</span>';
  $('recent').tBodies[0].innerHTML = p.recent.length ? p.recent.map(j => `<tr>
      <td>${new Date(j.createdAt).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</td>
      <td class="job">${j.mode === 'plane' ? '✈️' : '🚂'} ${esc(j.text)}</td><td>${esc(j.engine?.name || '–')}</td><td>${j.status === 'done' ? mins(j.seconds) : ''}</td>
      <td><span class="status ${j.status}">${j.status === 'done' ? (j.mode === 'plane' ? 'landed' : 'delivered') : 'skipped'}</span></td></tr>`).join('')
    : '<tr><td colspan="5" class="muted">No jobs yet.</td></tr>';
}
// Hover or focus a bar to see its day and count.
function tipFor(e) {
  const col = e.target.closest?.('.col');
  if (!col) { $('tip').hidden = true; return; }
  const r = col.querySelector('.bar').getBoundingClientRect();
  $('tip').textContent = col.dataset.tip;
  $('tip').style.left = r.left + r.width / 2 + 'px';
  $('tip').style.top = Math.min(r.top, col.getBoundingClientRect().bottom - 20) + 'px';
  $('tip').hidden = false;
}
$('chart').addEventListener('pointerover', tipFor);
$('chart').addEventListener('pointerleave', () => { $('tip').hidden = true; });
$('chart').addEventListener('focusin', tipFor);
$('chart').addEventListener('focusout', () => { $('tip').hidden = true; });

// ---------- engines ----------
function renderEngines() {
  const card = kind => house.engines.filter(e => e.kind === kind).map(e => `<div class="item${e.active ? '' : ' off'}" data-id="${e.id}">
      <div class="photo" style="${e.photo ? `background-image:url(${photoUrl(e.photo)})` : ''}">${e.photo ? '' : kind === 'plane' ? '✈️' : '🚂'}</div>
      <div class="head"><input value="${esc(e.name)}" data-f="name" maxlength="40" aria-label="Engine name"></div>
      <div class="row">
        <label class="switch"><input type="checkbox" data-f="active"${e.active ? ' checked' : ''}> Use it</label>
        <label class="file">📷 New picture <input type="file" accept="image/*" data-f="photo"></label>
        <button class="danger" data-act="remove">Remove</button>
      </div></div>`).join('');
  $('engines').innerHTML = card('train') || '<p class="muted">No engines yet. Until you add some, the app says to pick any engine.</p>';
  $('planes').innerHTML = card('plane') || '<p class="muted">No planes yet. Until you add some, the app says to pick any plane.</p>';
}
$('engines').onchange = async e => {
  const id = e.target.closest('.item')?.dataset.id, f = e.target.dataset.f;
  if (!id || !f) return;
  const body = f === 'photo' ? { photo: await shrinkPhoto(e.target.files[0]) } : f === 'active' ? { active: e.target.checked } : { name: e.target.value };
  await act(() => api(`engines/${id}`, { method: 'PATCH', body }));
  await load();
};
$('engines').onclick = async e => {
  if (e.target.dataset.act !== 'remove') return;
  const item = e.target.closest('.item');
  if (!confirm(`Remove ${item.querySelector('input').value}?`)) return;
  await act(() => api(`engines/${item.dataset.id}`, { method: 'DELETE' }), () => toast('Removed'));
  await load();
};
for (const ev of ['onchange', 'onclick']) $('planes')[ev] = $('engines')[ev];
$('addEngine').photo.onchange = e => {
  const file = e.target.files[0];
  $('enginePreview').innerHTML = file ? `<img src="${URL.createObjectURL(file)}" alt="">` : '';
};
$('addEngine').onsubmit = async e => {
  e.preventDefault();
  const form = e.target, file = form.photo.files[0];
  const btn = form.querySelector('button'); btn.disabled = true;
  try {
    const photo = file ? await shrinkPhoto(file) : undefined;
    await act(() => api('engines', { method: 'POST', body: { kind: form.kind.value, name: form.name.value, photo } }), () => toast(form.kind.value === 'plane' ? 'Plane added ✈️' : 'Engine added 🚂'));
    form.reset(); $('enginePreview').innerHTML = '';
    await load();
  } finally { btn.disabled = false; }
};

// ---------- cars ----------
function renderCars() {
  $('lettersOn').checked = house.letters.active;
  $('lettersEach').value = house.letters.each || 3;
  $('cars').innerHTML = house.cars.map(c => `<div class="item${c.active && c.count ? '' : ' off'}" data-id="${esc(c.id)}">
      <div class="head">
        <input class="emoji" value="${esc(c.emoji)}" data-f="emoji" maxlength="8" aria-label="Picture">
        <input value="${esc(c.name)}" data-f="name" maxlength="30" aria-label="Car name">
      </div>
      ${c.photo ? `<div class="photo" style="background-image:url(${photoUrl(c.photo)})"></div>` : ''}
      <div class="row">
        <label>How many <input type="number" class="num" min="0" max="20" value="${c.count}" data-f="count"></label>
        <select data-f="prep" aria-label="In or on"><option value="in"${c.prep === 'in' ? ' selected' : ''}>cargo IN it</option><option value="on"${c.prep === 'on' ? ' selected' : ''}>cargo ON it</option></select>
        <label class="switch"><input type="checkbox" data-f="active"${c.active ? ' checked' : ''}> Use it</label>
      </div>
      <div class="chips">${c.cargo.map((g, i) => `<span class="chip">${esc(g.emoji)} ${esc(g.name)} <button data-act="dropCargo" data-i="${i}" aria-label="Remove ${esc(g.name)}">✕</button></span>`).join('')}</div>
      <form class="inline" data-act="addCargo">
        <input name="emoji" class="emoji" placeholder="🍪" maxlength="8" aria-label="Cargo picture">
        <input name="name" placeholder="Add cargo" maxlength="30" required aria-label="Cargo name" style="flex:1">
        <button>Add</button>
      </form>
      <div class="row">
        <label class="file">📷 ${c.photo ? 'New picture' : 'Add a picture'} <input type="file" accept="image/*" data-f="photo"></label>
        <button class="danger" data-act="remove">Remove</button>
      </div></div>`).join('');
}
const carOf = el => house.cars.find(c => c.id === el.closest('.item')?.dataset.id);
const patchCar = (c, body) => act(() => api(`cars/${encodeURIComponent(c.id)}`, { method: 'PATCH', body })).then(load);
$('cars').onchange = async e => {
  const c = carOf(e.target), f = e.target.dataset.f;
  if (!c || !f) return;
  const v = f === 'active' ? e.target.checked : f === 'count' ? +e.target.value : f === 'photo' ? await shrinkPhoto(e.target.files[0]) : e.target.value;
  patchCar(c, { [f]: v });
};
$('cars').onclick = e => {
  const c = carOf(e.target);
  if (!c) return;
  if (e.target.dataset.act === 'dropCargo') patchCar(c, { cargo: c.cargo.filter((_, i) => i !== +e.target.dataset.i) });
  if (e.target.dataset.act === 'remove' && confirm(`Remove the ${c.name}?`)) act(() => api(`cars/${encodeURIComponent(c.id)}`, { method: 'DELETE' }), () => toast('Removed')).then(load);
};
$('cars').onsubmit = e => {
  e.preventDefault();
  const c = carOf(e.target), f = e.target;
  patchCar(c, { cargo: [...c.cargo, { name: f.name.value.trim(), emoji: f.emoji.value.trim() || '📦' }] });
};
$('addCar').onsubmit = async e => {
  e.preventDefault();
  const f = e.target;
  await act(() => api('cars', { method: 'POST', body: { name: f.name.value, emoji: f.emoji.value, prep: f.prep.value } }), () => toast('Added. Now give it some cargo.'));
  f.reset(); load();
};
const saveLetters = () => act(() => api('letters', { method: 'PATCH', body: { active: $('lettersOn').checked, each: +$('lettersEach').value || 1 } })).then(load);
$('lettersOn').onchange = saveLetters;
$('lettersEach').onchange = saveLetters;

// ---------- cities ----------
function renderCities() {
  $('airports').innerHTML = house.cities.filter(c => c.kind === 'plane').map(c => `<div class="item${c.active ? '' : ' off'}" data-id="${c.id}">
      <div class="head">
        <input value="${esc(c.code || '')}" data-f="code" maxlength="4" class="emoji" aria-label="Airport code">
        <input value="${esc(c.name)}" data-f="name" maxlength="40" aria-label="City">
      </div>
      <div class="row"><label class="switch"><input type="checkbox" data-f="active"${c.active ? ' checked' : ''}> Use</label>
        <button class="link" data-act="remove">Delete</button></div></div>`).join('');
  $('cities').innerHTML = house.cities.filter(c => c.kind !== 'plane').map(c => `<div class="item${c.active ? '' : ' off'}" data-id="${c.id}">
      <div class="head">
        <input value="${esc(c.name)}" data-f="name" maxlength="40" aria-label="City name">
        <label class="switch"><input type="checkbox" data-f="active"${c.active ? ' checked' : ''}> Use</label>
      </div>
      <div class="chips">${c.places.map((p, i) => `<span class="chip">🏠 ${esc(p)} <button data-act="dropPlace" data-i="${i}" aria-label="Remove ${esc(p)}">✕</button></span>`).join('') || '<span class="muted">No places yet</span>'}</div>
      <form class="inline"><input name="place" placeholder="Add a place, e.g. Grammy's Bakery" maxlength="40" required style="flex:1"><button>Add</button></form>
      <button class="link" data-act="remove">Delete city</button></div>`).join('');
}
const cityOf = el => house.cities.find(c => String(c.id) === el.closest('.item')?.dataset.id);
const patchCity = (c, body) => act(() => api(`cities/${c.id}`, { method: 'PATCH', body })).then(load);
$('cities').onchange = e => {
  const c = cityOf(e.target), f = e.target.dataset.f;
  if (c && f) patchCity(c, { [f]: f === 'active' ? e.target.checked : e.target.value });
};
$('cities').onclick = e => {
  const c = cityOf(e.target);
  if (!c) return;
  if (e.target.dataset.act === 'dropPlace') patchCity(c, { places: c.places.filter((_, i) => i !== +e.target.dataset.i) });
  if (e.target.dataset.act === 'remove' && confirm(`Delete ${c.name}?`)) act(() => api(`cities/${c.id}`, { method: 'DELETE' }), () => toast('Deleted')).then(load);
};
$('cities').onsubmit = e => {
  e.preventDefault();
  const c = cityOf(e.target);
  patchCity(c, { places: [...c.places, e.target.place.value.trim()] });
};
for (const ev of ['onchange', 'onclick']) $('airports')[ev] = $('cities')[ev];
$('addAirport').onsubmit = async e => {
  e.preventDefault();
  await act(() => api('cities', { method: 'POST', body: { kind: 'plane', name: e.target.name.value, code: e.target.code.value } }), () => toast('Airport added'));
  e.target.reset(); load();
};
$('addCity').onsubmit = async e => {
  e.preventDefault();
  await act(() => api('cities', { method: 'POST', body: { name: e.target.name.value } }), () => toast('City added'));
  e.target.reset(); load();
};

// ---------- kids and devices ----------
function renderSettings() {
  $('kidsSettings').innerHTML = house.kids.map(k => {
    const p = k.prefs, link = `${location.origin}/play/${k.linkToken}`;
    const opt = (v, label, cur) => `<option value="${v}"${String(cur) === String(v) ? ' selected' : ''}>${label}</option>`;
    const n = cur => [1, 2, 3, 4, 5, 6].map(v => opt(v, v, cur)).join('');
    return `<div class="card" data-id="${k.id}">
      <div class="head row"><input class="emoji" value="${esc(k.avatar)}" data-f="avatar" maxlength="8" aria-label="Picture">
        <input value="${esc(k.name)}" data-f="name" maxlength="30" aria-label="Name"></div>
      <div class="prefs">
        <label>Fewest cars in a job <select data-p="minCars">${n(p.minCars)}</select></label>
        <label>Most cars in a job <select data-p="maxCars">${n(p.maxCars)}</select></label>
        <label>Letter-car words <select data-p="word">${opt(0, 'Off', p.word)}${opt(3, '3 letters (cat)', p.word)}${opt(4, '4 letters (frog)', p.word)}</select></label>
        <label>Letter-car job every <select data-p="wordEvery">${[2, 3, 4, 5].map(v => opt(v, v === 2 ? '2nd job' : v === 3 ? '3rd job' : v + 'th job', p.wordEvery)).join('')}</select></label>
        <label class="switch"><input type="checkbox" data-p="pictures"${p.pictures ? ' checked' : ''}> Show pictures next to the words</label>
        <label class="switch"><input type="checkbox" data-p="autoRead"${p.autoRead ? ' checked' : ''}> Read each new job aloud</label>
        <label class="switch"><input type="checkbox" data-p="places"${p.places ? ' checked' : ''}> Use places in cities (Grammy's Bakery)</label>
        <label class="switch"><input type="checkbox" data-p="continueTrip"${p.continueTrip ? ' checked' : ''}> Start where the last delivery ended</label>
      </div>
      <p class="muted">Pictures help a new reader. Turn them off when ${esc(k.name)} is ready to read the words alone; tapping a word still shows its picture.</p>
      <h2>${esc(k.name)}'s device</h2>
      <p class="muted">Open this link once on ${esc(k.name)}'s iPad. It stays signed in, and can only play. Then use Share ▸ Add to Home Screen for an app icon.</p>
      <div class="link-box"><code>${esc(link)}</code><button data-act="copy" data-link="${esc(link)}">Copy</button>
        <button data-act="newLink">New link</button>${house.kids.length > 1 ? '<button class="danger" data-act="removeKid">Remove kid</button>' : ''}</div>
    </div>`;
  }).join('');
}
const kidOf = el => house.kids.find(k => k.id === el.closest('.card')?.dataset.id);
$('kidsSettings').onchange = e => {
  const k = kidOf(e.target);
  if (!k) return;
  const { f, p } = e.target.dataset;
  const body = f ? { [f]: e.target.value } : { prefs: { [p]: e.target.type === 'checkbox' ? e.target.checked : +e.target.value } };
  act(() => api(`kids/${k.id}`, { method: 'PATCH', body })).then(load);
};
$('kidsSettings').onclick = async e => {
  const k = kidOf(e.target), a = e.target.dataset.act;
  if (!k || !a) return;
  if (a === 'copy') { await navigator.clipboard?.writeText(e.target.dataset.link).then(() => toast('Link copied'), () => toast('Select the link and copy it')); }
  if (a === 'newLink' && confirm(`Make a new link? ${k.name}'s devices will need the new link to play.`)) act(() => api(`kids/${k.id}/link`, { method: 'POST' }), () => toast('New link made')).then(load);
  if (a === 'removeKid' && confirm(`Remove ${k.name} and all their trips?`)) act(() => api(`kids/${k.id}`, { method: 'DELETE' }), () => toast('Removed')).then(load);
};
$('addKid').onsubmit = async e => {
  e.preventDefault();
  await act(() => api('kids', { method: 'POST', body: { name: e.target.name.value } }), () => toast('Added'));
  e.target.reset(); load();
};

start().catch(err => toast(err.message));
