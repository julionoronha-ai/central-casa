import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extrairJson, validarResumo, conferirNumeros, resumirEpisodio, linhasDoRadar, custoEstimado, custoRadar } from './resumir.mjs';

const BOM = { quem: 'Ana', tese: 'T', pontos: ['a', 'b', 'c'], numeros: [], ouvir: 'sim', ouvir_porque: 'p' };
const EP = { nome: 'P', titulo: 'T', descricao: 'd', minutos: 30 };

test('extrairJson aceita cerca de markdown e recusa texto solto', () => {
  assert.deepEqual(extrairJson('```json\n{"a":1}\n```'), { a: 1 });
  assert.throws(() => extrairJson('desculpe'), /JSON/);
});

test('validarResumo exige os campos e o vocabulário de "ouvir"', () => {
  assert.equal(validarResumo(BOM).ouvir, 'sim');
  assert.throws(() => validarResumo({ ...BOM, tese: '' }), /tese/);
  assert.throws(() => validarResumo({ ...BOM, pontos: [] }), /pontos/);
  assert.throws(() => validarResumo({ ...BOM, ouvir: 'talvez' }), /ouvir/);
});

test('conferirNumeros mantém só o que está na transcrição, apesar de rótulos e espaços', () => {
  const texto = 'he found 24 Speaker 2: different newsletter services. a record $ 8. 35 billion deal';
  const n = (trecho) => ({ numero: 'x', o_que: 'y', trecho });
  const r = conferirNumeros([
    { ...n('he found 24 different newsletter services'), numero: '24' }, { ...n('record $8.35 billion deal'), numero: 'US$ 8,35 bilhões' },
    { ...n('fell 90% in a day'), numero: '90%' }, { ...n('24'), numero: '24' },
  ], texto);
  assert.equal(r.length, 2);
});

test('resumirEpisodio tenta de novo uma vez quando a resposta vem malformada', async () => {
  const saidas = ['nada', JSON.stringify(BOM)];
  const r = await resumirEpisodio({ conversar: async () => saidas.shift() }, EP, 'texto');
  assert.equal(r.tese, 'T');
  await assert.rejects(resumirEpisodio({ conversar: async () => 'nada' }, EP, 'texto'), /JSON/);
});

test('radar: linha ausente cai no aviso em vez de sumir, e falha total não derruba', async () => {
  const eps = [{ ...EP }, { ...EP, titulo: 'U' }];
  const r = await linhasDoRadar({ conversar: async () => '{"itens":{"0":"linha"}}' }, eps);
  assert.deepEqual(r.linhas, ['linha', null]);
  const f = await linhasDoRadar({ conversar: async () => { throw new Error('x'); } }, eps);
  assert.deepEqual(f.linhas, [null, null]);
  assert.match(f.erro, /x/);
  assert.deepEqual((await linhasDoRadar({}, [])).linhas, []);
});

test('custo estimado cresce com a duração e cobre duração desconhecida', () => {
  assert.ok(custoEstimado({ minutos: 60 }) > custoEstimado({ minutos: 20 }));
  assert.ok(custoEstimado({ minutos: null }) > 0.03);
});

test('conferirNumeros exige o número no trecho, com palavra inteira e decimal certo', () => {
  const texto = 'we raised the fund to 15 billion dollars, rates at 1.5 percent, about $ 1. 7 trillion of debt, two to five months later, over 17,000 actions, $500,000 a year';
  const passa = (numero, trecho) => conferirNumeros([{ numero, o_que: 'y', trecho }], texto).length === 1;
  assert.equal(passa('90%', 'we raised the fund'), false);
  assert.equal(passa('US$ 5 bilhões', '5 billion dollars'), false);
  assert.equal(passa('15%', 'rates at 15 percent'), false);
  assert.equal(passa('US$ 90 bilhões', '15 billion dollars'), false);
  assert.equal(passa('US$ 15 bilhões', '15 billion dollars'), true);
  assert.equal(passa('US$ 1,7 trilhão', '$1.7 trillion of debt'), true);
  assert.equal(passa('2 a 5 meses', 'two to five months later'), true);
  assert.equal(passa('17.000', 'over 17,000 actions'), true);
  assert.equal(passa('US$ 500 mil', '$500,000 a year'), true);
});

test('a reserva do radar cresce com a quantidade de episódios', () => {
  assert.ok(custoRadar(60) > custoRadar(5) && custoRadar(0) === 0);
});
