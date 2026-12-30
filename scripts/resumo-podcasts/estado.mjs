// O que já foi enviado. O arquivo de estado mora num branch próprio do repositório, porque
// cada rodada na nuvem começa do zero e os e-mails antigos são apagados do Gmail.

const HORA = 3600000;
const JANELA_ESTREIA = 24 * HORA;
const FOLGA = 24 * HORA; // episódio que aparece no feed com data anterior à última leitura
const JANELA_MAXIMA = 96 * HORA;
const GUARDAR_VISTOS = 10 * 24 * HORA; // precisa ser maior que JANELA_MAXIMA
const GUARDAR_PEDIDOS = 30 * 24 * HORA; // validade do botão "Resumo detalhado"

const diaBrt = (d) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' }).format(d);

const ehMapa = (o) => typeof o === 'object' && o !== null && !Array.isArray(o);

export function lerEstado(texto) {
  if (!texto.trim()) return null;
  try {
    const e = JSON.parse(texto);
    if (!ehMapa(e?.feeds) || !ehMapa(e?.vistos)) throw new Error('faltam campos');
    return e;
  } catch (erro) {
    throw new Error(`estado ilegível (${erro.message})`);
  }
}

// A janela é por feed: se um deles falhar por alguns dias, a dele continua aberta.
export function calcularJanela(estado, agora) {
  return {
    desdeDe(nome) {
      const ultima = new Date(estado?.feeds[nome] ?? NaN);
      const recuo = Number.isNaN(ultima.getTime()) ? JANELA_ESTREIA : Math.min(agora - ultima + FOLGA, JANELA_MAXIMA);
      return new Date(agora - recuo);
    },
    ate: agora,
    vistos: new Set(Object.keys(estado?.vistos ?? {})),
    jaEnviadoHoje: Boolean(estado?.ultimoEnvio) && diaBrt(new Date(estado.ultimoEnvio)) === diaBrt(agora),
  };
}

export function proximoEstado(estado, { episodios, feedsLidos, agora, pedidos = {} }) {
  const recentes = Object.entries(estado?.vistos ?? {}).filter(([, d]) => agora - new Date(d) < GUARDAR_VISTOS);
  const pedidosValidos = Object.entries(estado?.pedidos ?? {}).filter(([, p]) => agora - new Date(p.em) < GUARDAR_PEDIDOS);
  return {
    ultimoEnvio: agora.toISOString(),
    feeds: { ...estado?.feeds, ...Object.fromEntries(feedsLidos.map((n) => [n, agora.toISOString()])) },
    vistos: Object.fromEntries([...recentes, ...episodios.map((e) => [e.id, e.publicado])]),
    pedidos: { ...Object.fromEntries(pedidosValidos), ...pedidos },
  };
}
