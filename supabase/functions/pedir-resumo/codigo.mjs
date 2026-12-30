// Código do botão "Resumo detalhado". O e-mail leva o código; o repositório, que é público,
// guarda só o hash. Usado pela função do Supabase e pelos scripts.

import { createHash } from 'node:crypto';

export const ALFABETO = '0123456789abcdefghjkmnpqrstvwxyz'; // sem i, l, o, u: evita confusão ao copiar
export const TAMANHO = 20;

const FORMATO = new RegExp(`^[${ALFABETO}]{${TAMANHO}}$`);

export const ehCodigo = (c) => typeof c === 'string' && FORMATO.test(c);
export const hashDe = (codigo) => createHash('sha256').update(codigo).digest('hex');
