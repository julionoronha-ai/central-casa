import { test } from 'node:test';
import assert from 'node:assert/strict';
import { montarEmail } from './build-email.mjs';

const AGORA = new Date('2026-12-28T09:20:00Z');
const ep = (nome, ouvir) => ({
  nome, titulo: `T <${nome}>`, minutos: 50, link: 'https://ex.com/a?b=1&c=2', fonte: 'transcrição do programa',
  resumo: { quem: 'Ana & Bia', tese: `tese ${nome}`, pontos: ['p1'], numeros: [{ numero: '70%', o_que: 'dívida' }], ouvir, ouvir_porque: 'porque' },
});
const radar = { nome: 'R', titulo: 'Título R', minutos: null, link: '', linha: null };
const montar = (o = {}) => montarEmail({ nucleo: [ep('A', 'nao'), ep('B', 'sim')], radar: [radar], falhas: [], monitorados: 44, agora: AGORA, ...o });

test('o Gmail apaga a abreviação `background`: só pode sair background-color', () => {
  assert.equal(/background(?!-color)/.test(montar().html), false);
});

test('assunto com data de São Paulo e contagens', () => {
  assert.equal(montar().assunto, 'Resumo Podcasts 28/12/2026: 2 resumidos, 1 no radar');
});

test('escapa HTML vindo dos feeds e do modelo', () => {
  const { html } = montar();
  assert.ok(html.includes('T &lt;B&gt;') && html.includes('Ana &amp; Bia') && html.includes('b=1&amp;c=2'));
  assert.equal(html.includes('T <B>'), false);
});

test('ordena por vale ouvir e o radar sem linha mostra o título', () => {
  const { html } = montar();
  assert.ok(html.indexOf('tese B') < html.indexOf('tese A'));
  assert.ok(html.includes('Título R'));
});

test('falhas aparecem no rodapé; sem falhas, diz que não houve', () => {
  assert.ok(montar({ falhas: ['Odd Lots: HTTP 500'] }).html.includes('Odd Lots: HTTP 500'));
  assert.ok(montar().html.includes('Nenhuma falha'));
});

test('avisa no topo quando nenhum resumo completo saiu por falha', () => {
  const aviso = 'Nenhum resumo completo hoje';
  assert.ok(montar({ nucleo: [], falhas: ['X: sem saldo'] }).html.includes(aviso));
  assert.equal(montar({ nucleo: [] }).html.includes(aviso), false);
  assert.equal(montar({ falhas: ['X: sem saldo'] }).html.includes(aviso), false);
});

test('funciona só com radar, e recusa e-mail vazio', () => {
  assert.equal(montar({ nucleo: [] }).html.includes('Em um minuto'), false);
  assert.throws(() => montar({ nucleo: [], radar: [] }), /nada a enviar/);
});

test('o HTML sai em várias linhas, para a sessão conseguir ler inteiro', () => {
  assert.ok(Math.max(...montar().html.split('\n').map((l) => l.length)) < 1500);
});

test('versão em texto traz tese e link', () => {
  const { texto } = montar();
  assert.ok(texto.includes('tese B') && texto.includes('https://ex.com/a?b=1&c=2'));
});
