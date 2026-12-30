// Cliente mínimo do OpenRouter (transcrição e texto) com teto de gasto por rodada.

const BASE = 'https://openrouter.ai/api/v1';
const MODELO_AUDIO = 'openai/whisper-large-v3-turbo';
const MODELO_TEXTO = 'anthropic/claude-sonnet-5.6';
const TENTATIVAS = 3;
const TIMEOUT_MS = 300000;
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

class ErroDefinitivo extends Error {}

export function criarCliente({
  chave, chaveExterna = false, orcamento, idioma = 'en', provedorAudio, buscar = fetch, esperar = (ms) => new Promise((r) => setTimeout(r, ms)),
}) {
  // Na nuvem a chave é um "network secret": o proxy da Anthropic a acrescenta depois que o
  // pedido sai da máquina, e aqui dentro ela nunca existe.
  const segredo = chaveExterna ? '' : (chave ?? '').trim();
  if (!chaveExterna && !segredo) throw new Error('OPENROUTER_API_KEY ausente no ambiente');
  // O fetch ecoa o cabeçalho inválido na mensagem de erro, que iria parar no e-mail.
  if (!/^[\x21-\x7e]*$/.test(segredo)) throw new Error('OPENROUTER_API_KEY malformada (espaço, quebra de linha ou acento)');
  const mascarar = (s) => (segredo ? String(s).replaceAll(segredo, '***') : String(s));
  // Preferência, não exigência: se o provedor cair, o OpenRouter usa outro.
  const provedor = provedorAudio ? { provider: { order: [provedorAudio], allow_fallbacks: true } } : {};
  const autorizacao = segredo ? { Authorization: `Bearer ${segredo}` } : {};

  async function umaVez(rota, corpo) {
    const res = await buscar(`${BASE}${rota}`, {
      method: 'POST',
      headers: { ...autorizacao, 'Content-Type': 'application/json', 'X-Title': 'resumo-podcasts' },
      body: JSON.stringify(corpo),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (DEFINITIVOS[res.status]) throw new ErroDefinitivo(DEFINITIVOS[res.status]);
    const texto = await res.text();
    if (!res.ok) throw new Error(`OpenRouter HTTP ${res.status}`);
    const dados = JSON.parse(texto);
    if (dados.error) throw new Error(`OpenRouter: ${String(dados.error.message ?? 'erro').slice(0, 200)}`);
    orcamento.gastar(Number(dados.usage?.cost) || 0);
    return dados;
  }

  async function pedir(rota, corpo, extrair, { aceitaVazio = false } = {}) {
    let ultimo;
    if (orcamento.esgotado()) throw new ErroDefinitivo('teto de gasto do dia');
    for (let i = 0; i < TENTATIVAS; i += 1) {
      if (i) await esperar(5000 * 3 ** (i - 1));
      try {
        const saida = extrair(await umaVez(rota, corpo))?.trim();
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

  return {
    // `idiomaDaParte` vale para quem só descobre o idioma no caminho (pedido avulso).
    transcrever: (mp3, idiomaDaParte = idioma) => pedir('/audio/transcriptions', {
      model: MODELO_AUDIO, input_audio: { data: mp3.toString('base64'), format: 'mp3' }, ...(idiomaDaParte && { language: idiomaDaParte }), temperature: 0, ...provedor,
    }, (d) => d.text, { aceitaVazio: true }), // vinheta sem fala devolve texto vazio
    conversar: ({ sistema, usuario, maxTokens, esforco = 'low' }) => pedir('/chat/completions', {
      model: MODELO_TEXTO, max_tokens: maxTokens, reasoning: { effort: esforco },
      messages: [{ role: 'system', content: sistema }, { role: 'user', content: usuario }],
    }, (d) => d.choices?.[0]?.message?.content),
  };
}
