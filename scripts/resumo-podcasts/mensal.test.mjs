import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lerEstado, proximoEstado } from './estado.mjs';
import { devePedirMensal, montarMensal, nomesDaLista, sugerir } from './mensal.mjs';

const MES = '2027-01';
const LISTAS = [{ podcasts: [
  { nome: 'Sobe', nivel: 'radar' }, { nome: 'Pouco', nivel: 'radar' }, { nome: 'Quieto', nivel: 'radar' }, { nome: 'Novo', nivel: 'radar' },
  { nome: 'Desce', nivel: 'nucleo' }, { nome: 'Bom', nivel: 'nucleo' },
] }];
const CONTAGENS = [
  { '2027-01': { dias: 28, programas: { Sobe: [6, 360, 0], Pouco: [20, 600, 0], Quieto: [8, 100, 0], Desce: [5, 300, 4] } }, '2026-12': { dias: 20, programas: { Quieto: [9, 100, 0] } } },
  { '2027-01': { dias: 30, programas: { Novo: [9, 90, 0], Bom: [6, 300, 1] } } },
];
const ped = (programa, titulo, extra = {}) => ({ mes: MES, tipo: 'episodio', programa, titulo, programaId: null, ...extra });
const fora = (titulo, extra = {}) => ped('Fora <da> Lista', titulo, { tipo: 'avulso', programaId: 9, ...extra });

test('contagem soma episódios, minutos e "O resumo basta" por mês e guarda 3 meses', () => {
  const agora = new Date('2027-01-31T08:00:00Z');
  const velho = { feeds: {}, vistos: {}, contagem: { '2026-10': {}, '2026-11': {}, '2026-12': {}, '2027-01': { dias: 1, programas: { P: [1, 30, 0] } } } };
  const enviados = [{ nome: 'P', minutos: 50, resumo: { ouvir: 'nao' } }, { nome: 'Q', minutos: null }];
  const { contagem } = proximoEstado(velho, { episodios: [], feedsLidos: [], agora, enviados });
  assert.deepEqual(contagem, { '2026-11': {}, '2026-12': {}, '2027-01': { dias: 2, programas: { P: [2, 80, 1], Q: [1, 60, 0] } } });
  assert.deepEqual(velho.contagem['2027-01'].programas, { P: [1, 30, 0] }); // não altera o original
  const estreia = proximoEstado(lerEstado(''), { episodios: [], feedsLidos: [], agora, enviados: [] });
  assert.deepEqual(estreia.contagem, { '2027-01': { dias: 1, programas: {} } });
});

test('pede as sugestões só nos dias 1 a 5 e com pelo menos 15 dias contados no mês anterior', () => {
  const estado = { contagem: { '2027-01': { dias: 15 } } };
  assert.equal(devePedirMensal(estado, new Date('2027-02-01T08:00:00Z')), true);
  assert.equal(devePedirMensal(estado, new Date('2027-02-05T08:00:00Z')), true);
  assert.equal(devePedirMensal(estado, new Date('2027-02-06T08:00:00Z')), false);
  assert.equal(devePedirMensal({ contagem: { '2027-01': { dias: 14 } } }, new Date('2027-02-01T08:00:00Z')), false);
  assert.equal(devePedirMensal({}, new Date('2027-02-01T08:00:00Z')), false);
  assert.equal(devePedirMensal(null, new Date('2027-02-01T08:00:00Z')), false);
});

test('regras: sobe quem é pedido, desce e sai quem não é, entra quem é pedido de fora', () => {
  const pedidos = [ped('Sobe', 'a'), ped('Sobe', 'b'), ped('Pouco', 'c'), ped('Pouco', 'd'), fora('e'), fora('f'),
    ped('Outro', 'g', { tipo: 'avulso', programaId: 10 })];
  const s = sugerir({ mes: MES, pedidos, contagens: CONTAGENS, listas: LISTAS });
  assert.deepEqual(s.subir.map((x) => x.nome), ['Sobe']); // Pouco: 2 de 20 é menos de 30%
  assert.equal(s.subir[0].custo.toFixed(2), '0.42'); // 6 × 0,012 + 6 h × 0,058
  assert.deepEqual(s.descer.map((x) => x.nome), ['Desce']);
  assert.deepEqual(s.sair.map((x) => x.nome), ['Quieto']); // Novo só tem um mês de contagem
  assert.deepEqual(s.entrar.map((x) => [x.nome, x.pedidos]), [['Fora <da> Lista', 2]]);
});

