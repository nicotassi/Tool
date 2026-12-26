// Sonidos de batería generados por código y mezcla del loop.
// Cada loop se arma entero en memoria, con cada golpe en su muestra exacta,
// y el celu lo repite solo. Así la pantalla no puede atrasar el ritmo.
import { arrange } from './arrange.js';

export const PARTS = ['kick', 'snare', 'hat', 'quarters'];
const TAU = Math.PI * 2;

function noise(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 2147483648 - 1;
  };
}

// Filtro clásico de dos polos ('highpass' o 'bandpass').
function filter(type, sr, freq, q = 0.707) {
  const w = (TAU * Math.min(freq, sr * 0.45)) / sr;
  const alpha = Math.sin(w) / (2 * q);
  const cos = Math.cos(w);
  const [b0, b1, b2] = type === 'highpass'
    ? [(1 + cos) / 2, -(1 + cos), (1 + cos) / 2]
    : [alpha, 0, -alpha];
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  return (x) => {
    const y = (b0 * x + b1 * x1 + b2 * x2 + 2 * cos * y1 - (1 - alpha) * y2) / (1 + alpha);
    x2 = x1; x1 = x; y2 = y1; y1 = y;
    return y;
  };
}

// Genera un sonido y lo lleva a un volumen máximo conocido.
function voice(sr, seconds, peak, fn, room = 0) {
  const tail = room ? 0.09 : 0;
  const dry = Math.round(sr * seconds);
  const out = new Float32Array(dry + Math.round(sr * tail));
  const fade = Math.round(sr * 0.008);
  for (let i = 0; i < dry; i++) out[i] = fn(i / sr) * Math.min(1, (dry - i) / fade);
  // Sala chica: unos pocos rebotes del mismo golpe.
  if (room) {
    const copy = out.slice(0, dry);
    for (const [delay, gain] of [[0.017, 1], [0.029, 0.7], [0.043, 0.55], [0.061, 0.4], [0.083, 0.25]]) {
      const d = Math.round(sr * delay);
      for (let i = 0; i < copy.length && i + d < out.length; i++) out[i + d] += copy[i] * gain * room;
    }
  }
  let max = 0;
  for (const v of out) max = Math.max(max, Math.abs(v));
  for (let i = 0; i < out.length; i++) out[i] *= peak / max;
  return out;
}

// Parciales inarmónicos: es lo que hace que un plato suene a metal.
const metal = (freqs) => (t) =>
  freqs.reduce((s, f) => s + Math.sign(Math.sin(TAU * f * t)), 0) / freqs.length;

