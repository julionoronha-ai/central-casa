// E-mail do resumo detalhado e aviso de falha. Vale a mesma nota de build-email.mjs:
// o Gmail apaga `background`; use SEMPRE background-color.

import { dataCurta, esc } from '../resumo-youtube/build-email.mjs';

const AZUL = '#1c4e80';
const FRACO = '#6b6673';
const ROTULO = { sim: ['Vale ouvir', '#1f7a4d'], parcial: ['Vale em parte', '#8a5a00'], nao: ['O resumo basta', FRACO] };

const miudo = (html) => `<div style="font-size:13px;color:${FRACO}">${html}</div>\n`;
const secao = (t) => `<h2 style="font-size:17px;border-top:2px solid ${AZUL};margin:24px 0 8px;padding-top:12px">${t}</h2>\n`;
const lista = (itens) => `<ul style="margin:0;padding-left:18px">\n${itens.map((i) => `<li style="margin-bottom:7px">${i}</li>`).join('\n')}\n</ul>\n`;
const seHouver = (titulo, itens, formatar) => (itens.length ? secao(titulo) + lista(itens.map(formatar)) : '');
const paragrafos = (t) => t.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);

const moldura = (miolo) => '<div style="font-family:system-ui,sans-serif;color:#1d1b20;max-width:640px;margin:0 auto;padding:20px;background-color:#ffffff;font-size:15px;line-height:1.55">\n'
  + `${miolo}</div>\n`;

function cabecalho(ep) {
  const dados = [esc(ep.nome), dataCurta(new Date(ep.publicado)), ep.minutos === null ? '' : `${ep.minutos} min`].filter(Boolean).join(' · ');
  const titulo = ep.link ? `<a href="${esc(ep.link)}" style="color:${AZUL}">${esc(ep.titulo)}</a>` : esc(ep.titulo);
  return miudo(dados) + `<div style="font-size:21px;font-weight:800;line-height:1.3;margin:2px 0 6px">${titulo}</div>\n`;
}

const blocoHtml = (b) => `<h3 style="font-size:15px;margin:16px 0 4px;color:${AZUL}">${esc(b.titulo)}`
  + `${b.minuto === null ? '' : ` <span style="font-weight:400;font-size:13px;color:${FRACO}">minuto ${b.minuto}</span>`}</h3>\n`
  + paragrafos(b.texto).map((p) => `<p style="margin:0 0 9px">${esc(p)}</p>\n`).join('');

/** @returns {{assunto: string, html: string, texto: string}} */
export function montarDetalhe(ep, r) {
  const [rotulo, cor] = ROTULO[r.ouvir];
  const temMinutos = r.blocos.some((b) => b.minuto !== null);
  const html = moldura(cabecalho(ep) + miudo(esc(r.quem))
    + `<p style="background-color:#eef3f8;border-radius:6px;padding:10px 14px;margin:12px 0"><b>Em resumo:</b> ${esc(r.tese)}</p>\n`
    + r.blocos.map(blocoHtml).join('')
    + seHouver('Contrapontos e ressalvas', r.contrapontos, esc)
    + seHouver('Números', r.numeros, (n) => `<b>${esc(n.numero)}</b>: ${esc(n.o_que)}`)
    + seHouver('Termos explicados', r.termos, (t) => `<b>${esc(t.termo)}</b>: ${esc(t.explicacao)}`)
    + seHouver('Citados no episódio', r.citados, (c) => `<b>${esc(c.nome)}</b>: ${esc(c.o_que)}`)
    + seHouver('Trechos para ouvir', r.trechos, (t) => `<b>Minuto ${t.minuto}</b>: ${esc(t.porque)}`)
    + `<p style="margin:18px 0 0"><b style="color:${cor}">${rotulo}.</b> ${esc(r.ouvir_porque)}</p>\n`
    + `<div style="font-size:12px;color:${FRACO};border-top:1px solid #dddddd;margin-top:20px;padding-top:10px">`
    + `Fonte: ${esc(ep.fonte)}. Resumo feito por IA; nomes e números podem conter erro. Opiniões são dos participantes, não recomendação de investimento nem de saúde.`
    + `${temMinutos ? ' Os minutos são aproximados: os anúncios mudam conforme o aplicativo.' : ''}</div>`);
  const texto = [
    `${ep.nome}: ${ep.titulo}`, r.quem, r.tese,
    ...r.blocos.map((b) => `${b.titulo}${b.minuto === null ? '' : ` (minuto ${b.minuto})`}\n${b.texto}`),
    ...(r.contrapontos.length ? [`Contrapontos e ressalvas\n${r.contrapontos.map((c) => `- ${c}`).join('\n')}`] : []),
    `${rotulo}. ${r.ouvir_porque}`, ep.link,
  ].filter(Boolean).join('\n\n');
  return { assunto: `Resumo detalhado: ${ep.nome}, ${ep.titulo}`, html, texto };
}

export function montarAviso(ep, motivo) {
  const frase = 'Não consegui fazer o resumo detalhado deste episódio.';
  return {
    assunto: `Não consegui detalhar: ${ep.nome}, ${ep.titulo}`,
    html: moldura(`${cabecalho(ep)}<p><b>${frase}</b></p>\n<p>Motivo: ${esc(motivo)}.</p>\n`
      + '<div>Para tentar de novo, clique outra vez no botão do e-mail original. Se o problema for no áudio do programa, costuma se resolver em algumas horas.</div>'),
    texto: [`${ep.nome}: ${ep.titulo}`, frase, `Motivo: ${motivo}.`, ep.link].filter(Boolean).join('\n\n'),
  };
}
