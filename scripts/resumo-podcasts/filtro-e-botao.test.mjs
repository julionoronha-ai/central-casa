import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { linhasDoRadar } from './resumir.mjs';
import { montarEmail } from './build-email.mjs';
import { calcularJanela, lerEstado, proximoEstado } from './estado.mjs';
import { comPedidos, linkDoAcesso, linkDoPedido, novoAcesso } from './pedidos.mjs';
import { ehCodigo, hashDe } from '../../supabase/functions/pedir-resumo/codigo.mjs';

const AGORA = new Date('2026-12-31T08:00:00Z');
const ep = (o = {}) => ({ id: 'g1', nome: 'P', titulo: 'T', descricao: 'd', publicado: '2026-12-30T10:00:00Z', minutos: 60, link: 'https://ex.com/a', ...o });
const resumo = { quem: 'Ana', tese: 'tese', pontos: ['p'], numeros: [], ouvir: 'sim', ouvir_porque: 'x' };
const responder = (obj) => ({ conversar: async () => JSON.stringify(obj) });

test('só os generalistas combinados têm filtro de tema', () => {
  const comFiltro = (arq) => JSON.parse(readFileSync(new URL(arq, import.meta.url))).podcasts.filter((p) => p.filtro).map((p) => p.nome);
  assert.deepEqual(comFiltro('podcasts.json'), ['The Joe Rogan Experience']);
  assert.deepEqual(comFiltro('podcasts-br.json'), ['Flow Podcast', 'Inteligência Ltda.']);
});

test('o filtro tira só episódio de programa com filtro', async () => {
  const eps = [ep(), ep({ filtro: true }), ep({ filtro: true })];
  const r = await linhasDoRadar(responder({ itens: { 0: 'a', 2: 'c' }, fora: ['0', '1'] }), eps);
  assert.deepEqual(r.fora, [false, true, false]);
  assert.deepEqual(r.linhas, ['a', null, 'c']);
});

test('na dúvida o episódio aparece: linha escrita, resposta sem "fora" ou falha do modelo', async () => {
  const eps = [ep({ filtro: true })];
  assert.deepEqual((await linhasDoRadar(responder({ itens: { 0: 'a' }, fora: ['0'] }), eps)).fora, [false]);
  assert.deepEqual((await linhasDoRadar(responder({ itens: {} }), eps)).fora, [false]);
  assert.deepEqual((await linhasDoRadar(responder({ itens: {}, fora: 'tudo' }), eps)).fora, [false]);
  const falha = await linhasDoRadar({ conversar: async () => { throw new Error('x'); } }, eps);
  assert.deepEqual(falha.fora, [false]);
});

test('cada episódio ganha um código próprio, e o registro guarda só o hash', () => {
  const { episodios, pedidos } = comPedidos([ep(), ep({ id: 'g2' })], 'podcasts.json', AGORA);
  const [a, b] = episodios.map((e) => e.codigo);
  assert.ok(ehCodigo(a) && ehCodigo(b) && a !== b);
  assert.deepEqual(pedidos[hashDe(a)], { lista: 'podcasts.json', nome: 'P', id: 'g1', titulo: 'T', link: 'https://ex.com/a', em: AGORA.toISOString() });
  assert.equal(JSON.stringify(pedidos).includes(a), false);
});

test('ehCodigo recusa o que não veio de um e-mail', () => {
  for (const ruim of ['', 'curto', 'ABCDEFGHJKMN', '0123456789ab ', '../../etc/pas', null, 12]) assert.equal(ehCodigo(ruim), false);
});

test('o estado guarda os pedidos por 30 dias e aceita estado antigo sem eles', () => {
  const antigo = lerEstado(JSON.stringify({ feeds: {}, vistos: {} }));
  const pedidos = { novo: { em: AGORA.toISOString() } };
  assert.deepEqual(proximoEstado(antigo, { episodios: [], feedsLidos: [], agora: AGORA, pedidos }).pedidos, pedidos);
  const cheio = { feeds: {}, vistos: {}, pedidos: { velho: { em: '2026-11-20T00:00:00Z' }, ontem: { em: '2026-12-30T08:00:00Z' } } };
  const d = proximoEstado(cheio, { episodios: [], feedsLidos: [], agora: AGORA, pedidos });
  assert.deepEqual(Object.keys(d.pedidos).sort(), ['novo', 'ontem']);
  assert.equal(calcularJanela(cheio, AGORA).vistos.size, 0);
});

test('o botão sai no radar e nos resumos completos, e não nos rápidos nem sem código', () => {
  const html = montarEmail({
    nucleo: [{ ...ep({ codigo: '0123456789ab' }), fonte: 'f', resumo }],
    breves: [{ ...ep({ codigo: 'cdefghjkmnpq' }), breve: true, resumo: { tese: 'curta' } }],
    radar: [{ ...ep({ codigo: 'rstvwxyz0123' }), linha: 'l' }, { ...ep(), linha: 'm' }],
    falhas: [], monitorados: 2, agora: AGORA,
  }).html;
  assert.ok(html.includes(linkDoPedido('0123456789ab')) && html.includes(linkDoPedido('rstvwxyz0123')));
  assert.equal(html.includes('cdefghjkmnpq'), false);
  assert.equal(html.match(/>Resumo detalhado</g).length, 2);
  assert.equal(/background(?!-color)/.test(html), false);
});

test('o rodapé conta os episódios fora do tema', () => {
  const montar = (fora) => montarEmail({ nucleo: [], radar: [{ ...ep(), linha: 'l' }], falhas: [], monitorados: 2, agora: AGORA, fora }).html;
  assert.ok(montar([ep({ nome: 'Flow' }), ep({ nome: 'Flow' }), ep({ nome: 'Rogan' })]).includes('Fora do tema: 3 episódios (Flow 2, Rogan 1).'));
  assert.ok(montar([ep({ nome: 'Flow' })]).includes('Fora do tema: 1 episódio (Flow 1).'));
  assert.equal(montar([]).includes('Fora do tema'), false);
});

test('cada e-mail leva um código próprio para a página "Pedir outro episódio"', () => {
  const { codigo, pedidos } = novoAcesso(AGORA);
  assert.ok(ehCodigo(codigo) && codigo !== novoAcesso(AGORA).codigo);
  assert.deepEqual(pedidos, { [hashDe(codigo)]: { tipo: 'avulso', em: AGORA.toISOString() } });
  const montar = (acesso) => montarEmail({ nucleo: [], radar: [{ ...ep(), linha: 'l' }], falhas: [], monitorados: 2, agora: AGORA, acesso }).html;
  assert.ok(montar(codigo).includes(`href="${linkDoAcesso(codigo)}"`) && montar(codigo).includes('Pedir outro episódio'));
  assert.equal(montar(undefined).includes('Pedir outro'), false);
});
