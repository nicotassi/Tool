// Prepara la batería grabada a partir de CrocellKit (DrumGizmo.org, CC BY 4.0),
// versión estéreo mezclada: https://drumgizmo.org/wiki/doku.php?id=kits:crocellkit
// Uso: node tools/make-samples.mjs RUTA/CrocellKit_Stereo_MIX
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { encodeWav } from '../js/wav.js';

const RATE = 44100;
const src = process.argv[2];
if (!src) throw new Error('Falta la carpeta del kit');

const peakOf = (a) => a.reduce((m, v) => Math.max(m, Math.abs(v)), 0);

// Los golpes de un instrumento, ordenados del más suave al más fuerte.
function layers(instrument) {
  const xml = readFileSync(`${src}/${instrument}/${instrument}.xml`, 'utf8');
  return [...xml.matchAll(/<sample [^>]*power="([^"]+)"[\s\S]*?file="([^"]+)"/g)]
    .map(([, power, file]) => ({ power: Number(power), file: `${src}/${instrument}/${file}` }))
    .sort((a, b) => a.power - b.power);
}

// Carga un golpe en mono, ya ecualizado.
function load(file, eq) {
  const raw = execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-af', `pan=mono|c0=0.5*c0+0.5*c1,${eq}`,
    '-ar', String(RATE), '-f', 'f32le', '-'], { maxBuffer: 1 << 28 });
  return new Float32Array(raw.buffer, raw.byteOffset, raw.length / 4).slice();
}

// Refuerzos sintéticos que se suman a la grabación, como el "trigger" del metal.
function noise(seed) {
  let s = seed;
  return () => ((s = (s * 48271) % 2147483647) / 1073741823.5) - 1;
}
const n = noise(99);
let last = 0;
const hiss = () => { const x = n(); const y = x - last; last = x; return y / 2; };
const TAU = Math.PI * 2;
const CLICK = (t) => hiss() * Math.exp(-t * 420) * 0.8 + Math.sin(TAU * 3600 * t) * Math.exp(-t * 500) * 0.35 +
  Math.sin(TAU * 55 * t) * Math.exp(-t * 22) * 0.45;
const CRACK = (t) => hiss() * Math.exp(-t * 20) * 0.45 + Math.sin(TAU * 205 * t) * Math.exp(-t * 28) * 0.45;
const ATTACK = (t) => hiss() * Math.exp(-t * 220) * 0.4;

// Sala: rebotes cortos que agrandan el golpe.
function room(a, amount) {
  const dry = a.slice();
  for (const [delay, gain] of [[0.019, 1], [0.031, 0.8], [0.047, 0.65], [0.067, 0.5], [0.089, 0.38], [0.113, 0.26]]) {
    const d = Math.round(delay * RATE);
    for (let i = 0; i + d < a.length; i++) a[i + d] += dry[i] * gain * amount;
  }
  return a;
}

// Recorta el silencio inicial, refuerza, satura (achata picos y engorda el cuerpo) y apaga la cola.
function shape(a, { seconds, drive, layer, air = 0 }) {
  const peak = peakOf(a);
  const onset = a.findIndex((v) => Math.abs(v) > peak * 0.08);
  const start = Math.max(0, onset - 44);
  const out = new Float32Array(Math.round(seconds * RATE));
  for (let i = 0; i < out.length && start + i < a.length; i++) {
    const t = Math.max(0, i - 44) / RATE;
    const x = a[start + i] / peak + (layer && i >= 44 ? layer(t) : 0);
    out[i] = Math.tanh(drive * x) / Math.tanh(drive);
    if (i < 22 && start) out[i] *= i / 22;
  }
  if (air) room(out, air);
  const fade = Math.round(out.length * 0.3);
  for (let i = 0; i < fade; i++) out[out.length - 1 - i] *= (i / fade) ** 2;
  const max = peakOf(out);
  return out.map((v) => v / max);
}

const eq = (...bands) => bands.map(([f, gain, q = 1]) => `equalizer=f=${f}:width_type=q:w=${q}:g=${gain}`);
const chain = (highpass, ...bands) => [`highpass=f=${highpass}`, ...eq(...bands)].join(',');

