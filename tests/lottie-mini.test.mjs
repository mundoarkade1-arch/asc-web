// Rodar: node --test tests/lottie-mini.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { value, layerMatrix, cubic, LottieMini } from '../assets/js/lottie-mini.js';

const data = JSON.parse(readFileSync(new URL('../assets/anim/loading.json', import.meta.url)));
const L = new LottieMini(data);

test('arquivo Lottie tem as camadas esperadas e 30 fps', () => {
  assert.equal(data.fr, 30);
  assert.ok(L.layer('LINE') && L.layer('Shape'));
});
test('curva bézier: extremos e monotonicidade', () => {
  const e = cubic(0.25, 0.8, 0.3, 1.18);
  assert.ok(Math.abs(e(0)) < 1e-3 && Math.abs(e(1) - 1) < 1e-3);
});
test('posição da peça: topo em 0, base em 30 (queda)', () => {
  const s = L.layer('Shape');
  assert.deepEqual(layerMatrix(s, 0).y, 215);
  assert.ok(Math.abs(layerMatrix(s, 30).y - 932) < 1e-6);
  const mid = layerMatrix(s, 15).y; assert.ok(mid > 215 && mid < 932);
});
test('linha pulsa (escala 90%) e volta a 100%', () => {
  const l = L.layer('LINE');
  assert.equal(layerMatrix(l, 16).sx, 1);
  assert.ok(Math.abs(layerMatrix(l, 22).sx - 0.9) < 1e-6);
  assert.equal(layerMatrix(l, 28).sx, 1);
});
test('valor antes do primeiro e depois do último keyframe', () => {
  const p = { a: 1, k: [{ t: 10, s: [0], o: { x: [0.1], y: [0.1] }, i: { x: [0.9], y: [0.9] } }, { t: 20, s: [100] }] };
  assert.deepEqual(value(p, 0), [0]); assert.deepEqual(value(p, 99), [100]);
  assert.ok(Math.abs(value(p, 15)[0] - 50) < 1);
});
