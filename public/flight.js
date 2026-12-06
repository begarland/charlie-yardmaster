// Plane mode: the kid is the pilot. Each flight is a list of steps done in order: things to do with the toy
// plane, and radio calls to the control tower. For a radio call the kid reads their line aloud while holding
// the talk button; letting go (after a real hold) brings the tower's answer, spoken in its own voice with a crackle of static.
// Copilot mode (a switch on the flight screen, kept on this device): the copilot reads the kid's radio lines for them
// and the tower answers, so the kid only does the flying.
// Auto steps (another switch, also kept on this device): no Done taps. Each thing to do is read out, a bar fills while
// the kid does it, and the flight moves on by itself. "Wait" stops the bar; "I'm ready" then moves on.
import { $, esc, say, hush, ding, radioStatic, wait } from '/shared.js';
import { showWords, readWords, tapWords, plainTokens, stopReading } from '/words.js';
import { VIEW, NATION, BORDERS, SPOTS } from '/usmap.js';

let job = null, kid = null, events = {};
// A new flight starts with the boarding pass being read out (words lighting up); the steps wait until then.
// If the kid's reading aloud is turned off, a Start button takes its place.
let boarded = true;
const doneKey = () => 'ym.flight.' + job.id;
const doneCount = () => +localStorage.getItem(doneKey()) || 0;
const setDone = n => localStorage.setItem(doneKey(), String(n));

