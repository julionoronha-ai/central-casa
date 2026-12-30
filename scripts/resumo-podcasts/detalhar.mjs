#!/usr/bin/env node
// Resumo detalhado de UM episódio, pedido pelo botão do e-mail. Não envia nada: grava os
// arquivos e a rotina envia.
//
// Gerar:    node scripts/resumo-podcasts/detalhar.mjs --pedido HASH --bilhete UUID --saida DIR [--chave-externa] [--estado estado.json]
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
import { SUPABASE_ANON_KEY, SUPABASE_URL } from '../../js/config.js';
import { baixarFeed } from './baixar-feed.mjs';
import { montarAviso, montarDetalhe } from './build-detalhe.mjs';
import { lerEstado } from './estado.mjs';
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

// O registro dos episódios fica nos branches de estado das duas edições. `arquivoLocal` serve para testar no Mac.
function acharRegistro(hash, arquivoLocal) {
  if (arquivoLocal) return lerEstado(readFileSync(arquivoLocal, 'utf8'))?.pedidos?.[hash] ?? null;
  const pasta = mkdtempSync(join(tmpdir(), 'pedido-'));
  try {
    const script = fileURLToPath(new URL('estado-git.sh', import.meta.url));
    const registros = EDICOES.map((edicao) => {
      const arquivo = join(pasta, `estado${edicao}.json`);
      execFileSync('sh', [script, 'ler', arquivo, ...(edicao ? [edicao] : [])], { stdio: ['ignore', 'ignore', 'inherit'] });
      return lerEstado(readFileSync(arquivo, 'utf8'))?.pedidos?.[hash];
    });
    return registros.find(Boolean) ?? null;
  } finally {
    rmSync(pasta, { recursive: true, force: true });
  }
}

function acharPrograma(registro) {
  if (!LISTAS.includes(registro.lista)) throw new Error('lista desconhecida');
  const lista = JSON.parse(readFileSync(new URL(registro.lista, import.meta.url), 'utf8'));
  const programa = lista.podcasts.find((p) => p.nome === registro.nome);
  if (!programa) throw new Error('o programa saiu da lista');
  return { ...lista, programa };
}

async function gerar(registro, chaveExterna) {
  const { programa, idioma, provedorAudio } = acharPrograma(registro);
  const achado = (await baixarFeed(programa)).find((e) => e.id === registro.id);
  if (!achado) throw new Error('o episódio não está mais no feed do programa');
  const ep = { ...achado, nome: programa.nome };
  const orcamento = criarOrcamento(TETO_USD);
  const cliente = criarCliente({ chave: process.env.OPENROUTER_API_KEY, chaveExterna, orcamento, idioma, provedorAudio });
  try {
    const { texto, fonte } = await obterTexto(cliente, ep, { comMinutos: true });
    return montarDetalhe({ ...ep, fonte }, await detalharEpisodio(cliente, ep, texto, idioma));
  } finally {
    console.error(`custo: US$ ${orcamento.gasto().toFixed(3)} (teto ${TETO_USD})`);
  }
}

async function concluir(bilhete, resultado) {
  if (!['enviado', 'falhou'].includes(resultado)) throw new Error('uso: --concluir enviado|falhou');
  const res = await fetch(`${SUPABASE_URL}/functions/v1/pedir-resumo`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${SUPABASE_ANON_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ bilhete, resultado }),
    signal: AbortSignal.timeout(30000),
  });
  if (!res.ok) throw new Error(`não consegui concluir o pedido (HTTP ${res.status})`);
  return 'CONCLUIDO';
}

async function principal() {
  const { values: op } = parseArgs({
    options: {
      pedido: { type: 'string' }, bilhete: { type: 'string' }, saida: { type: 'string' }, concluir: { type: 'string' },
      estado: { type: 'string' },
      'chave-externa': { type: 'boolean', default: false },
    },
  });
  const { hash, bilhete } = lerPedido(op);
  if (op.concluir) return concluir(bilhete, op.concluir);
  if (!op.saida) throw new Error('uso: detalhar.mjs --pedido HASH --bilhete UUID --saida DIR');
  const registro = acharRegistro(hash, op.estado);
  if (!registro) throw new Error('pedido desconhecido');

  const [situacao, email] = await gerar(registro, op['chave-externa']).then(
    (e) => ['PRONTO', e],
    (erro) => {
      console.error(`falha: ${erro.message}`);
      return ['FALHOU', montarAviso({ ...registro, publicado: registro.em, minutos: null, link: registro.link ?? '' }, erro.message)];
    },
  );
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
