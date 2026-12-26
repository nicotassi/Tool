// Prepara la batería grabada a partir de "Virtuosity Drums" (Versilian Studios, CC0):
// https://github.com/sfzinstruments/virtuosity_drums
// Uso: node tools/make-samples.mjs RUTA/virtuosity_drums-master/Samples
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { encodeWav } from '../js/wav.js';

const RATE = 44100;
const src = process.argv[2];
if (!src) throw new Error('Falta la carpeta Samples');

function load(file) {
  const raw = execFileSync('ffmpeg', ['-v', 'error', '-i', `${src}/${file}`, '-ac', '1', '-ar', String(RATE), '-f', 'f32le', '-'],
    { maxBuffer: 1 << 28 });
  return new Float32Array(raw.buffer, raw.byteOffset, raw.length / 4).slice();
}

const peakOf = (a) => a.reduce((m, v) => Math.max(m, Math.abs(v)), 0);

// Quita el silencio inicial: el golpe tiene que sonar justo cuando le toca.
function fromOnset(a) {
  const limit = peakOf(a) * 0.06;
  const onset = a.findIndex((v) => Math.abs(v) > limit);
  const out = a.slice(Math.max(0, onset - 44));
  for (let i = 0; i < 22 && onset > 44; i++) out[i] *= i / 22;
  return out;
}

// Mezcla los micrófonos de un mismo golpe, alineados por el ataque.
function hit(layers, seconds) {
  const parts = layers.map(([file, gain]) => [fromOnset(load(file)), gain]);
  const out = new Float32Array(Math.round(seconds * RATE));
  for (const [a, gain] of parts) for (let i = 0; i < out.length && i < a.length; i++) out[i] += a[i] * gain;
  const fade = Math.round(out.length * 0.25);
  for (let i = 0; i < fade; i++) out[out.length - 1 - i] *= (i / fade) ** 2;
  return out;
}

const kick = (vl, rr) => {
  const n = `kick_snon_vl${vl}_rr${rr}.flac`;
  return [[`kickmic/kick/kickmic_${n}`, 1], [`oh/kick/oh_${n}`, 0.7], [`mid/kick/mid_${n}`, 0.5]];
};
const snare = (kind, vl) => {
  const n = `snare_${kind}_vl${vl}.flac`;
  return [[`oh/snare/oh_${n}`, 1], [`mid/snare/mid_${n}`, 0.7], [`kickmic/snare/kickmic_${n}`, 0.25]];
};
const other = (dir, name) => [[`oh/${dir}/oh_${name}.flac`, 1], [`mid/${dir}/mid_${name}.flac`, 0.6]];
const rr = (dir, name, list = [1, 2]) => list.map((i) => other(dir, `${name}_rr${i}`));

// nombre: [variantes, duración en segundos, volumen máximo]
const VOICES = {
  kick: [[kick(4, 1), kick(4, 2)], 0.6, 0.95],
  kickSoft: [[kick(2, 1), kick(2, 2)], 0.5, 0.75],
  snare: [[snare('center', 24), snare('center', 25)], 0.6, 0.75],
  snareSoft: [[snare('center', 9), snare('center', 10)], 0.45, 0.55],
  snareHard: [[snare('rimshot', 10), snare('rimshot', 11)], 0.8, 0.9],
  rim: [[snare('crossstick', 9), snare('crossstick', 10)], 0.3, 0.55],
  hat: [rr('hh', 'hh_closed_vl3'), 0.25, 0.4],
  half: [rr('hh', 'hh_half_vl3'), 0.45, 0.38],
  open: [rr('hh', 'hh_34_vl3'), 0.8, 0.36],
  wash: [rr('hh', 'hh_open_vl3'), 1.1, 0.38],
  ride: [rr('ride', 'ride_ride_vl2'), 1.4, 0.34],
  bell: [rr('ride', 'ride_bell_vl2'), 1.4, 0.36],
  crash: [rr('crash', 'crash_crash_vl3'), 2.4, 0.5],
  china: [[other('flatride', 'flatride_crash_vl4')], 1.6, 0.4],
  tomHigh: [[other('htom', 'htom_center_vl11'), other('htom', 'htom_offcenter_vl11')], 0.7, 0.75],
  tomLow: [[other('ltom', 'ltom_center_vl11'), other('ltom', 'ltom_offcenter_vl9')], 0.9, 0.75],
  quarters: [[[['perc/close/claves/Claves1_Hit_v2_rr1_Close.wav', 1]]], 0.2, 0.3],
};

const index = {};
let total = 0;
for (const [name, [variants, seconds, peak]] of Object.entries(VOICES)) {
  const hits = variants.map((layers) => hit(layers, seconds));
  const scale = peak / Math.max(...hits.map(peakOf));
  index[name] = hits.map((a, i) => {
    const file = `${name}-${i + 1}.wav`;
    const bytes = encodeWav(a.map((v) => v * scale), RATE);
    writeFileSync(new URL(`../samples/${file}`, import.meta.url), bytes);
    total += bytes.length;
    return file;
  });
}
writeFileSync(new URL('../samples/index.json', import.meta.url), JSON.stringify(index, null, 1));
console.log(Object.values(index).flat().length, 'archivos,', (total / 1e6).toFixed(1), 'MB');
