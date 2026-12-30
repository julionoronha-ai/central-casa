// Códigos dos botões dos e-mails: "Resumo detalhado", um por episódio, e "Pedir outro episódio", um por e-mail.

import { randomBytes } from 'node:crypto';
import { ALFABETO, TAMANHO, hashDe } from '../../supabase/functions/pedir-resumo/codigo.mjs';

const SITE = 'https://julionoronha-ai.github.io/central-casa';

const novoCodigo = () => [...randomBytes(TAMANHO)].map((b) => ALFABETO[b % ALFABETO.length]).join('');

export const linkDoPedido = (codigo) => `${SITE}/podcast.html?p=${codigo}`;
export const linkDoAcesso = (codigo) => `${SITE}/pedir-podcast.html?p=${codigo}`;

/** Devolve os episódios com `codigo` e o mapa hash -> episódio que vai para o estado público. */
export function comPedidos(episodios, lista, agora) {
  const comCodigo = episodios.map((e) => ({ ...e, codigo: novoCodigo() }));
  const pedidos = Object.fromEntries(comCodigo.map((e) => [
    hashDe(e.codigo), { lista, nome: e.nome, id: e.id, titulo: e.titulo, link: e.link, em: agora.toISOString() },
  ]));
  return { episodios: comCodigo, pedidos };
}

/** Código da página "Pedir outro episódio" e o registro dele para o estado público. */
export function novoAcesso(agora) {
  const codigo = novoCodigo();
  return { codigo, pedidos: { [hashDe(codigo)]: { tipo: 'avulso', em: agora.toISOString() } } };
}
