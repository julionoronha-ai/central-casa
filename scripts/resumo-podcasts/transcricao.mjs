// Texto de um episódio: usa a transcrição do próprio programa e, na falta, transcreve o áudio.

import { execFile } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';
import { emLotes } from './em-lotes.mjs';
import { idiomaDoTexto } from './idioma.mjs';
import { MINUTOS_POR_MARCA, escolherTranscricao, limparComMinutos, limparTranscricao, marca } from './feed-lib.mjs';

const rodar = promisify(execFile);
const UA = { 'User-Agent': 'Mozilla/5.0' };
const MIN_PALAVRAS_POR_MINUTO = 40; // fala normal passa de 120; abaixo disto o texto está incompleto
const MAX_BYTES = 600 * 1024 * 1024;
const TIMEOUT_AUDIO_MS = 600000;
const TIMEOUT_FFMPEG_MS = 600000;
const MINUTOS_POR_PARTE = 10;
const PARTES_POR_VEZ = 4;

const palavras = (t) => t.split(/\s+/).filter(Boolean).length;
export const pareceCompleta = (texto, minutos) => palavras(texto) >= (minutos ?? 10) * MIN_PALAVRAS_POR_MINUTO;

function limitador() {
  let total = 0;
  return new Transform({
    transform(parte, _, pronto) {
      total += parte.length;
      pronto(total > MAX_BYTES ? new Error('áudio grande demais') : null, parte);
    },
  });
}

/**
 * Transcreve as partes em ordem. Com `detectar`, a segunda parte (a primeira costuma ser vinheta e
 * anúncio) vai antes, sem idioma, e define o das outras: soltas, algumas saem no idioma errado.
 */
export async function transcreverPartes(cliente, partes, { detectar, ler }) {
  const transcrever = async (p, idioma) => cliente.transcrever(await ler(p), idioma);
  if (!detectar) return emLotes(partes, PARTES_POR_VEZ, (p) => transcrever(p));
  const amostra = partes[Math.min(1, partes.length - 1)];
  const textoAmostra = await transcrever(amostra);
  const idioma = idiomaDoTexto(textoAmostra) ?? undefined;
  return emLotes(partes, PARTES_POR_VEZ, (p) => (p === amostra ? textoAmostra : transcrever(p, idioma)));
}

async function transcreverAudio(cliente, ep, { comMinutos, detectarIdioma }) {
  const passo = comMinutos ? MINUTOS_POR_MARCA : MINUTOS_POR_PARTE;
  if (!ep.audio) throw new Error('episódio sem áudio no feed');
  const pasta = await mkdtemp(join(tmpdir(), 'podcast-'));
  try {
    const res = await fetch(ep.audio, { headers: UA, signal: AbortSignal.timeout(TIMEOUT_AUDIO_MS) });
    if (!res.ok) throw new Error(`áudio HTTP ${res.status}`);
    const original = join(pasta, 'original');
    await pipeline(Readable.fromWeb(res.body), limitador(), createWriteStream(original));
    await rodar('ffmpeg', ['-nostdin', '-v', 'fatal', '-protocol_whitelist', 'file', '-i', original, '-vn', '-ac', '1', '-ar', '16000', '-b:a', '32k',
      '-f', 'segment', '-segment_time', String(passo * 60), join(pasta, 'parte_%03d.mp3')],
    { timeout: TIMEOUT_FFMPEG_MS, killSignal: 'SIGKILL' });
    const partes = (await readdir(pasta)).filter((f) => f.startsWith('parte_')).sort();
    const textos = await transcreverPartes(cliente, partes, { detectar: detectarIdioma, ler: (f) => readFile(join(pasta, f)) });
    return textos.map((t, i) => (comMinutos ? `${marca(i * passo)} ${t}` : t)).join(' ');
  } finally {
    await rm(pasta, { recursive: true, force: true });
  }
}

/** `comMinutos` intercala "[minuto N]" no texto, para o resumo detalhado. `detectarIdioma`: ver transcreverPartes. */
export async function obterTexto(cliente, ep, { comMinutos = false, detectarIdioma = false } = {}) {
  const pronta = escolherTranscricao(ep.transcricoes);
  if (pronta) {
    try {
      const res = await fetch(pronta.url, { headers: UA, signal: AbortSignal.timeout(60000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const texto = (comMinutos ? limparComMinutos : limparTranscricao)(await res.text());
      if (pareceCompleta(texto, ep.minutos)) return { texto, fonte: 'transcrição do programa' };
      console.error(`aviso: ${ep.nome}: transcrição pronta incompleta, usando o áudio`);
    } catch (erro) {
      console.error(`aviso: ${ep.nome}: transcrição pronta falhou (${erro.message}), usando o áudio`);
    }
  }
  const texto = await transcreverAudio(cliente, ep, { comMinutos, detectarIdioma });
  if (!pareceCompleta(texto, ep.minutos)) throw new Error('transcrição incompleta');
  return { texto, fonte: 'transcrição automática' };
}
