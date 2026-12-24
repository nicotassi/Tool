import { LENGTHS, MAX_PHRASE, sum, randomBlocks, generatePattern, parseLengths, describe } from './rhythm.js';
import { makeKit, renderLoop } from './sound.js';
import { Transport } from './transport.js';

const $ = (id) => document.getElementById(id);
const SETTINGS = 'renga.settings';
const SAVED = 'renga.saved';

function read(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
}
function write(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; }
}

const state = {
  bpm: 100,
  density: 1,
  length: 'random', // 'random' | número | 'changing' | 'manual'
  changing: '9 8 7',
  draft: [[3, 2, 2]],
  mutes: { kick: false, snare: false, hat: false, quarters: true },
  delay: 0,
  pattern: null,
  ...read(SETTINGS, {}),
};
const history = [];
let transport = null;

const persist = () => write(SETTINGS, state);

// ---------- Ritmos ----------

function phrasesFor(length) {
  if (length === 'manual') return state.draft.filter((p) => p.length);
  if (length === 'changing') return parseLengths(state.changing).map((n) => randomBlocks(n));
  const n = length === 'random' ? LENGTHS[Math.floor(Math.random() * LENGTHS.length)] : length;
  return [randomBlocks(n)];
}

const render = (pattern) =>
  renderLoop(pattern, state, transport.kit, transport.ctx.sampleRate);

function setPattern(pattern, { remember = true } = {}) {
  if (remember && state.pattern) {
    history.push(state.pattern);
    if (history.length > 50) history.shift();
  }
  state.pattern = pattern;
  if (transport?.playing) transport.queue(render(pattern));
  persist();
  refresh();
}

const another = () => setPattern(generatePattern(phrasesFor(state.length)));

// ---------- Audio ----------

function audio() {
  if (!transport) {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    // En iPhone esto hace que suene aunque esté puesto el modo silencio.
    if (navigator.audioSession) navigator.audioSession.type = 'playback';
    const ctx = new Ctx({ latencyHint: 'interactive' });
    transport = new Transport(ctx, makeKit(ctx.sampleRate));
    for (const [part, muted] of Object.entries(state.mutes)) transport.setMute(part, muted);
  }
  if (transport.ctx.state !== 'running') transport.ctx.resume();
  return transport;
}

function togglePlay() {
  audio();
  if (transport.playing) transport.stop();
  else transport.play(render(state.pattern));
  keepAwake();
  refresh();
}

function setBpm(value) {
  state.bpm = Math.min(220, Math.max(40, Math.round(value)));
  $('bpm').value = state.bpm;
  $('bpmOut').textContent = state.bpm;
  persist();
  clearTimeout(setBpm.timer);
  // Espero un instante para no rearmar el loop en cada pixel del deslizador.
  setBpm.timer = setTimeout(() => transport?.retime((r) => render(r.pattern)), 90);
}

// ---------- Pantalla que no se apaga ----------

let lock = null;
async function keepAwake() {
  if (!('wakeLock' in navigator)) {
    $('status').textContent = 'Este navegador no permite mantener la pantalla prendida. Subí el tiempo de apagado en los ajustes del celu.';
    return;
  }
  if (lock || document.visibilityState !== 'visible') return;
  try {
    lock = await navigator.wakeLock.request('screen');
    lock.addEventListener('release', () => { lock = null; });
  } catch { /* batería baja u otra restricción: se reintenta al próximo toque */ }
}
document.addEventListener('pointerdown', keepAwake);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  keepAwake();
  if (transport?.playing) transport.ctx.resume();
});

// ---------- Dibujo ----------

let drawn = null;
let cells = [];