export function makeKit(sr) {
  const kick = () => {
    const n = noise(1);
    let phase = 0;
    return voice(sr, 0.36, 0.95, (t) => {
      phase += (TAU * (47 + 130 * Math.exp(-t * 38))) / sr;
      const body = Math.tanh(2.2 * Math.sin(phase) * Math.exp(-t * 9));
      return body + n() * Math.exp(-t * 350) * 0.25;
    }, 0.05);
  };
  const snare = () => {
    const n = noise(2), band = filter('bandpass', sr, 3200, 0.6), hp = filter('highpass', sr, 6000);
    return voice(sr, 0.26, 0.7, (t) => {
      const x = n();
      return band(x) * Math.exp(-t * 17) * 1.1 + hp(x) * Math.exp(-t * 26) * 0.4 +
        (Math.sin(TAU * 188 * t) + 0.6 * Math.sin(TAU * 331 * t)) * Math.exp(-t * 28) * 0.55;
    }, 0.18);
  };
  const cymbal = ({ seconds, peak, decay, cut, hiss, freqs, ping = [], seed }) => {
    const n = noise(seed), m = metal(freqs), hp = filter('highpass', sr, cut), hp2 = filter('highpass', sr, cut);
    return voice(sr, seconds, peak, (t) => {
      const wash = hp2(hp(m(t) + n() * hiss)) * Math.exp(-t * decay);
      const tone = ping.reduce((s, [f, g, d]) => s + Math.sin(TAU * f * t) * g * Math.exp(-t * d), 0);
      return wash + tone;
    });
  };
  const METAL = [1640, 2435, 2957, 4182, 4320, 6400];
  const tom = (freq, seconds) => {
    const n = noise(freq), band = filter('bandpass', sr, freq * 12, 1);
    let phase = 0;
    return voice(sr, seconds, 0.68, (t) => {
      phase += (TAU * freq * (1 + 0.45 * Math.exp(-t * 22))) / sr;
      return Math.tanh(1.6 * (Math.sin(phase) + 0.25 * Math.sin(phase * 1.59)) * Math.exp(-t * 8)) +
        band(n()) * Math.exp(-t * 60) * 0.6;
    }, 0.16);
  };
  // Aro: el palo apoyado en el parche golpeando el borde. Seco y con madera.
  const rim = () => {
    const n = noise(8), band = filter('bandpass', sr, 2600, 2);
    return voice(sr, 0.09, 0.55, (t) =>
      (Math.sin(TAU * 1720 * t) + 0.7 * Math.sin(TAU * 510 * t)) * Math.exp(-t * 75) +
      band(n()) * Math.exp(-t * 220) * 1.4, 0.12);
  };
  const snareSoft = () => {
    const n = noise(9), band = filter('bandpass', sr, 2500, 0.7);
    return voice(sr, 0.2, 0.55, (t) =>
      band(n()) * Math.exp(-t * 24) * 0.8 +
      Math.sin(TAU * 185 * t) * Math.exp(-t * 30) * 0.6, 0.12);
  };
  // Rimshot: parche y aro a la vez.
  const snareHard = () => {
    const n = noise(10), band = filter('bandpass', sr, 3400, 0.5), hp = filter('highpass', sr, 6000);
    return voice(sr, 0.32, 0.85, (t) => {
      const x = n();
      return Math.tanh(1.5 * (band(x) * Math.exp(-t * 14) * 1.3 + hp(x) * Math.exp(-t * 20) * 0.5 +
        (Math.sin(TAU * 196 * t) + 0.7 * Math.sin(TAU * 345 * t)) * Math.exp(-t * 22) * 0.7 +
        Math.sin(TAU * 470 * t) * Math.exp(-t * 16) * 0.3));
    }, 0.24);
  };
  const kickSoft = () => {
    let phase = 0;
    return voice(sr, 0.3, 0.75, (t) => {
      phase += (TAU * (50 + 70 * Math.exp(-t * 30))) / sr;
      return Math.sin(phase) * Math.exp(-t * 11);
    });
  };
  return {
    kick: kick(),
    kickSoft: kickSoft(),
    snare: snare(),
    snareSoft: snareSoft(),
    snareHard: snareHard(),
    rim: rim(),
    half: cymbal({ seconds: 0.17, peak: 0.32, decay: 22, cut: 6800, hiss: 0.9, freqs: METAL, seed: 11 }),
    wash: cymbal({ seconds: 0.5, peak: 0.32, decay: 7, cut: 5200, hiss: 1.1, freqs: METAL, seed: 12 }),
    china: cymbal({ seconds: 0.9, peak: 0.34, decay: 5.5, cut: 2200, hiss: 1.2,
      freqs: [610, 937, 1291, 1783, 2311, 3187], seed: 13 }),
    hat: cymbal({ seconds: 0.08, peak: 0.34, decay: 62, cut: 7500, hiss: 0.8, freqs: METAL, seed: 3 }),
    open: cymbal({ seconds: 0.3, peak: 0.3, decay: 11, cut: 6500, hiss: 0.8, freqs: METAL, seed: 4 }),
    ride: cymbal({ seconds: 0.6, peak: 0.26, decay: 6, cut: 5000, hiss: 0.3, freqs: METAL, seed: 5,
      ping: [[3120, 0.12, 14], [5270, 0.08, 18]] }),
    bell: cymbal({ seconds: 0.6, peak: 0.3, decay: 9, cut: 5500, hiss: 0.2, freqs: METAL, seed: 6,
      ping: [[890, 0.3, 8], [1340, 0.25, 9], [2210, 0.15, 11]] }),
    crash: cymbal({ seconds: 1.4, peak: 0.36, decay: 3.2, cut: 3500, hiss: 1.4, freqs: METAL, seed: 7 }),
    tomHigh: tom(175, 0.3),
    tomMid: tom(128, 0.36),
    tomLow: tom(86, 0.48),
    quarters: voice(sr, 0.09, 0.28, (t) =>
      (Math.sin(TAU * 880 * t) + 0.4 * Math.sin(TAU * 1320 * t)) * Math.exp(-t * 55)),
    click: voice(sr, 0.06, 0.5, (t) => Math.sin(TAU * 1600 * t) * Math.exp(-t * 60)),
  };
}

