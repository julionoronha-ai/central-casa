// Resumo detalhado de um episódio: instruções ao modelo e validação da resposta.

import { marca } from './feed-lib.mjs';
import {
  IDIOMAS, MAX_TRANSCRICAO, REGRA, conferirNumeros, extrairJson, temTexto,
} from './resumir.mjs';

const VEREDITOS = ['sim', 'parcial', 'nao'];
const MIN_BLOCOS = 2;
const nomeDoIdioma = (idioma) => IDIOMAS[idioma]?.nome ?? 'seu próprio idioma';

const pedido = (idioma) => `${REGRA}
Desta vez o leitor pediu para se aprofundar neste episódio: ele quer entender o conteúdo como se tivesse ouvido, em 6 a 8 minutos de leitura (1.300 a 1.700 palavras no total, menos se o episódio for curto). Prefira explicar o raciocínio, os exemplos e as evidências a listar assuntos.
A transcrição pode trazer marcas "[minuto N]". Use-as só para preencher "minuto", com um dos valores que aparecem nela, ou null se não houver marcas.
Formato: {
"quem": "participantes, cargo e por que são ouvidos sobre o tema",
"tese": "a ideia central e a conclusão do episódio, em 2 ou 3 frases",
"blocos": [{"minuto": 15, "titulo": "assunto em até 8 palavras", "texto": "1 ou 2 parágrafos separados por uma linha em branco, de 80 a 180 palavras ao todo, dizendo quem afirmou o quê e com que argumento"}],
"contrapontos": ["discordâncias entre os participantes, ressalvas que eles mesmos fazem e afirmações importantes feitas sem evidência no episódio"],
"numeros": [{"numero": "em algarismos", "o_que": "o que mede e quem citou", "trecho": "cópia literal de até 12 palavras do original em ${nomeDoIdioma(idioma)}, contendo o número, sem a marca de minuto"}],
"termos": [{"termo": "sigla ou jargão usado no episódio", "explicacao": "uma frase simples"}],
"citados": [{"nome": "livro, estudo, empresa ou pessoa citada", "o_que": "em poucas palavras, por que foi citado"}],
"trechos": [{"minuto": 40, "porque": "por que vale ouvir justamente esta parte"}],
"ouvir": "sim|parcial|nao",
"ouvir_porque": "uma frase dizendo para quem vale o tempo"}
Quantidades: de 5 a 9 blocos, na ordem do episódio (menos se for curto); até 4 contrapontos; até 8 números; até 6 termos; até 8 citados; até 3 trechos. Lista vazia quando não houver. Em "termos", e só ali, você pode usar conhecimento geral para a definição. Se um nome ou número da transcrição parecer duvidoso, omita. Separe previsão ou opinião de fato. Em temas de saúde, deixe claro que se trata do que o convidado afirma.`;

const listaDe = (v, campos) => (Array.isArray(v) ? v : []).filter((i) => campos.every((c) => temTexto(i?.[c])));

export function validarDetalhe(r, transcricao) {
  for (const campo of ['quem', 'tese', 'ouvir_porque']) {
    if (!temTexto(r[campo])) throw new Error(`resumo sem "${campo}"`);
  }
  if (!VEREDITOS.includes(r.ouvir)) throw new Error('resumo com "ouvir" fora do esperado');
  const existe = (m) => Number.isInteger(m) && transcricao.includes(marca(m));
  const blocos = listaDe(r.blocos, ['titulo', 'texto']).map((b) => ({ ...b, minuto: existe(b.minuto) ? b.minuto : null }));
  if (blocos.length < MIN_BLOCOS) throw new Error('resumo com "blocos" de menos');
  return {
    ...r,
    blocos,
    contrapontos: (Array.isArray(r.contrapontos) ? r.contrapontos : []).filter(temTexto),
    numeros: listaDe(r.numeros, ['numero', 'o_que', 'trecho']),
    termos: listaDe(r.termos, ['termo', 'explicacao']),
    citados: listaDe(r.citados, ['nome', 'o_que']),
    trechos: listaDe(r.trechos, ['porque']).filter((t) => existe(t.minuto)),
  };
}

/** `idioma` null: nem português nem inglês. O resumo sai sem números, que não haveria como conferir. */
export async function detalharEpisodio(cliente, ep, transcricao, idioma = 'en') {
  const texto = transcricao.slice(0, MAX_TRANSCRICAO);
  const usuario = `Programa: ${ep.nome}\nTítulo: ${ep.titulo}\nDescrição: ${ep.descricao.slice(0, 4000)}\n\nTRANSCRIÇÃO:\n${texto}`;
  const tentar = async () => validarDetalhe(extrairJson(await cliente.conversar({
    sistema: pedido(idioma), usuario, maxTokens: 16000, esforco: 'medium',
  })), texto);
  const r = await tentar().catch(tentar);
  const numeros = idioma ? conferirNumeros(r.numeros, texto.replace(/\[minuto \d+\]/g, ' '), idioma) : [];
  return { ...r, numeros };
}
