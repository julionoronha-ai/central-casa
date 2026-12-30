// Chamada à função pedir-resumo, no Supabase. A chave pública só abre a porta: o que cada pedido
// pode fazer é decidido lá, pelo bilhete ou pelo código.

import { SUPABASE_ANON_KEY, SUPABASE_URL } from '../../js/config.js';

const TIMEOUT_MS = 45000;

export async function chamarFuncao(corpo) {
  const res = await fetch(`${SUPABASE_URL}/functions/v1/pedir-resumo`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${SUPABASE_ANON_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(corpo),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`a função pedir-resumo respondeu HTTP ${res.status}`);
  return res.json();
}
