// Monta o e-mail do Resumo Podcasts.
//
// NOTA CSS: o Gmail REMOVE a propriedade abreviada `background` de style inline e preserva
// `background-color`. Use SEMPRE background-color (ver docs/runbook-resumo-youtube.md).
// O HTML é enxuto de propósito: a sessão da nuvem precisa copiá-lo inteiro para enviar.

import { dataCurta, dataLonga, esc } from '../resumo-youtube/build-email.mjs';
import { linkDoAcesso, linkDoPedido } from './pedidos.mjs';

const AZUL = '#1c4e80';
const FRACO = '#6b6673';
const VEREDITO = {
  sim: ['Vale ouvir', '#1f7a4d'],
  parcial: ['Vale em parte', '#8a5a00'],
  nao: ['O resumo basta', FRACO],
};
const ORDEM = Object.keys(VEREDITO);
const SECAO = `border-top:2px solid ${AZUL};margin-top:24px;padding-top:12px`;

const minutos = (m) => (m === null ? '' : `${m} min`);
const link = (href, texto) => (href ? `<a href="${esc(href)}" style="color:${AZUL}">${esc(texto)}</a>` : esc(texto));
const lista = (itens) => `<ul style="margin:0;padding-left:18px">\n${itens.map((i) => `<li style="margin-bottom:7px">${i}</li>`).join('\n')}\n</ul>\n`;
const botaoPara = (url, texto) => ` <a href="${url}" style="background-color:${AZUL};color:#fff;padding:2px 8px;text-decoration:none;white-space:nowrap">${texto}</a>`;
const botao = (codigo) => (codigo ? botaoPara(linkDoPedido(codigo), 'Resumo detalhado') : '');
const miudo = (html) => `<div style="font-size:13px;color:${FRACO}">${html}</div>`;

function blocoNucleo(e) {
  const r = e.resumo;
  const [rotulo, cor] = VEREDITO[r.ouvir];
  const numeros = r.numeros.length
    ? `<div style="background-color:#eef3f8;border-radius:6px;padding:8px 12px;margin:8px 0;font-size:14px">${r.numeros.map((n) => `<b>${esc(n.numero)}</b>: ${esc(n.o_que)}`).join('<br>\n')}</div>\n`
    : '';
  return `<div style="${SECAO}">${miudo([esc(e.nome), minutos(e.minutos)].filter(Boolean).join(' · '))}` +
    `<div style="font-size:17px;font-weight:700;line-height:1.3">${link(e.link, e.titulo)}</div>\n` +
    `<div style="font-size:13px;color:${FRACO};margin:4px 0 8px">${esc(r.quem)}</div>\n${lista(r.pontos.map(esc))}${numeros}` +
    `<div style="font-size:14px"><b style="color:${cor}">${rotulo}.</b> ${esc(r.ouvir_porque)}</div>${miudo(`Fonte: ${esc(e.fonte)}${botao(e.codigo)}`)}</div>\n`;
}

function blocoBreves(breves) {
  if (!breves.length) return '';
  const itens = breves.map((e) => `<p style="margin:0 0 10px;font-size:14px"><b>${esc(e.nome)}</b>` +
    `${e.minutos === null ? '' : ` (${minutos(e.minutos)})`}: ${esc(e.resumo.tese)}${e.link ? ` ${link(e.link, 'Abrir')}` : ''}</p>`);
  return `<h2 style="font-size:17px;margin-bottom:2px;${SECAO}">Rápidos</h2>${miudo('Episódios curtos, resumidos pela transcrição.')}<br>\n${itens.join('\n')}\n`;
}

function blocoRadar(radar) {
  if (!radar.length) return '';
  const itens = radar.map((e) => {
    const nome = `<b>${esc(e.nome)}</b>${e.minutos === null ? '' : ` (${minutos(e.minutos)})`}`;
    const corpo = e.linha ? `${esc(e.linha)}${e.link ? ` ${link(e.link, 'Abrir')}` : ''}` : link(e.link, e.titulo);
    return `<p style="margin:0 0 10px;font-size:14px">${nome}: ${corpo}${botao(e.codigo)}</p>`;
  });
  return `<h2 style="font-size:17px;margin-bottom:2px;${SECAO}">Radar</h2>${miudo('Só pela descrição do episódio, sem ouvir nem transcrever.')}<br>\n${itens.join('\n')}\n`;
}

