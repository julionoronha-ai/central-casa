// Atende o botão "Resumo detalhado" dos e-mails de podcasts.
//
// Da página:  POST {codigo, denovo?}      -> confere, reserva e dispara a rotina na nuvem
// Da rotina:  POST {bilhete, resultado}   -> marca o pedido como enviado ou falhou
//
// O código só existe no e-mail do Júlio; os branches de estado, públicos, têm o hash dele.

import { ehCodigo, hashDe } from './codigo.mjs';

const ORIGEM = 'https://julionoronha-ai.github.io';
const ESTADOS = ['claude/estado-resumo-podcasts', 'claude/estado-resumo-podcasts-br']
  .map((ramo) => `https://raw.githubusercontent.com/julionoronha-ai/central-casa/refs/heads/${ramo}/estado.json`);
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const TIMEOUT_MS = 20000;
const VALIDADE_MS = 30 * 24 * 3600 * 1000;

const CORS = {
  'Access-Control-Allow-Origin': ORIGEM,
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  Vary: 'Origin',
};

const responder = (status, corpo) => new Response(JSON.stringify(corpo), {
  status, headers: { ...CORS, 'Content-Type': 'application/json; charset=utf-8' },
});

async function acharEpisodio(buscar, hash) {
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
      body: JSON.stringify(corpo),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`banco HTTP ${res.status}`);
    return res.json();
  };
  return {
    reservar: async (hash, ep, denovo) => (await chamar('rpc/reservar_pedido', 'POST', {
      p_hash: hash, p_programa: ep.nome, p_titulo: ep.titulo, p_denovo: denovo,
    }))[0],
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

async function pedir(ctx, { codigo, denovo }) {
  if (!ehCodigo(codigo)) return responder(400, { situacao: 'invalido' });
  if (!ctx.env.ROTINA_URL || !ctx.env.ROTINA_TOKEN) throw new Error('faltam ROTINA_URL e ROTINA_TOKEN');
  const hash = hashDe(codigo);
  const ep = await acharEpisodio(ctx.buscar, hash);
  if (!ep) return responder(404, { situacao: 'desconhecido' });

  const bd = banco(ctx);
  const { situacao, bilhete, quando } = await bd.reservar(hash, ep, denovo === true);
  const dados = { situacao, quando, programa: ep.nome, titulo: ep.titulo };
  if (situacao !== 'aceito') return responder(200, dados);
  try {
    await dispararRotina(ctx, hash, bilhete);
  } catch (erro) {
    // Sem resposta a tempo, a rotina pode ter começado: mantém a reserva para não pagar duas vezes.
    if (erro.name === 'TimeoutError') return responder(202, { ...dados, situacao: 'andamento' });
    await bd.concluir(bilhete, 'falhou');
    throw erro;
  }
  return responder(202, dados);
}

async function concluir(ctx, { bilhete, resultado }) {
  if (!UUID.test(bilhete) || !['enviado', 'falhou'].includes(resultado)) return responder(400, { situacao: 'invalido' });
  const linhas = await banco(ctx).concluir(bilhete, resultado);
  return responder(linhas.length ? 200 : 404, { situacao: linhas.length ? 'concluido' : 'desconhecido' });
}

/** @param {Request} req  @param {{env: Record<string, string>, buscar?: typeof fetch}} ctx */
export async function atender(req, { env, buscar = fetch }) {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (req.method !== 'POST') return responder(405, { situacao: 'invalido' });
  try {
    const corpo = await req.json().catch(() => null);
    if (!corpo || typeof corpo !== 'object') return responder(400, { situacao: 'invalido' });
    const ctx = { env, buscar };
    return await (typeof corpo.bilhete === 'string' ? concluir(ctx, corpo) : pedir(ctx, corpo));
  } catch (erro) {
    console.error(`pedir-resumo: ${erro.message}`); // vai para os logs da função; a página recebe só "falha"
    return responder(502, { situacao: 'falha' });
  }
}
