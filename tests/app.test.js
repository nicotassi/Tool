import test from 'node:test';
import assert from 'node:assert/strict';
import { generatePattern, randomBlocks, parseLengths, blockStarts, sum, LENGTHS } from '../js/rhythm.js';
import { makeKit, renderLoop, renderCountIn, loopEighths, PARTS } from '../js/sound.js';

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
    const r = renderLoop(generatePattern([randomBlocks(12)]), { bpm: 220, density: 2 }, kit, sr);
    let peak = 0;
    for (let s = 0; s < r.length; s++) {
      peak = Math.max(peak, Math.abs(PARTS.reduce((v, p) => v + r.stems[p][s], 0)));
    }
    assert.ok(peak * 0.7 < 1, 'pico ' + peak);
  }
  assert.equal(renderCountIn(120, kit, sr).length, 2 * sr);
});

test('loop par si el ciclo es impar', () => {
  assert.equal(loopEighths({ phrases: [[3, 2]] }), 10);
  assert.equal(loopEighths({ phrases: [[3, 3, 3], [3, 3, 2], [2, 2, 3]] }), 24);
});
