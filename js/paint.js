// Batería pintada a mano: una grilla de instrumentos por semicorcheas.
// El patrón es { painted: true, phrases, hits: [{t, part, vel}] }, con t en corcheas.
import { sum, totalEighths } from './rhythm.js';
import { arrange } from './arrange.js';

export const ROWS = [
  ['crash', 'Crash'], ['china', 'China'], ['ride', 'Ride'], ['bell', 'Campana'],
  ['open', 'HH abierto'], ['half', 'HH medio'], ['hat', 'HH cerrado'],
  ['tomHigh', 'Tom 1'], ['tomMid', 'Tom 2'], ['tomLow', 'Tom piso'],
  ['snareHard', 'Rimshot'], ['snare', 'Redo'], ['rim', 'Aro'], ['kick', 'Bombo'],
];
export const ON = 1;
export const SOFT = 2;
export const MAX_PAINT = 48; // corcheas
const VELOCITY = { [ON]: 0.95, [SOFT]: 0.45 };

export const steps = (pattern) => totalEighths(pattern) * 2;

export const toCells = (pattern) =>
  new Map(pattern.hits.map((h) => [`${h.part}:${h.t * 2}`, h.vel < 0.7 ? SOFT : ON]));

export function toPattern(phrases, cells) {
  const total = sum(phrases.map(sum)) * 2;
  const hits = [];
  for (const [key, value] of cells) {
    const [part, step] = key.split(':');
    if (value && Number(step) < total) hits.push({ t: step / 2, part, vel: VELOCITY[value], lvl: 0 });
  }
  hits.sort((a, b) => a.t - b.t);
  return { painted: true, phrases: phrases.map((p) => [...p]), hits };
}

// Pasa a la grilla una vuelta del ritmo generado, tal como está sonando.
export function fromGenerated(pattern, settings) {
  const { events, cycle } = arrange(pattern, { ...settings, fill: 0 });
  const names = { kickSoft: 'kick', snareSoft: 'snare', wash: 'open' };
  const cells = new Map();
  for (const e of events) {
    if (e.t >= cycle) continue;
    const key = `${names[e.voice] ?? e.voice}:${Math.round(e.t * 2)}`;
    const value = e.voice === 'snareSoft' && e.vel < 0.6 || e.vel < 0.55 ? SOFT : ON;
    if (cells.get(key) !== ON) cells.set(key, value);
  }
  return toPattern(pattern.phrases, cells);
}

// Agregar o quitar un bloque al final. Devuelve null si no se puede.
export function addBlock(pattern, size) {
  if (totalEighths(pattern) + size > MAX_PAINT) return null;
  const phrases = pattern.phrases.map((p) => [...p]);
  phrases[phrases.length - 1].push(size);
  return toPattern(phrases, toCells(pattern));
}

export function removeBlock(pattern) {
  const phrases = pattern.phrases.map((p) => [...p]);
  phrases[phrases.length - 1].pop();
  if (!phrases[phrases.length - 1].length) phrases.pop();
  return phrases.length ? toPattern(phrases, toCells(pattern)) : null;
}
