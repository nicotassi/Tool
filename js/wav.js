// Exportar el loop a un archivo WAV (mono, 16 bits).
import { PARTS, renderLoop } from './sound.js';
import { soften } from './transport.js';

const RATE = 44100;
const VOLUME = 0.55; // el mismo volumen general que al reproducir

// Devuelve una vuelta completa del loop, lista para repetir sin cortes.
export function loopSamples(pattern, settings, mutes, kit) {
  const r = renderLoop(pattern, settings, kit, RATE);
  const stems = PARTS.filter((p) => !mutes[p]).map((p) => r.stems[p]);
  // Sin negras no hace falta la segunda vuelta que se agrega en largos impares.
  const eighths = mutes.quarters ? r.period * r.cycle : r.eighths;
  const length = Math.round((eighths * 30 * RATE) / settings.bpm);
  const out = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    let v = 0;
    for (const s of stems) v += s[i];
    out[i] = soften(v * VOLUME);
  }
  return out;
}

export function encodeWav(samples, rate = RATE) {
  const view = new DataView(new ArrayBuffer(44 + samples.length * 2));
  const text = (at, s) => [...s].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  text(0, 'RIFF');
  view.setUint32(4, 36 + samples.length * 2, true);
  text(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, 'data');
  view.setUint32(40, samples.length * 2, true);
  samples.forEach((v, i) => {
    view.setInt16(44 + i * 2, Math.round(Math.max(-1, Math.min(1, v)) * 32767), true);
  });
  return new Uint8Array(view.buffer);
}

export const WAV_RATE = RATE;

export function fileName(name, pattern, bpm) {
  const base = name.trim() || 'renga ' + pattern.phrases.map((p) => p.join('+')).join(' ');
  const clean = base.replace(/[\\/:*?"<>|]+/g, '-').slice(0, 60);
  return `${clean} ${bpm}bpm.wav`;
}
