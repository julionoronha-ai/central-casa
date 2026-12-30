import { test } from 'node:test';
import assert from 'node:assert/strict';
import { limparComMinutos } from './feed-lib.mjs';
import { detalharEpisodio, validarDetalhe } from './resumir-detalhe.mjs';
import { montarAviso, montarDetalhe } from './build-detalhe.mjs';
import { lerPedido } from './detalhar.mjs';

const BLOCO = { minuto: 5, titulo: 'Bloco', texto: 'parágrafo um\n\nparágrafo dois' };
const BOM = {
  quem: 'Ana <CEO>', tese: 'A tese.', blocos: [BLOCO, { ...BLOCO, minuto: 7 }, { ...BLOCO, minuto: null }],
  contrapontos: ['c1'], numeros: [{ numero: '24', o_que: 'boletins', trecho: 'found 24 different newsletter services' }],
  termos: [{ termo: 'ETF', explicacao: 'fundo negociado em bolsa' }], citados: [{ nome: 'Livro X', o_que: 'livro' }],
  trechos: [{ minuto: 10, porque: 'explica' }, { minuto: 999, porque: 'não existe' }], ouvir: 'parcial', ouvir_porque: 'para quem investe',
};
const TEXTO = '[minuto 0] he found 24 [minuto 5] different newsletter services [minuto 10] fim';
const EP = { nome: 'P', titulo: 'T & U', descricao: 'd', minutos: 60, link: 'https://ex.com/a?b=1&c=2', publicado: '2026-12-30T10:00:00Z', fonte: 'transcrição automática' };

test('marca os minutos de 5 em 5 a partir da legenda, sem deixar numeração solta', () => {
  const srt = '1\n00:00:01,000 --> 00:00:03,000\nOi gente\n\n2\n00:04:59,000 --> 00:05:01,000\nainda aqui\n\n3\n00:05:02,000 --> 00:05:04,000\nBloco dois\n\n4\n01:10:00,000 --> 01:10:02,000\nFim';
  assert.equal(limparComMinutos(srt), '[minuto 0] Oi gente ainda aqui [minuto 5] Bloco dois [minuto 70] Fim');
  assert.equal(limparComMinutos('WEBVTT\n\n05:10.000 --> 05:12.000\n<v Ana>Olá'), '[minuto 5] Ana: Olá');
  assert.equal(limparComMinutos('texto sem horário'), 'texto sem horário');
});

test('validarDetalhe exige o essencial e descarta minuto que não existe na transcrição', () => {
  const r = validarDetalhe(BOM, TEXTO);
  assert.deepEqual(r.blocos.map((b) => b.minuto), [5, null, null]);
  assert.deepEqual(r.trechos.map((t) => t.minuto), [10]);
  assert.throws(() => validarDetalhe({ ...BOM, tese: '' }, TEXTO), /tese/);
  assert.throws(() => validarDetalhe({ ...BOM, blocos: [BLOCO] }, TEXTO), /blocos/);
  assert.deepEqual(validarDetalhe({ ...BOM, termos: 'x', citados: null }, TEXTO).termos, []);
});

test('o número é conferido mesmo quando a marca de minuto cai no meio do trecho', async () => {
  const r = await detalharEpisodio({ conversar: async () => JSON.stringify(BOM) }, EP, TEXTO);
  assert.equal(r.numeros.length, 1);
  const falso = { ...BOM, numeros: [{ numero: '99', o_que: 'x', trecho: 'found 99 different newsletter services' }] };
  assert.equal((await detalharEpisodio({ conversar: async () => JSON.stringify(falso) }, EP, TEXTO)).numeros.length, 0);
});

test('resposta malformada ganha uma segunda chance, e só uma', async () => {
  let vezes = 0;
  const conversar = async () => { vezes += 1; return 'nada'; };
  await assert.rejects(detalharEpisodio({ conversar }, EP, TEXTO), /JSON/);
  assert.equal(vezes, 2);
});

test('e-mail detalhado: escapa, separa parágrafos, mostra minutos e não usa `background`', () => {
  const { html, texto, assunto } = montarDetalhe(EP, validarDetalhe(BOM, TEXTO));
  assert.equal(assunto, 'Resumo detalhado: P, T & U');
  assert.ok(html.includes('T &amp; U') && html.includes('Ana &lt;CEO&gt;') && html.includes('b=1&amp;c=2'));
  assert.ok(html.includes('minuto 5') && html.includes('parágrafo um</p>'));
  assert.equal(/background(?!-color)/.test(html), false);
  assert.ok(Math.max(...html.split('\n').map((l) => l.length)) < 2500);
  assert.ok(html.trimEnd().endsWith('</div></div>') && texto.includes('Bloco'));
});

test('seções vazias somem do e-mail', () => {
  const vazio = validarDetalhe({ ...BOM, contrapontos: [], numeros: [], termos: [], citados: [], trechos: [] }, TEXTO);
  const { html } = montarDetalhe(EP, vazio);
  for (const t of ['Contrapontos', 'Números', 'Termos', 'Citados', 'Trechos']) assert.equal(html.includes(t), false);
});

test('aviso de falha diz o motivo e leva ao episódio', () => {
  const { html, assunto } = montarAviso(EP, 'áudio HTTP 404');
  assert.equal(assunto, 'Não consegui detalhar: P, T & U');
  assert.ok(html.includes('áudio HTTP 404') && html.includes('https://ex.com/a?b=1&amp;c=2'));
});

test('lerPedido só aceita hash e bilhete bem formados', () => {
  const hash = 'a'.repeat(64);
  const bilhete = '0b8f7a52-3c1d-4e5f-8a9b-0c1d2e3f4a5b';
  assert.deepEqual(lerPedido({ pedido: hash, bilhete }), { hash, bilhete });
  assert.throws(() => lerPedido({ pedido: `${hash}; rm -rf /`, bilhete }), /pedido inválido/);
  assert.throws(() => lerPedido({ pedido: hash, bilhete: 'x' }), /pedido inválido/);
  assert.throws(() => lerPedido({}), /pedido inválido/);
});
