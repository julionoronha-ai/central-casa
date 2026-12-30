import { test } from 'node:test';
import assert from 'node:assert/strict';
import { atender } from '../../supabase/functions/pedir-resumo/atender.mjs';
import { hashDe } from '../../supabase/functions/pedir-resumo/codigo.mjs';
import { intervalo, mesAnterior, mesDe } from '../../supabase/functions/pedir-resumo/meses.mjs';

const ACESSO = '0123456789abcdefghjk';
const BOTAO = 'zzzz456789abcdefghjk';
const BILHETE = '0b8f7a52-3c1d-4e5f-8a9b-0c1d2e3f4a5b';
const ENV = { SUPABASE_URL: 'https://bd', SUPABASE_SERVICE_ROLE_KEY: 'svc', ROTINA_URL: 'https://rotina/fire', ROTINA_TOKEN: 'tok' };
const EP = { programaId: 1498261768, episodio: 'guid-1', programa: 'Não Inviabilize', titulo: 'PARCELAS' };
const DIA_2 = new Date('2027-02-02T08:00:00Z');
const MES = '2027-01';
const json = (corpo, status = 200) => new Response(JSON.stringify(corpo), { status });

function cenario({ situacao = 'aceito', acesso = {}, reserva = [], linhas = [], agora } = {}) {
  const chamadas = [];
  const em = new Date().toISOString();
  const pedidos = {
    [hashDe(ACESSO)]: { tipo: 'avulso', em, ...acesso },
    [hashDe(BOTAO)]: { lista: 'podcasts.json', nome: 'P', id: 'g', titulo: 'T', em },
  };
  const buscar = async (url, o = {}) => {
    chamadas.push({ url: decodeURIComponent(url), corpo: o.body && JSON.parse(o.body), metodo: o.method });
    if (url.includes('githubusercontent')) return json(url.includes('podcasts-br') ? { feeds: {} } : { pedidos });
    if (url.includes('reservar_pedido')) return json([{ situacao, bilhete: situacao === 'aceito' ? BILHETE : null, quando: null }]);
    if (url.includes(`bilhete=eq.`)) return json(reserva);
    if (url.includes('pedidos_resumo')) return json(linhas);
    return json({});
  };
  const enviar = async (corpo) => {
    const res = await atender(new Request('https://f', { method: 'POST', body: JSON.stringify(corpo) }), { env: ENV, buscar, agora });
    return { status: res.status, corpo: await res.json() };
  };
  return { enviar, disparos: () => chamadas.filter((c) => c.url === ENV.ROTINA_URL), reservas: () => chamadas.filter((c) => c.url.includes('reservar_pedido')), chamadas };
}

test('avulso: guarda qual é o episódio na tabela privada e dispara com o mesmo texto de sempre', async () => {
  const c = cenario();
  const r = await c.enviar({ codigo: ACESSO, avulso: { ...EP, feed: 'http://169.254.169.254/' } });
  const hash = hashDe('avulso:1498261768:guid-1');
  assert.deepEqual([r.status, r.corpo.situacao, r.corpo.titulo, r.corpo.programa], [202, 'aceito', 'PARCELAS', 'Não Inviabilize']);
  assert.deepEqual(c.reservas()[0].corpo, {
    p_hash: hash, p_programa: 'Não Inviabilize', p_titulo: 'PARCELAS', p_denovo: false, p_tipo: 'avulso', p_dados: EP,
  });
  assert.deepEqual(c.disparos()[0].corpo, { text: `pedido: ${hash}\nbilhete: ${BILHETE}` });
});

test('avulso: programa e título perdem links e quebras de linha; o id do episódio fica como veio', async () => {
  const c = cenario();
  await c.enviar({ codigo: ACESSO, avulso: { ...EP, episodio: 'https://x.com/?p=1', titulo: 'Clique\nem https://golpe.com/x  já' } });
  const { p_titulo: titulo, p_dados: dados } = c.reservas()[0].corpo;
  assert.deepEqual([titulo, dados.titulo, dados.episodio], ['Clique em já', 'Clique em já', 'https://x.com/?p=1']);
});

test('avulso repetido ou no limite não dispara', async () => {
  for (const situacao of ['ja_enviado', 'andamento', 'limite']) {
    const c = cenario({ situacao });
    assert.equal((await c.enviar({ codigo: ACESSO, avulso: EP })).corpo.situacao, situacao);
    assert.equal(c.disparos().length, 0);
  }
});

test('cada código serve só para o que foi feito', async () => {
  const c = cenario();
  assert.equal((await c.enviar({ codigo: BOTAO, avulso: EP })).status, 404);
  assert.equal((await c.enviar({ codigo: ACESSO })).status, 404);
  const vencido = cenario({ acesso: { em: new Date(Date.now() - 31 * 864e5).toISOString() } });
  assert.equal((await vencido.enviar({ codigo: ACESSO, avulso: EP })).status, 404);
  assert.equal(c.reservas().length + vencido.reservas().length, 0);
});

