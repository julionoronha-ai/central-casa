// Chamada das páginas de podcasts à função pedir-resumo.
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js'

const TIMEOUT_MS = 45000

/** Nunca lança: sem resposta, devolve { situacao: 'falha' }. */
export async function pedirResumo(corpo) {
  try {
    const res = await fetch(`${SUPABASE_URL}/functions/v1/pedir-resumo`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${SUPABASE_ANON_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(corpo),
      signal: AbortSignal.timeout(TIMEOUT_MS)
    })
    return await res.json()
  } catch {
    return { situacao: 'falha' }
  }
}
