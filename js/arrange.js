// Decide qué instrumento toca cada golpe: estilo, variaciones y rellenos.
// El "groove" (dónde caen los golpes) no cambia: acá solo se orquesta.
import { sum, blockStarts, totalEighths } from './rhythm.js';

export const STYLES = ['clasico', 'ride', 'tribal'];
export const FILLS = [0, 4, 8];
const MAX_EIGHTHS = 192; // tope de memoria para loops con relleno

// Cada cuántas vueltas hay relleno (1 = sin relleno).
export function fillPeriod(pattern, fill) {
  if (!fill) return 1;
  return Math.max(1, Math.min(fill, Math.floor(MAX_EIGHTHS / totalEighths(pattern))));
}

// El loop tiene que cerrar también con las negras, que van cada 2 corcheas.
export function loopEighths(pattern, fill = 0) {
  const n = fillPeriod(pattern, fill) * totalEighths(pattern);
  return n % 2 ? n * 2 : n;
}

// El relleno ocupa los últimos bloques, hasta juntar al menos 4 corcheas.
export function fillStart(pattern) {
  const blocks = pattern.phrases[pattern.phrases.length - 1];
  let length = 0;
  for (let i = blocks.length - 1; i >= 0 && length < 4; i--) length += blocks[i];
  return totalEighths(pattern) - length;
}

// Variación leve de volumen, siempre igual para el mismo ritmo.
const human = (t) => 1 + 0.08 * Math.sin(t * 12.9898 + 1);

export function arrange(pattern, { density = 1, style = 'clasico', fill = 0 } = {}) {
  const cycle = totalEighths(pattern);
  const eighths = loopEighths(pattern, fill);
  const period = fillPeriod(pattern, fill);
  const hasFill = !!fill;
  const starts = new Set();
  const ends = new Set(); // última corchea de cada frase
  let base = 0;
  for (const blocks of pattern.phrases) {
    for (const s of blockStarts(blocks)) starts.add(base + s);
    base += sum(blocks);
    ends.add(base - 1);
  }

  const events = [];
  const add = (t, stem, voice, vel) => events.push({ t, stem, voice, vel });
  const from = fillStart(pattern);

  for (let c = 0; c < eighths / cycle; c++) {
    const offset = c * cycle;
    const filling = hasFill && c % period === period - 1;
    for (const h of pattern.hits) {
      if (h.lvl > density) continue;
      // Durante el relleno solo quedan el ritmo previo y los bombos de arranque.
      if (filling && h.t >= from && !(h.part === 'kick' && starts.has(h.t))) continue;
      const t = offset + h.t;
      const vel = h.vel * human(t);
      if (h.part !== 'hat') { add(t, h.part, h.part, vel); continue; }
      const start = starts.has(h.t);
      if (style === 'ride') {
        add(t, 'hat', start ? 'bell' : 'ride', start ? vel * 0.85 : vel * 1.1);
      } else if (style === 'tribal') {
        const voice = h.t === 0 ? 'tomLow' : start ? 'tomHigh' : 'tomMid';
        add(t, 'hat', voice, start ? vel * 0.9 : vel * 0.85);
      } else if (density >= 1 && ends.has(h.t) && !start) {
        add(t, 'hat', 'open', 0.5);
      } else {
        add(t, 'hat', 'hat', vel);
      }
    }
    if (filling) {
      const step = density ? 0.5 : 1;
      const span = cycle - from;
      for (let t = from; t < cycle; t += step) {
        const voice = ['tomHigh', 'tomMid', 'tomLow'][Math.floor(((t - from) / span) * 3)];
        const accent = starts.has(t) ? 0.9 : t % 1 ? 0.4 : 0.6;
        add(offset + t, 'snare', t === from ? 'snare' : voice, accent);
      }
      // El platillazo cae en el 1 siguiente (el final del loop es el principio).
      add((offset + cycle) % eighths, 'hat', 'crash', 0.8);
    }
  }
  return { events, eighths, cycle, period };
}
