// Dados e textos da página "Pedir outro episódio" (funções puras).
import { mensagem } from './podcast-logic.js'

const APPLE = 'https://itunes.apple.com'
const PROGRAMAS_NA_BUSCA = 15
const EPISODIOS_NA_LISTA = 200 // o máximo que a Apple devolve

export const urlBusca = (termo) => `${APPLE}/search?${new URLSearchParams({ media: 'podcast', entity: 'podcast', country: 'BR', limit: PROGRAMAS_NA_BUSCA, term: termo.trim() })}`
export const urlEpisodios = (id) => `${APPLE}/lookup?${new URLSearchParams({ id, country: 'BR', media: 'podcast', entity: 'podcastEpisode', limit: EPISODIOS_NA_LISTA })}`

const dataBR = (iso) => {
  const d = new Date(iso ?? NaN)
  return Number.isNaN(d.getTime()) ? '' : new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric' }).format(d)
}

export const programasDe = ({ results = [] }) => results
  .filter((r) => Number.isSafeInteger(r.collectionId) && r.collectionName)
  .map((r) => ({ id: r.collectionId, nome: r.collectionName, autor: r.artistName ?? '', ultimo: dataBR(r.releaseDate), temFeed: Boolean(r.feedUrl) }))

export const episodiosDe = ({ results = [] }) => results
  .filter((r) => r.kind === 'podcast-episode' && r.episodeGuid && r.trackName)
  .sort((a, b) => new Date(b.releaseDate) - new Date(a.releaseDate)) // já é uma cópia, vinda do filter
  .map((r) => ({ id: r.episodeGuid, titulo: r.trackName, data: dataBR(r.releaseDate), minutos: r.trackTimeMillis ? Math.round(r.trackTimeMillis / 60000) : null }))

export const detalhe = ({ data, minutos }) => [data, minutos === null ? '' : `${minutos} min`].filter(Boolean).join(' · ')

const simples = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

/** Todas as palavras do termo precisam aparecer no título, em qualquer ordem. */
export function filtrar(episodios, termo) {
  const palavras = simples(termo).split(/\s+/).filter(Boolean)
  return episodios.filter((e) => palavras.every((p) => simples(e.titulo).includes(p)))
}

/** Como `mensagem`, mas aqui "desconhecido" é o código da página, e não um episódio. */
export function mensagemDoPedido(resposta = {}) {
  if (resposta.situacao !== 'desconhecido') return mensagem(resposta)
  return {
    titulo: 'Este link não vale mais',
    texto: 'Abra a página de novo pelo botão do e-mail de podcasts mais recente. Se ele acabou de chegar, espere 5 minutos e tente outra vez.',
    acao: 'tentar',
    rotulo: 'Tentar outra vez'
  }
}
