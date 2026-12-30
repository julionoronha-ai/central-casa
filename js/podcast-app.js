// Página aberta pelo botão "Resumo detalhado" dos e-mails de podcasts: faz o pedido sozinha.
import { pedirResumo } from './podcast-api.js'
import { codigoDoLink, mensagem } from './podcast-logic.js'

const $ = (id) => document.getElementById(id)
const codigo = codigoDoLink(location.search)

function mostrar({ titulo, texto, acao, rotulo }) {
  $('titulo').textContent = titulo
  $('texto').textContent = texto
  $('acao').hidden = !acao
  $('acao').textContent = rotulo ?? ''
  $('acao').onclick = () => pedir(acao === 'denovo')
}

async function pedir(denovo) {
  mostrar({ titulo: 'Enviando o pedido…', texto: 'Leva alguns segundos.', acao: null })
  mostrar(mensagem(codigo ? await pedirResumo({ codigo, denovo }) : { situacao: 'invalido' }))
}

// Pré-carregamento do navegador não é clique: espera a página ser aberta de verdade.
if (document.prerendering) document.addEventListener('prerenderingchange', () => pedir(false), { once: true })
else pedir(false)
