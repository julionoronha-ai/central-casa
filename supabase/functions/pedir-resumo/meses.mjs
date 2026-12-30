// Meses "AAAA-MM" no horário de Brasília. Usado pela função do Supabase e pelos scripts.

const ULTIMO_DIA_DO_MENSAL = 5;
const FUSO = 'America/Sao_Paulo';
const diaBrt = (d) => new Intl.DateTimeFormat('sv-SE', { timeZone: FUSO }).format(new Date(d)); // AAAA-MM-DD

export const mesDe = (data) => diaBrt(data).slice(0, 7);
const diaDoMes = (data) => Number(diaBrt(data).slice(8, 10));
/** As sugestões do mês só saem do dia 1º ao 5. */
export const naJanelaDoMensal = (agora) => diaDoMes(agora) <= ULTIMO_DIA_DO_MENSAL;

const somar = (mes, n) => {
  const [ano, m] = mes.split('-').map(Number);
  return new Date(Date.UTC(ano, m - 1 + n, 1)).toISOString().slice(0, 7);
};

export const anterior = (mes) => somar(mes, -1);
export const mesAnterior = (agora) => anterior(mesDe(agora));

/** Início de `primeiro` e fim de `ultimo`, em ISO. O Brasil não tem mais horário de verão: sempre -03:00. */
export const intervalo = (primeiro, ultimo) => [primeiro, somar(ultimo, 1)].map((m) => new Date(`${m}-01T00:00:00-03:00`).toISOString());
