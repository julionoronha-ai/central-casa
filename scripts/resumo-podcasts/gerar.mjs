#!/usr/bin/env node
// Gera o Resumo Podcasts do dia. Não envia nada: grava os arquivos e a rotina envia.
//
// Uso: node scripts/resumo-podcasts/gerar.mjs --saida DIR [--lista podcasts-br.json] [--estado estado.json] [--forcar] [--chave-externa]
// --lista escolhe a edição: o padrão, podcasts.json, é a estrangeira. O arquivo também traz idioma, título e teto.
// Sem --estado é estreia (últimas 24 h). Com --estado, o arquivo precisa existir; vazio = estreia.
// Requer ffmpeg e OPENROUTER_API_KEY (ou --chave-externa, na nuvem). RESUMO_TETO_USD muda o teto por rodada (padrão: `tetoUsd` da lista, ou 0.60).
//
// Última linha do stdout: PRONTO | JA_ENVIADO | NADA_NOVO
// Em DIR: email.html, email.txt, assunto.txt, estado-novo.json (publicar só DEPOIS do envio).

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { montarEmail } from './build-email.mjs';
import { emLotes } from './em-lotes.mjs';
import { calcularJanela, lerEstado, proximoEstado } from './estado.mjs';
import { baixarFeed } from './baixar-feed.mjs';
import { selecionarNovos } from './feed-lib.mjs';
import { chamarFuncao } from './funcao.mjs';
import { devePedirMensal } from './mensal.mjs';
import { criarCliente, criarOrcamento } from './openrouter.mjs';
import { comPedidos, novoAcesso } from './pedidos.mjs';
import { custoEstimado, custoRadar, linhasDoRadar, resumirEpisodio } from './resumir.mjs';
import { obterTexto } from './transcricao.mjs';

const TETO_PADRAO = 0.6;
const FEEDS_POR_VEZ = 8;
const EPISODIOS_POR_VEZ = 3;

async function coletar(podcasts, janela) {
  const resultados = await emLotes(podcasts, FEEDS_POR_VEZ, async (p) => {
    try {
      const novos = selecionarNovos(await baixarFeed(p), { ...janela, desde: janela.desdeDe(p.nome), minMinutos: p.minMinutos });
      const breve = (e) => e.minutos !== null && e.minutos <= (p.breveAte ?? 0);
      return { lido: p.nome, episodios: novos.map((e) => ({ ...e, nome: p.nome, nivel: p.nivel, filtro: p.filtro, breve: breve(e) })) };
    } catch (erro) {
      return { episodios: [], falha: `${p.nome}: feed (${erro.message})` };
    }
  });
  return {
    episodios: resultados.flatMap((r) => r.episodios),
    feedsLidos: resultados.map((r) => r.lido).filter(Boolean),
    falhas: resultados.map((r) => r.falha).filter(Boolean),
  };
}

// Devolve o episódio com `resumo`, ou com `falha` (aí ele desce para o radar).
async function processarNucleo({ cliente, orcamento, idioma }, ep) {
  const estimativa = custoEstimado(ep);
  if (!orcamento.reservar(estimativa)) return { ...ep, falha: `${ep.nome}: teto de gasto do dia` };
  try {
    const { texto, fonte } = await obterTexto(cliente, ep);
    return { ...ep, fonte, resumo: await resumirEpisodio(cliente, ep, texto, idioma) };
  } catch (erro) {
    return { ...ep, falha: `${ep.nome}: ${erro.message}` };
  } finally {
    orcamento.liberar(estimativa);
  }
}

// As sugestões do mês saem em e-mail próprio, pela rotina sob pedido. A função só aceita uma vez por
// mês, então as duas edições podem chamar. Falha aqui não atrapalha o e-mail do dia.
async function pedirSugestoesDoMes(estado, agora) {
  if (!devePedirMensal(estado, agora)) return;
  try {
    console.error(`sugestões do mês: ${(await chamarFuncao({ mensal: true })).situacao}`);
  } catch (erro) {
    console.error(`aviso: sugestões do mês: ${erro.message}`);
  }
}

