// O que a edição brasileira muda. A estrangeira é o padrão e fica coberta pelos outros testes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { montarEmail } from './build-email.mjs';
import { selecionarNovos } from './feed-lib.mjs';
import { criarCliente, criarOrcamento } from './openrouter.mjs';
import { conferirNumeros, resumirEpisodio } from './resumir.mjs';

const lista = JSON.parse(readFileSync(new URL('./podcasts-br.json', import.meta.url), 'utf8'));
const EP = { nome: 'P', titulo: 'T', descricao: 'd', minutos: 30 };
const COMPLETO = {
  quem: 'Ana', tese: 'T', pontos: ['a'], ouvir: 'sim', ouvir_porque: 'p',
  numeros: [{ numero: '1,7%', o_que: 'inflação', trecho: 'inflação ficou em 1,7% no ano' }],
};

test('podcasts-br.json: 25 programas, 15 no núcleo, sem feed repetido', () => {
  const { podcasts } = lista;
  assert.equal(podcasts.length, 25);
  assert.equal(podcasts.filter((p) => p.nivel === 'nucleo').length, 15);
  assert.ok(podcasts.every((p) => ['nucleo', 'radar'].includes(p.nivel) && p.feed.startsWith('https://')));
  assert.equal(new Set(podcasts.map((p) => p.feed)).size, 25);
  assert.equal(lista.idioma, 'pt');
});

test('só o Jota Jota aceita episódio com menos de 5 minutos', () => {
  assert.deepEqual(lista.podcasts.filter((p) => 'minMinutos' in p).map((p) => p.nome), ['Jota Jota Podcast']);
  const eps = [1, 3, 30].map((minutos) => ({ id: `e${minutos}`, publicado: '2026-12-23T10:00:00.000Z', minutos }));
  const janela = { desde: new Date('2026-12-23T00:00:00Z'), ate: new Date('2026-12-24T00:00:00Z'), vistos: new Set() };
  assert.equal(selecionarNovos(eps, janela).length, 1);
  assert.equal(selecionarNovos(eps, { ...janela, minMinutos: 1 }).length, 3);
});

test('conferirNumeros em português: acento, vírgula decimal, ponto de milhar e por extenso', () => {
  const texto = 'A inflação ficou em 1,7% no ano, são 17.000 ações, uma dívida de dois bilhões de reais, três em cada dez famílias, uma empresa muito boa, cresceu 15 por cento, valor por cento enfim';
  const passa = (numero, trecho) => conferirNumeros([{ numero, o_que: 'y', trecho }], texto, 'pt').length === 1;
  assert.equal(passa('1,7%', 'inflação ficou em 1,7% no ano'), true);
  assert.equal(passa('17 mil', 'são 17.000 ações'), true);
  assert.equal(passa('R$ 2 bilhões', 'dívida de dois bilhões de reais'), true);
  assert.equal(passa('3 em 10', 'três em cada dez famílias'), true);
  assert.equal(passa('15%', 'cresceu 15 por cento'), true);
  assert.equal(passa('17%', 'inflação ficou em 17% no ano'), false);
  assert.equal(passa('90%', 'uma empresa muito boa'), false);
  assert.equal(passa('90%', 'valor por cento enfim'), false);
  assert.equal(passa('R$ 9 bilhões', 'dívida de nove bilhões de reais'), false);
});

test('resumirEpisodio pede o trecho em português e mantém o número conferido', async () => {
  let sistema;
  const cliente = { conversar: async (p) => { sistema = p.sistema; return JSON.stringify(COMPLETO); } };
  const r = await resumirEpisodio(cliente, EP, 'A inflação ficou em 1,7% no ano.', 'pt');
  assert.match(sistema, /original em português/);
  assert.equal(r.numeros.length, 1);
  await resumirEpisodio(cliente, EP, 'x');
  assert.match(sistema, /original em inglês/);
});

test('episódio breve pede só a ideia central e recusa resposta sem ela', async () => {
  const breve = { ...EP, minutos: 3, breve: true };
  const r = await resumirEpisodio({ conversar: async () => '{"tese":"Consistência vence talento."}' }, breve, 'x', 'pt');
  assert.deepEqual(r, { tese: 'Consistência vence talento.' });
  await assert.rejects(resumirEpisodio({ conversar: async () => '{"tese":""}' }, breve, 'x', 'pt'), /tese/);
});

