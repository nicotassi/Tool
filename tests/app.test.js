import test from 'node:test';
import assert from 'node:assert/strict';
import { generatePattern, randomBlocks, parseLengths, blockStarts, sum, LENGTHS } from '../js/rhythm.js';
import { makeKit, renderLoop, renderCountIn, PARTS } from '../js/sound.js';
import { arrange, loopEighths, fillStart, STYLES, FILLS } from '../js/arrange.js';
import { loopSamples, encodeWav, fileName, WAV_RATE } from '../js/wav.js';
import { toPattern, toCells, fromGenerated, addBlock, removeBlock, ROWS, ON, SOFT, MAX_PAINT } from '../js/paint.js';
import { soften } from '../js/transport.js';
import { readFile } from 'node:fs/promises';
import { loadRecordings, recordedKit } from '../js/samples.js';

test('los bloques suman el largo pedido y son de 2 o 3', () => {
  for (let n = 2; n <= 32; n += (n < 16 ? 1 : 8)) {
    const blocks = randomBlocks(n);
    assert.equal(sum(blocks), n);
    assert.ok(blocks.every((b) => b === 2 || b === 3));
  }
  assert.throws(() => randomBlocks(1));
});

test('reglas musicales', () => {
  for (let i = 0; i < 2000; i++) {
    const phrases = [randomBlocks(LENGTHS[i % LENGTHS.length]), randomBlocks(8)];
    const { hits } = generatePattern(phrases);
    let base = 0;
    for (const blocks of phrases) {
      const len = sum(blocks);
      const starts = blockStarts(blocks).map((s) => s + base);
      const main = hits.filter((h) => h.lvl === 0 && h.t >= base && h.t < base + len);
      const at = (part) => main.filter((h) => h.part === part).map((h) => h.t);
      assert.equal(at('hat').length, len);
      assert.ok(at('kick').includes(base), 'bombo en el 1');
      assert.ok(at('snare').length >= 1 && at('snare').length <= 2);
      for (const s of starts) assert.ok(at('kick').includes(s) !== at('snare').includes(s));
      base += len;
    }
  }
});

test('texto de frases cambiantes', () => {
  assert.deepEqual(parseLengths('9, 8, 7'), [9, 8, 7]);
  assert.deepEqual(parseLengths('9+8+7'), [9, 8, 7]);
  assert.equal(parseLengths(''), null);
  assert.equal(parseLengths('1 8'), null);
});

const sr = 48000;
let seed = 7;
const rng = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
const kit = makeKit(sr);

test('cada golpe cae en su muestra exacta, sin error acumulado', () => {
  const pattern = generatePattern([[3, 2, 2]]);
  for (const bpm of [40, 97, 133, 220]) {
    const r = renderLoop(pattern, { bpm, density: 0 }, kit, sr);
    assert.equal(r.eighths, 14);
    assert.ok(Math.abs(r.duration - (14 * 30) / bpm) <= 0.5 / sr);
    const q = r.stems.quarters;
    for (let t = 0; t < 14; t += 2) {
      const i = Math.round((t / 14) * r.length);
      assert.deepEqual(q.slice(i, i + 200), kit.quarters.slice(0, 200));
    }
  }
});

test('el volumen no satura y la cuenta dura 4 negras', () => {
  for (let i = 0; i < 100; i++) {
    const r = renderLoop(generatePattern([randomBlocks(12, rng)], rng), { bpm: 220, density: 2, style: STYLES[i % 3], fill: FILLS[i % 3], intensity: i % 5 }, kit, sr);
    let peak = 0;
    for (let s = 0; s < r.length; s++) {
      peak = Math.max(peak, Math.abs(PARTS.reduce((v, p) => v + r.stems[p][s], 0)));
    }
    assert.ok(peak * 0.55 < 1.5, 'pico ' + peak);
  }
  assert.equal(renderCountIn(120, kit, sr).length, 2 * sr);
});

test('loop par si el ciclo es impar', () => {
  assert.equal(loopEighths({ phrases: [[3, 2]] }), 10);
  assert.equal(loopEighths({ phrases: [[3, 3, 3], [3, 3, 2], [2, 2, 3]] }), 24);
});

