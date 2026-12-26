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

// Recorta el silencio inicial, satura (achata picos y engorda el cuerpo) y apaga la cola.
function shape(a, seconds, drive) {
  const peak = peakOf(a);
  const onset = a.findIndex((v) => Math.abs(v) > peak * 0.08);
  const start = Math.max(0, onset - 44);
  const out = new Float32Array(Math.round(seconds * RATE));
  for (let i = 0; i < out.length && start + i < a.length; i++) {
    const x = a[start + i] / peak;
    out[i] = Math.tanh(drive * x) / Math.tanh(drive);
    if (i < 22 && start) out[i] *= i / 22;
  }
  const fade = Math.round(out.length * 0.3);
  for (let i = 0; i < fade; i++) out[out.length - 1 - i] *= (i / fade) ** 2;
  return out;
}

const eq = (...bands) => bands.map(([f, gain, q = 1]) => `equalizer=f=${f}:width_type=q:w=${q}:g=${gain}`);
const chain = (highpass, ...bands) => [`highpass=f=${highpass}`, ...eq(...bands)].join(',');

const KICK = chain(32, [65, 4], [350, -7], [3800, 7, 0.8]);
const SNARE = chain(90, [200, 3], [500, -4], [4500, 4, 0.7], [9000, 3]);
const TOM = chain(55, [110, 3], [450, -7], [4000, 5, 0.8]);
const CYMBAL = chain(350, [3000, -2], [10000, 3, 0.7]);

// nombre: instrumento(s), qué tan fuerte (0 = lo más suave, 1 = lo más fuerte),
// duración, volumen máximo, ecualización y saturación.
const VOICES = {
  kick: { from: ['KDrumR', 'KDrumL'], power: 0.92, seconds: 0.45, peak: 0.95, eq: KICK, drive: 2.6 },
  kickSoft: { from: ['KDrumR', 'KDrumL'], power: 0.55, seconds: 0.4, peak: 0.7, eq: KICK, drive: 1.8 },
  snare: { from: ['Snare'], power: 0.82, seconds: 0.6, peak: 0.85, eq: SNARE, drive: 2.8 },
  snareSoft: { from: ['Snare'], power: 0.45, seconds: 0.4, peak: 0.55, eq: SNARE, drive: 1.6 },
  snareHard: { from: ['SnareRimShot'], power: 0.95, seconds: 0.75, peak: 0.95, eq: SNARE, drive: 3 },
  rim: { from: ['SnareRim'], power: 0.6, seconds: 0.25, peak: 0.55, eq: chain(200, [1800, 2], [500, -3]), drive: 1.5 },
  hat: { from: ['HihatClosed'], power: 0.6, seconds: 0.22, peak: 0.36, eq: CYMBAL, drive: 1.5 },
  half: { from: ['HihatSemiOpen'], power: 0.65, seconds: 0.5, peak: 0.36, eq: CYMBAL, drive: 1.6 },
  open: { from: ['HihatOpen'], power: 0.55, seconds: 0.8, peak: 0.36, eq: CYMBAL, drive: 1.6 },
  wash: { from: ['HihatOpen'], power: 0.85, seconds: 1.1, peak: 0.4, eq: CYMBAL, drive: 2 },
  ride: { from: ['RideR'], power: 0.6, seconds: 1.4, peak: 0.34, eq: CYMBAL, drive: 1.5 },
  bell: { from: ['RideRBell'], power: 0.75, seconds: 1.4, peak: 0.42, eq: CYMBAL, drive: 1.5 },
  crash: { from: ['CrashL', 'CrashR'], power: 0.9, seconds: 2.4, peak: 0.55, eq: CYMBAL, drive: 1.8 },
  china: { from: ['ChinaL', 'ChinaR'], power: 0.85, seconds: 1.3, peak: 0.45, eq: CYMBAL, drive: 1.8 },
  tomHigh: { from: ['Tom1'], power: 0.85, seconds: 0.7, peak: 0.8, eq: TOM, drive: 2.4 },
  tomMid: { from: ['Tom2'], power: 0.85, seconds: 0.8, peak: 0.8, eq: TOM, drive: 2.4 },
  tomLow: { from: ['FTom1'], power: 0.85, seconds: 1, peak: 0.85, eq: TOM, drive: 2.4 },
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
    const data = shape(load(file, v.eq), v.seconds, v.drive).map((x) => x * v.peak);
    const out = `${name}-${i + 1}.wav`;
    const bytes = encodeWav(data, RATE);
    writeFileSync(new URL(`../samples/${out}`, import.meta.url), bytes);
    total += bytes.length;
    return out;
  });
}
writeFileSync(new URL('../samples/index.json', import.meta.url), JSON.stringify(index, null, 1));
console.log(Object.values(index).flat().length, 'archivos,', (total / 1e6).toFixed(1), 'MB');
