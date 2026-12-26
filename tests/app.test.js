import test from 'node:test';
import assert from 'node:assert/strict';
import { generatePattern, randomBlocks, parseLengths, blockStarts, sum, LENGTHS } from '../js/rhythm.js';
import { makeKit, renderLoop, renderCountIn, PARTS } from '../js/sound.js';
import { arrange, loopEighths, fillStart, STYLES, FILLS } from '../js/arrange.js';
import { loopSamples, encodeWav, fileName, WAV_RATE } from '../js/wav.js';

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
    const r = renderLoop(generatePattern([randomBlocks(12)]), { bpm: 220, density: 2, style: STYLES[i % 3], fill: FILLS[i % 3] }, kit, sr);
    let peak = 0;
    for (let s = 0; s < r.length; s++) {
      peak = Math.max(peak, Math.abs(PARTS.reduce((v, p) => v + r.stems[p][s], 0)));
    }
    assert.ok(peak * 0.55 < 1.25, 'pico ' + peak);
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
