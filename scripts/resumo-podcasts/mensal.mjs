// Sugestões do mês: compara o que o Júlio pediu em detalhe com o que cada programa ocupou nos
// e-mails. Só regras, sem IA. Nada muda sozinho: quem decide é ele.

import { anterior, mesAnterior, naJanelaDoMensal } from '../../supabase/functions/pedir-resumo/meses.mjs';
import { esc } from '../resumo-youtube/build-email.mjs';
import { feedDoPrograma } from './apple.mjs';
import { lista, miudo, moldura, secao } from './build-detalhe.mjs';

const MIN_DIAS_CONTADOS = 15;
const MAX_SUGESTOES = 3;
const MIN_PEDIDOS = 2;
const MIN_PARTE_PEDIDA = 0.3;
const MIN_EPISODIOS = 4; // abaixo disso não dá para concluir nada da falta de pedidos
const MIN_PARTE_BASTOU = 0.75;
// Medido em 6 rodadas, de 26 a 30/12/2026 (US$): por episódio e por hora de áudio, no resumo completo.
const CUSTO_EPISODIO = 0.012;
const CUSTO_HORA = 0.058;

const chave = (nome) => nome.trim().toLowerCase();
const maiores = (itens, campo) => itens.toSorted((a, b) => b[campo] - a[campo]).slice(0, MAX_SUGESTOES);

export function devePedirMensal(estado, agora) {
  return naJanelaDoMensal(agora) && (estado?.contagem?.[mesAnterior(agora)]?.dias ?? 0) >= MIN_DIAS_CONTADOS;
}

const semEnfeite = (feed) => feed.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/$/, '');

/**
 * O nome na Apple costuma ser outro ("All-In with Chamath, Jason..." é o "All-In" da lista), então o
 * pedido avulso é ligado à lista pelo endereço do feed. Sem resposta da Apple, fica o nome de lá.
 */
export async function nomesDaLista(pedidos, listas, buscarFeed = feedDoPrograma) {
  const daLista = new Map(listas.flatMap((l) => l.podcasts).map((p) => [semEnfeite(p.feed), p.nome]));
  const ids = [...new Set(pedidos.map((p) => p.programaId).filter(Boolean))];
  const nomes = new Map(await Promise.all(ids.map(async (id) => {
    try {
      return [id, daLista.get(semEnfeite((await buscarFeed(id)).feed))];
    } catch (erro) {
      console.error(`programa ${id}: ${erro.message}`);
      return [id, undefined];
    }
  })));
  return pedidos.map((p) => ({ ...p, programa: nomes.get(p.programaId) ?? p.programa }));
}

function contar(pedidos) {
  return pedidos.reduce((mapa, p) => mapa.set(chave(p.programa), (mapa.get(chave(p.programa)) ?? 0) + 1), new Map());
}

const programasDoMes = (contagens, mes) => Object.assign({}, ...contagens.map((c) => c?.[mes]?.programas ?? {}));

/** `contagens`: a contagem de cada edição. `pedidos`: os do mês e do anterior, como vêm da função. */
export function sugerir({ mes, pedidos, contagens, listas }) {
  const antes = anterior(mes);
  const [pedidosMes, pedidosAntes] = [mes, antes].map((m) => contar(pedidos.filter((p) => p.mes === m)));
  const [espaco, espacoAntes] = [mes, antes].map((m) => programasDoMes(contagens, m));
  const programas = listas.flatMap((l) => l.podcasts).map(({ nome, nivel }) => {
    const [episodios, minutos, bastou] = espaco[nome] ?? [0, 0, 0];
    return {
      nome, nivel, episodios, bastou,
      pedidos: pedidosMes.get(chave(nome)) ?? 0,
      custo: episodios * CUSTO_EPISODIO + (minutos / 60) * CUSTO_HORA,
      episodiosAntes: espacoAntes[nome]?.[0] ?? 0,
      pedidosAntes: pedidosAntes.get(chave(nome)) ?? 0,
    };
  });
  const radar = programas.filter((p) => p.nivel === 'radar');
  const nucleo = programas.filter((p) => p.nivel === 'nucleo');
  const conhecidos = new Set(programas.map((p) => chave(p.nome)));
  const deFora = [...new Map(pedidos.filter((p) => p.mes === mes && !conhecidos.has(chave(p.programa))).map((p) => [chave(p.programa), p.programa])).values()]
    .map((nome) => ({ nome, pedidos: pedidosMes.get(chave(nome)) }));

  return {
    subir: maiores(radar.filter((p) => p.pedidos >= MIN_PEDIDOS && p.pedidos / Math.max(p.episodios, 1) >= MIN_PARTE_PEDIDA), 'pedidos'),
    descer: maiores(nucleo.filter((p) => !p.pedidos && p.episodios >= MIN_EPISODIOS && p.bastou / p.episodios >= MIN_PARTE_BASTOU), 'bastou'),
    sair: maiores(radar.filter((p) => !p.pedidos && !p.pedidosAntes && p.episodios >= MIN_EPISODIOS && p.episodiosAntes >= MIN_EPISODIOS), 'episodios'),
    entrar: maiores(deFora.filter((p) => p.pedidos >= MIN_PEDIDOS), 'pedidos'),
  };
}