test('pedido no mês anterior segura o programa; avulso de programa da lista conta para ele', () => {
  const antes = sugerir({ mes: MES, pedidos: [ped('Quieto', 'x', { mes: '2026-12' })], contagens: CONTAGENS, listas: LISTAS });
  assert.deepEqual(antes.sair, []);
  const avulso = sugerir({ mes: MES, pedidos: [ped('sobe', 'a', { tipo: 'avulso', programaId: 3 }), ped('Sobe', 'b')], contagens: CONTAGENS, listas: LISTAS });
  assert.deepEqual([avulso.subir.map((x) => x.nome), avulso.entrar], [['Sobe'], []]);
});

test('no máximo 3 sugestões por tipo, começando pelas mais fortes', () => {
  const nomes = ['A', 'B', 'C', 'D'];
  const contagens = [{ [MES]: { dias: 30, programas: Object.fromEntries(nomes.map((n) => [n, [4, 60, 0]])) } }];
  const pedidos = nomes.flatMap((n, i) => Array.from({ length: i + 1 }, (_, k) => ped(n, `${n}${k}`)));
  const s = sugerir({ mes: MES, pedidos, contagens, listas: [{ podcasts: nomes.map((nome) => ({ nome, nivel: 'radar' })) }] });
  assert.deepEqual(s.subir.map((x) => x.nome), ['D', 'C', 'B']);
});

test('e-mail do mês: o que foi pedido, as sugestões escapadas e como aplicar', () => {
  const { assunto, html, texto } = montarMensal({ mes: MES, pedidos: [fora('e & f'), fora('g'), ped('Quieto', 'x', { mes: '2026-12' })], contagens: CONTAGENS, listas: LISTAS });
  assert.equal(assunto, 'Sugestões de podcasts: janeiro de 2027');
  assert.ok(html.includes('2 resumos detalhados') && html.includes('Fora &lt;da&gt; Lista') && html.includes('e &amp; f'));
  assert.ok(html.includes('Entrar no radar') && !html.includes('Subir para resumo completo') && html.includes('Claude'));
  assert.equal(/background(?!-color)/.test(html), false);
  assert.ok(html.trimEnd().endsWith('</div>') && texto.includes('Fora <da> Lista'));
});

test('mês sem sugestão diz isso em vez de sair vazio', () => {
  const { html } = montarMensal({ mes: MES, pedidos: [ped('Bom', 'x')], contagens: [], listas: LISTAS });
  assert.ok(html.includes('1 resumo detalhado') && html.includes('Nenhuma mudança a sugerir'));
});

test('pedido avulso de programa da lista ganha o nome da lista, pelo endereço do feed', async () => {
  const listas = [{ podcasts: [{ nome: 'All-In', nivel: 'nucleo', feed: 'https://f.com/all-in/' }] }];
  const pedidos = [ped('All-In with Chamath', 'a', { programaId: 1 }), ped('All-In with Chamath', 'b', { programaId: 1 }),
    ped('Outro', 'c', { programaId: 2 }), ped('Sem resposta', 'd', { programaId: 3 }), ped('Do botão', 'e')];
  const chamados = [];
  const buscarFeed = async (id) => {
    chamados.push(id);
    if (id === 3) throw new Error('fora do ar');
    return { feed: id === 1 ? 'http://F.com/all-in' : 'https://outro.com/rss' };
  };
  const prontos = await nomesDaLista(pedidos, listas, buscarFeed);
  assert.deepEqual(prontos.map((p) => p.programa), ['All-In', 'All-In', 'Outro', 'Sem resposta', 'Do botão']);
  assert.deepEqual(chamados, [1, 2, 3]); // uma consulta por programa
  assert.deepEqual(sugerir({ mes: MES, pedidos: prontos, contagens: [], listas }).entrar, []);
});
