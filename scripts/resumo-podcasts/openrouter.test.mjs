import { test } from 'node:test';
import assert from 'node:assert/strict';
import { criarCliente, criarOrcamento } from './openrouter.mjs';

const resp = (status, corpo) => ({ ok: status < 400, status, text: async () => JSON.stringify(corpo) });
const cliente = (respostas, extra = {}) => {
  const chamadas = [];
  const c = criarCliente({
    chave: 'k', orcamento: criarOrcamento(1), esperar: async () => {},
    buscar: async (url, o) => { chamadas.push({ url, cabecalhos: o.headers, corpo: JSON.parse(o.body) }); const r = respostas.shift(); if (r instanceof Error) throw r; return r; },
    ...extra,
  });
  return { c, chamadas };
};
const chat = (txt, cost = 0.02) => resp(200, { choices: [{ message: { content: txt } }], usage: { cost } });

test('orçamento: reserva até o teto e recusa o que passaria dele', () => {
  const o = criarOrcamento(0.1);
  assert.equal(o.reservar(0.06), true);
  assert.equal(o.reservar(0.06), false);
  o.liberar(0.06); o.gastar(0.03);
  assert.equal(o.reservar(0.06), true);
  assert.equal(o.gasto(), 0.03);
});

test('conversar devolve o texto e soma o custo', async () => {
  const orcamento = criarOrcamento(1);
  const { c } = cliente([chat('oi')], { orcamento });
  assert.equal(await c.conversar({ sistema: 's', usuario: 'u', maxTokens: 10 }), 'oi');
  assert.equal(orcamento.gasto(), 0.02);
});

test('toda chamada se identifica, senão o gasto aparece como "Unknown" no OpenRouter', async () => {
  const { c, chamadas } = cliente([chat('oi')]);
  await c.conversar({ sistema: 's', usuario: 'u', maxTokens: 10 });
  assert.equal(chamadas[0].cabecalhos['X-Title'], 'resumo-podcasts');
  assert.ok(chamadas[0].cabecalhos['HTTP-Referer']);
});

test('repete em 429 e em queda de rede', async () => {
  const { c, chamadas } = cliente([resp(429, {}), new Error('ECONNRESET'), chat('ok')]);
  assert.equal(await c.conversar({ sistema: 's', usuario: 'u', maxTokens: 10 }), 'ok');
  assert.equal(chamadas.length, 3);
});

test('401 e 402 não repetem e explicam o que fazer, sem vazar a chave', async () => {
  for (const [status, re] of [[401, /chave/], [402, /saldo|limite/]]) {
    const { c, chamadas } = cliente([resp(status, { error: { message: 'x' } })], { chave: 'sk-segredo' });
    await assert.rejects(c.conversar({ sistema: 's', usuario: 'u', maxTokens: 10 }), (e) => re.test(e.message) && !e.message.includes('sk-segredo'));
    assert.equal(chamadas.length, 1);
  }
});

test('erro embutido em HTTP 200 e resposta vazia viram falha', async () => {
  const ruim = () => resp(200, { error: { message: 'provedor caiu' } });
  await assert.rejects(cliente([ruim(), ruim(), ruim()]).c.conversar({ sistema: 's', usuario: 'u', maxTokens: 10 }), /provedor caiu/);
  await assert.rejects(cliente([chat(''), chat(''), chat('')]).c.conversar({ sistema: 's', usuario: 'u', maxTokens: 10 }), /vazia/);
});

test('transcrever manda o áudio em base64 e devolve o texto', async () => {
  const { c, chamadas } = cliente([resp(200, { text: ' hello ', usage: { cost: 0.002 } })]);
  assert.equal(await c.transcrever(Buffer.from('abc')), 'hello');
  assert.equal(chamadas[0].corpo.input_audio.data, Buffer.from('abc').toString('base64'));
  assert.equal(chamadas[0].corpo.language, 'en');
});

test('sem chave, falha na criação', () => {
  assert.throws(() => criarCliente({ chave: '', orcamento: criarOrcamento(1) }), /OPENROUTER_API_KEY/);
});

test('chave com espaço nas pontas é aparada; com quebra no meio é recusada sem ser ecoada', () => {
  const orcamento = criarOrcamento(1);
  assert.ok(criarCliente({ chave: ' sk-ok\n', orcamento }));
  assert.throws(() => criarCliente({ chave: 'sk-segredo\nresto', orcamento }),
    (e) => /malformada/.test(e.message) && !e.message.includes('segredo'));
});

test('a chave é mascarada em qualquer mensagem de erro', async () => {
  const erro = () => new Error('Headers.append: "Bearer sk-segredo" inválido');
  const { c } = cliente([erro(), erro(), erro()], { chave: 'sk-segredo' });
  await assert.rejects(c.transcrever(Buffer.from('a')), (e) => e.message.includes('***') && !e.message.includes('segredo'));
});

test('com o teto já gasto, nenhuma chamada nova sai', async () => {
  const orcamento = criarOrcamento(0.01);
  const { c, chamadas } = cliente([chat('oi', 0.02), chat('de novo')], { orcamento });
  await c.conversar({ sistema: 's', usuario: 'u', maxTokens: 10 });
  await assert.rejects(c.conversar({ sistema: 's', usuario: 'u', maxTokens: 10 }), /teto/);
  assert.equal(chamadas.length, 1);
});

test('trecho de áudio sem fala devolve vazio, sem repetir', async () => {
  const { c, chamadas } = cliente([resp(200, { text: '' })]);
  assert.equal(await c.transcrever(Buffer.from('a')), '');
  assert.equal(chamadas.length, 1);
});

test('com chaveExterna, não exige chave nem manda Authorization: o proxy da nuvem põe', async () => {
  const { c, chamadas } = cliente([chat('oi'), chat('oi')], { chave: undefined, chaveExterna: true });
  await c.conversar({ sistema: 's', usuario: 'u', maxTokens: 10 });
  assert.equal('Authorization' in chamadas[0].cabecalhos, false);
  const normal = cliente([chat('oi')]);
  await normal.c.conversar({ sistema: 's', usuario: 'u', maxTokens: 10 });
  assert.equal(normal.chamadas[0].cabecalhos.Authorization, 'Bearer k');
});