const nomeDoMes = (mes) => new Intl.DateTimeFormat('pt-BR', { timeZone: 'UTC', month: 'long', year: 'numeric' }).format(new Date(`${mes}-15T00:00:00Z`));
const dolar = (v) => `US$ ${v.toFixed(2).replace('.', ',')}`;

const SECOES = [
  ['subir', 'Subir para resumo completo', (p) => `${p.pedidos} pedidos seus para ${p.episodios} episódios no mês. Custaria cerca de ${dolar(p.custo)} por mês.`],
  ['entrar', 'Entrar no radar', (p) => `não está nas listas, e você pediu ${p.pedidos} episódios.`],
  ['descer', 'Descer para o radar', (p) => `nenhum pedido, e em ${p.bastou} de ${p.episodios} episódios a nota foi "O resumo basta".`],
  ['sair', 'Sair da lista', (p) => `${p.episodios} episódios no mês e ${p.episodiosAntes} no anterior, sem nenhum pedido.`],
];

/** @returns {{assunto: string, html: string, texto: string}} */
export function montarMensal({ mes, pedidos, contagens, listas }) {
  const sugestoes = sugerir({ mes, pedidos, contagens, listas });
  const doMes = pedidos.filter((p) => p.mes === mes);
  const quantos = `${doMes.length} ${doMes.length === 1 ? 'resumo detalhado' : 'resumos detalhados'}`;
  const secoes = SECOES.filter(([tipo]) => sugestoes[tipo].length);
  const semMudanca = 'Nenhuma mudança a sugerir neste mês.';
  const rodape = 'Nada muda sozinho: diga ao Claude quais mudanças quer aplicar. A conta usa só os pedidos de resumo detalhado; não dá para saber quando você toca em "Abrir" ou lê a linha do radar.';
  const html = moldura(`<div style="font-size:21px;font-weight:800;line-height:1.3">Sugestões de podcasts</div>\n${miudo(esc(nomeDoMes(mes)))}`
    + `<p style="margin:12px 0 6px">Você pediu ${quantos}:</p>\n${lista(doMes.map((p) => `<b>${esc(p.programa)}</b>: ${esc(p.titulo)}`))}`
    + (secoes.map(([tipo, titulo, frase]) => secao(titulo) + lista(sugestoes[tipo].map((p) => `<b>${esc(p.nome)}</b>: ${esc(frase(p))}`))).join('')
      || `<p>${semMudanca}</p>\n`)
    + `<div style="border-top:1px solid #dddddd;margin-top:20px;padding-top:10px">${miudo(esc(rodape))}</div>`);
  const texto = [
    `Sugestões de podcasts: ${nomeDoMes(mes)}`, `Você pediu ${quantos}:\n${doMes.map((p) => `- ${p.programa}: ${p.titulo}`).join('\n')}`,
    ...(secoes.length ? secoes.map(([tipo, titulo, frase]) => `${titulo}\n${sugestoes[tipo].map((p) => `- ${p.nome}: ${frase(p)}`).join('\n')}`) : [semMudanca]),
    rodape,
  ].join('\n\n');
  return { assunto: `Sugestões de podcasts: ${nomeDoMes(mes)}`, html, texto };
}
