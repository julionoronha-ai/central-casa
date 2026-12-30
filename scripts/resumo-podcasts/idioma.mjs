// Idioma de uma transcrição, pela frequência das palavras mais comuns. O campo de idioma dos feeds
// não serve: muitos programas brasileiros saem marcados como inglês.

const COMUNS = {
  pt: ['não', 'uma', 'um', 'com', 'é', 'isso', 'você', 'então', 'também', 'muito', 'são', 'em', 'ao', 'os'],
  en: ['the', 'and', 'you', 'that', 'is', 'of', 'to', 'it', 'this', 'was'],
};
const PARTE_MINIMA = 0.05; // na fala normal passa de 0,10; em espanhol, francês e alemão fica abaixo disto
const AMOSTRA = 100000; // caracteres

/** @returns {'pt'|'en'|null} */
export function idiomaDoTexto(texto) {
  const palavras = texto.slice(0, AMOSTRA).toLowerCase().normalize('NFC').match(/\p{L}+/gu) ?? [];
  const partes = Object.entries(COMUNS).map(([idioma, lista]) => {
    const comuns = new Set(lista);
    return [idioma, palavras.filter((p) => comuns.has(p)).length / palavras.length];
  });
  const [idioma, parte] = partes.reduce((a, b) => (b[1] > a[1] ? b : a));
  return parte >= PARTE_MINIMA ? idioma : null;
}
