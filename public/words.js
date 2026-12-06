// Turning a job's tokens into tappable words, and reading them aloud with each word lighting up.
import { esc, photoUrl, say } from '/shared.js';

export const picHtml = t => t.p ? `<img src="${photoUrl(t.p)}" alt="">` : t.e ? esc(t.e)
  : t.k === 'city' ? '📍' : t.k === 'place' ? '🏠' : t.k === 'engine' ? '🚂' : '';

// Plain text (for an instruction like "Charlie 27, ready to taxi.") into tokens.
export const plainTokens = text => String(text).split(/\s+/).filter(Boolean).flatMap(w => {
  const m = w.match(/^(.*?)([.,!?]?)$/);
  return [{ w: m[1] }, ...(m[2] ? [{ w: m[2], k: 'punct' }] : [])];
});

// Fills `into` with the words. Each token gets `at`, where it starts in the spoken text; returns that text.
export function showWords(into, words, { pictures = true } = {}) {
  let text = '';
  const parts = [];
  words.forEach((t, i) => {
    // A full stop or comma stays on the same line as the word before it.
    if (t.k === 'punct') { text += t.w; if (parts.length) parts[parts.length - 1] = parts.at(-1).replace(/<\/span>$/, esc(t.w) + '</span>'); return; }
    if (text) text += ' ';
    t.at = text.length; text += t.w;
    const pic = picHtml(t);
    parts.push(`<span class="nw">${t.k ? `<span class="w k ${t.k}" data-i="${i}">${pic ? `<span class="pic">${pic}</span>` : ''}${esc(t.w)}</span>`
                : `<span class="w" data-i="${i}">${esc(t.w)}</span>`}</span>`);
  });
  into.innerHTML = parts.join(' ');
  into.classList.toggle('nopics', !pictures);
  into.words = words;
  into.spoken = text;
  return text;
}

let reading = 0;   // bumps each time reading starts, so an old read stops lighting words
export const stopReading = () => { reading++; };

export async function readWords(into, opts = {}) {
  const my = ++reading, words = into.words;
  const marks = words.filter(t => t.at !== undefined);
  const light = i => into.querySelectorAll('.w').forEach(el => el.classList.toggle('reading', +el.dataset.i === i));
  await say(into.spoken, { ...opts, onWord: at => {
    if (my !== reading) return;
    const t = [...marks].reverse().find(m => m.at <= at);
    if (t) light(words.indexOf(t));
  } });
  if (my === reading) light(-1);
}

// Tapping a word says it (and shows its picture if pictures are off). Letter-car words are spelled out too.
export function tapWords(into) {
  into.addEventListener('click', e => {
    const el = e.target.closest('.w');
    let host = el?.parentElement;
    while (host && !host.words) host = host.parentElement;   // the words' own container (a pilot line, or the job)
    if (!host) return;
    reading++;
    const t = host.words[+el.dataset.i];
    el.classList.add('shown', 'reading');
    setTimeout(() => el.classList.remove('reading'), 900);
    say(t.k === 'word' ? `${t.w.toLowerCase()}. ${[...t.w].join(', ')}` : t.w, { rate: .8 });
  });
}
