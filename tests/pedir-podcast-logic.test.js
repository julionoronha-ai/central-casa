import { describe, it, expect } from 'vitest'
import { detalhe, episodiosDe, filtrar, mensagemDoPedido, programasDe, urlBusca, urlEpisodios } from '../js/pedir-podcast-logic.js'

const PROGRAMA = { collectionId: 7, collectionName: 'Não Inviabilize', artistName: 'Déia Freitas', feedUrl: 'https://f/rss', releaseDate: '2026-12-17T10:10:00Z' }
const EP = { kind: 'podcast-episode', episodeGuid: 'g1', trackName: 'PARCELAS', releaseDate: '2026-12-17T01:00:00Z', trackTimeMillis: 1088000 }

describe('página Pedir outro episódio', () => {
  it('monta os endereços da Apple com o termo escapado', () => {
    expect(urlBusca(' café & cia ')).toBe('https://itunes.apple.com/search?media=podcast&entity=podcast&country=BR&limit=15&term=caf%C3%A9+%26+cia')
    expect(urlEpisodios(7)).toBe('https://itunes.apple.com/lookup?id=7&country=BR&media=podcast&entity=podcastEpisode&limit=200')
  })

  it('lista os programas e marca os que não têm feed aberto', () => {
    expect(programasDe({ results: [PROGRAMA, { ...PROGRAMA, collectionId: 8, feedUrl: undefined }, { collectionName: 'sem número' }] })).toEqual([
      { id: 7, nome: 'Não Inviabilize', autor: 'Déia Freitas', ultimo: '17/12/2026', temFeed: true },
      { id: 8, nome: 'Não Inviabilize', autor: 'Déia Freitas', ultimo: '17/12/2026', temFeed: false }
    ])
    expect(programasDe({})).toEqual([])
  })

  it('lista os episódios do mais novo para o mais antigo, em horário de Brasília', () => {
    const lista = episodiosDe({ results: [PROGRAMA, { ...EP, episodeGuid: 'velho', releaseDate: '2026-01-02T12:00:00Z', trackTimeMillis: undefined }, EP, { ...EP, episodeGuid: '' }] })
    expect(lista).toEqual([
      { id: 'g1', titulo: 'PARCELAS', data: '16/12/2026', minutos: 18 },
      { id: 'velho', titulo: 'PARCELAS', data: '02/01/2026', minutos: null }
    ])
    expect(detalhe(lista[0])).toBe('16/12/2026 · 18 min')
    expect(detalhe(lista[1])).toBe('02/01/2026')
  })

  it('filtra por palavras do título, sem ligar para acento e maiúscula', () => {
    const eps = [{ titulo: 'A inflação em 2027' }, { titulo: 'Juros e câmbio' }]
    expect(filtrar(eps, 'INFLACAO 2027')).toEqual([eps[0]])
    expect(filtrar(eps, 'cambio')).toEqual([eps[1]])
    expect(filtrar(eps, '  ')).toEqual(eps)
    expect(filtrar(eps, 'ouro')).toEqual([])
  })

  it('link vencido manda para o e-mail mais recente; o resto segue os textos do botão', () => {
    expect(mensagemDoPedido({ situacao: 'desconhecido' }).texto).toContain('e-mail de podcasts mais recente')
    expect(mensagemDoPedido({ situacao: 'desconhecido' }).acao).toBe('tentar')
    expect(mensagemDoPedido({ situacao: 'aceito', titulo: 'T', programa: 'P' }).texto).toContain('“T”, de P')
    expect(mensagemDoPedido(undefined).acao).toBe('tentar')
  })
})
