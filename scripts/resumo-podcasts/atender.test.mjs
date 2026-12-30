import { test } from 'node:test';
import assert from 'node:assert/strict';
import { atender } from '../../supabase/functions/pedir-resumo/atender.mjs';
import { hashDe } from '../../supabase/functions/pedir-resumo/codigo.mjs';

const CODIGO = '0123456789abcdefghjk';
const BILHETE = '0b8f7a52-3c1d-4e5f-8a9b-0c1d2e3f4a5b';
const ENV = { SUPABASE_URL: 'https://bd', SUPABASE_SERVICE_ROLE_KEY: 'svc', ROTINA_URL: 'https://rotina/fire', ROTINA_TOKEN: 'tok' };
const EP = { lista: 'podcasts.json', nome: 'P', id: 'g', titulo: 'T', em: new Date().toISOString() };
const json = (corpo, status = 200) => new Response(JSON.stringify(corpo), { status });

function cenario({ situacao = 'aceito', rotina = 200, estado = { br: 200, geral: 200 }, env = ENV, ep = EP } = {}) {
  const chamadas = [];
  const buscar = async (url, o = {}) => {
    chamadas.push({ url, corpo: o.body && JSON.parse(o.body), auth: o.headers?.Authorization, metodo: o.method });
    if (url.includes('githubusercontent')) {
      return url.includes('podcasts-br') ? json({ pedidos: { [hashDe(CODIGO)]: ep } }, estado.br) : json({ feeds: {} }, estado.geral);
    }
    if (url.includes('reservar_pedido')) return json([{ situacao, bilhete: situacao === 'aceito' ? BILHETE : null, quando: '2026-12-31T10:00:00Z' }]);
    if (url.includes('pedidos_resumo')) return json([{ bilhete: BILHETE }]);
    if (rotina === 'timeout') throw new DOMException('tempo esgotado', 'TimeoutError');
    return json({}, rotina);
  };
  const enviar = async (corpo, metodo = 'POST') => {
    const res = await atender(new Request('https://f', { method: metodo, ...(metodo === 'POST' && { body: typeof corpo === 'string' ? corpo : JSON.stringify(corpo) }) }), { env, buscar });
    return { status: res.status, corpo: await res.json().catch(() => null), origem: res.headers.get('access-control-allow-origin') };
  };
  return { enviar, chamadas, disparos: () => chamadas.filter((c) => c.url === ENV.ROTINA_URL) };
}

test('pedido válido: reserva, dispara a rotina com hash e bilhete e devolve o título', async () => {
  const c = cenario();
  const r = await c.enviar({ codigo: CODIGO });
  assert.equal(r.status, 202);
  assert.equal(r.corpo.titulo, 'T');
  assert.equal(r.origem, 'https://julionoronha-ai.github.io');
  assert.deepEqual(c.disparos()[0].corpo, { text: `pedido: ${hashDe(CODIGO)}\nbilhete: ${BILHETE}` });
  assert.equal(c.disparos()[0].auth, 'Bearer tok');
  assert.equal(JSON.stringify(r.corpo).includes(BILHETE), false);
});

test('repetido, em andamento ou no limite não dispara nada', async () => {
  for (const situacao of ['ja_enviado', 'andamento', 'limite']) {
    const c = cenario({ situacao });
    const r = await c.enviar({ codigo: CODIGO });
    assert.deepEqual([r.status, r.corpo.situacao, c.disparos().length], [200, situacao, 0]);
  }
});

test('"de novo" só vale quando é exatamente true', async () => {
  const valor = async (denovo) => {
    const c = cenario();
    await c.enviar({ codigo: CODIGO, denovo });
    return c.chamadas.find((x) => x.url.includes('reservar_pedido')).corpo.p_denovo;
  };
  assert.deepEqual([await valor(true), await valor('sim'), await valor(undefined)], [true, false, false]);
});

test('código malformado ou desconhecido não chega ao banco nem à rotina', async () => {
  const c = cenario();
  assert.equal((await c.enviar({ codigo: "x' or 1=1" })).status, 400);
  assert.equal((await c.enviar('não é json')).status, 400);
  assert.equal((await c.enviar({ codigo: 'z'.repeat(20) })).status, 404);
  assert.equal(c.chamadas.some((x) => x.url.includes('https://bd') || x.url === ENV.ROTINA_URL), false);
});

test('se a rotina recusar, a reserva é liberada e a página recebe só "falha"', async () => {
  const c = cenario({ rotina: 429 });
  const r = await c.enviar({ codigo: CODIGO });
  assert.deepEqual([r.status, r.corpo], [502, { situacao: 'falha' }]);
  assert.equal(c.chamadas.at(-1).corpo.status, 'falhou');
});

test('sem os segredos ou sem o estado, falha antes de reservar', async () => {
  const semToken = cenario({ env: { ...ENV, ROTINA_TOKEN: '' } });
  assert.equal((await semToken.enviar({ codigo: CODIGO })).status, 502);
  const semEstado = cenario({ estado: { br: 500, geral: 200 } });
  assert.equal((await semEstado.enviar({ codigo: CODIGO })).status, 502);
  assert.equal([...semToken.chamadas, ...semEstado.chamadas].some((x) => x.url.includes('https://bd')), false);
});

test('conclusão exige bilhete e resultado válidos', async () => {
  const c = cenario();
  assert.equal((await c.enviar({ bilhete: BILHETE, resultado: 'enviado' })).corpo.situacao, 'concluido');
  assert.ok(c.chamadas[0].url.includes(`bilhete=eq.${BILHETE}&status=eq.reservado`) && c.chamadas[0].metodo === 'PATCH');
  assert.equal((await c.enviar({ bilhete: 'x&status=eq.enviado', resultado: 'enviado' })).status, 400);
  assert.equal((await c.enviar({ bilhete: BILHETE, resultado: 'apagado' })).status, 400);
});

test('preflight responde e GET é recusado', async () => {
  assert.equal((await cenario().enviar(null, 'OPTIONS')).status, 204);
  assert.equal((await cenario().enviar(null, 'GET')).status, 405);
});

test('link com mais de 30 dias não vale, mesmo que ainda esteja no estado', async () => {
  const c = cenario({ ep: { ...EP, em: new Date(Date.now() - 31 * 864e5).toISOString() } });
  assert.deepEqual([(await c.enviar({ codigo: CODIGO })).status, c.disparos().length], [404, 0]);
});

test('disparo sem resposta a tempo mantém a reserva, para não gerar dois e-mails', async () => {
  const c = cenario({ rotina: 'timeout' });
  assert.equal((await c.enviar({ codigo: CODIGO })).corpo.situacao, 'andamento');
  assert.equal(c.chamadas.some((x) => x.metodo === 'PATCH'), false);
});

test('uma edição fora do ar não derruba os botões da outra', async () => {
  const c = cenario({ estado: { br: 200, geral: 500 } });
  assert.equal((await c.enviar({ codigo: CODIGO })).corpo.situacao, 'aceito');
});
