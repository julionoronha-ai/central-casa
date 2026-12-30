// Textos da página do botão "Resumo detalhado" (funções puras).

const TITULO_PADRAO = 'este episódio'

const quandoBR = (iso) => {
  const d = new Date(iso ?? NaN)
  if (Number.isNaN(d.getTime())) return ''
  const f = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
  return f.format(d).replace(', ', ' às ')
}

/** Lê o código do link do e-mail (?p=...). */
export const codigoDoLink = (busca) => (new URLSearchParams(busca).get('p') ?? '').trim()

/**
 * O que mostrar para cada resposta da função pedir-resumo.
 * @returns {{titulo: string, texto: string, acao: null|'denovo'|'tentar', rotulo?: string}}
 */
export function mensagem({ situacao, programa, titulo, quando } = {}) {
  const ep = titulo ? `“${titulo}”${programa ? `, de ${programa}` : ''}` : TITULO_PADRAO
  const em = quandoBR(quando)
  switch (situacao) {
    case 'aceito':
      return { titulo: 'Pedido recebido', texto: `O resumo detalhado de ${ep} chega no seu e-mail em 2 a 5 minutos. Pode fechar esta página.`, acao: null }
    case 'andamento':
      return { titulo: 'Já está a caminho', texto: `O resumo de ${ep} foi pedido${em ? ` em ${em}` : ''} e ainda está sendo feito. Pode fechar esta página.`, acao: null }
    case 'ja_enviado':
      return { titulo: 'Este você já recebeu', texto: `O resumo de ${ep} foi enviado${em ? ` em ${em}` : ''}. Procure no Gmail por “Resumo detalhado”.`, acao: 'denovo', rotulo: 'Fazer de novo' }
    case 'limite':
      return { titulo: 'Limite de hoje atingido', texto: 'Já foram 10 pedidos hoje. O botão volta a funcionar amanhã.', acao: null }
    case 'desconhecido':
      return { titulo: 'Não encontrei este episódio', texto: 'Se o e-mail acabou de chegar, espere 5 minutos e tente outra vez. Se ele tem mais de 30 dias, o link venceu.', acao: 'tentar', rotulo: 'Tentar outra vez' }
    case 'invalido':
      return { titulo: 'Link incompleto', texto: 'Abra esta página pelo botão do e-mail de podcasts.', acao: null }
    default:
      return { titulo: 'Não consegui fazer o pedido', texto: 'O serviço não respondeu. Tente outra vez; se continuar, o projeto do Supabase pode estar pausado por falta de uso.', acao: 'tentar', rotulo: 'Tentar outra vez' }
  }
}
