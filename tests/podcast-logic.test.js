import { describe, it, expect } from 'vitest'
import { codigoDoLink, mensagem } from '../js/podcast-logic.js'

describe('página do resumo detalhado', () => {
  it('lê o código do link e tolera link sem código', () => {
    expect(codigoDoLink('?p=0123456789abcdefghjk')).toBe('0123456789abcdefghjk')
    expect(codigoDoLink('?p=0123456789abcdefghjk&utm=x')).toBe('0123456789abcdefghjk')
    expect(codigoDoLink('')).toBe('')
  })

  it('pedido aceito mostra o episódio e não pede mais nada', () => {
    const m = mensagem({ situacao: 'aceito', programa: 'Odd Lots', titulo: 'Ep' })
    expect(m.texto).toContain('“Ep”, de Odd Lots')
    expect(m.acao).toBeNull()
  })

  it('repetido informa quando foi, em horário de Brasília, e deixa refazer', () => {
    const m = mensagem({ situacao: 'ja_enviado', titulo: 'Ep', quando: '2026-12-31T02:05:00Z' })
    expect(m.texto).toContain('em 30/12 às 23:05')
    expect(m.acao).toBe('denovo')
  })

  it('resposta desconhecida ou vazia vira falha com nova tentativa', () => {
    expect(mensagem({ situacao: 'xyz' }).acao).toBe('tentar')
    expect(mensagem({}).acao).toBe('tentar')
    expect(mensagem().acao).toBe('tentar')
  })
})
