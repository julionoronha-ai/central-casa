// Atende os pedidos de resumo dos e-mails de podcasts.
//
// Do botão "Resumo detalhado":        POST {codigo, denovo?}
// Da página "Pedir outro episódio":   POST {codigo, avulso: {programaId, episodio, programa, titulo}, denovo?}
// Do gerador diário, no início do mês: POST {mensal: true}
//   -> confere, reserva e dispara a rotina na nuvem
// Da rotina:  POST {bilhete, consulta: true}  -> o que ela precisa saber sobre a reserva
//             POST {bilhete, resultado}       -> marca o pedido como enviado ou falhou
//
// Os códigos só existem nos e-mails do Júlio; os branches de estado, públicos, têm o hash deles. O
// bilhete só é conhecido pela rotina. O mensal não pede código: sai uma vez por mês, do dia 1º ao 5, e
// só para ele.

import { ehCodigo, hashDe } from './codigo.mjs';
import { anterior, intervalo, mesAnterior, mesDe, naJanelaDoMensal } from './meses.mjs';

const ORIGEM = 'https://julionoronha-ai.github.io';
const ESTADOS = ['claude/estado-resumo-podcasts', 'claude/estado-resumo-podcasts-br']
  .map((ramo) => `https://raw.githubusercontent.com/julionoronha-ai/central-casa/refs/heads/${ramo}/estado.json`);
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const TIMEOUT_MS = 20000;
const VALIDADE_MS = 30 * 24 * 3600 * 1000;
const TAMANHOS = { episodio: 500, programa: 200, titulo: 500 }; // campos de texto do pedido avulso

const CORS = {
  'Access-Control-Allow-Origin': ORIGEM,
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  Vary: 'Origin',
};

const responder = (status, corpo) => new Response(JSON.stringify(corpo), {
  status, headers: { ...CORS, 'Content-Type': 'application/json; charset=utf-8' },
});

// Programa e título aparecem no e-mail de falha: sem links nem quebras de linha.
const semLinks = (s) => s.replace(/https?:\/\/\S+/gi, '').replace(/\s+/g, ' ').trim();

/** Devolve só os campos conhecidos, ou null. O endereço do feed nunca vem da página: a rotina o busca na Apple. */
function lerAvulso(a) {
  if (!Number.isSafeInteger(a?.programaId) || a.programaId <= 0) return null;
  if (!Object.entries(TAMANHOS).every(([campo, max]) => typeof a[campo] === 'string' && a[campo].length <= max)) return null;
  const avulso = { programaId: a.programaId, episodio: a.episodio, programa: semLinks(a.programa), titulo: semLinks(a.titulo) };
  return Object.values(avulso).every((v) => String(v).trim() !== '') ? avulso : null;
}

async function acharRegistro(buscar, hash) {
  const leituras = await Promise.allSettled(ESTADOS.map(async (url) => {
    const res = await buscar(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!res.ok) throw new Error(`estado HTTP ${res.status}`);
    return res.json();
  }));
  const estados = leituras.filter((l) => l.status === 'fulfilled').map((l) => l.value);
  const ep = estados.map((e) => (Object.hasOwn(e.pedidos ?? {}, hash) ? e.pedidos[hash] : null)).find(Boolean);
  // Só dá para dizer "não existe" se as duas edições foram lidas.
  if (!ep && estados.length < ESTADOS.length) throw leituras.find((l) => l.status === 'rejected').reason;
  return ep && Date.now() - Date.parse(ep.em) < VALIDADE_MS ? ep : null;
}

