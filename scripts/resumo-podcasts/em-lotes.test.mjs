import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emLotes } from './em-lotes.mjs';

const pausa = (ms) => new Promise((r) => setTimeout(r, ms));

test('preserva a ordem e respeita o limite simultâneo', async () => {
  let ativos = 0;
  let pico = 0;
  const r = await emLotes([30, 10, 20, 5], 2, async (ms) => {
    ativos += 1; pico = Math.max(pico, ativos);
    await pausa(ms);
    ativos -= 1;
    return ms * 2;
  });
  assert.deepEqual(r, [60, 20, 40, 10]);
  assert.equal(pico, 2);
});

test('na falha, espera o que já começou e não inicia mais nada', async () => {
  const feitos = [];
  await assert.rejects(emLotes([1, 2, 3, 4], 2, async (n) => {
    if (n === 1) throw new Error('caiu');
    await pausa(10);
    feitos.push(n);
  }), /caiu/);
  assert.deepEqual(feitos, [2]);
});
