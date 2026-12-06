// Helpers used by both the kid's page and the parent page.
export const $ = id => document.getElementById(id);
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const wait = ms => new Promise(r => setTimeout(r, ms));
export const tz = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch { return ''; } };

export async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch('/api/' + path, {
    method, credentials: 'same-origin',
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || 'Something went wrong'), { status: res.status, code: data.code });
  return data;
}
export const photoUrl = id => id ? `/api/photos/${id}` : '';

// ---------- speech ----------
// Picks the clearest English voice the device has (the enhanced ones on an iPad sound best).
let voice = null, towerVoice = null;
function pickVoice() {
  const all = (window.speechSynthesis?.getVoices() || []).filter(v => /^en[-_]/i.test(v.lang));
  const rank = v => (/premium|enhanced|neural|natural/i.test(v.name) ? 0 : 10) + (/samantha|ava|allison|google us english|zoe|evan/i.test(v.name) ? 0 : 5)
    + (/en[-_]US/i.test(v.lang) ? 0 : 2) + (/compact|novelty|bells|bad news|whisper|zarvox|trinoids|bubbles|boing|jester|organ|superstar|wobble|cellos|good news|albert|fred|junior|ralph|kathy|grandma|grandpa|eddy|flo|reed|rocko|sandy|shelley/i.test(v.name) ? 50 : 0);
  voice = all.sort((a, b) => rank(a) - rank(b))[0] || null;
  // The control tower talks in a different voice from the one that reads the jobs, where the device has one.
  const other = all.filter(v => v !== voice && rank(v) < 50);
  towerVoice = other.find(v => /daniel|aaron|arthur|tom|evan|nathan|alex|google uk english male|male/i.test(v.name)) || other[0] || voice;
}
if ('speechSynthesis' in window) { pickVoice(); speechSynthesis.addEventListener?.('voiceschanged', pickVoice); }

export function hush() { try { speechSynthesis.cancel(); } catch {} }
// Speaks text. onWord(charIndex) is called as each word starts, where the device supports it.
export function say(text, { onWord, rate = 0.88, tower = false } = {}) {
  return new Promise(resolve => {
    if (!('speechSynthesis' in window) || !text) return resolve();
    hush();
    const u = new SpeechSynthesisUtterance(text);
    const v = tower ? towerVoice : voice;
    if (v) u.voice = v;
    u.lang = v?.lang || 'en-US';
    u.rate = rate;
    if (tower) u.pitch = 0.9;
    if (onWord) u.onboundary = e => { if (e.name === 'word' || e.name === undefined) onWord(e.charIndex); };
    // Some devices never say that speech ended, so give up waiting after about as long as it should take.
    const guard = setTimeout(resolve, 2500 + text.length * 110 / rate);
    u.onend = u.onerror = () => { clearTimeout(guard); resolve(); };
    speechSynthesis.speak(u);
  });
}

// ---------- little sounds ----------
let ctx = null;
export function tone(freq, dur = 0.15, { type = 'sine', gain = 0.15, at = 0 } = {}) {
  try {
    ctx ||= new (window.AudioContext || window.webkitAudioContext)();
    const t = ctx.currentTime + at, o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.value = freq;
    g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(ctx.destination); o.start(t); o.stop(t + dur);
  } catch {}
}
// A burst of radio static, like a walkie-talkie opening or closing.
export function radioStatic(dur = 0.3, gain = 0.08) {
  try {
    ctx ||= new (window.AudioContext || window.webkitAudioContext)();
    const n = Math.floor(ctx.sampleRate * dur), buf = ctx.createBuffer(1, n, ctx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
    const src = ctx.createBufferSource(), band = ctx.createBiquadFilter(), g = ctx.createGain();
    band.type = 'bandpass'; band.frequency.value = 1800; band.Q.value = 0.8; g.gain.value = gain;
    src.buffer = buf; src.connect(band).connect(g).connect(ctx.destination); src.start();
  } catch {}
}
export const ding = () => { tone(880, .12); tone(1320, .18, { at: .08 }); };
export const whistle = () => { tone(740, .5, { type: 'triangle', gain: .12 }); tone(880, .5, { type: 'triangle', gain: .1 }); tone(740, .35, { type: 'triangle', gain: .12, at: .55 }); tone(880, .35, { type: 'triangle', gain: .1, at: .55 }); };

export function confetti(into, bits = ['⭐', '🎉', '🚂', '📦', '🎈', '💛']) {
  for (let i = 0; i < 40; i++) {
    const s = document.createElement('span');
    s.className = 'confetti'; s.textContent = bits[i % bits.length];
    s.style.left = Math.random() * 100 + '%';
    s.style.animationDelay = Math.random() * .6 + 's';
    s.style.fontSize = 22 + Math.random() * 26 + 'px';
    into.appendChild(s);
    setTimeout(() => s.remove(), 3200);
  }
}

// Shrinks a picture on the device before it is uploaded (phone photos are big).
export function shrinkPhoto(file, max = 900) {
  return new Promise((resolve, reject) => {
    const img = new Image(), url = URL.createObjectURL(file);
    img.onload = () => {
      const scale = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve({ mime: 'image/jpeg', data: c.toDataURL('image/jpeg', 0.82) });
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Could not open that picture')); };
    img.src = url;
  });
}