const KICK = chain(35, [60, 5], [120, -2], [400, -11, 0.8], [3800, 11, 0.9], [8000, 4]);
const SNARE = chain(110, [210, 5], [600, -6], [2500, 3], [5000, 6, 0.7], [9000, 4]);
const TOM = chain(60, [100, 4], [450, -10, 0.8], [4500, 9, 0.8]);
const CYMBAL = chain(450, [2500, -3], [7000, 2], [11000, 5, 0.7]);

// nombre: instrumento(s), qué tan fuerte (0 = lo más suave, 1 = lo más fuerte),
// duración, volumen máximo, ecualización, saturación, refuerzo y sala.
const VOICES = {
  kick: { from: ['KDrumR', 'KDrumL'], power: 0.95, seconds: 0.26, peak: 0.98, eq: KICK, drive: 4, layer: CLICK },
  kickSoft: { from: ['KDrumR', 'KDrumL'], power: 0.55, seconds: 0.3, peak: 0.7, eq: KICK, drive: 2 },
  snare: { from: ['SnareRimShot'], power: 0.6, seconds: 0.6, peak: 0.92, eq: SNARE, drive: 3.8, layer: CRACK, air: 0.17 },
  snareSoft: { from: ['Snare'], power: 0.45, seconds: 0.4, peak: 0.55, eq: SNARE, drive: 1.8, air: 0.08 },
  snareHard: { from: ['SnareRimShot'], power: 0.95, seconds: 0.75, peak: 0.98, eq: SNARE, drive: 4.5, layer: CRACK, air: 0.22 },
  rim: { from: ['SnareRim'], power: 0.6, seconds: 0.25, peak: 0.55, eq: chain(200, [1800, 2], [500, -3]), drive: 1.5 },
  hat: { from: ['HihatClosed'], power: 0.65, seconds: 0.2, peak: 0.36, eq: CYMBAL, drive: 2 },
  half: { from: ['HihatSemiOpen'], power: 0.75, seconds: 0.55, peak: 0.4, eq: CYMBAL, drive: 2.4 },
  open: { from: ['HihatOpen'], power: 0.65, seconds: 0.85, peak: 0.4, eq: CYMBAL, drive: 2.4 },
  wash: { from: ['HihatOpen'], power: 0.95, seconds: 1.2, peak: 0.45, eq: CYMBAL, drive: 3 },
  ride: { from: ['RideR'], power: 0.65, seconds: 1.4, peak: 0.36, eq: CYMBAL, drive: 1.8 },
  bell: { from: ['RideRBell'], power: 0.9, seconds: 1.4, peak: 0.46, eq: CYMBAL, drive: 2 },
  crash: { from: ['CrashL', 'CrashR'], power: 0.97, seconds: 2.4, peak: 0.6, eq: CYMBAL, drive: 2.5 },
  china: { from: ['ChinaL', 'ChinaR'], power: 0.97, seconds: 1.3, peak: 0.55, eq: CYMBAL, drive: 2.8 },
  tomHigh: { from: ['Tom1'], power: 0.93, seconds: 0.7, peak: 0.88, eq: TOM, drive: 3.4, layer: ATTACK, air: 0.16 },
  tomMid: { from: ['Tom2'], power: 0.93, seconds: 0.8, peak: 0.88, eq: TOM, drive: 3.4, layer: ATTACK, air: 0.16 },
  tomLow: { from: ['FTom1'], power: 0.93, seconds: 1, peak: 0.92, eq: TOM, drive: 3.4, layer: ATTACK, air: 0.16 },
};

const index = {};
let total = 0;
for (const [name, v] of Object.entries(VOICES)) {
  // Dos tomas distintas para que los golpes repetidos no suenen idénticos.
  const picks = [0, 1].map((n) => {
    const list = layers(v.from[n % v.from.length]);
    const at = Math.round(v.power * (list.length - 1));
    return list[v.from.length > 1 ? at : Math.max(0, at - n)];
  });
  index[name] = picks.map(({ file }, i) => {
    const data = shape(load(file, v.eq), v).map((x) => x * v.peak);
    const out = `${name}-${i + 1}.wav`;
    const bytes = encodeWav(data, RATE);
    writeFileSync(new URL(`../samples/${out}`, import.meta.url), bytes);
    total += bytes.length;
    return out;
  });
}
writeFileSync(new URL('../samples/index.json', import.meta.url), JSON.stringify(index, null, 1));
console.log(Object.values(index).flat().length, 'archivos,', (total / 1e6).toFixed(1), 'MB');
