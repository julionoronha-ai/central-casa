// Catálogo de podcasts da Apple: do número do programa ao feed.

const TIMEOUT_MS = 30000;

async function consultar(programaId, buscar, tentativas) {
  try {
    const res = await buscar(`https://itunes.apple.com/lookup?id=${programaId}&country=BR&entity=podcast`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } catch (erro) {
    if (tentativas > 1) return consultar(programaId, buscar, tentativas - 1);
    throw new Error(`o catálogo da Apple não respondeu (${erro.message})`);
  }
}

/** @returns {Promise<{nome: string, feed: string}>} */
export async function feedDoPrograma(programaId, buscar = fetch) {
  const { results = [] } = await consultar(programaId, buscar, 2);
  const programa = results.find((r) => r.collectionId === programaId);
  if (!/^https?:\/\//i.test(programa?.feedUrl ?? '')) throw new Error('o programa não tem feed aberto no catálogo da Apple');
  return { nome: programa.collectionName, feed: programa.feedUrl };
}
