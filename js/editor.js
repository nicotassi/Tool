// Dibuja la grilla para pintar y convierte los toques en cambios del patrón.
import { sum, blockStarts } from './rhythm.js';
import { ROWS, SOFT, steps, toCells, toPattern } from './paint.js';

export function createEditor(root, { onPaint }) {
  let pattern = null;
  let cells = new Map();
  let layout = '';
  let elements = new Map(); // "instrumento:paso" -> casilla
  let columns = [];
  let playing = -1;
  let brush = null; // valor que se está pintando mientras el dedo sigue apoyado
  let touched = false;

  const paintCell = (el) => {
    const value = cells.get(el.dataset.key) ?? 0;
    el.classList.toggle('hit', value > 0);
    el.classList.toggle('soft', value === SOFT);
    el.setAttribute('aria-pressed', value > 0);
  };

  function build() {
    elements = new Map();
    columns = [];
    playing = -1;
    const total = steps(pattern);
    const starts = new Set();
    let base = 0;
    for (const blocks of pattern.phrases) {
      for (const s of blockStarts(blocks)) starts.add((base + s) * 2);
      base += sum(blocks);
    }
    const div = (className, text = '') => {
      const el = document.createElement('div');
      el.className = className;
      el.textContent = text;
      return el;
    };
    const column = (el, step) => {
      if (starts.has(step)) el.classList.add(step ? 'start' : 'one');
      else if (step % 2 === 0) el.classList.add('beat');
      (columns[step] ??= []).push(el);
      return el;
    };
    root.style.gridTemplateColumns = `var(--label) repeat(${total}, var(--cell))`;
    const out = [div('label ruler')];
    for (let s = 0; s < total; s++) out.push(column(div('ruler', s % 2 ? '·' : String(s / 2 + 1)), s));
    for (const [voice, name] of ROWS) {
      out.push(div('label', name));
      for (let s = 0; s < total; s++) {
        const el = column(document.createElement('button'), s);
        el.classList.add('cell');
        el.dataset.key = `${voice}:${s}`;
        el.setAttribute('aria-label', `${name}, paso ${s + 1}`);
        elements.set(el.dataset.key, el);
        out.push(el);
      }
    }
    root.replaceChildren(...out);
  }

  function show(next) {
    if (next === pattern) return;
    pattern = next;
    cells = toCells(pattern);
    const key = JSON.stringify(pattern.phrases);
    if (key !== layout) { layout = key; build(); }
    elements.forEach(paintCell);
  }

  function apply(el) {
    const key = el.dataset.key;
    if ((cells.get(key) ?? 0) === brush) return;
    if (brush) cells.set(key, brush); else cells.delete(key);
    paintCell(el);
    pattern = toPattern(pattern.phrases, cells);
    onPaint(pattern, { first: !touched, voice: brush ? key.split(':')[0] : null, soft: brush === SOFT });
    touched = true;
  }

  // Cada toque: vacío -> fuerte -> suave -> vacío.
  const nextValue = (el) => ((cells.get(el.dataset.key) ?? 0) + 1) % 3;
  const cellAt = (e) => {
    const el = document.elementFromPoint(e.clientX, e.clientY);
    return el?.classList.contains('cell') && root.contains(el) ? el : null;
  };
  const moving = () => root.classList.contains('moving');

  root.addEventListener('pointerdown', (e) => {
    const el = e.target.closest('.cell');
    if (!el || moving() || e.button > 0) return;
    e.preventDefault();
    brush = nextValue(el);
    touched = false;
    apply(el);
  });
  root.addEventListener('pointermove', (e) => {
    if (brush === null) return;
    const el = cellAt(e);
    if (el) apply(el);
  });
  for (const type of ['pointerup', 'pointercancel']) {
    window.addEventListener(type, () => { brush = null; });
  }
  // Con teclado (Enter o espacio sobre una casilla).
  root.addEventListener('click', (e) => {
    if (e.detail !== 0 || !e.target.classList.contains('cell')) return;
    brush = nextValue(e.target);
    touched = false;
    apply(e.target);
    brush = null;
  });

  return {
    show,
    highlight(step) {
      if (step === playing) return;
      for (const el of columns[playing] ?? []) el.classList.remove('now');
      for (const el of columns[step] ?? []) el.classList.add('now');
      playing = step;
    },
  };
}
