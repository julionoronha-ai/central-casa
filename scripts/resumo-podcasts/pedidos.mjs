// Botão "Resumo detalhado": cria o código de cada episódio e o registro que permite atendê-lo.

import { randomBytes } from 'node:crypto';
import { ALFABETO, TAMANHO, hashDe } from '../../supabase/functions/pedir-resumo/codigo.mjs';

const PAGINA = 'https://julionoronha-ai.github.io/central-casa/podcast.html';

const novoCodigo = () => [...randomBytes(TAMANHO)].map((b) => ALFABETO[b % ALFABETO.length]).join('');

export const linkDoPedido = (codigo) => `${PAGINA}?p=${codigo}`;

/** Devolve os episódios com `codigo` e o mapa hash -> episódio que vai para o estado público. */
export function comPedidos(episodios, lista, agora) {
  const comCodigo = episodios.map((e) => ({ ...e, codigo: novoCodigo() }));
  const pedidos = Object.fromEntries(comCodigo.map((e) => [
    hashDe(e.codigo), { lista, nome: e.nome, id: e.id, titulo: e.titulo, link: e.link, em: agora.toISOString() },
  ]));
  return { episodios: comCodigo, pedidos };
}