test('relleno en la última vuelta y platillazo en el 1', () => {
  const pattern = generatePattern([[3, 2, 2]]);
  const { events, eighths, cycle, period } = arrange(pattern, { density: 2, fill: 4 });
  assert.deepEqual([eighths, cycle, period], [28, 7, 4]);
  assert.deepEqual(events.filter((e) => e.voice === 'crash').map((e) => e.t), [0]);
  const toms = events.filter((e) => e.voice.startsWith('tom'));
  assert.ok(toms.length && toms.every((e) => e.t >= 21 + fillStart(pattern) && e.t < 28));
  assert.ok(events.some((e) => e.voice === 'kick' && e.t === 21), 'el bombo sigue en el 1');
});

test('el estilo cambia el instrumento, no dónde caen los golpes', () => {
  const pattern = generatePattern([randomBlocks(12)]);
  const times = (style) => arrange(pattern, { density: 2, style }).events.map((e) => e.t + e.stem);
  assert.deepEqual(times('ride'), times('clasico'));
  assert.deepEqual(times('tribal'), times('clasico'));
});

test('los loops largos con relleno tienen tope', () => {
  const pattern = generatePattern([randomBlocks(32), randomBlocks(31)]);
  assert.ok(loopEighths(pattern, 8) <= 2 * 192);
});

test('el WAV dura exactamente una vuelta y respeta lo apagado', () => {
  const pattern = generatePattern([[3, 2, 2]]);
  const k = makeKit(WAV_RATE);
  const settings = { bpm: 100, density: 1, style: 'clasico', fill: 0 };
  const off = { kick: false, snare: false, hat: false, quarters: true };
  const eighth = 0.3 * WAV_RATE;
  assert.equal(loopSamples(pattern, settings, off, k).length, Math.round(7 * eighth));
  assert.equal(loopSamples(pattern, settings, { ...off, quarters: false }, k).length, Math.round(14 * eighth));
  assert.equal(loopSamples(pattern, { ...settings, fill: 4 }, off, k).length, Math.round(28 * eighth));
  const silent = loopSamples(pattern, settings, { kick: true, snare: true, hat: true, quarters: true }, k);
  assert.ok(silent.every((v) => v === 0));
  const wav = encodeWav(new Float32Array([0, 1, -1]));
  assert.equal(String.fromCharCode(...wav.slice(0, 4)), 'RIFF');
  assert.equal(wav.length, 50);
  assert.equal(fileName('a/b', pattern, 90), 'a-b 90bpm.wav');
});

test('las intensidades cambian el redoblante y abren los platos', () => {
  const pattern = generatePattern([[3, 2, 2, 2, 3]], rng);
  const voices = (intensity, style = 'clasico') =>
    new Set(arrange(pattern, { density: 2, intensity, style }).events.map((e) => e.voice));
  assert.ok(voices(0).has('rim') && !voices(0).has('crash'));
  assert.ok(![...voices(0)].some((v) => v.startsWith('snare')), 'bien suave: solo aro');
  assert.ok(voices(1).has('snareSoft') && !voices(1).has('open'));
  assert.ok(voices(3).has('half') && voices(3).has('crash') && voices(3).has('snareHard'));
  assert.ok(voices(4).has('wash') && voices(4).has('china'));
  for (const style of STYLES) for (let i = 0; i < 5; i++) {
    for (const v of voices(i, style)) assert.ok(kit[v], 'falta el sonido ' + v);
  }
});

test('cada nivel suena más fuerte que el anterior', () => {
  const pattern = generatePattern([[3, 2, 2, 2, 3]], rng);
  const loud = [0, 1, 2, 3, 4].map((intensity) => {
    const r = renderLoop(pattern, { bpm: 100, density: 1, intensity }, kit, sr);
    let total = 0;
    for (let i = 0; i < r.length; i++) total += (r.stems.kick[i] + r.stems.snare[i] + r.stems.hat[i]) ** 2;
    return Math.sqrt(total / r.length);
  });
  console.log('volumen medio', loud.map((v) => v.toFixed(3)).join(' '));
  for (let i = 1; i < 5; i++) assert.ok(loud[i] > loud[i - 1]);
});

const recordings = await loadRecordings(async (f) => {
  const b = await readFile(new URL('../samples/' + f, import.meta.url));
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.length);
});

