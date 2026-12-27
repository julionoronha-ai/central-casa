// Aplica fn a cada item com no máximo `tamanho` ao mesmo tempo, preservando a ordem. Se
// alguma chamada falhar, espera as que já começaram e só então lança o primeiro erro.
export async function emLotes(itens, tamanho, fn) {
  const fila = itens.entries();
  const saida = new Array(itens.length);
  const erros = [];
  await Promise.all(Array.from({ length: tamanho }, async () => {
    for (const [i, item] of fila) {
      if (erros.length) return;
      try {
        saida[i] = await fn(item);
      } catch (erro) {
        erros.push(erro);
      }
    }
  }));
  if (erros.length) throw erros[0];
  return saida;
}
