import { test } from 'node:test';
import assert from 'node:assert/strict';
import { feedDoPrograma } from './apple.mjs';
import { montarAviso, montarDetalhe } from './build-detalhe.mjs';
import { acharPedido } from './detalhar.mjs';
import { idiomaDoTexto } from './idioma.mjs';
import { criarCliente, criarOrcamento } from './openrouter.mjs';
import { detalharEpisodio, validarDetalhe } from './resumir-detalhe.mjs';
import { transcreverPartes } from './transcricao.mjs';

const resposta = (corpo, status = 200) => async () => new Response(JSON.stringify(corpo), { status });
const NUMERO = { numero: '24', o_que: 'boletins', trecho: 'found 24 different newsletter services' };
const BOM = {
  quem: 'Ana', tese: 'A tese.', blocos: [{ minuto: 5, titulo: 'Um', texto: 'p1\n\np2' }, { minuto: null, titulo: 'Dois', texto: 'p3' }],
  contrapontos: ['c1'], numeros: [NUMERO], termos: [{ termo: 'ETF', explicacao: 'fundo' }],
  citados: [{ nome: 'Livro X', o_que: 'livro' }], trechos: [{ minuto: 5, porque: 'explica' }], ouvir: 'parcial', ouvir_porque: 'para quem investe',
};
const TEXTO = '[minuto 0] he found 24 different newsletter services [minuto 5] fim';
const EP = { nome: 'P', titulo: 'T & U', descricao: 'd', minutos: 60, link: 'https://ex.com/a?b=1&c=2', publicado: '2026-12-30T01:00:00Z', fonte: 'transcrição automática' };

test('o feed vem da Apple pelo número do programa', async () => {
  let url;
  const buscar = async (u) => { url = u; return new Response(JSON.stringify({ results: [{ collectionId: 7, collectionName: 'Show', feedUrl: 'https://f/rss' }] })); };
  assert.deepEqual(await feedDoPrograma(7, buscar), { nome: 'Show', feed: 'https://f/rss' });
  assert.ok(url.startsWith('https://itunes.apple.com/lookup?id=7&'));
});

test('programa sem feed, trocado ou fora do catálogo diz o motivo', async () => {
  await assert.rejects(feedDoPrograma(7, resposta({ results: [{ collectionId: 7, collectionName: 'S' }] })), /feed aberto/);
  await assert.rejects(feedDoPrograma(7, resposta({ results: [{ collectionId: 7, collectionName: 'S', feedUrl: 'file:///etc/passwd' }] })), /feed aberto/);
  await assert.rejects(feedDoPrograma(7, resposta({ results: [{ collectionId: 8, collectionName: 'S', feedUrl: 'https://f' }] })), /feed aberto/);
  await assert.rejects(feedDoPrograma(7, resposta({ results: [] })), /feed aberto/);
  await assert.rejects(feedDoPrograma(7, resposta({}, 503)), /Apple.*503/);
});

test('idioma pelo texto: português, inglês ou nenhum dos dois', () => {
  assert.equal(idiomaDoTexto('Então, você não sabe como isso é difícil para uma pessoa em casa, com um filho e os pais também.'), 'pt');
  assert.equal(idiomaDoTexto('So you know that this is the kind of thing we want to talk about, and it was great.'), 'en');
  assert.equal(idiomaDoTexto('Bueno, los mercados están muy fuertes y es una locura, pero el dólar sube en las bolsas.'), null);
  assert.equal(idiomaDoTexto('Und dann haben wir uns gefragt, ob das wirklich der richtige Weg für die Firma ist.'), null);
  assert.equal(idiomaDoTexto(''), null);
});

test('idioma desconhecido: resume, mas sem o quadro de números, que não dá para conferir', async () => {
  const cliente = { conversar: async () => JSON.stringify(BOM) };
  assert.equal((await detalharEpisodio(cliente, EP, TEXTO, null)).numeros.length, 0);
  assert.equal((await detalharEpisodio(cliente, EP, TEXTO, 'en')).numeros.length, 1);
});

