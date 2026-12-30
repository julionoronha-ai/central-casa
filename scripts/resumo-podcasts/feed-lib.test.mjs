// node --test 'scripts/resumo-podcasts/*.test.mjs'
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  duracaoMin, textoPuro, lerFeed, selecionarNovos, limparTranscricao, escolherTranscricao,
} from './feed-lib.mjs';

const item = (extra = '', data = 'Wed, 23 Dec 2026 17:00:00 +0000') => `<item>
  <title><![CDATA[Juros & crédito]]></title><guid isPermaLink="false">g1</guid>
  <pubDate>${data}</pubDate><itunes:duration>00:50:10</itunes:duration>
  <description>&lt;p&gt;Uma &amp;amp; outra&lt;/p&gt;</description>
  <link>https://ex.com/ep?a=1&amp;b=2</link>
  <enclosure url="https://ex.com/a.mp3?x=1&amp;y=2" type="audio/mpeg" length="1"/>${extra}</item>`;
const feed = (itens) => `<rss><channel><title>P</title>${itens}</channel></rss>`;

test('duração aceita segundos, mm:ss e hh:mm:ss, e devolve null no resto', () => {
  assert.equal(duracaoMin('4083'), 68);
  assert.equal(duracaoMin('42:39'), 43);
  assert.equal(duracaoMin('01:04:25'), 64);
  assert.equal(duracaoMin(''), null);
  assert.equal(duracaoMin('abc'), null);
});

test('textoPuro tira CDATA, HTML e entidades', () => {
  assert.equal(textoPuro('<![CDATA[<p>A &amp; B</p>]]>'), 'A & B');
  assert.equal(textoPuro('&lt;b&gt;x&lt;/b&gt; &#39;y&#39; &#x27;z&#x27;'), "x 'y' 'z'");
});

test('lerFeed extrai os campos do episódio e decodifica as URLs', () => {
  const [e] = lerFeed(feed(item(
    '<podcast:transcript url="https://ex.com/t.vtt?a=1&amp;b=2" type="text/vtt"/>'
  )));
  assert.equal(e.id, 'g1');
  assert.equal(e.titulo, 'Juros & crédito');
  assert.equal(e.publicado, '2026-12-23T17:00:00.000Z');
  assert.equal(e.minutos, 50);
  assert.equal(e.descricao, 'Uma & outra');
  assert.equal(e.link, 'https://ex.com/ep?a=1&b=2');
  assert.equal(e.audio, 'https://ex.com/a.mp3?x=1&y=2');
  assert.deepEqual(e.transcricoes, [{ url: 'https://ex.com/t.vtt?a=1&b=2', tipo: 'text/vtt' }]);
});

test('lerFeed ignora item sem data válida e recusa o que não é feed', () => {
  assert.equal(lerFeed(feed(item('', 'ontem'))).length, 0);
  assert.throws(() => lerFeed('<html>bloqueado</html>'), /não é um feed/);
});

test('link que não é http(s) é descartado', () => {
  const [e] = lerFeed(feed(item().replace('https://ex.com/ep?a=1&amp;b=2', 'javascript:alert(1)')));
  assert.equal(e.link, '');
});

test('selecionarNovos respeita janela, vistos e duração mínima', () => {
  const ep = (id, publicado, minutos = 30) => ({ id, publicado, minutos });
  const eps = [
    ep('antigo', '2026-12-20T00:00:00.000Z'), ep('visto', '2026-12-23T10:00:00.000Z'),
    ep('curto', '2026-12-23T10:00:00.000Z', 2), ep('futuro', '2026-12-25T10:00:00.000Z'),
    ep('novo', '2026-12-23T11:00:00.000Z'), ep('semDuracao', '2026-12-23T12:00:00.000Z', null),
  ];
  const r = selecionarNovos(eps, {
    desde: new Date('2026-12-23T00:00:00Z'), ate: new Date('2026-12-24T00:00:00Z'),
    vistos: new Set(['visto']),
  });
  assert.deepEqual(r.map((e) => e.id), ['novo', 'semDuracao']);
});

test('limparTranscricao tira marcas de SRT, VTT e HTML e mantém a fala', () => {
  const srt = '1\n00:00:02,730 --> 00:00:05,590\nSpeaker 1: Bloomberg.\n\n2\n00:00:06,000 --> 00:00:07,000\nSpeaker 1: In 2027, rates.';
  assert.equal(limparTranscricao(srt), 'Speaker 1: Bloomberg. In 2027, rates.');
  const vtt = 'WEBVTT\n\n1\n00:00:00.110 --> 00:00:07.300\n<v Ben>Today we cover LEGO.';
  assert.equal(limparTranscricao(vtt), 'Ben: Today we cover LEGO.');
  assert.equal(limparTranscricao('<p>00:00<br>Welcome &amp; hi</p>'), '00:00 Welcome & hi');
});

test('limparTranscricao ignora NOTE e identificadores de cue, e mantém número falado', () => {
  const vtt = 'WEBVTT\n\nNOTE feito por robô\n\na1b2-3/12-0\n00:00:00.000 --> 00:00:02.000\nwe grew by\n27\n\na1b2-3/13-0\n00:00:02.000 --> 00:00:03.000\npercent.';
  assert.equal(limparTranscricao(vtt), 'we grew by 27 percent.');
  const srtSemLinhaVazia = '1\n00:00:01,000 --> 00:00:02,000\noi\n2\n00:00:02,000 --> 00:00:03,000\ntudo bem';
  assert.equal(limparTranscricao(srtSemLinhaVazia), 'oi tudo bem');
});

test('escolherTranscricao prefere formato com texto e ignora JSON', () => {
  const t = (tipo) => ({ url: `https://ex.com/${tipo}`, tipo });
  assert.equal(escolherTranscricao([t('application/json'), t('text/html'), t('text/vtt')]).tipo, 'text/vtt');
  assert.equal(escolherTranscricao([t('application/json')]), null);
  assert.equal(escolherTranscricao([]), null);
});

test('podcasts.json: 48 programas, 15 no núcleo, sem feed repetido', () => {
  const { podcasts } = JSON.parse(readFileSync(new URL('./podcasts.json', import.meta.url), 'utf8'));
  assert.equal(podcasts.length, 48);
  assert.equal(podcasts.filter((p) => p.nivel === 'nucleo').length, 15);
  assert.ok(podcasts.every((p) => ['nucleo', 'radar'].includes(p.nivel) && p.feed.startsWith('https://')));
  assert.equal(new Set(podcasts.map((p) => p.feed)).size, 48);
});
