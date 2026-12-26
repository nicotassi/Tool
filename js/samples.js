// Batería grabada: lee los WAV y los adapta a la frecuencia del celu.
import { makeKit } from './sound.js';

// WAV mono de 16 bits, tal como los genera tools/make-samples.mjs.
export function parseWav(buffer) {
  const view = new DataView(buffer);
  const rate = view.getUint32(24, true);
  const out = new Float32Array(view.getUint32(40, true) / 2);
  for (let i = 0; i < out.length; i++) out[i] = view.getInt16(44 + i * 2, true) / 32767;
  return { rate, data: out };
}

// Interpolación cúbica. speed < 1 además baja la afinación.
export function resample(data, ratio) {
  if (ratio === 1) return data;
  const out = new Float32Array(Math.floor(data.length / ratio));
  const at = (i) => data[Math.max(0, Math.min(data.length - 1, i))];
  for (let n = 0; n < out.length; n++) {
    const pos = n * ratio, i = Math.floor(pos), f = pos - i;
    const a = at(i - 1), b = at(i), c = at(i + 1), d = at(i + 2);
    out[n] = b + 0.5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a)));
  }
  return out;
}

// read(archivo) devuelve un ArrayBuffer (con fetch en la app, del disco en las pruebas).
export async function loadRecordings(read) {
  const index = JSON.parse(new TextDecoder().decode(await read('index.json')));
  const entries = await Promise.all(Object.entries(index).map(async ([name, files]) =>
    [name, await Promise.all(files.map(async (f) => parseWav(await read(f))))]));
  return Object.fromEntries(entries);
}

export function recordedKit(recordings, sr) {
  const kit = makeKit(sr); // la cuenta de entrada y las negras siguen siendo sintéticas
  for (const [name, variants] of Object.entries(recordings)) {
    kit[name] = variants.map((v) => resample(v.data, v.rate / sr));
  }
  // Compresor sobre toda la batería, como en una mezcla de rock.
  kit.bus = { threshold: 0.26, ratio: 6, attack: 0.001, release: 0.09, makeup: 1.6 };
  // La intensidad se aplica después del compresor, para que no la empareje.
  kit.levels = [0.55, 0.7, 0.85, 0.95, 1];
  return kit;
}