test('batería grabada: están todos los sonidos y atacan a tiempo', () => {
  const real = recordedKit(recordings, sr);
  for (const [name, synth] of Object.entries(kit)) {
    for (const v of [].concat(real[name])) {
      assert.ok(v.length, name);
      const peak = v.reduce((m, x) => Math.max(m, Math.abs(x)), 0);
      const attack = v.findIndex((x) => Math.abs(x) > peak * 0.06) / sr;
      assert.ok(attack < 0.008, `${name} arranca tarde: ${attack}`);
    }
  }
});

test('batería grabada: no satura y cada nivel suena más fuerte', () => {
  const real = recordedKit(recordings, sr);
  const pattern = generatePattern([[3, 2, 2, 2, 3]], rng);
  const loud = [];
  let peak = 0;
  for (const style of STYLES) for (let intensity = 0; intensity < 5; intensity++) {
    const r = renderLoop(pattern, { bpm: 100, density: 2, style, fill: 4, intensity }, real, sr);
    let total = 0;
    for (let i = 0; i < r.length; i++) {
      const v = r.stems.kick[i] + r.stems.snare[i] + r.stems.hat[i];
      peak = Math.max(peak, Math.abs(v));
      total += v * v;
    }
    if (style === 'clasico') loud.push(Math.sqrt(total / r.length));
  }
  console.log('grabada: pico', peak.toFixed(2), 'volumen', loud.map((v) => v.toFixed(3)).join(' '));
  assert.ok(peak * 0.55 < 1.5);
  for (let i = 1; i < 5; i++) assert.ok(loud[i] > loud[i - 1]);
});

test('el hi-hat abierto se apaga al cerrarlo', () => {
  const silent = new Float32Array(1);
  const fake = Object.fromEntries(Object.keys(kit).map((k) => [k, silent]));
  fake.open = new Float32Array(sr).fill(1);
  const pattern = { phrases: [[2, 2]], hits: [
    { t: 3, part: 'hat', vel: 1, lvl: 0 }, { t: 0, part: 'hat', vel: 1, lvl: 0 }] };
  // En "Intensa", la última corchea de la frase es hi-hat abierto y el 1 lo cierra.
  const r = renderLoop(pattern, { bpm: 60, density: 1 }, fake, sr);
  assert.ok(r.stems.hat[r.length * 0.75 + 100] > 0);
  assert.equal(r.stems.hat[Math.round(sr * 0.02)], 0);
});

test('el limitador nunca deja pasar de 1', () => {
  for (let x = -10; x <= 10; x += 0.01) assert.ok(Math.abs(soften(x)) < 0.99);
});

test('lo pintado suena en su paso, tal cual', () => {
  const cells = new Map([['kick:0', ON], ['snare:5', SOFT], ['china:9', ON]]);
  const pattern = toPattern([[3, 2]], cells);
  assert.deepEqual(toCells(pattern), cells);
  const { events, eighths } = arrange(pattern, { density: 0, intensity: 0, style: 'tribal', fill: 4 });
  assert.equal(eighths, 10);
  assert.deepEqual(events.slice(0, 3).map((e) => [e.t, e.voice, e.stem]),
    [[0, 'kick', 'kick'], [2.5, 'snareSoft', 'snare'], [4.5, 'china', 'hat']]);
  for (const [voice] of ROWS) assert.ok(kit[voice] && recordedKit(recordings, sr)[voice], voice);
});

test('copiar un ritmo generado y cambiarle bloques', () => {
  const pattern = generatePattern([[3, 2, 2]], rng);
  const copy = fromGenerated(pattern, { density: 2, intensity: 4, style: 'ride', double: 2 });
  assert.ok(copy.painted && copy.hits.length && copy.hits.every((h) => h.t < 7 && (h.t * 2) % 1 === 0));
  for (let t = 0; t < 7; t += 0.5) assert.ok(copy.hits.some((h) => h.part === 'kick' && h.t === t));
  const longer = addBlock(copy, 3);
  assert.deepEqual(longer.phrases, [[3, 2, 2, 3]]);
  assert.deepEqual(removeBlock(longer), copy);
  assert.equal(removeBlock(toPattern([[2]], new Map())), null);
  assert.equal(addBlock(toPattern([[MAX_PAINT - 1]], new Map()), 2), null);
});
