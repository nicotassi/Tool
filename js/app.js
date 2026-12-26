import { LENGTHS, MAX_PHRASE, sum, randomBlocks, generatePattern, parseLengths, describe } from './rhythm.js';
import { PARTS, makeKit, renderLoop } from './sound.js';
import { Transport } from './transport.js';
import { INTENSITIES } from './arrange.js';
import { loadRecordings, recordedKit } from './samples.js';
import { fromGenerated, toPattern, addBlock, removeBlock } from './paint.js';
import { createEditor } from './editor.js';
import { loopSamples, encodeWav, fileName, WAV_RATE } from './wav.js';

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
  style: 'clasico',
  fill: 0,
  intensity: 2,
  drums: 'real', // 'real' (grabada) | 'synth'
  bpm: 100,
  density: 1,
  length: 'random', // 'random' | número | 'changing' | 'manual'
  changing: '9 8 7',
  draft: [[3, 2, 2]],
  mutes: { kick: false, snare: false, hat: false, quarters: true },
  delay: 0,
  pattern: null,
  double: 0,
  mode: 'gen', // 'gen' (la app genera) | 'paint' (pintar a mano)
  paint: toPattern([[3, 3, 2]], new Map()),
  ...read(SETTINGS, {}),
};
const history = [];
let transport = null;

const persist = () => write(SETTINGS, state);

const painting = () => state.mode === 'paint';
// El ritmo de la pestaña abierta: es el que suena, se guarda y se exporta.
const current = () => (painting() ? state.paint : state.pattern);

// ---------- Ritmos ----------

function phrasesFor(length) {
  if (length === 'manual') return state.draft.filter((p) => p.length);
  if (length === 'changing') return parseLengths(state.changing).map((n) => randomBlocks(n));
  const n = length === 'random' ? LENGTHS[Math.floor(Math.random() * LENGTHS.length)] : length;
  return [randomBlocks(n)];
}

let recordings = null; // la batería grabada, una vez cargada
let loading = true;
const kits = new Map();

function kitFor(drums, sr) {
  const real = drums === 'real' && recordings;
  const key = (real ? 'real' : 'synth') + sr;
  if (!kits.has(key)) kits.set(key, real ? recordedKit(recordings, sr) : makeKit(sr));
  return kits.get(key);
}

function render(pattern, settings = state) {
  const sr = transport.ctx.sampleRate;
  transport.kit = kitFor(settings.drums, sr);
  return { ...renderLoop(pattern, settings, transport.kit, sr), drums: settings.drums };
}

// Misma batería que estaba sonando, a la velocidad nueva.
const atNewSpeed = (r) => render(r.pattern, { ...r, bpm: state.bpm });

function changeSetting(key, value) {
  state[key] = value;
  if (transport?.playing) transport.queue(render(current()));
  persist();
  refresh();
}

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

// ---------- Pintar ----------

const undo = [];
let repaint = 0;

function setPaint(pattern, { remember = true } = {}) {
  if (remember) {
    undo.push(state.paint);
    if (undo.length > 100) undo.shift();
  }
  const sameShape = JSON.stringify(pattern.phrases) === JSON.stringify(state.paint.phrases);
  state.paint = pattern;
  persist();
  editor.show(pattern);
  refresh();
  if (!transport?.playing) return;
  clearTimeout(repaint);
  repaint = setTimeout(() => {
    if (!transport.playing) return;
    // Si cambió el largo (o está la cuenta), entra al empezar la vuelta.
    if (!sameShape || transport.countingIn) transport.queue(render(state.paint));
    // Si solo se pintó, suena ya, sin perder el lugar.
    else transport.retime((r) => (r.pattern.painted ? render(state.paint) : atNewSpeed(r)));
  }, 80);
}

const editor = createEditor($('grid'), {
  onPaint(pattern, { first, voice, soft }) {
    // Un trazo entero se deshace de una sola vez.
    setPaint(pattern, { remember: first });
    if (voice && !transport?.playing && !loading) {
      audio();
      const kit = kitFor(state.drums, transport.ctx.sampleRate);
      const sound = soft ? { kick: 'kickSoft', snare: 'snareSoft' }[voice] ?? voice : voice;
      transport.preview([].concat(kit[sound])[0], soft ? 0.5 : 1);
    }
  },
});

function setMode(mode) {
  if (state.mode === mode) return;
  state.mode = mode;
  document.body.dataset.mode = mode;
  if (transport?.playing) transport.queue(render(current()));
  persist();
  refresh();
}

// ---------- Audio ----------

function audio() {
  if (!transport) {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    // En iPhone esto hace que suene aunque esté puesto el modo silencio.
    if (navigator.audioSession) navigator.audioSession.type = 'playback';
    const ctx = new Ctx({ latencyHint: 'interactive' });
    transport = new Transport(ctx, kitFor(state.drums, ctx.sampleRate));
    for (const [part, muted] of Object.entries(state.mutes)) transport.setMute(part, muted);
  }
  if (transport.ctx.state !== 'running') transport.ctx.resume();
  return transport;
}

