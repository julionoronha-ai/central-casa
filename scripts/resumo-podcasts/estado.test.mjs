import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lerEstado, calcularJanela, proximoEstado } from './estado.mjs';

const AGORA = new Date('2026-12-28T09:20:00Z'); // 06:20 BRT
const H = 3600000;

test('estreia: sem estado, cobre só as últimas 24h', () => {
  const j = calcularJanela(null, AGORA);
  assert.equal(AGORA - j.desdeDe('P'), 24 * H);
  assert.equal(j.jaEnviadoHoje, false);
  assert.equal(j.vistos.size, 0);
});

test('dia seguinte: volta 24h além da última leitura boa do feed', () => {
  const j = calcularJanela({ feeds: { P: '2026-12-27T09:20:00Z' }, vistos: { a: '2026-12-27T01:00:00Z' } }, AGORA);
  assert.equal(AGORA - j.desdeDe('P'), 48 * H);
  assert.ok(j.vistos.has('a'));
});

test('feed que falhou dois dias mantém a janela aberta; programa novo começa em 24h', () => {
  const j = calcularJanela({ feeds: { P: '2026-12-26T09:20:00Z' }, vistos: {} }, AGORA);
  assert.equal(AGORA - j.desdeDe('P'), 72 * H);
  assert.equal(AGORA - j.desdeDe('Recém-incluído'), 24 * H);
});

test('depois de muitos dias parado, a janela tem teto de 96h', () => {
  const j = calcularJanela({ feeds: { P: '2026-12-01T09:20:00Z' }, vistos: {} }, AGORA);
  assert.equal(AGORA - j.desdeDe('P'), 96 * H);
});

test('jaEnviadoHoje usa o dia de São Paulo, não o UTC', () => {
  const env = (s) => calcularJanela({ feeds: {}, ultimoEnvio: s, vistos: {} }, AGORA).jaEnviadoHoje;
  assert.equal(env('2026-12-28T03:30:00Z'), true); // 00:30 BRT do dia 28
  assert.equal(env('2026-12-28T02:30:00Z'), false); // 23:30 BRT do dia 27
});

test('proximoEstado avança só os feeds lidos, poda vistos antigos e não altera o original', () => {
  const antes = Object.freeze({
    feeds: Object.freeze({ Ok: 'x', Caiu: '2026-12-26T09:20:00Z' }),
    vistos: Object.freeze({ velho: '2026-12-01T00:00:00Z', ontem: '2026-12-27T00:00:00Z' }),
  });
  const d = proximoEstado(antes, { episodios: [{ id: 'novo', publicado: '2026-12-28T01:00:00Z' }], feedsLidos: ['Ok'], agora: AGORA });
  assert.deepEqual(Object.keys(d.vistos).sort(), ['novo', 'ontem']);
  assert.deepEqual(d.feeds, { Ok: AGORA.toISOString(), Caiu: '2026-12-26T09:20:00Z' });
  assert.equal(d.ultimoEnvio, AGORA.toISOString());
});

test('estado corrompido vira erro claro; vazio vira estreia', () => {
  assert.equal(lerEstado(''), null);
  assert.throws(() => lerEstado('{oi'), /estado ilegível/);
  assert.throws(() => lerEstado('{"vistos":{}}'), /estado ilegível/);
});