test('avulso malformado é recusado antes de qualquer consulta', async () => {
  const ruins = [
    null, 'x', [], { ...EP, programaId: '1498261768' }, { ...EP, programaId: -1 }, { ...EP, programaId: 1.5 },
    { ...EP, episodio: '' }, { ...EP, episodio: 'x'.repeat(501) }, { ...EP, titulo: 7 }, { ...EP, programa: ' ' }, { ...EP, titulo: 'https://so-link.com' },
  ];
  for (const avulso of ruins) {
    const c = cenario();
    assert.equal((await c.enviar({ codigo: ACESSO, avulso })).status, 400, JSON.stringify(avulso));
    assert.equal(c.chamadas.length, 0);
  }
});

test('mensal: reserva o mês anterior e dispara; sem pedidos no mês, não faz nada', async () => {
  const feito = { hash: 'a', tipo: 'avulso', programa: 'P', titulo: 'T', dados: null, criado_em: `${MES}-15T12:00:00Z` };
  const c = cenario({ linhas: [feito], agora: DIA_2 });
  assert.equal((await c.enviar({ mensal: true, mes: '2020-01' })).corpo.situacao, 'aceito');
  const { p_hash: hash, p_tipo: tipo, p_dados: dados } = c.reservas()[0].corpo;
  assert.deepEqual([hash, tipo, dados], [hashDe(`mensal:${MES}`), 'mensal', { mes: MES }]);
  assert.equal(c.disparos().length, 1);

  const antigo = { ...feito, criado_em: '2026-12-10T12:00:00Z' };
  for (const linhas of [[], [antigo]]) {
    const vazio = cenario({ linhas, agora: DIA_2 });
    assert.equal((await vazio.enviar({ mensal: true })).corpo.situacao, 'sem_pedidos');
    assert.equal(vazio.reservas().length + vazio.disparos().length, 0);
  }
});

test('mensal fora dos dias 1 a 5 (horário de Brasília) não consulta nem dispara', async () => {
  for (const [agora, situacao] of [['2027-02-06T02:59:00Z', 'aceito'], ['2027-02-06T03:00:00Z', 'fora_da_janela'], ['2027-02-01T02:59:00Z', 'fora_da_janela']]) {
    const c = cenario({ linhas: [{ hash: 'a', tipo: 'avulso', programa: 'P', titulo: 'T', dados: null, criado_em: `${MES}-15T12:00:00Z` }], agora: new Date(agora) });
    assert.equal((await c.enviar({ mensal: true })).corpo.situacao, situacao, agora);
    assert.equal(c.chamadas.length > 0, situacao === 'aceito');
  }
});

test('consulta pelo bilhete: só com reserva aberta, e no mensal com os pedidos dos dois meses', async () => {
  const avulso = cenario({ reserva: [{ tipo: 'avulso', dados: EP }] });
  assert.deepEqual((await avulso.enviar({ bilhete: BILHETE, consulta: true })).corpo, { tipo: 'avulso', dados: EP });
  assert.ok(avulso.chamadas[0].url.includes(`bilhete=eq.${BILHETE}&status=eq.reservado`));
  assert.equal(avulso.chamadas[0].metodo, 'GET');

  assert.equal((await cenario().enviar({ bilhete: BILHETE, consulta: true })).status, 404);
  assert.equal((await cenario().enviar({ bilhete: 'x', consulta: true })).status, 400);

  const linhas = [
    { hash: 'a', tipo: 'avulso', programa: 'P', titulo: 'T', dados: EP, criado_em: '2027-02-01T02:59:00Z' },
    { hash: 'a', tipo: 'avulso', programa: 'P', titulo: 'T', dados: EP, criado_em: '2027-01-20T10:00:00Z' },
    { hash: 'b', tipo: 'episodio', programa: 'Q', titulo: 'U', dados: null, criado_em: '2026-12-31T10:00:00Z' },
  ];
  const mensal = cenario({ reserva: [{ tipo: 'mensal', dados: { mes: '2027-01' } }], linhas });
  assert.deepEqual((await mensal.enviar({ bilhete: BILHETE, consulta: true })).corpo, {
    tipo: 'mensal',
    dados: { mes: '2027-01' },
    pedidos: [
      { mes: '2027-01', tipo: 'avulso', programa: 'P', titulo: 'T', programaId: EP.programaId },
      { mes: '2026-12', tipo: 'episodio', programa: 'Q', titulo: 'U', programaId: null },
    ],
  });
});

test('meses no horário de Brasília', () => {
  assert.equal(mesDe('2027-02-01T02:59:00Z'), '2027-01');
  assert.equal(mesAnterior(new Date('2027-01-01T08:00:00Z')), '2026-12');
  assert.equal(mesAnterior(new Date('2027-03-01T02:00:00Z')), '2027-01');
  assert.deepEqual(intervalo('2026-12', '2027-01'), ['2026-12-01T03:00:00.000Z', '2027-02-01T03:00:00.000Z']);
});