function togglePlay() {
  if (loading) return;
  audio();
  if (transport.playing) transport.stop();
  else transport.play(render(current()));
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
  setBpm.timer = setTimeout(() => transport?.retime(atNewSpeed), 90);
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
  let shown = current();
  let cell = null, dot = 0, count = 0, turn = '', outdated = false, step = -1;
  if (transport?.playing) {
    const ctx = transport.ctx;
    const latency = ctx.outputLatency || ctx.baseLatency || 0;
    const pos = transport.position(ctx.currentTime - latency - state.delay / 1000);
    const r = pos.render;
    shown = r.pattern;
    outdated = r.drums !== state.drums || (!shown.painted && ['density', 'style', 'fill', 'intensity', 'double']
      .some((key) => r[key] !== state[key]));
    if (shown !== drawn) drawBlocks(shown);
    if (pos.count) count = pos.count;
    else {
      const t = pos.eighth % cells[cells.length - 1].end;
      cell = cells.find((c) => t >= c.start && t < c.end);
      dot = cell ? Math.floor(t - cell.start) : 0;
      if (shown.painted) step = Math.floor(t * 2);
      if (r.fill && r.period > 1) {
        const n = (Math.floor(pos.eighth / r.cycle) % r.period) + 1;
        turn = n === r.period ? `Vuelta ${n} de ${r.period} · ¡relleno!` : `Vuelta ${n} de ${r.period}`;
      }
    }
  } else if (shown !== drawn) drawBlocks(shown);
  light(cell, dot);
  editor.highlight(step);
  $('count').hidden = !count;
  if (count) $('count').textContent = count;
  let message = turn;
  const next = current();
  // Cambios chicos al pintar entran solos: no hace falta avisar.
  const waiting = shown !== next && !(shown.painted && next.painted &&
    JSON.stringify(shown.phrases) === JSON.stringify(next.phrases));
  if (waiting) message = `Sigue: ${describe(next)} (entra al terminar)`;
  else if (outdated) message = 'El cambio entra al terminar la frase';
  $('next').hidden = !message;
  if ($('next').textContent !== message) $('next').textContent = message;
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
    chip(label, state.density === level, () => changeSetting('density', level))));
  document.body.dataset.mode = state.mode;
  $('tabGen').setAttribute('aria-pressed', !painting());
  $('tabPaint').setAttribute('aria-pressed', painting());
  $('removeBlock').disabled = state.paint.phrases.flat().length < 2;
  $('add2Paint').disabled = !addBlock(state.paint, 2);
  $('add3Paint').disabled = !addBlock(state.paint, 3);
  $('double').replaceChildren(...[['No', 0], ['Corcheas', 1], ['Semicorcheas', 2]]
    .map(([label, value]) => chip(label, state.double === value, () => changeSetting('double', value))));
  $('drums').replaceChildren(...[['Grabada', 'real'], ['Electrónica', 'synth']]
    .map(([label, value]) => chip(label, state.drums === value, () => changeSetting('drums', value))));
  $('intensity').replaceChildren(...INTENSITIES.map(({ name }, level) =>
    chip(name, state.intensity === level, () => changeSetting('intensity', level))));
  $('style').replaceChildren(...[['Hi-hat', 'clasico'], ['Ride', 'ride'], ['Toms (tribal)', 'tribal']]
    .map(([label, value]) => chip(label, state.style === value, () => changeSetting('style', value))));
  $('fill').replaceChildren(...[['Sin relleno', 0], ['Cada 4', 4], ['Cada 8', 8]]
    .map(([label, value]) => chip(label, state.fill === value, () => changeSetting('fill', value))));
  const parts = [['Bombo', 'kick'], ['Redoblante', 'snare'], ['Platos / toms', 'hat'], ['Negras encima', 'quarters']];
  $('parts').replaceChildren(...parts.map(([label, part]) =>
    chip(label, !state.mutes[part], () => {
      state.mutes[part] = !state.mutes[part];
      transport?.setMute(part, state.mutes[part]);
      persist();
      refresh();
    })));

  const playing = !!transport?.playing;
  $('play').disabled = loading;
  $('play').classList.toggle('playing', playing);
  $('play').innerHTML = playing ? '■<small>Parar</small>' : '▶<small>Tocar</small>';
  $('back').disabled = !(painting() ? undo : history).length;
  $('back').innerHTML = painting() ? '⟲<small>Deshacer</small>' : '⟲<small>Anterior</small>';
  $('another').disabled = painting();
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
    detail.textContent = `${item.pattern.painted ? 'Pintado · ' : ''}${describe(item.pattern)} · ${item.bpm}`;
    load.append(detail);
    load.addEventListener('click', () => {
      state.double = item.double ?? 0;
      state.density = item.density;
      state.style = item.style ?? 'clasico';
      state.fill = item.fill ?? 0;
      state.intensity = item.intensity ?? 2;
      setBpmQuiet(item.bpm);
      // Entra, con su velocidad, al terminar la frase.
      if (item.pattern.painted) {
        state.mode = 'paint';
        setPaint(item.pattern);
        if (transport?.playing) transport.queue(render(state.paint));
        clearTimeout(repaint);
      } else {
        state.mode = 'gen';
        setPattern(item.pattern);
      }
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
  const { bpm, density, style, fill, intensity, double } = state;
  const entry = { name, pattern: current(), bpm, density, style, fill, intensity, double };
  const i = list.findIndex((x) => x.name === name);
  if (i >= 0 && !confirm(`Ya hay un "${name}". ¿Lo reemplazo?`)) return;
  if (i >= 0) list[i] = entry; else list.unshift(entry);
  $('status').textContent = write(SAVED, list)
    ? `Guardado: ${name}`
    : 'No se pudo guardar: el navegador no deja usar la memoria (¿modo incógnito?).';
  $('name').value = '';
  drawSaved();
}

// ---------- Exportar ----------

function wavFile() {
  const name = fileName($('name').value, current(), state.bpm);
  if (PARTS.every((p) => state.mutes[p])) {
    $('status').textContent = $('exportStatus').textContent = 'Está todo apagado: prendé algún instrumento.';
    return null;
  }
  const kit = kitFor(state.drums, WAV_RATE);
  const bytes = encodeWav(loopSamples(current(), state, state.mutes, kit));
  return new File([bytes], name, { type: 'audio/wav' });
}

function download() {
  const file = wavFile();
  if (!file) return;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  $('exportStatus').textContent = `Descargado: ${file.name}`;
}

async function share() {
  const file = wavFile();
  if (!file) return;
  try {
    await navigator.share({ files: [file] });
    $('exportStatus').textContent = '';
  } catch (e) {
    if (e.name !== 'AbortError') $('exportStatus').textContent = 'No se pudo compartir. Probá con Descargar.';
  }
}

$('download').addEventListener('click', download);
$('share').addEventListener('click', share);
// Compartir solo aparece si el celu puede mandar archivos de audio.
$('share').hidden = !navigator.canShare?.({ files: [new File([], 'a.wav', { type: 'audio/wav' })] });

// ---------- Arranque ----------

$('play').addEventListener('click', togglePlay);
$('redrum').addEventListener('click', () => setPattern(generatePattern(state.pattern.phrases)));

// Marcar la velocidad tocando al pulso.
let taps = [];
$('tap').addEventListener('pointerdown', (e) => {
  if (taps.length && e.timeStamp - taps[taps.length - 1] > 2000) taps = [];
  taps = [...taps, e.timeStamp].slice(-5);
  if (taps.length > 1) setBpm((60000 * (taps.length - 1)) / (taps[taps.length - 1] - taps[0]));
});

// Pedal Bluetooth o teclado.
const KEYS = {
  ' ': 'play', Enter: 'play',
  ArrowRight: 'another', PageDown: 'another',
  ArrowLeft: 'back', PageUp: 'back',
};
document.addEventListener('keydown', (e) => {
  const id = KEYS[e.key];
  if (!id || e.repeat || e.target.matches('input, summary')) return;
  e.preventDefault();
  $(id).click();
});
$('another').addEventListener('click', another);
$('back').addEventListener('click', () => {
  if (painting()) {
    if (undo.length) setPaint(undo.pop(), { remember: false });
  } else if (history.length) setPattern(history.pop(), { remember: false });
});
$('tabGen').addEventListener('click', () => setMode('gen'));
$('tabPaint').addEventListener('click', () => setMode('paint'));
$('add2Paint').addEventListener('click', () => setPaint(addBlock(state.paint, 2)));
$('add3Paint').addEventListener('click', () => setPaint(addBlock(state.paint, 3)));
$('removeBlock').addEventListener('click', () => setPaint(removeBlock(state.paint)));
$('clearPaint').addEventListener('click', () => setPaint(toPattern(state.paint.phrases, new Map())));
$('copyPaint').addEventListener('click', () => setPaint(fromGenerated(state.pattern, state)));
$('brush').addEventListener('click', () => {
  const moving = $('grid').classList.toggle('moving');
  $('brush').textContent = moving ? '✋ Moviendo' : '✏️ Pintando';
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
editor.show(state.paint);
refresh();
drawSaved();
requestAnimationFrame(frame);

loadRecordings(async (file) => {
  const response = await fetch('samples/' + file);
  if (!response.ok) throw new Error(file);
  return response.arrayBuffer();
}).then((loaded) => { recordings = loaded; })
  .catch(() => { $('status').textContent = 'No se pudo cargar la batería grabada: suena la electrónica.'; })
  .finally(() => { loading = false; refresh(); });

if ('serviceWorker' in navigator) {
  // Cuando llega una versión nueva, recargo si no está sonando.
  const updating = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (updating && !transport?.playing) location.reload();
  });
  navigator.serviceWorker.register('sw.js').catch(() => {
    $('status').textContent = 'No se pudo preparar el modo sin internet.';
  });
}