async function principal() {
  const { values: op } = parseArgs({
    options: {
      saida: { type: 'string' },
      lista: { type: 'string', default: 'podcasts.json' },
      estado: { type: 'string' },
      forcar: { type: 'boolean', default: false },
      'chave-externa': { type: 'boolean', default: false },
    },
  });
  if (!op.saida) throw new Error('uso: gerar.mjs --saida DIR [--lista podcasts-br.json] [--estado estado.json] [--forcar]');
  const {
    podcasts, titulo, idioma, provedorAudio, tetoUsd = TETO_PADRAO,
  } = JSON.parse(readFileSync(new URL(op.lista, import.meta.url), 'utf8'));
  const teto = Number(process.env.RESUMO_TETO_USD ?? tetoUsd);
  if (!(teto > 0)) throw new Error('RESUMO_TETO_USD inválido');

  const agora = new Date();
  const estado = op.estado ? lerEstado(readFileSync(op.estado, 'utf8')) : null;
  const janela = calcularJanela(estado, agora);
  if (op['chave-externa']) await pedirSugestoesDoMes(estado, agora); // só na nuvem
  if (janela.jaEnviadoHoje && !op.forcar) return 'JA_ENVIADO';

  const orcamento = criarOrcamento(teto);
  const cliente = criarCliente({
    chave: process.env.OPENROUTER_API_KEY, chaveExterna: op['chave-externa'], orcamento, idioma, provedorAudio,
  });
  const { episodios, feedsLidos, falhas } = await coletar(podcasts, janela);
  if (falhas.length === podcasts.length) throw new Error(`nenhum feed respondeu; o primeiro erro foi ${falhas[0]}`);
  console.error(`${episodios.length} episódios novos; ${falhas.length} feeds com falha`);
  if (!episodios.length) return 'NADA_NOVO';

  orcamento.reservar(custoRadar(episodios.filter((e) => e.nivel === 'radar').length));
  const tratados = await emLotes(episodios.filter((e) => e.nivel === 'nucleo'), EPISODIOS_POR_VEZ,
    (e) => processarNucleo({ cliente, orcamento, idioma }, e));
  const resumidos = tratados.filter((e) => e.resumo);
  const semResumo = tratados.filter((e) => e.falha);
  const candidatos = [...semResumo, ...episodios.filter((e) => e.nivel === 'radar')];
  const { linhas, fora, erro } = await linhasDoRadar(cliente, candidatos);
  const radar = candidatos.map((e, i) => ({ ...e, linha: linhas[i] })).filter((_, i) => !fora[i]);
  if (!resumidos.length && !radar.length) return 'NADA_NOVO';

  // O botão "Resumo detalhado" sai em todos, menos nos rápidos, que já são o episódio inteiro.
  const { episodios: comBotao, pedidos } = comPedidos([...resumidos.filter((e) => !e.breve), ...radar], op.lista, agora);

  const acesso = novoAcesso(agora);

  const email = montarEmail({
    titulo,
    acesso: acesso.codigo,
    nucleo: comBotao.filter((e) => e.resumo),
    breves: resumidos.filter((e) => e.breve),
    radar: comBotao.filter((e) => !e.resumo),
    fora: candidatos.filter((_, i) => fora[i]),
    falhas: [...falhas, ...semResumo.map((e) => e.falha), ...(erro ? [`radar: ${erro}`] : [])],
    monitorados: podcasts.length,
    agora,
  });
  // Quem falhou fica fora dos vistos: a folga da janela dá uma nova chance amanhã.
  const comFalha = new Set(semResumo.map((e) => e.id));
  const concluidos = episodios.filter((e) => !comFalha.has(e.id));
  const estadoNovo = proximoEstado(estado, {
    episodios: concluidos,
    feedsLidos,
    agora,
    pedidos: { ...pedidos, ...acesso.pedidos },
    enviados: [...resumidos, ...radar.filter((e) => !e.falha)],
  });
  mkdirSync(op.saida, { recursive: true });
  const gravar = (nome, conteudo) => writeFileSync(join(op.saida, nome), conteudo);
  gravar('email.html', email.html);
  gravar('email.txt', email.texto);
  gravar('assunto.txt', email.assunto);
  gravar('estado-novo.json', `${JSON.stringify(estadoNovo, null, 1)}\n`);
  console.error(`custo: US$ ${orcamento.gasto().toFixed(3)} (teto ${teto}); HTML: ${email.html.length} caracteres`);
  return 'PRONTO';
}

principal().then(console.log, (erro) => {
  console.error(`ERRO: ${erro.message}`);
  process.exitCode = 1;
});
