// Sonidos de batería generados por código y mezcla del loop.
// Cada loop se arma entero en memoria, con cada golpe en su muestra exacta,
// y el celu lo repite solo. Así la pantalla no puede atrasar el ritmo.
import { totalEighths } from './rhythm.js';

export const PARTS = ['kick', 'snare', 'hat', 'quarters'];

function noise(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 2147483648 - 1;
  };
}

function voice(sr, seconds, fn) {
  const out = new Float32Array(Math.round(sr * seconds));
  const fade = Math.round(sr * 0.005);
  for (let i = 0; i < out.length; i++) {
    out[i] = fn(i / sr) * Math.min(1, (out.length - i) / fade);
  }
  return out;
}

export function makeKit(sr) {
  const TAU = Math.PI * 2;
  const n1 = noise(1), n2 = noise(2), n3 = noise(3);
  let phase = 0;
  const kick = voice(sr, 0.28, (t) => {
    phase += (TAU * (48 + 110 * Math.exp(-t * 32))) / sr;
    return Math.sin(phase) * Math.exp(-t * 13) * 0.85 + n1() * Math.exp(-t * 400) * 0.2;
  });
  let prev = 0;
  const snare = voice(sr, 0.2, (t) => {
    const n = n2();
    const hp = n - prev * 0.6;
    prev = n;
    return hp * Math.exp(-t * 24) * 0.34 +
      (Math.sin(TAU * 185 * t) + 0.5 * Math.sin(TAU * 330 * t)) * Math.exp(-t * 30) * 0.28;
  });
  let a = 0, b = 0;
  const hat = voice(sr, 0.07, (t) => {
    const n = n3();
    const hp = (n - 2 * a + b) * 0.25; // filtro pasa altos
    b = a; a = n;
    return hp * Math.exp(-t * 70) * 0.42;
  });
  const quarters = voice(sr, 0.09, (t) =>
    (Math.sin(TAU * 880 * t) + 0.4 * Math.sin(TAU * 1320 * t)) * Math.exp(-t * 55) * 0.22);
  const click = voice(sr, 0.06, (t) => Math.sin(TAU * 1600 * t) * Math.exp(-t * 60) * 0.5);
  return { kick, snare, hat, quarters, click };
}

// Las negras van cada 2 corcheas. Si el ciclo es impar hacen falta 2 vueltas
// para que todo vuelva a coincidir.
export const loopEighths = (pattern) => {
  const n = totalEighths(pattern);
  return n % 2 ? n * 2 : n;
};

function mix(out, sample, at, gain) {
  const len = out.length;
  for (let i = 0; i < sample.length; i++) out[(at + i) % len] += sample[i] * gain;
}

// bpm = negras por minuto.
export function renderLoop(pattern, { bpm, density }, kit, sr) {
  const eighth = 30 / bpm;
  const cycle = totalEighths(pattern);
  const eighths = loopEighths(pattern);
  const length = Math.round(eighths * eighth * sr);
  const stems = Object.fromEntries(PARTS.map((p) => [p, new Float32Array(length)]));
  const at = (t) => Math.round((t / eighths) * length);
  for (let base = 0; base < eighths; base += cycle) {
    for (const h of pattern.hits) {
      if (h.lvl <= density) mix(stems[h.part], kit[h.part], at(base + h.t), h.vel);
    }
  }
  for (let t = 0; t < eighths; t += 2) mix(stems.quarters, kit.quarters, at(t), 1);
  return { stems, length, sampleRate: sr, duration: length / sr, eighths, pattern, bpm, density };
}

// Cuenta de entrada: 4 negras.
export function renderCountIn(bpm, kit, sr) {
  const quarter = 60 / bpm;
  const out = new Float32Array(Math.round(4 * quarter * sr));
  for (let i = 0; i < 4; i++) {
    mix(out, kit.click, Math.round((i * out.length) / 4), i === 0 ? 1 : 0.7);
  }
  return out;
}
