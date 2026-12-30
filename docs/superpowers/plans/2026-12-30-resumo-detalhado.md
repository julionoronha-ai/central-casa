# Resumo detalhado sob pedido + programas novos (30/12/2026)

**Objetivo:** cada episódio dos e-mails de podcasts ganha um botão que, com um clique, manda
outro e-mail com o resumo bem detalhado. E seis programas entram no radar.

## Parte 1: programas e filtro

- Estrangeira, radar: The Diary of a CEO, Huberman Lab, On Purpose e The Joe Rogan Experience.
- Brasileira, radar: Inteligência Ltda. e Flow Podcast.
- `"filtro": true` em Rogan, Inteligência Ltda. e Flow: só aparece episódio de economia, política,
  tecnologia, negócios, ciência ou saúde. Quem decide é a mesma chamada que escreve as linhas do
  radar. Na dúvida ou em caso de falha, o episódio aparece. O rodapé diz quantos ficaram de fora.

## Parte 2: caminho do pedido

```
botão no e-mail -> podcast.html?p=CÓDIGO (GitHub Pages)
  -> função pedir-resumo (Supabase): confere o código, reserva o pedido, dispara a rotina
  -> rotina sob pedido (nuvem): detalhar.mjs -> e-mail pelo Gmail -> avisa a função que concluiu
```

| Decisão | Motivo |
| --- | --- |
| Código aleatório no link; no repositório público fica só o hash dele | quem lê o repositório não consegue montar um link válido |
| Pedidos numa tabela do Supabase, sem acesso público | o repositório é público, e a reserva precisa resistir a cliques simultâneos |
| Token da rotina só nos segredos da função | a página é pública |
| Página faz o pedido por JavaScript, não por link direto | leitor automático de e-mail não dispara pedido |
| Episódio relido do feed na hora do pedido | o endereço do áudio muda (caso Capital Allocators, 30/12) |

**Travas:** 10 pedidos por dia; repetido responde "já enviado em..." e só refaz se o Júlio
confirmar; teto de US$ 1 por pedido; link vale 30 dias; falha gera um e-mail curto com o motivo.

## Etapas

1. Listas e filtro, com testes.
2. `detalhar.mjs`: transcrição com marcas de minuto, resumo longo, conferência de números, e-mail.
3. Botão nos e-mails, página, função e tabela.
4. Teste no Mac com episódios reais (inglês e português) e revisão de código.
5. Tabela e função no Supabase, rotina na nuvem, token (com o Júlio), publicação em `main`.
6. Clique real de ponta a ponta; repetido; código inválido; conferir as rodadas do dia seguinte.

**Fica para a segunda etapa:** pedir episódio fora das listas, sugerir promoções pelos cliques,
guardar os detalhados no segundo cérebro.
