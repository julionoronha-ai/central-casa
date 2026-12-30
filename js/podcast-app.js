// Página aberta pelo botão "Resumo detalhado" dos e-mails de podcasts: faz o pedido sozinha.
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js'
import { codigoDoLink, mensagem } from './podcast-logic.js'

const TIMEOUT_MS = 45000
const $ = (id) => document.getElementById(id)
const codigo = codigoDoLink(location.search)

async function chamar(denovo) {
  try {
    const res = await fetch(`${SUPABASE_URL}/functions/v1/pedir-resumo`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${SUPABASE_ANON_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ codigo, denovo }),
      signal: AbortSignal.timeout(TIMEOUT_MS)
    })
    return await res.json()
  } catch {
    return { situacao: 'falha' }
  }
}

function mostrar({ titulo, texto, acao, rotulo }) {
  $('titulo').textContent = titulo
  $('texto').textContent = texto
  $('acao').hidden = !acao
  $('acao').textContent = rotulo ?? ''
  $('acao').onclick = () => pedir(acao === 'denovo')
}

async function pedir(denovo) {
  mostrar({ titulo: 'Enviando o pedido…', texto: 'Leva alguns segundos.', acao: null })
  mostrar(mensagem(codigo ? await chamar(denovo) : { situacao: 'invalido' }))
}

// Pré-carregamento do navegador não é clique: espera a página ser aberta de verdade.
if (document.prerendering) document.addEventListener('prerenderingchange', () => pedir(false), { once: true })
else pedir(false)