function drawBlocks(pattern) {
  drawn = pattern;
  cells = [];
  const box = $('blocks');
  box.textContent = '';
  box.classList.toggle('many', pattern.phrases.length > 1);
  const widest = Math.max(...pattern.phrases.map(sum));
  let t = 0;
  pattern.phrases.forEach((blocks, p) => {
    const row = document.createElement('div');
    row.className = 'phrase';
    row.style.width = (sum(blocks) / widest) * 100 + '%';
    blocks.forEach((size, b) => {
      const el = document.createElement('div');
      el.className = 'block' + (p === 0 && b === 0 ? ' one' : '');
      el.style.flex = `${size} 1 0`;
      el.innerHTML = `<b>${size}</b><span class="dots">${'<i></i>'.repeat(size)}</span>`;
      row.append(el);
      cells.push({ start: t, end: t + size, el, dots: [...el.querySelectorAll('i')] });
      t += size;
    });
    box.append(row);
  });
  const lengths = pattern.phrases.map(sum);
  $('info').textContent = lengths.length > 1
    ? `${lengths.join(' → ')} corcheas, y vuelve a empezar`
    : `${lengths[0]} corcheas · ${describe(pattern)}`;
}

let lit = null;
function light(cell, dot) {
  const key = cell ? cell.start + ':' + dot : null;
  if (lit === key && (!cell || cell.el.classList.contains('on'))) return;
  lit = key;
  for (const c of cells) {
    c.el.classList.toggle('on', c === cell);
    c.dots.forEach((d, i) => d.classList.toggle('on', c === cell && i === dot));
  }
  if (cell) cell.el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

function frame() {
  let shown = state.pattern;
  let cell = null, dot = 0, count = 0;
  if (transport?.playing) {
    const ctx = transport.ctx;
    const latency = ctx.outputLatency || ctx.baseLatency || 0;
    const pos = transport.position(ctx.currentTime - latency - state.delay / 1000);
    shown = pos.render.pattern;
    if (shown !== drawn) drawBlocks(shown);
    if (pos.count) count = pos.count;
    else {
      const t = pos.eighth % cells[cells.length - 1].end;
      cell = cells.find((c) => t >= c.start && t < c.end);
      dot = cell ? Math.floor(t - cell.start) : 0;
    }
  } else if (shown !== drawn) drawBlocks(shown);
  light(cell, dot);
  $('count').hidden = !count;
  if (count) $('count').textContent = count;
  const waiting = shown !== state.pattern;
  $('next').hidden = !waiting;
  if (waiting) $('next').textContent = `Sigue: ${describe(state.pattern)} (entra al terminar)`;
  requestAnimationFrame(frame);
}

// ---------- Controles ----------

function chip(label, pressed, onClick) {
  const b = document.createElement('button');
  b.textContent = label;
  b.setAttribute('aria-pressed', pressed);
  b.addEventListener('click', onClick);
  return b;
}

function chooseLength(value) {
  state.length = value;
  persist();
  // En "Mis bloques" esperamos a que toques "Usar estos bloques".
  if (value !== 'manual') another();
  else refresh();
}

function refresh() {
  const options = [['Sorpresa', 'random'], ...LENGTHS.map((n) => [String(n), n]),
    ['Cambiante', 'changing'], ['Mis bloques', 'manual']];
  $('lengths').replaceChildren(...options.map(([label, value]) =>
    chip(label, state.length === value, () => chooseLength(value))));
  $('changingBox').hidden = state.length !== 'changing';
  $('manualBox').hidden = state.length !== 'manual';
  $('draft').textContent = state.draft.map((p) => p.join(' + ') || '…').join('  |  ');
  const last = state.draft[state.draft.length - 1];
  $('add2').disabled = sum(last) + 2 > MAX_PHRASE;
  $('add3').disabled = sum(last) + 3 > MAX_PHRASE;
  $('addPhrase').disabled = !last.length || state.draft.length >= 8;
  $('useDraft').disabled = !state.draft.some((p) => p.length);

  $('density').replaceChildren(...['Simple', 'Media', 'Cargada'].map((label, level) =>
    chip(label, state.density === level, () => {
      state.density = level;
      if (transport?.playing) transport.queue(render(state.pattern));
      persist();
      refresh();
    })));
  const parts = [['Bombo', 'kick'], ['Redoblante', 'snare'], ['Hi-hat', 'hat'], ['Negras encima', 'quarters']];
  $('parts').replaceChildren(...parts.map(([label, part]) =>
    chip(label, !state.mutes[part], () => {
      state.mutes[part] = !state.mutes[part];
      transport?.setMute(part, state.mutes[part]);
      persist();
      refresh();
    })));

  const playing = !!transport?.playing;
  $('play').classList.toggle('playing', playing);
  $('play').innerHTML = playing ? '■<small>Parar</small>' : '▶<small>Tocar</small>';
  $('back').disabled = !history.length;
}

function editDraft(change) {
  change(state.draft);
  persist();
  refresh();
}

// ---------- Guardados ----------

function drawSaved() {
  const list = read(SAVED, []);
  $('saved').replaceChildren(...list.map((item, i) => {
    const li = document.createElement('li');
    const load = document.createElement('button');
    load.className = 'load';
    load.textContent = item.name;
    const detail = document.createElement('small');
    detail.textContent = `${describe(item.pattern)} · ${item.bpm}`;
    load.append(detail);
    load.addEventListener('click', () => {
      state.density = item.density;
      setBpmQuiet(item.bpm);
      setPattern(item.pattern); // entra, con su velocidad, al terminar la frase
      $('name').value = item.name;
    });
    const del = document.createElement('button');
    del.textContent = '✕';
    del.setAttribute('aria-label', 'Borrar ' + item.name);
    del.addEventListener('click', () => {
      if (!confirm(`¿Borrar "${item.name}"?`)) return;
      list.splice(i, 1);
      write(SAVED, list);
      drawSaved();
    });
    li.append(load, del);
    return li;
  }));
}

// Al cargar un guardado, la velocidad se aplica junto con el cambio de ritmo.
function setBpmQuiet(bpm) {
  clearTimeout(setBpm.timer);
  state.bpm = bpm;
  $('bpm').value = bpm;
  $('bpmOut').textContent = bpm;
}

function save() {
  const list = read(SAVED, []);
  const name = $('name').value.trim() || `Ritmo ${list.length + 1}`;
  const entry = { name, pattern: state.pattern, bpm: state.bpm, density: state.density };
  const i = list.findIndex((x) => x.name === name);
  if (i >= 0 && !confirm(`Ya hay un "${name}". ¿Lo reemplazo?`)) return;
  if (i >= 0) list[i] = entry; else list.unshift(entry);
  $('status').textContent = write(SAVED, list)
    ? `Guardado: ${name}`
    : 'No se pudo guardar: el navegador no deja usar la memoria (¿modo incógnito?).';
  $('name').value = '';
  drawSaved();
}

// ---------- Arranque ----------

$('play').addEventListener('click', togglePlay);
$('another').addEventListener('click', another);
$('back').addEventListener('click', () => {
  if (history.length) setPattern(history.pop(), { remember: false });
});
$('bpm').addEventListener('input', (e) => setBpm(Number(e.target.value)));
$('slower').addEventListener('click', () => setBpm(state.bpm - 2));
$('faster').addEventListener('click', () => setBpm(state.bpm + 2));
$('changing').value = state.changing;
$('changingApply').addEventListener('click', () => {
  const ok = parseLengths($('changing').value);
  $('changingError').hidden = !!ok;
  if (!ok) return;
  state.changing = ok.join(' ');
  $('changing').value = state.changing;
  another();
});
$('add2').addEventListener('click', () => editDraft((d) => d[d.length - 1].push(2)));
$('add3').addEventListener('click', () => editDraft((d) => d[d.length - 1].push(3)));
$('addPhrase').addEventListener('click', () => editDraft((d) => d.push([])));
$('erase').addEventListener('click', () => editDraft((d) => {
  const last = d[d.length - 1];
  if (last.length) last.pop(); else if (d.length > 1) d.pop();
}));
$('useDraft').addEventListener('click', another);
$('save').addEventListener('click', save);
$('delay').value = state.delay;
$('delayOut').textContent = state.delay + ' ms';
$('delay').addEventListener('input', (e) => {
  state.delay = Number(e.target.value);
  $('delayOut').textContent = state.delay + ' ms';
  persist();
});

if (!state.pattern) state.pattern = generatePattern([[3, 2, 2, 2, 3]]);
setBpmQuiet(state.bpm);
refresh();
drawSaved();
requestAnimationFrame(frame);

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch(() => {
    $('status').textContent = 'No se pudo preparar el modo sin internet.';
  });
}
