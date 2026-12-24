// Generación de ritmos. Todo se piensa en bloques de 2 y 3 corcheas.
// Un patrón es { phrases: [[3,2],[2,2,3]], hits: [{t, part, vel, lvl}] }
//   t   = posición en corcheas desde el 1 (puede ser .5 = semicorchea)
//   lvl = desde qué nivel de carga suena (0 simple, 1 media, 2 cargada)

export const LENGTHS = [5, 7, 9, 11, 12, 13, 15];
export const MIN_PHRASE = 2;
export const MAX_PHRASE = 32;

export const sum = (a) => a.reduce((x, y) => x + y, 0);
const pick = (rng, a) => a[Math.floor(rng() * a.length)];

// Todas las formas de armar n corcheas con bloques de 2 y 3.
export function compositions(n) {
  if (n === 0) return [[]];
  const out = [];
  for (const b of [2, 3]) {
    if (n >= b) for (const rest of compositions(n - b)) out.push([b, ...rest]);
  }
  return out;
}

export function randomBlocks(n, rng = Math.random) {
  if (!Number.isInteger(n) || n < MIN_PHRASE || n > MAX_PHRASE) {
    throw new RangeError('Largo de frase inválido: ' + n);
  }
  const all = compositions(n);
  const mixed = all.filter((c) => new Set(c).size > 1);
  // Preferimos mezclar 2 y 3: es lo que hace que renguee.
  return pick(rng, mixed.length && rng() < 0.92 ? mixed : all);
}

// "9 8 7", "9,8,7" o "9+8+7" -> [9, 8, 7]. Devuelve null si no se entiende.
export function parseLengths(text) {
  const parts = String(text).split(/[^0-9]+/).filter(Boolean).map(Number);
  const ok = parts.length >= 1 && parts.length <= 8 &&
    parts.every((n) => n >= MIN_PHRASE && n <= MAX_PHRASE);
  return ok ? parts : null;
}

export function blockStarts(blocks) {
  const starts = [];
  let t = 0;
  for (const b of blocks) { starts.push(t); t += b; }
  return starts;
}

// Dónde cae el redoblante: 1 o 2 arranques de bloque, nunca el 1.
function snareSpots(blocks, rng) {
  const starts = blockStarts(blocks);
  const len = sum(blocks);
  const candidates = starts.slice(1);
  if (!candidates.length) return [len - 1];
  // El primer acento fuerte suele caer cerca de la mitad de la frase.
  const byMiddle = [...candidates].sort((a, b) => Math.abs(a - len / 2) - Math.abs(b - len / 2));
  const first = rng() < 0.7 ? byMiddle[0] : pick(rng, candidates);
  const spots = [first];
  if (starts.length >= 4 && rng() < 0.6) {
    const others = candidates.filter((s) => Math.abs(s - first) >= 4);
    if (others.length) spots.push(pick(rng, others));
  }
  return spots.sort((a, b) => a - b);
}

export function generatePattern(phrases, rng = Math.random) {
  const hits = [];
  let base = 0;
  for (const blocks of phrases) {
    const len = sum(blocks);
    const starts = blockStarts(blocks);
    const snares = snareSpots(blocks, rng);
    const used = new Set();
    const add = (t, part, vel, lvl) => {
      const key = part + t;
      if (used.has(key)) return;
      used.add(key);
      hits.push({ t: base + t, part, vel, lvl });
    };

    // Hi-hat: todas las corcheas, acento en cada arranque.
    for (let i = 0; i < len; i++) {
      add(i, 'hat', i === 0 ? 1 : starts.includes(i) ? 0.75 : 0.38, 0);
      if (rng() < 0.22) add(i + 0.5, 'hat', 0.2, 2);
    }
    // Redoblante en los acentos fuertes; bombo en el resto de los arranques.
    for (const s of snares) add(s, 'snare', 0.95, 0);
    for (const s of starts) {
      if (!snares.includes(s)) add(s, 'kick', s === 0 ? 1 : 0.78, 0);
    }
    // Relleno: nunca pisa un arranque de bloque.
    for (let i = 1; i < len; i++) {
      if (starts.includes(i) || snares.includes(i)) continue;
      const r = rng();
      if (r < 0.14) add(i, 'kick', 0.55, 1);
      else if (r < 0.34) add(i, 'snare', 0.16, 1);
      else if (r < 0.5) add(i, 'kick', 0.5, 2);
      else if (r < 0.68) add(i, 'snare', 0.14, 2);
    }
    for (let i = 0; i < len; i++) {
      const r = rng();
      if (r < 0.1) add(i + 0.5, 'snare', 0.12, 2);
      else if (r < 0.16 && !snares.includes(i + 1)) add(i + 0.5, 'kick', 0.45, 2);
    }
    base += len;
  }
  hits.sort((a, b) => a.t - b.t);
  return { phrases: phrases.map((p) => [...p]), hits };
}

export const totalEighths = (pattern) => sum(pattern.phrases.map(sum));

export const describe = (pattern) =>
  pattern.phrases.map((p) => p.join('+')).join('  |  ');
