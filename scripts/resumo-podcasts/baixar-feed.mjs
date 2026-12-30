import { lerFeed } from './feed-lib.mjs';

export async function baixarFeed(p, tentativas = 2) {
  try {
    const res = await fetch(p.feed, { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(90000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return lerFeed(await res.text());
  } catch (erro) {
    if (tentativas > 1) return baixarFeed(p, tentativas - 1);
    throw erro;
  }
}