// Suma un golpe. Si hay que apagarlo antes (hi-hat), se desvanece desde `stop`.
function mix(out, sample, at, gain, stop = Infinity, fade = 1) {
  const len = out.length;
  const end = Math.min(sample.length, stop + fade);
  for (let i = 0; i < end; i++) {
    out[(at + i) % len] += sample[i] * gain * (i < stop ? 1 : 1 - (i - stop) / fade);
  }
}

// Posiciones del hi-hat, de más cerrado a más abierto.
const OPENNESS = { hat: 0, half: 1, open: 2, wash: 3 };

// Como en una batería real: al volver a pegar con el hi-hat igual o más
// cerrado, se apaga lo que venía sonando.
function chokes(events, at, length, sr) {
  const hats = events.filter((e) => e.voice in OPENNESS).sort((a, b) => a.t - b.t);
  const out = new Map();
  hats.forEach((e, i) => {
    for (let j = 1; j < hats.length; j++) {
      const next = hats[(i + j) % hats.length];
      if (OPENNESS[next.voice] > OPENNESS[e.voice]) continue;
      const stop = (at(next.t) - at(e.t) + length) % length;
      if (!stop) continue;
      const slow = next.voice === e.voice && OPENNESS[e.voice] > 0;
      out.set(e, { stop, fade: Math.round(sr * (slow ? 0.06 : 0.01)) });
      break;
    }
  });
  return out;
}

// Compresor: baja lo que pasa del umbral según el volumen de toda la batería.
// Da una vuelta previa al loop para que la unión no se note.
export function compress(stems, { threshold, ratio, attack, release, makeup }, sr) {
  const length = stems[0].length;
  const up = 1 - Math.exp(-1 / (attack * sr));
  const down = 1 - Math.exp(-1 / (release * sr));
  const gain = new Float32Array(length);
  let env = 0;
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < length; i++) {
      let v = 0;
      for (const s of stems) v += s[i];
      v = Math.abs(v);
      env += (v - env) * (v > env ? up : down);
      gain[i] = makeup * (env > threshold ? (threshold / env) ** (1 - 1 / ratio) : 1);
    }
  }
  for (const s of stems) for (let i = 0; i < length; i++) s[i] *= gain[i];
}

// bpm = negras por minuto.
export function renderLoop(pattern, { bpm, density, style = 'clasico', fill = 0, intensity = 2, double = 0 }, kit, sr) {
  const { events, eighths, cycle, period } = arrange(pattern, { density, style, fill, intensity, double });
  const length = Math.round(eighths * (30 / bpm) * sr);
  const stems = Object.fromEntries(PARTS.map((p) => [p, new Float32Array(length)]));
  const at = (t) => Math.round((t / eighths) * length);
  // Si un sonido tiene varias grabaciones se alternan, para que no suene a máquina.
  const used = {};
  const next = (voice) => {
    const variants = [].concat(kit[voice]);
    used[voice] = (used[voice] ?? -1) + 1;
    return variants[used[voice] % variants.length];
  };
  const choked = chokes(events, at, length, sr);
  for (const e of events) {
    const c = choked.get(e);
    mix(stems[e.stem], next(e.voice), at(e.t), e.vel, c?.stop, c?.fade);
  }
  const drums = [stems.kick, stems.snare, stems.hat];
  if (kit.bus) compress(drums, kit.bus, sr);
  const level = kit.levels?.[pattern.painted ? 3 : intensity] ?? 1;
  if (level !== 1) for (const s of drums) for (let i = 0; i < length; i++) s[i] *= level;
  for (let t = 0; t < eighths; t += 2) mix(stems.quarters, next('quarters'), at(t), 1);
  return {
    stems, length, sampleRate: sr, duration: length / sr,
    eighths, cycle, period, pattern, bpm, density, style, fill, intensity, double,
  };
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