// The tower calls the pilot during the flight: bumpy air, other planes, storms, geese. Each flight gets its own
// few, picked from its id so they stay the same when the page is opened again.
function rng(seed) {
  let a = 0; for (const c of String(seed)) a = (a * 31 + c.charCodeAt(0)) | 0;
  return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const call = (pics, tower, line) => ({ type: 'call', pics, tower, line });
const act = (pics, label, secs) => ({ type: 'do', pics, label, say: label.replace(/<[^>]+>/g, ''), secs });
function enRoute(cs, to, rand) {
  const pick = list => list[Math.floor(rand() * list.length)];
  const events = [
    () => [call('🎢', `${cs}, bumpy air ahead. Turn on the seat belt sign.`, `Seat belt sign on, ${cs}.`),
           act('🎢', 'Bumpy air! Shake the plane a little.', 8)],
    () => { const [what, emo, where] = pick([['a helicopter', '🚁', 'below you'], ['a hot air balloon', '🎈', 'on your right'],
              ['a little plane', '🛩️', 'on your left'], ['a big jumbo jet', '✈️', 'above you']]);
            return [call(emo, `${cs}, traffic ahead. There is ${what} ${where}.`, `I see the traffic, ${cs}.`),
                    act(emo, `Look out the window for <b>${what}</b>.`, 6)]; },
    () => { const side = pick(['left', 'right']);
            return [call('⛈️', `${cs}, there is a storm ahead. Turn ${side} to fly around it.`, `Turning ${side}, ${cs}.`),
                    act('⛈️', `Turn <b>${side}</b>! Fly around the storm.`, 9)]; },
    () => [call('🪿', `${cs}, watch out! A flock of geese is flying by.`, `I see the geese, ${cs}.`),
           act('🪿', 'Fly up over the geese!', 7)],
    () => { const side = pick(['left', 'right']);
            return [call('🌈', `${cs}, look out your ${side} window. There is a rainbow!`, `I see it! Thank you, ${cs}.`)]; },
    () => [call('💨', `${cs}, strong wind today. Hold on tight.`, `Holding on tight, ${cs}.`),
           act('💨', 'Windy! Hold the plane steady.', 7)],
  ];
  const steps = [];
  if (rand() < 0.6) { const ft = pick(['8,000', '10,000', '12,000']);
    steps.push(call('⬆️', `${cs}, climb to ${ft} feet.`, `Climbing to ${ft} feet, ${cs}.`), act('⬆️', 'Point the nose up and climb!', 6)); }
  // Two of the others (sometimes three), each once.
  const order = events.map((e, i) => [rand(), e]).sort((x, y) => x[0] - y[0]).map(x => x[1]);
  for (const e of order.slice(0, rand() < 0.3 ? 3 : 2)) steps.push(...e());
  steps.push(call('⬇️', `${cs}, you are close to ${to}. Go down to 3,000 feet.`, `Going down to 3,000 feet, ${cs}.`),
             act('⬇️', 'Point the nose down a little.', 6));
  return steps;
}

// Where the airports are (latitude, longitude), so a long flight gives more time to fly. An airport added by a parent
// that isn't here gets a middling time.
const WHERE = {
  ANC: [61.17, -150.0], ATL: [33.64, -84.43], BOS: [42.36, -71.01], CHS: [32.9, -80.04], CLT: [35.21, -80.94], ORD: [41.97, -87.91],
  DFW: [32.9, -97.04], DEN: [39.86, -104.67], DTW: [42.21, -83.35], HNL: [21.32, -157.92], IAH: [29.98, -95.34], MCI: [39.3, -94.71],
  LAS: [36.08, -115.15], LAX: [33.94, -118.41], MIA: [25.79, -80.29], MSP: [44.88, -93.22], BNA: [36.12, -86.68], MSY: [29.99, -90.26],
  JFK: [40.64, -73.78], MCO: [28.43, -81.31], PHL: [39.87, -75.24], PHX: [33.43, -112.01], PDX: [45.59, -122.6], SLC: [40.79, -111.98],
  SAN: [32.73, -117.19], SFO: [37.62, -122.38], SEA: [47.45, -122.31], STL: [38.75, -90.37], DCA: [38.85, -77.04],
};
function miles(a, b) {
  const p = WHERE[a], q = WHERE[b];
  if (!p || !q) return null;
  const rad = Math.PI / 180, dLat = (q[0] - p[0]) * rad, dLon = (q[1] - p[1]) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(p[0] * rad) * Math.cos(q[0] * rad) * Math.sin(dLon / 2) ** 2;
  return 3959 * 2 * Math.asin(Math.sqrt(h));
}
// About 10 seconds for a short hop, 1 more for every 100 miles, up to 40.
const flySecs = mi => mi == null ? 16 : Math.round(Math.min(40, Math.max(10, 8 + mi / 100)));

// Gates, by each airport's real concourse letters and gate number ranges (as [letter, first, last]; '' for airports
// that number their gates without letters). The ranges are close, not exact: real gates come and go.
const GATES = {
  ANC: [['A', 1, 10], ['B', 1, 9], ['C', 1, 10]],
  ATL: [['T', 1, 17], ['A', 1, 34], ['B', 1, 36], ['C', 1, 59], ['D', 1, 46], ['E', 1, 37], ['F', 1, 14]],
  BOS: [['A', 1, 22], ['B', 1, 38], ['C', 11, 42], ['E', 1, 12]],
  CHS: [['A', 1, 5], ['B', 1, 10]],
  CLT: [['A', 1, 29], ['B', 1, 16], ['C', 1, 19], ['D', 1, 13], ['E', 1, 38]],
  ORD: [['B', 1, 22], ['C', 1, 32], ['E', 1, 18], ['F', 1, 14], ['H', 1, 18], ['K', 1, 20], ['L', 1, 24], ['M', 1, 21]],
  DFW: [['A', 8, 39], ['B', 1, 49], ['C', 2, 39], ['D', 1, 40], ['E', 2, 38]],
  DEN: [['A', 1, 72], ['B', 1, 95], ['C', 16, 59]],
  DTW: [['A', 1, 76], ['B', 1, 24], ['C', 1, 24], ['D', 1, 26]],
  HNL: [['', 1, 34]],
  IAH: [['A', 1, 30], ['B', 1, 88], ['C', 1, 45], ['D', 1, 12], ['E', 1, 24]],
  MCI: [['', 30, 68]],
  LAS: [['A', 1, 26], ['B', 1, 26], ['C', 1, 25], ['D', 1, 58], ['E', 1, 16]],
  LAX: [['', 10, 89]],
  MIA: [['D', 1, 60], ['E', 2, 33], ['F', 3, 23], ['G', 2, 19], ['H', 3, 17], ['J', 2, 20]],
  MSP: [['A', 1, 14], ['B', 1, 16], ['C', 1, 27], ['D', 1, 6], ['E', 1, 16], ['F', 1, 16], ['G', 1, 22]],
  BNA: [['A', 1, 8], ['B', 1, 12], ['C', 1, 25], ['D', 1, 10]],
  MSY: [['A', 1, 12], ['B', 1, 12], ['C', 1, 11]],
  JFK: [['A', 2, 7], ['B', 18, 55]],
  MCO: [['', 1, 129]],
  PHL: [['A', 1, 26], ['B', 1, 16], ['C', 16, 31], ['D', 1, 16], ['E', 1, 17], ['F', 1, 39]],
  PHX: [['A', 1, 30], ['B', 1, 28], ['C', 1, 30], ['D', 1, 20], ['F', 1, 15]],
  PDX: [['A', 1, 12], ['B', 1, 6], ['C', 1, 25], ['D', 1, 15], ['E', 1, 15]],
  SLC: [['A', 1, 47], ['B', 1, 40]],
  SAN: [['', 1, 51]],
  SFO: [['A', 1, 15], ['B', 1, 27], ['C', 2, 11], ['D', 1, 16], ['E', 1, 13], ['F', 1, 22], ['G', 1, 14]],
  SEA: [['A', 1, 16], ['B', 1, 16], ['C', 1, 20], ['D', 1, 11], ['N', 1, 20], ['S', 1, 16]],
  STL: [['A', 2, 21], ['E', 2, 33]],
  DCA: [['', 1, 59]],
};
function gate(code, rand) {
  const opts = GATES[code] || [['', 1, 20]];
  const [letter, lo, hi] = opts[Math.floor(rand() * opts.length)];
  return letter + (lo + Math.floor(rand() * (hi - lo + 1)));
}
// The flight's two gates, the same every time it is opened.
function gatesOf() {
  const rand = rng(job.id + ':gates');
  return [gate(job.flight.fromCode, rand), gate(job.flight.toCode, rand)];
}

// ---------- the map ----------
// The route is a gentle curve from one airport to the other; the plane moves along it as the flight goes on: still at
// the gate until take off, then a bit further with each step in the air, and at the new airport once it has landed.
let curve = null, planeAt = 0, planeAnim = 0;
const bez = (t, a, c, b) => (1 - t) ** 2 * a + 2 * (1 - t) * t * c + t ** 2 * b;
function drawMap() {
  const f = job.flight, A = SPOTS[f.fromCode], B = SPOTS[f.toCode];
  $('flightMap').hidden = !A || !B;   // an airport a parent added has no spot on the map
  if (!A || !B) { curve = null; return; }
  // Bend the line a little, toward the top of the map.
  const [dx, dy] = [B[0] - A[0], B[1] - A[1]], len = Math.hypot(dx, dy) || 1;
  let [nx, ny] = [-dy / len, dx / len]; if (ny > 0) [nx, ny] = [-nx, -ny];
  const C = [(A[0] + B[0]) / 2 + nx * len * 0.18, (A[1] + B[1]) / 2 + ny * len * 0.18];
  curve = { A, B, C };
  // Zoom in on the route: a short hop fills the map, a long flight shows the whole country.
  const [W, H] = VIEW.split(' ').slice(2).map(Number), aspect = W / H, pad = 80;
  const xs = [A[0], B[0], C[0]], ys = [A[1], B[1], C[1]];
  let x0 = Math.min(...xs) - pad, x1 = Math.max(...xs) + pad, y0 = Math.min(...ys) - pad, y1 = Math.max(...ys) + pad;
  let w = Math.max(x1 - x0, 380), h = Math.max(y1 - y0, 380 / aspect);
  if (w / h > aspect) h = w / aspect; else w = h * aspect;
  if (w > W) { w = W; h = H; }
  const cx = Math.min(Math.max((x0 + x1) / 2, w / 2), W - w / 2), cy = Math.min(Math.max((y0 + y1) / 2, h / 2), H - h / 2);
  const k = w / W;   // so the plane, dots and names stay the same size on screen at any zoom
  const label = (p, code, cls) => `<g class="spot ${cls}"><circle cx="${p[0]}" cy="${p[1]}" r="${9 * k}"/>
    <text x="${p[0]}" y="${p[1] + (p[1] > cy + h / 2 - 60 * k ? -26 : 44) * k}" font-size="${28 * k}">${esc(code)}</text></g>`;
  $('flightMap').innerHTML = `<svg viewBox="${cx - w / 2} ${cy - h / 2} ${w} ${h}" role="img" aria-label="Map of the flight from ${esc(job.from.city)} to ${esc(job.to.city)}">
    <path class="land" d="${NATION}"/><path class="borders" d="${BORDERS}"/>
    ${Object.values(SPOTS).map(p => `<circle class="dot" cx="${p[0]}" cy="${p[1]}" r="${4 * k}"/>`).join('')}
    <path class="route" d="M${A} Q${C} ${B}"/><path class="route flown" id="routeFlown" d=""/>
    <text class="plane" id="mapPlane" font-size="${42 * k}">✈️</text>
    ${label(A, f.fromCode, 'from')}${label(B, f.toCode, 'to')}
  </svg>`;
  placePlane(planeAt);
}
function placePlane(t) {
  planeAt = t;
  if (!curve) return;
  const { A, B, C } = curve, x = bez(t, A[0], C[0], B[0]), y = bez(t, A[1], C[1], B[1]);
  // Heading from the curve's direction; the ✈️ picture points up and right, so turn it 45° more.
  const hx = 2 * (1 - t) * (C[0] - A[0]) + 2 * t * (B[0] - C[0]), hy = 2 * (1 - t) * (C[1] - A[1]) + 2 * t * (B[1] - C[1]);
  const deg = Math.atan2(hy, hx) * 180 / Math.PI + 45;
  $('mapPlane')?.setAttribute('transform', `translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${deg.toFixed(1)})`);
  // The part already flown: the same curve, cut at t.
  const c1 = [A[0] + t * (C[0] - A[0]), A[1] + t * (C[1] - A[1])];
  $('routeFlown')?.setAttribute('d', t > 0 ? `M${A} Q${c1} ${x},${y}` : '');
}
// Glide the plane to `to` over `secs` (steady when a step's timer is running, eased otherwise).
function movePlane(to, secs, steady = false) {
  cancelAnimationFrame(planeAnim);
  const from = planeAt, start = performance.now();
  if (Math.abs(to - from) < 0.001) return;
  const frame = now => {
    const k = Math.min(1, (now - start) / (secs * 1000)), e = steady ? k : 1 - (1 - k) ** 3;
    placePlane(from + (to - from) * e);
    if (k < 1) planeAnim = requestAnimationFrame(frame);
  };
  planeAnim = requestAnimationFrame(frame);
}
const stopPlane = () => cancelAnimationFrame(planeAnim);
// How far along the plane is once `n` steps are done: 0 until take off, 1 once landed. Each thing to do in the air
// moves it by its share of the flying time, so "Take off! Fly to …" covers the most map; radio calls don't move it.
function flownAt(steps, n) {
  const T = steps.findIndex(s => s.takeoff), L = steps.findIndex(s => s.landing);
  const air = steps.slice(T, L + 1).map(s => s.type === 'do' ? s.secs : 0), all = air.reduce((x, y) => x + y, 0);
  return Math.min(1, air.slice(0, Math.max(0, n - T)).reduce((x, y) => x + y, 0) / all);
}

// "the puppies", but "Grammy" and "a doctor" as they are.
const theLoad = name => /^[A-Z]/.test(name) || /^(a|an|the) /.test(name) ? name : 'the ' + name;

function stepsOf() {
  const f = job.flight, cs = f.callsign, from = job.from.city, to = job.to.city, load = job.cars[0];
  const [depGate, arrGate] = gatesOf();
  const mi = miles(f.fromCode, f.toCode), far = mi > 1500 ? ' It is a long way!' : '';
  const steps = [
    { type: 'do', secs: 12, pics: `✈️<span>${esc(load.cargoEmoji)}</span>`, label: `At gate <b>${depGate}</b>, load <b>${esc(theLoad(load.cargo))}</b>.`,
      say: `At gate ${depGate}, load ${theLoad(load.cargo)}.` },
    { type: 'radio', line: `${from} Tower, this is ${cs} at gate ${depGate}. Ready to taxi.`, reply: `${cs}, taxi to runway ${f.depRunway}.` },
    { type: 'do', secs: 9, pics: '🛞', label: `Taxi to runway <b>${f.depRunway}</b>.`, say: `Taxi to runway ${f.depRunway}.` },
    { type: 'radio', line: `${from} Tower, ${cs}. Ready for takeoff, runway ${f.depRunway}.`,
      reply: f.hold ? `${cs}, hold short of runway ${f.depRunway}. A plane is landing.` : `${cs}, cleared for takeoff, runway ${f.depRunway}. Have a good flight!` },
  ];
  if (f.hold) steps.push(
    { type: 'do', wait: true, pics: '🛬', label: 'Wait! Let the other plane land.', say: 'Wait! Let the other plane land.' },
    { type: 'radio', line: `${from} Tower, ${cs}. Ready for takeoff.`, reply: `${cs}, cleared for takeoff, runway ${f.depRunway}. Have a good flight!` },
  );
  steps.push(
    { type: 'do', takeoff: true, secs: flySecs(mi), pics: '🛫', label: `Take off! Fly to <b>${esc(to)}</b>.${far}`, say: `Take off! Fly to ${to}.${far}` },
    ...enRoute(cs, to, rng(job.id)),
    { type: 'radio', line: `${to} Tower, this is ${cs}. Ready to land.`, reply: `${cs}, cleared to land, runway ${f.arrRunway}.` },
    { type: 'do', landing: true, secs: 9, pics: '🛬', label: `Land on runway <b>${f.arrRunway}</b>.`, say: `Land on runway ${f.arrRunway}.` },
    { type: 'radio', line: `${to} Tower, ${cs} is on the ground.`, reply: `Welcome to ${to}, ${cs}! Taxi to gate ${arrGate}.` },
    { type: 'do', secs: 14, pics: `🧳<span>${esc(load.cargoEmoji)}</span>`, label: `Taxi to gate <b>${arrGate}</b>. Unload <b>${esc(theLoad(load.cargo))}</b>.`,
      say: `Taxi to gate ${arrGate}. Unload ${theLoad(load.cargo)}.` },
  );
  return steps;
}

let gen = 0;   // bumps on every render, so timers from an older screen do nothing
function render() {
  const steps = stepsOf(), n = doneCount(), my = ++gen;
  $('flightProgress').innerHTML = steps.map((s, i) => `<span class="dot${i < n ? ' done' : i === n ? ' now' : ''}">${i === n ? '✈️' : ''}</span>`).join('');
  $('flightProgress').setAttribute('aria-label', `Step ${Math.min(n + 1, steps.length)} of ${steps.length}`);
  $('fsteps').innerHTML = steps.map((s, i) => {
    if (i > n) return '';
    const done = i < n;
    if (s.type === 'call') return `<li class="fstep radio call${done ? ' done' : ' now'}" data-i="${i}">
        <button class="bubble incoming" aria-label="Hear the tower again"><span class="tower"><span aria-hidden="true">📡</span> Tower:</span>
          <span class="reply">${esc(s.tower)}</span><span class="pics" aria-hidden="true">${s.pics}</span></button>
        <div class="who">${copilot() ? `🧑‍✈️ ${done ? 'Copilot said' : 'Copilot is answering…'}` : `📻 ${done ? 'You said' : 'Say back:'}`}</div>
        <p class="sentence line" data-line="${i}"></p>
        ${done || copilot() ? '' : `<div class="row left"><button class="btn small hear">🔊 Hear it</button>
          <button class="btn talk"><span class="mic" aria-hidden="true">🎙️</span> <span class="idle">Hold to talk</span><span class="live">Talking…</span><span class="sent">Over!</span><span class="short">Hold it down!</span></button></div>`}
      </li>`;
    if (s.type === 'radio') return `<li class="fstep radio${done ? ' done' : ' now'}" data-i="${i}">
        <div class="who">${copilot() ? `🧑‍✈️ ${done ? 'Copilot said' : 'Copilot is calling the tower…'}` : `📻 ${done ? 'You said' : 'Say to the tower:'}`}</div>
        <p class="sentence line" data-line="${i}"></p>
        ${done || copilot() ? '' : `<div class="row left"><button class="btn small hear">🔊 Hear it</button>
          <button class="btn talk"><span class="mic" aria-hidden="true">🎙️</span> <span class="idle">Hold to talk</span><span class="live">Talking…</span><span class="sent">Over!</span><span class="short">Hold it down!</span></button></div>`}
        <div class="bubble"${done ? '' : ' hidden'}><span class="tower"><span aria-hidden="true">📡</span> Tower:</span><span class="reply">${done ? esc(s.reply) : ''}</span></div>
      </li>`;
    return `<li class="fstep do${done ? ' done' : ' now'}${s.wait && !done ? ' waiting' : ''}" data-i="${i}">
        <span class="pics" aria-hidden="true">${s.pics}</span><span class="label">${s.label}</span>
        ${done ? '<span class="check" aria-hidden="true"></span>'
          : s.wait ? `<button class="btn go did" disabled>⏳ Wait…</button>`
          : auto() && !boarded ? `<button class="btn go start">✈️ Start</button>`
          : auto() ? `<button class="btn small pause">✋ Wait</button>` : `<button class="btn go did">✓ Done!</button>`}
        ${s.wait && !done ? '<span class="landing" aria-hidden="true">🛬</span>' : ''}
        ${!done && auto() && !s.wait ? `<span class="timebar" aria-hidden="true"><span style="animation-duration:${s.secs}s"></span></span>` : ''}
      </li>`;
  }).join('');
  // The pilot's lines are tappable words, like the job.
  for (const el of $('fsteps').querySelectorAll('[data-line]')) showWords(el, plainTokens(steps[+el.dataset.line].line), { pictures: false });
  $('landed').hidden = n < steps.length;
  movePlane(flownAt(steps, n), 2.5);
  const now = $('fsteps').querySelector('.now') || $('landed');
  setTimeout(() => now.scrollIntoView({ behavior: 'smooth', block: 'center' }), 50);
  // Waiting for the other plane: the button wakes up once it has landed.
  const waiting = $('fsteps').querySelector('.waiting');
  if (waiting) setTimeout(() => {
    if (!waiting.isConnected) return;
    if (auto()) { say('The plane landed.'); setDone(n + 1); render(); return; }
    waiting.classList.remove('waiting');
    const b = waiting.querySelector('.did'); b.disabled = false; b.textContent = '✓ It landed!';
    say(copilot() ? 'The plane landed.' : 'The plane landed. Now ask the tower again.');
  }, 5000);
  // With the copilot on, a radio call happens by itself.
  if (steps[n]?.type === 'call' && heard !== job.id + ':' + n) setTimeout(() => towerCalls(n, my), 500);
  else if (copilot() && (steps[n]?.type === 'radio' || steps[n]?.type === 'call')) setTimeout(copilotCall, 700);
  if (auto() && boarded && steps[n]?.type === 'do' && !steps[n].wait) autoStep(steps[n], n, my);
  return steps;
}

export function openFlight(theJob, theKid) {
  job = theJob; kid = theKid;
  const f = job.flight;
  $('fromCode').textContent = f.fromCode; $('fromCity').textContent = job.from.city;
  $('toCode').textContent = f.toCode; $('toCity').textContent = job.to.city;
  const [depGate, arrGate] = gatesOf();
  $('fromGate').textContent = 'Gate ' + depGate; $('toGate').textContent = 'Gate ' + arrGate;
  showWords($('flightSentence'), job.words, { pictures: kid.prefs.pictures });
  showCopilot(); showAuto();
  stopPlane(); planeAt = flownAt(stepsOf(), doneCount()); drawMap();
  boarded = doneCount() > 0;
  render();
  if (!boarded) board(job.id);
}
async function board(id) {
  if (kid.prefs.autoRead === false) return;   // they press Start (or Done) when they have read it
  await wait(500);
  for (let t = 0; t < 25 && window.speechSynthesis?.speaking; t++) await wait(200);   // "Here comes your flight!"
  if (job?.id !== id || boarded || $('flight').hidden) return;
  await readWords($('flightSentence'));
  if (job?.id !== id || boarded || $('flight').hidden) return;
  await wait(700);
  if (job?.id !== id || boarded) return;
  boarded = true;
  render();
}
export const readFlight = () => readWords($('flightSentence'));
export const forgetFlight = () => job && localStorage.removeItem(doneKey());

// ---------- taps ----------
tapWords($('flightSentence'));
tapWords($('fsteps'));
$('flightRead').onclick = () => readFlight();

let talking = false, busy = false, heard = '';
// The tower calls first; the talk button waits (busy) until it has finished.
async function towerCalls(i, my) {
  if (busy || my !== gen || $('flight').hidden || !job) return;
  busy = true;
  const step = stepsOf()[i];
  for (let t = 0; t < 40 && window.speechSynthesis?.speaking; t++) await wait(200);
  $('fsteps').querySelector(`.fstep[data-i="${i}"] .incoming`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  radioStatic(0.3); ding();
  await wait(600);
  await say(step.tower, { tower: true, rate: 0.95 });
  radioStatic(0.2, 0.05);
  await wait(300);
  heard = job.id + ':' + i;
  busy = false;
  if (copilot()) copilotCall();
}
async function towerAnswers(li) {
  if (busy) return;
  busy = true;
  const steps = stepsOf(), i = +li.dataset.i, step = steps[i];
  const talk = li.querySelector('.talk');
  if (talk) { talk.disabled = true; talk.classList.remove('talking'); talk.classList.add('over'); }
  if (step.type === 'call') {   // the pilot answered the tower: that's the end of this call
    radioStatic(0.2, 0.05);
    await wait(700);
    setDone(i + 1); busy = false; render();
    return;
  }
  radioStatic(0.25);
  await wait(700);
  const bubble = li.querySelector('.bubble');
  bubble.hidden = false;
  bubble.scrollIntoView({ behavior: 'smooth', block: 'center' });
  li.querySelector('.reply').textContent = step.reply;
  radioStatic(0.2, 0.05);
  await wait(250);
  await say(step.reply, { tower: true, rate: 0.95 });
  radioStatic(0.2, 0.05);
  await wait(500);
  setDone(i + 1);
  busy = false;
  render();
}

// ---------- auto steps ----------
const AUTO_KEY = 'ym.autosteps';
const auto = () => localStorage.getItem(AUTO_KEY) === 'on';
function showAuto() {
  $('autoSteps').setAttribute('aria-pressed', auto());
  $('autoSteps').innerHTML = `<span aria-hidden="true">⏱️</span> Auto steps ${auto() ? 'on' : 'off'}`;
}
const live = my => my === gen && !$('flight').hidden && job;
let autoTimer = 0;
async function autoStep(step, i, my) {
  clearTimeout(autoTimer);
  await wait(400);
  // Let what is being said finish (the tower, or the job being read), for up to 8 seconds.
  for (let t = 0; t < 40 && window.speechSynthesis?.speaking; t++) await wait(200);
  if (!live(my)) return;
  await say(step.say);
  if (!live(my)) return;
  const li = $('fsteps').querySelector(`.fstep[data-i="${i}"]`);
  li?.classList.add('timing');   // the bar starts filling, and the plane flies on while it does
  movePlane(flownAt(stepsOf(), i + 1), step.secs, true);
  autoTimer = setTimeout(() => {
    if (!live(my) || li?.classList.contains('paused')) return;
    ding(); setDone(i + 1); render();
  }, step.secs * 1000);
}
$('autoSteps').onclick = () => {
  localStorage.setItem(AUTO_KEY, auto() ? 'off' : 'on');
  showAuto();
  clearTimeout(autoTimer); hush(); stopReading();
  if (!busy && job) render();
  say(auto() ? 'Auto steps are on. No tapping. Just fly!' : 'Auto steps are off. Tap Done when you finish each step.');
};

// ---------- copilot ----------
const COPILOT_KEY = 'ym.copilot';
const copilot = () => localStorage.getItem(COPILOT_KEY) === 'on';
function showCopilot() {
  $('copilot').setAttribute('aria-pressed', copilot());
  $('copilot').innerHTML = `<span aria-hidden="true">🧑‍✈️</span> Copilot ${copilot() ? 'on' : 'off'}`;
}
// The copilot reads the current radio line (lighting up each word), then the tower answers.
async function copilotCall() {
  if (!copilot() || busy || $('flight').hidden || !job) return;
  const li = $('fsteps').querySelector('.fstep.radio.now');
  if (!li) return;
  busy = true;
  // Let whatever is being said finish first ("Taxi to runway 9."), for up to 8 seconds.
  for (let t = 0; t < 40 && window.speechSynthesis?.speaking; t++) await wait(200);
  radioStatic(0.12, 0.05);
  await wait(300);
  await readWords(li.querySelector('[data-line]'));
  busy = false;
  if (li.isConnected && copilot()) towerAnswers(li);
}
$('copilot').onclick = () => {
  localStorage.setItem(COPILOT_KEY, copilot() ? 'off' : 'on');
  showCopilot();
  hush(); stopReading();
  if (!busy && job) render();
  say(copilot() ? 'Copilot is on. I will talk to the tower for you.' : 'Copilot is off. You talk to the tower.');
};
// Hold the button while talking, like a real radio, and let go when done.
// On a touch screen the button takes the whole touch (touchstart with preventDefault), so the iPad's own long-press
// gesture never starts: that gesture used to cancel the touch, which looked like letting go straight away.
// The label changes by CSS class, not by swapping text under the finger.
const HOLD_MS = 600;   // shorter than this is a tap, not talking
let heldSince = 0, heldButton = null;
function startTalk(talk) {
  if (!talk || talk.disabled || busy || talking) return;
  talking = true; heldSince = Date.now(); heldButton = talk;
  stopReading(); hush();
  talk.classList.remove('short');
  talk.classList.add('talking');
  radioStatic(0.12, 0.05);
}
function endTalk({ cancelled = false } = {}) {
  if (!talking) return;
  talking = false;
  const talk = heldButton; heldButton = null;
  if (!talk?.isConnected) return;
  talk.classList.remove('talking');
  if (cancelled) return;   // the device took the touch away: just wait for the next press
  if (Date.now() - heldSince < HOLD_MS) {
    talk.classList.add('short');
    say('Hold the button down while you talk. Let go when you are done.');
    return;
  }
  towerAnswers(talk.closest('.fstep'));
}
const talkOf = e => e.target.closest?.('.talk');
$('fsteps').addEventListener('touchstart', e => { const t = talkOf(e); if (!t) return; e.preventDefault(); startTalk(t); }, { passive: false });
addEventListener('touchend', () => endTalk());
addEventListener('touchcancel', () => endTalk({ cancelled: true }));
// A mouse or pen (a computer, or the parent trying it) uses pointer events instead.
$('fsteps').addEventListener('pointerdown', e => { if (e.pointerType === 'touch') return; const t = talkOf(e); if (!t) return; e.preventDefault(); startTalk(t); });
addEventListener('pointerup', e => { if (e.pointerType !== 'touch') endTalk(); });
$('fsteps').addEventListener('contextmenu', e => { if (e.target.closest('.talk')) e.preventDefault(); });

$('fsteps').addEventListener('click', e => {
  const li = e.target.closest('.fstep');
  if (!li) return;
  const steps = stepsOf(), i = +li.dataset.i;
  if (e.target.closest('.incoming')) { if (!busy) say(steps[i].tower, { tower: true, rate: 0.95 }); return; }
  if (e.target.closest('.start')) { boarded = true; stopReading(); hush(); render(); return; }
  if (e.target.closest('.hear')) { readWords(li.querySelector('[data-line]')); return; }
  // Auto steps: "Wait" stops the bar, and the same button, now "I'm ready", moves on.
  if (e.target.closest('.pause') && i === doneCount()) {
    if (!li.classList.contains('paused')) {
      li.classList.add('paused'); clearTimeout(autoTimer); stopPlane();
      const b = e.target.closest('.pause'); b.textContent = "👍 I'm ready"; b.classList.add('go');
      say('Okay. Tap I am ready when you are done.');
    } else { ding(); setDone(i + 1); render(); }
    return;
  }
  // A keyboard press on the talk button (no pointer) still gets an answer.
  if (e.target.closest('.talk') && e.detail === 0) { towerAnswers(li); return; }
  if (e.target.closest('.did') && i === doneCount()) {
    boarded = true;
    ding(); say(steps[i].say);
    setDone(i + 1); render();
  }
});

$('landed').onclick = () => events.onLanded?.(job);
$('flightHome').onclick = () => { clearTimeout(autoTimer); hush(); stopReading(); events.onHome?.(); };
$('flightReroll').onclick = () => events.onReroll?.();
export const onFlightEvents = handlers => { events = handlers; };
