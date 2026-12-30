// Leitura de feeds de podcast (RSS) e limpeza de transcrições. Só funções puras.

const ENTIDADES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const MIN_MINUTOS = 5; // abaixo disso é trailer ou aviso, salvo `minMinutos` na lista
const FORMATOS = ['text/vtt', 'application/srt', 'application/x-subrip', 'text/srt', 'text/plain', 'text/html'];

export function decodificar(s) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (tudo, e) => {
    if (e[0] !== '#') return ENTIDADES[e.toLowerCase()] ?? tudo;
    const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1));
    return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : tudo;
  });
}

export function textoPuro(s) {
  const cdata = s.match(/<!\[CDATA\[([\s\S]*?)\]\]>/);
  const bruto = cdata ? cdata[1] : decodificar(s);
  return decodificar(bruto.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
}

export function duracaoMin(s) {
  if (!/^\d+(:\d+){0,2}(\.\d+)?$/.test((s ?? '').trim())) return null;
  const segundos = s.trim().split(':').reduce((t, p) => t * 60 + Number(p), 0);
  return segundos > 0 ? Math.round(segundos / 60) : null;
}

const tag = (xml, nome) => xml.match(new RegExp(`<${nome}(?:\\s[^>]*)?>([\\s\\S]*?)</${nome}>`))?.[1]?.trim() ?? '';
const atributo = (t, nome) => decodificar(t.match(new RegExp(`\\s${nome}\\s*=\\s*["']([^"']*)["']`))?.[1] ?? '');
const soHttp = (u) => (/^https?:\/\//i.test(u) ? u : '');

function lerItem(xml) {
  const data = new Date(textoPuro(tag(xml, 'pubDate')));
  if (Number.isNaN(data.getTime())) return null;
  const audio = soHttp(atributo(xml.match(/<enclosure\s[^>]*>/)?.[0] ?? '', 'url'));
  const titulo = textoPuro(tag(xml, 'title'));
  return {
    id: textoPuro(tag(xml, 'guid')) || audio || titulo,
    titulo,
    publicado: data.toISOString(),
    minutos: duracaoMin(textoPuro(tag(xml, 'itunes:duration'))),
    descricao: textoPuro(tag(xml, 'content:encoded') || tag(xml, 'description')),
    link: soHttp(textoPuro(tag(xml, 'link'))),
    audio,
    transcricoes: [...xml.matchAll(/<podcast:transcript\s[^>]*>/g)]
      .map(([t]) => ({ url: soHttp(atributo(t, 'url')), tipo: atributo(t, 'type').toLowerCase() }))
      .filter((t) => t.url),
  };
}

export function lerFeed(xml) {
  if (!/<rss[\s>]/i.test(xml.slice(0, 5000))) throw new Error('a resposta não é um feed RSS');
  return xml.split(/<item[\s>]/).slice(1).map((p) => lerItem(p.split('</item>')[0])).filter(Boolean);
}

export function selecionarNovos(episodios, { desde, ate, vistos, minMinutos = MIN_MINUTOS }) {
  return episodios.filter((e) => {
    const t = new Date(e.publicado);
    return t >= desde && t <= ate && !vistos.has(e.id) && (e.minutos === null || e.minutos >= minMinutos);
  });
}

export function escolherTranscricao(transcricoes) {
  return FORMATOS.map((f) => transcricoes.find((t) => t.tipo.startsWith(f))).find(Boolean) ?? null;
}

const ehHorario = (l) => /^[\d:.,]+\s*-->/.test(l);

// Em SRT/VTT, só é fala o que vem entre a linha de horário e a linha vazia. Sem linha vazia,
// o número solto logo antes de um horário é a numeração da legenda seguinte.
function linhasDeFala(linhas) {
  if (!linhas.some(ehHorario)) return linhas;
  let dentro = false;
  return linhas.filter((l, i) => {
    if (ehHorario(l)) { dentro = true; return false; }
    if (!l) dentro = false;
    return dentro && !(/^\d+$/.test(l) && ehHorario(linhas[i + 1] ?? ''));
  });
}

// O nome de quem fala só reaparece quando muda: alguns feeds repetem "Speaker 1:" em toda
// linha, o que corta frases ao meio.
export function limparTranscricao(bruto) {
  const linhas = bruto
    .replace(/<v ([^>]+)>/g, '$1:: ')
    .replace(/<[^>]+>/g, ' ')
    .split(/\r?\n/)
    .map((l) => l.trim());
  let ultimo = null;
  const saida = linhasDeFala(linhas).filter(Boolean).map((l) => {
    const m = l.match(/^(.{1,60}?)::\s*(.*)$/) ?? l.match(/^(speaker[ _]\d+):\s*(.*)$/i);
    if (!m) return l;
    const mudou = m[1] !== ultimo;
    ultimo = m[1];
    return mudou ? `${m[1]}: ${m[2]}` : m[2];
  });
  return decodificar(saida.join(' ')).replace(/\s+/g, ' ').trim();
}

export const MINUTOS_POR_MARCA = 5;
export const marca = (minuto) => `[minuto ${minuto}]`;

const minutoDe = (linha) => Math.floor(linha.split('-->')[0].trim().split(':').reduce((t, p) => t * 60 + parseFloat(p.replace(',', '.')), 0) / 60);

// Como limparTranscricao, mas com "[minuto N]" a cada 5 minutos, para o resumo detalhado situar
// cada assunto. Sem horários no original, sai sem marcas.
export function limparComMinutos(bruto) {
  const linhas = bruto.split(/\r?\n/).filter((l, i, todas) => !(/^\s*\d+\s*$/.test(l) && ehHorario((todas[i + 1] ?? '').trim())));
  if (!linhas.some((l) => ehHorario(l.trim()))) return limparTranscricao(bruto);
  const grupos = new Map();
  let atual = null;
  for (const l of linhas) {
    if (ehHorario(l.trim())) atual = Math.floor(minutoDe(l.trim()) / MINUTOS_POR_MARCA) * MINUTOS_POR_MARCA;
    if (atual !== null) grupos.set(atual, [...(grupos.get(atual) ?? []), l]);
  }
  return [...grupos].map(([m, ls]) => [m, limparTranscricao(ls.join('\n'))])
    .filter(([, t]) => t).map(([m, t]) => `${marca(m)} ${t}`).join(' ');
}