const blocoAcesso = (codigo) => (codigo
  ? `<p style="font-size:14px;${SECAO}">Quer o resumo de um episódio que não está aqui, de qualquer podcast?${botaoPara(linkDoAcesso(codigo), 'Pedir outro episódio')}</p>\n`
  : '');

// "Fora do tema: 3 episódios (Flow 2, Rogan 1)."
function foraDoTema(fora) {
  if (!fora.length) return '';
  const nomes = [...new Set(fora.map((e) => e.nome))].map((n) => `${n} ${fora.filter((e) => e.nome === n).length}`);
  return ` Fora do tema: ${fora.length} ${fora.length === 1 ? 'episódio' : 'episódios'} (${esc(nomes.join(', '))}).`;
}

function versaoTexto({ titulo, nucleo, breves, radar, agora }) {
  return [
    `${titulo}, ${dataLonga(agora)}`,
    ...nucleo.map((e) => [`${e.nome}: ${e.titulo}`, e.resumo.tese, ...e.resumo.pontos.map((p) => `- ${p}`), e.link].join('\n')),
    ...(breves.length ? ['RÁPIDOS', ...breves.map((e) => `${e.nome}: ${e.resumo.tese} ${e.link}`.trim())] : []),
    ...(radar.length ? ['RADAR', ...radar.map((e) => `${e.nome}: ${e.linha ?? e.titulo} ${e.link}`.trim())] : []),
  ].join('\n\n');
}

/** @returns {{assunto: string, html: string, texto: string}} */
export function montarEmail({
  nucleo, breves = [], radar, falhas, monitorados, agora, titulo = 'Resumo Podcasts', fora = [], acesso,
}) {
  const resumidos = nucleo.length + breves.length;
  if (!resumidos && !radar.length) throw new Error('nada a enviar');
  const ordenado = [...nucleo].sort((a, b) => ORDEM.indexOf(a.resumo.ouvir) - ORDEM.indexOf(b.resumo.ouvir));
  const teses = ordenado.length
    ? `<h2 style="font-size:17px;margin:22px 0 6px">Em um minuto</h2>${lista(ordenado.map((e) => `<b>${esc(e.nome)}:</b> ${esc(e.resumo.tese)}`))}`
    : '';
  const situacao = falhas.length
    ? `⚠️ Falhas de hoje: ${esc(falhas.join('; '))}.`
    : 'Nenhuma falha de feed ou transcrição.';
  const alerta = falhas.length && !resumidos
    ? `<p style="background-color:#fff1e0;border-radius:6px;padding:8px 12px"><b>Nenhum resumo completo hoje.</b> ${esc(falhas[0])}</p>`
    : '';
  const html = '<div style="font-family:system-ui,sans-serif;color:#1d1b20;max-width:640px;margin:0 auto;padding:20px;background-color:#ffffff;font-size:15px;line-height:1.5">\n' +
    `<div style="font-size:23px;font-weight:800;color:${AZUL}">${esc(titulo)}</div>` +
    miudo(`${dataLonga(agora)} · ${resumidos} resumidos, ${radar.length} no radar`) +
    alerta + teses + ordenado.map(blocoNucleo).join('') + blocoBreves(breves) + blocoRadar(radar) + blocoAcesso(acesso) +
    `<div style="font-size:12px;color:${FRACO};border-top:1px solid #dddddd;margin-top:20px;padding-top:10px">` +
    `Resumo feito por IA a partir de transcrições; nomes e números podem conter erro. Opiniões são dos convidados, não recomendação de investimento. ${monitorados} programas monitorados.${foraDoTema(fora)} ${situacao}</div></div>`;
  return {
    assunto: `${titulo} ${dataCurta(agora)}: ${resumidos} resumidos, ${radar.length} no radar`,
    html,
    texto: versaoTexto({ titulo, nucleo: ordenado, breves, radar, agora }),
  };
}