function banco({ env, buscar }) {
  const chamar = async (caminho, metodo, corpo) => {
    const res = await buscar(`${env.SUPABASE_URL}/rest/v1/${caminho}`, {
      method: metodo,
      headers: {
        apikey: env.SUPABASE_SERVICE_ROLE_KEY,
        Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
        'Content-Type': 'application/json',
        Prefer: 'return=representation',
      },
      ...(corpo && { body: JSON.stringify(corpo) }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`banco HTTP ${res.status}`);
    return res.json();
  };
  return {
    reservar: async ({ hash, programa, titulo, tipo, dados = null, denovo = false }) => (await chamar('rpc/reservar_pedido', 'POST', {
      p_hash: hash, p_programa: programa, p_titulo: titulo, p_denovo: denovo, p_tipo: tipo, p_dados: dados,
    }))[0],
    reservado: async (bilhete) => (await chamar(`pedidos_resumo?select=tipo,dados&bilhete=eq.${bilhete}&status=eq.reservado`, 'GET'))[0],
    // Pedidos do mês e do anterior, cada episódio contado uma vez por mês, inclusive os que falharam.
    pedidosAte: async (mes) => {
      const [de, ate] = intervalo(anterior(mes), mes).map(encodeURIComponent);
      const linhas = await chamar(`pedidos_resumo?select=hash,tipo,programa,titulo,dados,criado_em&tipo=neq.mensal&criado_em=gte.${de}&criado_em=lt.${ate}`, 'GET');
      const unicos = new Map(linhas.map((l) => [`${mesDe(l.criado_em)} ${l.hash}`, l]));
      return [...unicos.values()].map((l) => ({
        mes: mesDe(l.criado_em), tipo: l.tipo, programa: l.programa, titulo: l.titulo, programaId: l.dados?.programaId ?? null,
      }));
    },
    concluir: (bilhete, status) => chamar(`pedidos_resumo?bilhete=eq.${bilhete}&status=eq.reservado`, 'PATCH', {
      status, concluido_em: new Date().toISOString(),
    }),
  };
}

async function dispararRotina({ env, buscar }, hash, bilhete) {
  const res = await buscar(env.ROTINA_URL.trim(), {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.ROTINA_TOKEN.trim()}`, 'anthropic-version': '2023-06-01', 'Content-Type': 'application/json' },
    body: JSON.stringify({ text: `pedido: ${hash}\nbilhete: ${bilhete}` }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`rotina HTTP ${res.status}`);
}

async function reservarEDisparar(ctx, pedido) {
  if (!ctx.env.ROTINA_URL || !ctx.env.ROTINA_TOKEN) throw new Error('faltam ROTINA_URL e ROTINA_TOKEN');
  const bd = banco(ctx);
  const { situacao, bilhete, quando } = await bd.reservar(pedido);
  const dados = { situacao, quando, programa: pedido.programa, titulo: pedido.titulo };
  if (situacao !== 'aceito') return responder(200, dados);
  try {
    await dispararRotina(ctx, pedido.hash, bilhete);
  } catch (erro) {
    // Sem resposta a tempo, a rotina pode ter começado: mantém a reserva para não pagar duas vezes.
    if (erro.name === 'TimeoutError') return responder(202, { ...dados, situacao: 'andamento' });
    await bd.concluir(bilhete, 'falhou');
    throw erro;
  }
  return responder(202, dados);
}

async function pedir(ctx, corpo) {
  const ehAvulso = corpo.avulso !== undefined;
  const avulso = ehAvulso ? lerAvulso(corpo.avulso) : null;
  if (!ehCodigo(corpo.codigo) || (ehAvulso && !avulso)) return responder(400, { situacao: 'invalido' });
  const hash = hashDe(corpo.codigo);
  const registro = await acharRegistro(ctx.buscar, hash);
  // O código do botão vale para um episódio; o da página, para qualquer um. Um não faz o papel do outro.
  if (!registro || (registro.tipo === 'avulso') !== ehAvulso) return responder(404, { situacao: 'desconhecido' });

  const denovo = corpo.denovo === true;
  return reservarEDisparar(ctx, ehAvulso
    ? { hash: hashDe(`avulso:${avulso.programaId}:${avulso.episodio}`), tipo: 'avulso', programa: avulso.programa, titulo: avulso.titulo, dados: avulso, denovo }
    : { hash, tipo: 'episodio', programa: registro.nome, titulo: registro.titulo, denovo });
}

async function pedirMensal(ctx) {
  if (!naJanelaDoMensal(ctx.agora)) return responder(200, { situacao: 'fora_da_janela' });
  const mes = mesAnterior(ctx.agora);
  const pedidos = await banco(ctx).pedidosAte(mes);
  if (!pedidos.some((p) => p.mes === mes)) return responder(200, { situacao: 'sem_pedidos' });
  return reservarEDisparar(ctx, {
    hash: hashDe(`mensal:${mes}`), tipo: 'mensal', programa: 'Resumo Podcasts', titulo: `Sugestões de ${mes}`, dados: { mes },
  });
}

async function consultar(ctx, { bilhete }) {
  if (!UUID.test(bilhete)) return responder(400, { situacao: 'invalido' });
  const bd = banco(ctx);
  const reserva = await bd.reservado(bilhete);
  if (!reserva) return responder(404, { situacao: 'desconhecido' });
  const pedidos = reserva.tipo === 'mensal' ? { pedidos: await bd.pedidosAte(reserva.dados.mes) } : {};
  return responder(200, { ...reserva, ...pedidos });
}

async function concluir(ctx, { bilhete, resultado }) {
  if (!UUID.test(bilhete) || !['enviado', 'falhou'].includes(resultado)) return responder(400, { situacao: 'invalido' });
  const linhas = await banco(ctx).concluir(bilhete, resultado);
  return responder(linhas.length ? 200 : 404, { situacao: linhas.length ? 'concluido' : 'desconhecido' });
}

/** @param {Request} req  @param {{env: Record<string, string>, buscar?: typeof fetch, agora?: Date}} ctx */
export async function atender(req, { env, buscar = fetch, agora = new Date() }) {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (req.method !== 'POST') return responder(405, { situacao: 'invalido' });
  try {
    const corpo = await req.json().catch(() => null);
    if (!corpo || typeof corpo !== 'object') return responder(400, { situacao: 'invalido' });
    const ctx = { env, buscar, agora };
    if (typeof corpo.bilhete === 'string') return await (corpo.consulta === true ? consultar : concluir)(ctx, corpo);
    return await (corpo.mensal === true ? pedirMensal(ctx) : pedir(ctx, corpo));
  } catch (erro) {
    console.error(`pedir-resumo: ${erro.message}`); // vai para os logs da função; a página recebe só "falha"
    return responder(502, { situacao: 'falha' });
  }
}
