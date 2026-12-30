#!/usr/bin/env node
// Atende UM pedido: o resumo detalhado de um episódio (do botão do e-mail ou da página "Pedir outro
// episódio") ou as sugestões do mês. Não envia nada: grava os arquivos e a rotina envia.
//
// Gerar:    node scripts/resumo-podcasts/detalhar.mjs --pedido HASH --bilhete UUID --saida DIR [--chave-externa]
//           Para testar no Mac: --estado estado.json (botão) ou --reserva reserva.json (avulso e mensal)
// Concluir: node scripts/resumo-podcasts/detalhar.mjs --pedido HASH --bilhete UUID --concluir enviado|falhou
//
// Última linha do stdout ao gerar: PRONTO (e-mail com o resumo) | FALHOU (e-mail curto com o
// motivo; também deve ser enviado). Em DIR: email.html, email.txt, assunto.txt.

import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { feedDoPrograma } from './apple.mjs';
import { baixarFeed } from './baixar-feed.mjs';
import { montarAviso, montarDetalhe } from './build-detalhe.mjs';
import { lerEstado } from './estado.mjs';
import { chamarFuncao } from './funcao.mjs';
import { idiomaDoTexto } from './idioma.mjs';
import { montarMensal, nomesDaLista } from './mensal.mjs';
import { criarCliente, criarOrcamento } from './openrouter.mjs';
import { detalharEpisodio } from './resumir-detalhe.mjs';
import { obterTexto } from './transcricao.mjs';

const TETO_USD = 1;
const EDICOES = ['', 'br'];
const LISTAS = ['podcasts.json', 'podcasts-br.json'];
const HASH = /^[0-9a-f]{64}$/;
const BILHETE = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

export function lerPedido({ pedido, bilhete }) {
  if (!HASH.test(pedido ?? '') || !BILHETE.test(bilhete ?? '')) throw new Error('pedido inválido');
  return { hash: pedido, bilhete };
}

function lerEstados() {
  const pasta = mkdtempSync(join(tmpdir(), 'pedido-'));
  try {
    const script = fileURLToPath(new URL('estado-git.sh', import.meta.url));
    return EDICOES.map((edicao) => {
      const arquivo = join(pasta, `estado${edicao}.json`);
      execFileSync('sh', [script, 'ler', arquivo, ...(edicao ? [edicao] : [])], { stdio: ['ignore', 'ignore', 'inherit'] });
      return lerEstado(readFileSync(arquivo, 'utf8'));
    });
  } finally {
    rmSync(pasta, { recursive: true, force: true });
  }
}

const lerLista = (arquivo) => JSON.parse(readFileSync(new URL(arquivo, import.meta.url), 'utf8'));
const lerJson = (arquivo) => JSON.parse(readFileSync(arquivo, 'utf8'));

/**
 * O pedido do botão está no estado público, pelo hash. O avulso e o mensal só existem na tabela
 * privada, e quem os devolve é a função, em troca do bilhete.
 */
export async function acharPedido({ hash, bilhete }, estados, consultar = chamarFuncao) {
  const registro = estados.map((e) => e?.pedidos?.[hash]).find(Boolean);
  if (registro) return { tipo: 'episodio', registro };
  const { tipo, dados, pedidos } = await consultar({ bilhete, consulta: true });
  if (tipo === 'mensal') return { tipo, mes: dados.mes, pedidos };
  if (tipo !== 'avulso') throw new Error('pedido desconhecido');
  return { tipo, registro: { ...dados, id: dados.episodio, nome: dados.programa, avulso: true } };
}

/** Do registro ao que o resumo precisa. No avulso, o idioma só se sabe depois de transcrever. */
async function acharFonte(registro) {
  if (registro.avulso) {
    const { nome, feed } = await feedDoPrograma(registro.programaId);
    return { programa: { nome, feed }, idioma: null };
  }
  if (!LISTAS.includes(registro.lista)) throw new Error('lista desconhecida');
  const { podcasts, idioma, provedorAudio } = lerLista(registro.lista);
  const programa = podcasts.find((p) => p.nome === registro.nome);
  if (!programa) throw new Error('o programa saiu da lista');
  return { programa, idioma, provedorAudio };
}

async function detalhar(registro, chaveExterna) {
  const { programa, idioma, provedorAudio } = await acharFonte(registro);
  const achado = (await baixarFeed(programa)).find((e) => e.id === registro.id);
  if (!achado) throw new Error('o episódio não está mais no feed do programa');
  const ep = { ...achado, nome: programa.nome };
  const orcamento = criarOrcamento(TETO_USD);
  const cliente = criarCliente({ chave: process.env.OPENROUTER_API_KEY, chaveExterna, orcamento, idioma, provedorAudio });
  try {
    const { texto, fonte } = await obterTexto(cliente, ep, { comMinutos: true, detectarIdioma: Boolean(registro.avulso) });
    const falado = registro.avulso ? idiomaDoTexto(texto) : idioma;
    return montarDetalhe({ ...ep, fonte }, await detalharEpisodio(cliente, ep, texto, falado));
  } finally {
    console.error(`custo: US$ ${orcamento.gasto().toFixed(3)} (teto ${TETO_USD})`);
  }
}

/** O e-mail do pedido. Se o resumo falhar, sai o aviso com o motivo; o mensal não tem aviso. */
async function atender(pedido, estados, chaveExterna) {
  if (pedido.tipo === 'mensal') {
    const listas = LISTAS.map(lerLista);
    const pedidos = await nomesDaLista(pedido.pedidos, listas);
    return ['PRONTO', montarMensal({ ...pedido, pedidos, contagens: estados.map((e) => e?.contagem), listas })];
  }
  const { registro } = pedido;
  try {
    return ['PRONTO', await detalhar(registro, chaveExterna)];
  } catch (erro) {
    console.error(`falha: ${erro.message}`);
    const ep = { ...registro, publicado: registro.em ?? null, minutos: null, link: registro.link ?? '' };
    return ['FALHOU', montarAviso(ep, erro.message)];
  }
}

async function concluir(bilhete, resultado) {
  if (!['enviado', 'falhou'].includes(resultado)) throw new Error('uso: --concluir enviado|falhou');
  await chamarFuncao({ bilhete, resultado });
  return 'CONCLUIDO';
}

async function principal() {
  const { values: op } = parseArgs({
    options: {
      pedido: { type: 'string' }, bilhete: { type: 'string' }, saida: { type: 'string' }, concluir: { type: 'string' },
      estado: { type: 'string' }, reserva: { type: 'string' },
      'chave-externa': { type: 'boolean', default: false },
    },
  });
  const { hash, bilhete } = lerPedido(op);
  if (op.concluir) return concluir(bilhete, op.concluir);
  if (!op.saida) throw new Error('uso: detalhar.mjs --pedido HASH --bilhete UUID --saida DIR');
  const estados = op.estado ? [lerEstado(readFileSync(op.estado, 'utf8'))] : lerEstados();
  const pedido = await acharPedido({ hash, bilhete }, estados, op.reserva && (async () => lerJson(op.reserva)));
  const [situacao, email] = await atender(pedido, estados, op['chave-externa']);

  mkdirSync(op.saida, { recursive: true });
  const gravar = (nome, conteudo) => writeFileSync(join(op.saida, nome), conteudo);
  gravar('email.html', email.html);
  gravar('email.txt', email.texto);
  gravar('assunto.txt', email.assunto);
  console.error(`HTML: ${email.html.length} caracteres`);
  return situacao;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  principal().then(console.log, (erro) => {
    console.error(`ERRO: ${erro.message}`);
    process.exitCode = 1;
  });
}
