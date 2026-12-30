// Página "Pedir outro episódio": busca o programa na Apple, escolhe o episódio e faz o pedido.
// O código que autoriza o pedido vem no link do e-mail (?p=...).
import { pedirResumo } from './podcast-api.js'
import { codigoDoLink } from './podcast-logic.js'
import { detalhe, episodiosDe, filtrar, mensagemDoPedido, programasDe, urlBusca, urlEpisodios } from './pedir-podcast-logic.js'

const TIMEOUT_APPLE_MS = 20000
const $ = (id) => document.getElementById(id)
const codigo = codigoDoLink(location.search)

// O que já foi escolhido. O botão Voltar do celular anda entre as telas sem perder isto.
let escolha = { termo: '', programas: [], programa: null, episodios: [], episodio: null, resposta: null }
let consulta = 0 // só a última consulta (à Apple ou à função) pode mudar a tela

async function apple(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_APPLE_MS) })
  if (!res.ok) throw new Error(`Apple HTTP ${res.status}`)
  return res.json()
}

function botaoDaLista({ titulo, apoio, aoTocar }) {
  const b = document.createElement('button')
  b.type = 'button'
  b.disabled = !aoTocar
  b.onclick = aoTocar
  for (const [classe, texto] of [['nome', titulo], ['info', apoio]]) {
    const s = document.createElement('span')
    s.className = classe
    s.textContent = texto
    b.append(s)
  }
  const li = document.createElement('li')
  li.append(b)
  return li
}

function desenhar({ titulo, texto = '', busca = false, filtro = false, itens = [], acao, voltar }) {
  $('titulo').textContent = titulo
  $('texto').textContent = texto
  $('busca').hidden = !busca
  $('filtro').hidden = !filtro
  $('lista').replaceChildren(...itens.map(botaoDaLista))
  for (const [id, b] of [['acao', acao], ['voltar', voltar]]) {
    $(id).hidden = !b
    $(id).textContent = b?.rotulo ?? ''
    $(id).onclick = b?.aoTocar ?? null
  }
}

const itensDeEpisodios = () => filtrar(escolha.episodios, $('palavras').value).map((e) => ({
  titulo: e.titulo,
  apoio: detalhe(e),
  aoTocar: () => { escolha = { ...escolha, episodio: e }; ir('confirmar') }
}))

const TELAS = {
  busca() {
    desenhar({
      titulo: 'Pedir outro episódio',
      texto: escolha.termo && !escolha.programas.length ? `Não encontrei nenhum programa com “${escolha.termo}”.` : 'Vale para qualquer podcast com áudio aberto, mesmo fora das suas listas.',
      busca: true,
      itens: escolha.programas.map((p) => ({
        titulo: p.nome,
        apoio: p.temFeed ? [p.autor, p.ultimo && `último em ${p.ultimo}`].filter(Boolean).join(' · ') : 'Sem áudio aberto: não dá para resumir',
        aoTocar: p.temFeed ? () => abrirPrograma(p) : null
      }))
    })
  },
  episodios() {
    const itens = itensDeEpisodios()
    desenhar({
      titulo: escolha.programa.nome,
      texto: itens.length ? 'Escolha o episódio.' : 'Nenhum episódio encontrado.',
      filtro: escolha.episodios.length > 0,
      itens,
      voltar: { rotulo: 'Trocar de programa', aoTocar: () => history.back() }
    })
  },
  confirmar() {
    desenhar({
      titulo: escolha.episodio.titulo,
      texto: [escolha.programa.nome, detalhe(escolha.episodio)].filter(Boolean).join(' · '),
      acao: { rotulo: 'Pedir resumo detalhado', aoTocar: () => pedir(false) },
      voltar: { rotulo: 'Escolher outro episódio', aoTocar: () => history.back() }
    })
  },
  resultado() {
    const { titulo, texto, acao, rotulo } = mensagemDoPedido(escolha.resposta)
    desenhar({
      titulo,
      texto,
      acao: acao && { rotulo, aoTocar: () => pedir(acao === 'denovo') },
      voltar: { rotulo: 'Pedir outro episódio', aoTocar: () => { escolha = { ...escolha, termo: '', programas: [] }; $('termo').value = ''; ir('busca') } }
    })
  }
}

function abrir(tela) {
  consulta += 1
  TELAS[tela]()
  scrollTo(0, 0)
}

function ir(tela, { trocar = false } = {}) {
  history[trocar ? 'replaceState' : 'pushState']({ tela }, '')
  abrir(tela)
  if (tela !== 'busca') $('titulo').focus({ preventScroll: true })
}

/** Consulta a Apple e só segue se ninguém mudou de tela ou refez a busca no meio do caminho. */
async function consultar(url, aviso, seguir) {
  consulta += 1
  const minha = consulta
  $('texto').textContent = aviso
  try {
    const dados = await apple(url)
    if (minha === consulta) seguir(dados)
  } catch {
    if (minha === consulta) $('texto').textContent = 'A busca não respondeu. Tente outra vez em alguns segundos.'
  }
}

function buscar(termo) {
  return consultar(urlBusca(termo), 'Buscando…', (dados) => {
    escolha = { ...escolha, termo, programas: programasDe(dados) }
    ir('busca', { trocar: true })
  })
}

function abrirPrograma(programa) {
  return consultar(urlEpisodios(programa.id), `Abrindo ${programa.nome}…`, (dados) => {
    escolha = { ...escolha, programa, episodios: episodiosDe(dados) }
    $('palavras').value = ''
    ir('episodios')
  })
}

async function pedir(denovo) {
  const { programa, episodio } = escolha
  consulta += 1
  const minha = consulta
  desenhar({ titulo: 'Enviando o pedido…', texto: 'Leva alguns segundos.' })
  const resposta = await pedirResumo({
    codigo, denovo, avulso: { programaId: programa.id, episodio: episodio.id, programa: programa.nome.slice(0, 200), titulo: episodio.titulo.slice(0, 500) }
  })
  if (minha !== consulta) return // saiu da tela no meio do envio: o pedido segue, e o resumo chega por e-mail
  escolha = { ...escolha, resposta }
  ir('resultado', { trocar: true })
}

$('busca').addEventListener('submit', (e) => {
  e.preventDefault()
  const termo = $('termo').value.trim()
  if (termo) { $('termo').blur(); buscar(termo) }
})
$('palavras').addEventListener('input', () => TELAS.episodios())

// Depois de recarregar a página, o histórico ainda lembra das telas, mas não do que foi escolhido.
const DADO_DA_TELA = { episodios: 'programa', confirmar: 'episodio', resultado: 'resposta' }
addEventListener('popstate', (e) => {
  const tela = e.state?.tela ?? 'busca'
  if (DADO_DA_TELA[tela] && !escolha[DADO_DA_TELA[tela]]) ir('busca', { trocar: true })
  else abrir(tela)
})

if (codigo) ir('busca', { trocar: true })
else desenhar(mensagemSemCodigo())

function mensagemSemCodigo() {
  const { titulo, texto } = mensagemDoPedido({ situacao: 'invalido' })
  return { titulo, texto }
}
