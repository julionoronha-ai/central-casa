// Cliente mínimo do OpenRouter (transcrição e texto) com teto de gasto por rodada.

const BASE = 'https://openrouter.ai/api/v1';
const MODELO_AUDIO = 'openai/whisper-large-v3-turbo'; // padrão, e reserva quando a lista traz `modeloAudio`
const PROVEDOR_AUDIO = 'groq'; // no Whisper, a DeepInfra é mais barata, mas perde fala (ver runbook)
const MODELO_TEXTO = 'anthropic/claude-sonnet-5.6';
const TENTATIVAS = 3;
const TIMEOUT_MS = 300000;
// O modelo da lista responde em segundos. Se travar, desiste cedo: o pedido do botão tem só 10 min.
const MODELO_DA_LISTA = { tentativas: 2, limiteMs: 60000 };
const DEFINITIVOS = {
  401: 'o OpenRouter recusou a chave (ausente, inválida ou revogada)',
  402: 'sem saldo no OpenRouter, ou o limite da chave acabou',
  403: 'a chave do OpenRouter não tem permissão para este modelo',
};

export function criarOrcamento(teto) {
  let gasto = 0;
  let reservado = 0;
  return {
    reservar(valor) {
      if (gasto + reservado + valor > teto) return false;
      reservado += valor;
      return true;
    },
    liberar(valor) { reservado = Math.max(0, reservado - valor); },
    gastar(valor) { gasto += valor; },
    gasto: () => gasto,
    esgotado: () => gasto >= teto,
  };
}

class ErroDefinitivo extends Error {
  constructor(mensagem, status) {
    super(mensagem);
    this.status = status;
  }
}

export function criarCliente({
  chave, chaveExterna = false, orcamento, idioma = 'en', modeloAudio = MODELO_AUDIO, buscar = fetch, esperar = (ms) => new Promise((r) => setTimeout(r, ms)),
}) {
  // Na nuvem a chave é um "network secret": o proxy da Anthropic a acrescenta depois que o
  // pedido sai da máquina, e aqui dentro ela nunca existe.
  const segredo = chaveExterna ? '' : (chave ?? '').trim();
  if (!chaveExterna && !segredo) throw new Error('OPENROUTER_API_KEY ausente no ambiente');
  // O fetch ecoa o cabeçalho inválido na mensagem de erro, que iria parar no e-mail.
  if (!/^[\x21-\x7e]*$/.test(segredo)) throw new Error('OPENROUTER_API_KEY malformada (espaço, quebra de linha ou acento)');
  const mascarar = (s) => (segredo ? String(s).replaceAll(segredo, '***') : String(s));
  const autorizacao = segredo ? { Authorization: `Bearer ${segredo}` } : {};

  async function umaVez(rota, corpo, limiteMs) {
    const res = await buscar(`${BASE}${rota}`, {
      method: 'POST',
      // Sem HTTP-Referer, o OpenRouter ignora o X-Title e o gasto aparece como "Unknown".
      headers: {
        ...autorizacao, 'Content-Type': 'application/json', 'HTTP-Referer': 'https://resumo-podcasts.local', 'X-Title': 'resumo-podcasts',
      },
      body: JSON.stringify(corpo),
      signal: AbortSignal.timeout(limiteMs),
    });
    if (DEFINITIVOS[res.status]) throw new ErroDefinitivo(DEFINITIVOS[res.status], res.status);
    const texto = await res.text();
    if (!res.ok) throw new Error(`OpenRouter HTTP ${res.status}`);
    const dados = JSON.parse(texto);
    if (dados.error) throw new Error(`OpenRouter: ${String(dados.error.message ?? 'erro').slice(0, 200)}`);
    orcamento.gastar(Number(dados.usage?.cost) || 0);
    return dados;
  }

  async function pedir(rota, corpo, extrair, { aceitaVazio = false, tentativas = TENTATIVAS, limiteMs = TIMEOUT_MS } = {}) {
    let ultimo;
    if (orcamento.esgotado()) throw new ErroDefinitivo('teto de gasto do dia');
    for (let i = 0; i < tentativas; i += 1) {
      if (i) await esperar(5000 * 3 ** (i - 1));
      try {
        const saida = extrair(await umaVez(rota, corpo, limiteMs))?.trim();
        if (saida || (aceitaVazio && saida === '')) return saida;
        ultimo = new Error('OpenRouter devolveu resposta vazia');
      } catch (erro) {
        if (erro instanceof ErroDefinitivo) throw erro;
        ultimo = new Error(mascarar(erro.message));
        if (orcamento.esgotado()) break;
      }
    }
    throw ultimo;
  }

  const transcreverCom = (model, mp3, language, limites) => pedir('/audio/transcriptions', {
    model,
    input_audio: { data: mp3.toString('base64'), format: 'mp3' },
    ...(language && { language }),
    temperature: 0,
    // Preferência, não exigência: se o provedor cair, o OpenRouter usa outro.
    ...(model === MODELO_AUDIO && { provider: { order: [PROVEDOR_AUDIO], allow_fallbacks: true } }),
  }, (d) => d.text, { aceitaVazio: true, ...limites }); // vinheta sem fala devolve texto vazio
  let naReserva = modeloAudio === MODELO_AUDIO;

  return {
    // `idiomaDaParte` vale para quem só descobre o idioma no caminho (pedido avulso).
    transcrever: async (mp3, idiomaDaParte = idioma) => {
      if (naReserva) return transcreverCom(MODELO_AUDIO, mp3, idiomaDaParte);
      try {
        return await transcreverCom(modeloAudio, mp3, idiomaDaParte, MODELO_DA_LISTA);
      } catch (erro) {
        // O 403 pode ser só deste modelo; chave, saldo e teto valem também para a reserva.
        if (erro instanceof ErroDefinitivo && erro.status !== 403) throw erro;
        naReserva = true; // as próximas partes não repetem a espera
        console.error(`aviso: ${modeloAudio} falhou (${erro.message}), usando ${MODELO_AUDIO}`);
        return transcreverCom(MODELO_AUDIO, mp3, idiomaDaParte);
      }
    },
    conversar: ({ sistema, usuario, maxTokens, esforco = 'low' }) => pedir('/chat/completions', {
      model: MODELO_TEXTO, max_tokens: maxTokens, reasoning: { effort: esforco },
      messages: [{ role: 'system', content: sistema }, { role: 'user', content: usuario }],
    }, (d) => d.choices?.[0]?.message?.content),
  };
}