test('transcrição sem idioma definido não manda o campo ao OpenRouter', async () => {
  const corpos = [];
  const buscar = async (_, o) => { corpos.push(JSON.parse(o.body)); return new Response(JSON.stringify({ text: 'oi' })); };
  for (const idioma of [null, 'pt', undefined]) {
    await criarCliente({ chave: 'k', orcamento: criarOrcamento(1), idioma, buscar }).transcrever(Buffer.from('x'));
  }
  assert.deepEqual(corpos.map((c) => c.language), [undefined, 'pt', 'en']);
});

test('email.txt traz o resumo inteiro em Markdown e a ficha para o segundo cérebro', () => {
  const { texto } = montarDetalhe(EP, validarDetalhe(BOM, TEXTO));
  for (const t of ['# T & U', '**Em resumo:** A tese.', '## Um (minuto 5)\n\np1\n\np2', '## Dois\n\np3', '- c1',
    '- **24**: boletins', '- **ETF**: fundo', '- **Livro X**: livro', '- **Minuto 5**: explica', '**Vale em parte.** para quem investe']) {
    assert.ok(texto.includes(t), t);
  }
  assert.ok(texto.endsWith('\n---\nprograma: P\ntitulo: T & U\npublicado: 2026-12-29\nminutos: 60\nfonte: transcrição automática\nlink: https://ex.com/a?b=1&c=2'));
});

test('aviso do pedido avulso: sem data inventada e com o caminho certo para tentar de novo', () => {
  const { html } = montarAviso({ nome: 'P', titulo: 'T', publicado: null, minutos: null, link: '', avulso: true }, 'motivo');
  assert.equal(/1970|1969/.test(html), false);
  assert.ok(html.includes('Pedir outro episódio') && !html.includes('botão do e-mail original'));
});

test('o pedido do botão sai do estado; avulso e mensal saem da função, pelo bilhete', async () => {
  const alvo = { hash: 'h', bilhete: 'b' };
  const nunca = async () => { throw new Error('não era para consultar'); };
  const doBotao = await acharPedido(alvo, [null, { pedidos: { h: { nome: 'P' } } }], nunca);
  assert.deepEqual(doBotao, { tipo: 'episodio', registro: { nome: 'P' } });

  let corpo;
  const dados = { programaId: 7, episodio: 'g', programa: 'P', titulo: 'T' };
  const avulso = await acharPedido(alvo, [{ feeds: {} }], async (c) => { corpo = c; return { tipo: 'avulso', dados }; });
  assert.deepEqual(corpo, { bilhete: 'b', consulta: true });
  assert.deepEqual([avulso.registro.id, avulso.registro.nome, avulso.registro.programaId, avulso.registro.avulso], ['g', 'P', 7, true]);

  const mensal = await acharPedido(alvo, [], async () => ({ tipo: 'mensal', dados: { mes: '2027-01' }, pedidos: [] }));
  assert.deepEqual(mensal, { tipo: 'mensal', mes: '2027-01', pedidos: [] });
  await assert.rejects(acharPedido(alvo, [], async () => ({ tipo: 'episodio', dados: null })), /pedido desconhecido/);
});

test('idioma desconhecido: uma parte serve de amostra e as outras seguem o idioma dela', async () => {
  const pt = 'então você não sabe como isso é difícil para uma pessoa com um filho em casa';
  const chamadas = [];
  const cliente = { transcrever: async (parte, idioma) => { chamadas.push([parte, idioma]); return `${parte} ${pt}`; } };
  const textos = await transcreverPartes(cliente, ['a', 'b', 'c'], { detectar: true, ler: async (p) => p });
  assert.deepEqual(textos.map((t) => t[0]), ['a', 'b', 'c']);
  assert.deepEqual(chamadas, [['b', undefined], ['a', 'pt'], ['c', 'pt']]);

  chamadas.length = 0;
  await transcreverPartes(cliente, ['a'], { detectar: true, ler: async (p) => p });
  await transcreverPartes(cliente, ['x', 'y'], { detectar: false, ler: async (p) => p });
  assert.deepEqual(chamadas, [['a', undefined], ['x', undefined], ['y', undefined]]);
});
