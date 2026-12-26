// Decide qué instrumento toca cada golpe: estilo, variaciones y rellenos.
// El "groove" (dónde caen los golpes) no cambia: acá solo se orquesta.
import { sum, blockStarts, totalEighths } from './rhythm.js';

export const STYLES = ['clasico', 'ride', 'tribal'];
export const FILLS = [0, 4, 8];

// De bien suave a muy fuerte. kick/snare: qué sonido usar; *Vel: cuánto pega;
// ghosts: golpes suaves de redoblante (0 = ninguno).
export const INTENSITIES = [
  { name: 'Bien suave', kick: 'kickSoft', snare: 'rim', kickVel: 0.85, snareVel: 0.8, hatVel: 0.6, ghosts: 0 },
  { name: 'Suave', kick: 'kickSoft', snare: 'snareSoft', kickVel: 0.92, snareVel: 0.85, hatVel: 0.7, ghosts: 0.7 },
  { name: 'Intensa', kick: 'kick', snare: 'snare', kickVel: 0.95, snareVel: 0.95, hatVel: 0.92, ghosts: 1 },
  { name: 'Fuerte', kick: 'kick', snare: 'snareHard', kickVel: 1, snareVel: 1, hatVel: 1, ghosts: 1.1 },
  { name: 'Muy fuerte', kick: 'kick', snare: 'snareHard', kickVel: 1.08, snareVel: 1.05, hatVel: 1.05, ghosts: 1.3 },
];
const MAX_EIGHTHS = 192; // tope de memoria para loops con relleno

// En qué canal (botones "Qué suena") va cada sonido pintado.
const STEM = {
  kick: 'kick', snare: 'snare', snareHard: 'snare', rim: 'snare',
  tomHigh: 'snare', tomMid: 'snare', tomLow: 'snare',
  hat: 'hat', half: 'hat', open: 'hat', ride: 'hat', bell: 'hat', crash: 'hat', china: 'hat',
};
const SOFTER = { kick: 'kickSoft', snare: 'snareSoft' };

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

export function arrange(pattern, { density = 1, style = 'clasico', fill = 0, intensity = 2, double = 0 } = {}) {
  // Lo pintado suena tal cual: sin estilos, carga ni rellenos.
  if (pattern.painted) {
    const events = [];
    const cycle = totalEighths(pattern);
    const eighths = loopEighths(pattern);
    for (let offset = 0; offset < eighths; offset += cycle) {
      for (const h of pattern.hits) {
        const voice = h.vel < 0.7 ? SOFTER[h.part] ?? h.part : h.part;
        events.push({ t: offset + h.t, stem: STEM[h.part], voice, vel: h.vel });
      }
    }
    return { events, eighths, cycle, period: 1 };
  }
  const level = INTENSITIES[intensity];
  const cycle = totalEighths(pattern);
  const eighths = loopEighths(pattern, fill);
  const period = fillPeriod(pattern, fill);
  const hasFill = !!fill;
  const starts = new Set(); // arranques de bloque
  const heads = new Set(); // arranques de frase
  const ends = new Set(); // última corchea de cada frase
  let base = 0;
  for (const blocks of pattern.phrases) {
    heads.add(base);
    for (const s of blockStarts(blocks)) starts.add(base + s);
    base += sum(blocks);
    ends.add(base - 1);
  }

  const events = [];
  const add = (t, stem, voice, vel) => events.push({ t, stem, voice, vel });
  const from = fillStart(pattern);

  // El que lleva el pulso: hi-hat, ride o toms, cada vez más abierto.
  const timekeeper = (t, at, hit) => {
    const vel = hit.vel * human(t) * level.hatVel;
    const start = starts.has(at);
    const onEighth = at % 1 === 0;
    const play = (voice, gain = 1) => add(t, 'hat', voice, vel * gain);
    if (style === 'ride') {
      if (intensity === 0) play('ride', 0.9);
      else if (intensity === 1) play(at === 0 ? 'bell' : 'ride');
      else if (intensity < 4) play(start ? 'bell' : 'ride', start ? 0.85 : 1.1);
      else if (start && at !== 0) play('china', 0.9);
      else play(onEighth ? 'bell' : 'ride');
    } else if (style === 'tribal') {
      play(at === 0 ? 'tomLow' : start ? 'tomHigh' : 'tomMid', start ? 0.9 : 0.85);
      if (intensity >= 3 && start) add(t, 'hat', 'tomLow', 0.4); // dos manos juntas
      if (intensity === 4 && start && at !== 0) add(t, 'hat', 'china', 0.4);
    } else if (intensity === 4) {
      // Hi-hat bien abierto, y china marcando los bloques.
      play(onEighth ? 'wash' : 'half', start ? 1 : 1.25);
      if (start && at !== 0) add(t, 'hat', 'china', 0.5);
    } else if (intensity === 3) {
      play(start ? 'open' : 'half', start ? 0.9 : 1.1);
    } else if (intensity === 2 && density >= 1 && ends.has(at) && !start) {
      add(t, 'hat', 'open', 0.5);
    } else {
      play('hat');
    }
  };

  for (let c = 0; c < eighths / cycle; c++) {
    const offset = c * cycle;
    const filling = hasFill && c % period === period - 1;
    const afterFill = hasFill && c % period === 0;
    for (const h of pattern.hits) {
      if (h.lvl > density) continue;
      // Durante el relleno solo quedan el ritmo previo y los bombos de arranque.
      if (filling && h.t >= from && !(h.part === 'kick' && starts.has(h.t))) continue;
      const t = offset + h.t;
      if (h.part === 'hat') { timekeeper(t, h.t, h); continue; }
      const vel = h.vel * human(t);
      if (h.part === 'kick') add(t, 'kick', level.kick, vel * level.kickVel);
      else if (h.lvl === 0) add(t, 'snare', level.snare, vel * level.snareVel);
      // Los golpes fantasma van siempre con el parche, sin aro ni rimshot.
      else if (level.ghosts) add(t, 'snare', 'snareSoft', vel * level.ghosts);
    }

    // Doble bombo parejo: 1 = corcheas, 2 = semicorcheas.
    if (double) {
      const busy = new Set(events.filter((e) => e.stem === 'kick').map((e) => e.t));
      for (let t = 0; t < cycle; t += double === 2 ? 0.5 : 1) {
        if (!busy.has(offset + t)) add(offset + t, 'kick', level.kick, (t % 1 ? 0.6 : 0.72) * level.kickVel);
      }
    }

    // Platillazos: después del relleno; fuerte, en cada vuelta; muy fuerte, en cada frase.
    const crashes = new Set();
    if (afterFill && intensity >= 1) crashes.add(0);
    if (intensity === 3) crashes.add(0);
    if (intensity === 4) for (const head of heads) crashes.add(head);
    for (const at of crashes) add(offset + at, 'hat', 'crash', intensity === 1 ? 0.55 : 0.65);
    if (afterFill && intensity === 0) add(offset, 'hat', 'bell', 0.5);

    if (filling) {
      const step = intensity === 4 || (density && intensity) ? 0.5 : 1;
      const span = cycle - from;
      for (let t = from; t < cycle; t += step) {
        const voice = ['tomHigh', 'tomMid', 'tomLow'][Math.floor(((t - from) / span) * 3)];
        const accent = starts.has(t) ? 0.9 : t % 1 ? 0.4 : 0.6;
        add(offset + t, 'snare', t === from ? level.snare : voice, accent * level.snareVel);
      }
    }
  }
  return { events, eighths, cycle, period };
}