test('transcrever manda o idioma e o modelo da lista; no Whisper, prefere a Groq, com reserva se ela cair', async () => {
  const corpos = [];
  const buscar = async (_, o) => {
    corpos.push(JSON.parse(o.body));
    return { ok: true, status: 200, text: async () => '{"text":"oi"}' };
  };
  const base = { chave: 'k', orcamento: criarOrcamento(1), buscar };
  await criarCliente({ ...base, idioma: lista.idioma, modeloAudio: lista.modeloAudio }).transcrever(Buffer.from('a'));
  assert.equal(corpos[0].language, 'pt');
  assert.equal(corpos[0].model, 'cohere/transcribe-2-nano');
  assert.equal('provider' in corpos[0], false);
  await criarCliente(base).transcrever(Buffer.from('a'));
  assert.equal(corpos[1].model, 'openai/whisper-large-v3-turbo');
  assert.deepEqual(corpos[1].provider, { order: ['groq'], allow_fallbacks: true });
});

test('se o modelo da lista falhar, o resto sai pelo Whisper, sem repetir a espera; sem saldo, para na hora', async () => {
  const comFalha = (status) => {
    const modelos = [];
    const buscar = async (_, o) => {
      const { model } = JSON.parse(o.body);
      modelos.push(model);
      const ok = model.startsWith('openai/');
      return { ok, status: ok ? 200 : status, text: async () => '{"text":"oi"}' };
    };
    const cliente = criarCliente({
      chave: 'k', orcamento: criarOrcamento(1), buscar, esperar: async () => {}, modeloAudio: 'cohere/transcribe-2-nano',
    });
    return { cliente, modelos };
  };
  const fora = comFalha(503);
  const [cohere, whisper] = ['cohere/transcribe-2-nano', 'openai/whisper-large-v3-turbo'];
  assert.equal(await fora.cliente.transcrever(Buffer.from('a')), 'oi');
  assert.equal(await fora.cliente.transcrever(Buffer.from('b')), 'oi');
  assert.deepEqual(fora.modelos, [cohere, cohere, whisper, whisper]);
  const recusado = comFalha(403);
  assert.equal(await recusado.cliente.transcrever(Buffer.from('a')), 'oi');
  assert.deepEqual(recusado.modelos, [cohere, whisper]);
  const semSaldo = comFalha(402);
  await assert.rejects(semSaldo.cliente.transcrever(Buffer.from('a')), /saldo/);
  assert.deepEqual(semSaldo.modelos, [cohere]);
});

test('e-mail: título próprio e breves em seção separada, contados como resumidos', () => {
  const email = (o) => montarEmail({
    nucleo: [], radar: [], falhas: [], monitorados: 23, agora: new Date('2026-12-28T09:20:00Z'), titulo: lista.titulo, ...o,
  });
  const breve = { nome: 'Jota Jota', titulo: 'T', minutos: 3, link: 'https://ex.com/a', resumo: { tese: 'Vá <já>.' } };
  const { assunto, html, texto } = email({ breves: [breve, breve] });
  assert.equal(assunto, 'Resumo Podcasts Brasil 28/12/2026: 2 resumidos, 0 no radar');
  assert.ok(html.includes('Rápidos') && html.includes('Vá &lt;já&gt;.') && html.includes('2 resumidos, 0 no radar'));
  assert.equal(html.includes('Em um minuto'), false);
  assert.ok(texto.includes('Vá <já>.'));
  assert.throws(() => email({}), /nada a enviar/);
});

test('em português, o valor precisa bater com vírgula e escala, e "meio" solto não é número', () => {
  const texto = 'inflação de 1,7% no ano, cerca de 17.000 empregos, desde o ano 2000 até aqui, foram 5 milhões de reais, uns 17 mil reais por mês, quase 2 milhões e meio de pessoas, crescimento por meio de aquisições, a pauta de meio ambiente, perdeu meio milhão de clientes, subiu um por cento ontem, um valor de 8,35 bilhões';
  const passa = (numero, trecho) => conferirNumeros([{ numero, o_que: 'y', trecho }], texto, 'pt').length === 1;
  assert.equal(passa('17%', 'inflação de 1,7% no ano'), false);
  assert.equal(passa('1,7 mil', 'cerca de 17.000 empregos'), false);
  assert.equal(passa('20%', 'desde o ano 2000'), false);
  assert.equal(passa('R$ 5 bilhões', 'foram 5 milhões de reais'), false);
  assert.equal(passa('30%', 'crescimento por meio de aquisições'), false);
  assert.equal(passa('45%', 'a pauta de meio ambiente'), false);
  assert.equal(passa('R$ 17.000', '17 mil reais por mês'), true);
  assert.equal(passa('2,5 milhões', '2 milhões e meio de pessoas'), true);
  assert.equal(passa('500 mil', 'perdeu meio milhão de clientes'), true);
  assert.equal(passa('1%', 'subiu um por cento ontem'), true);
  assert.equal(passa('US$ 8,35 bi', 'um valor de 8,35 bilhões'), true);
});
