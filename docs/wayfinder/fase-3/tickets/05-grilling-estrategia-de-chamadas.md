---
title: Estratégia de leitura e commit da regeneração para caber nos 50 subrequests
type: grilling
mode: HITL
status: closed
assignee: flv
blocked_by: []
---

## Question

A pesquisa `../research/02-subrequests-por-push.md` mostra que o R2 não conta nos 50 (usa o teto de 1.000 dos serviços internos).
Só o `fetch` ao GitHub conta. O desenho atual (REST, `listDir`, retry de 3) permite `N = 12` sem retry e `N = 2` com 3 tentativas, no pior caso de tipos.
Qual estratégia o webhook adota, e qual é o limite de arquivos por push da regeneração?

Pontos a decidir:

- A premissa do ticket 01 (R2 nos 50) cai. O projeto passa a assumir o R2 fora dos 50?
- Cortar o `listDir`: ler os nomes dos shards pelo `INDEX.md`. Ganho: `T` chamadas por tentativa.
- Orçamento dinâmico de retry: o retry roda só se couber nos 50.
- Usar o payload do webhook no lugar do `compare` e do `GET git/commits`. Exige conferir os campos no payload real.
- GraphQL (leitura em lote e `createCommitOnBranch`): 2 chamadas por tentativa e `N` de 20 a 23. Custa um escopo de PAT e uma API nova. Vale a complexidade?
- O CPU de 10 ms do plano gratuito é o limite mais apertado (ticket 06). A regeneração completa mediu 15 a 22 ms em Node.
  A leitura base64 do `getFile` soma 28 a 30 ms nos 19 shards, por causa de `Uint8Array.from(bin, callback)`. O `getRaw` e a leitura só dos shards afetados cortam esse custo.
  A regeneração incremental de uma nota `trap` (3 shards) estimou 6 ms de `planManifestUpdate`. A estratégia precisa manter o total sob 10 ms ou aceitar o risco.
  Ninguém mediu o CPU do `waitUntil` no Workers real, nem se o plano gratuito aceita `limits.cpu_ms` acima de 10.
- O reparo completo (`POST /repair/manifests`, ticket 03) tem o mesmo problema de CPU. O `?type=` corta o trabalho por tipo. Decida se ele é obrigatório.
- O limite final de `N` e o que acontece acima dele (Q4: sem regeneração, aviso, `bulk-sync` repara).
- O limite de `MAX_FILES_PER_PUSH` do R2 (20) muda?

## Contexto

- Ticket `01-grilling-desenho-da-regeneracao.md`: Q4 e Q5.
- Ticket `03-grilling-reparo-de-deriva.md`: a rota de reparo e o `R2.head` do tipo antigo.
- Pesquisa `../research/06-cpu-e-prazo-da-regeneracao.md`: limites oficiais, medições e riscos não medidos.

## Resolução (2026-12-14)

Duas rodadas de grilling. Flavian respondeu "sim" a todas as perguntas.

### Fatos que motivaram as perguntas

- Com Q1 a Q5, a fórmula do GitHub cai para `F = P + k × (S + 6)`. O termo `T` sai com o `listDir`, e o `compare` sai com o payload.
- No pior caso (um tipo por nota, `S` perto de `N + 6`), o maior `N` que cabe nos 50 é 19 com 1 tentativa, 8 com 2 e 3 com 3.
- Com um só tipo, os valores são 40, 20 e 13.
- O push do `create_note` (`P = 3`) gasta cerca de 10 chamadas por tentativa.

### Decisões

- Q1: o R2 fica fora dos 50 (teto de 1.000 dos serviços internos). A premissa do ticket 01 cai. Fonte: pesquisa 02, lida em 2026-12-14.
- Q2: a regeneração lê os nomes dos shards pelo `INDEX.md` e não chama `listDir`.
- Q3: orçamento dinâmico de retry. O webhook conta as chamadas ao GitHub e só tenta de novo se a tentativa seguinte couber nos 50. Se não couber, registra aviso.
- Q4: o webhook usa `before`, `after` e `commits[].added/modified/removed` do payload no lugar do `compare` e do `GET git/commits`. Se o payload vier truncado ou sem campos, cai para o `compare`. Falta conferir os campos num payload real.
- Q5: a fase 3 fica só em REST. O GraphQL fica registrado como opção futura.
- Q6: a regeneração usa `getRaw` no lugar do `getFile` e lê só os shards afetados. O CPU de 10 ms vira caso de aceite da fase 4: um teste no Workers real que loga o CPU de uma regeneração. Se estourar, a spec cai para o plano pago ou para `limits.cpu_ms`.
- Q7: a rota `POST /repair/manifests` aceita `?type=`. O `bulk-sync --repair-manifests` repara um tipo por chamada, em laço sobre todos os tipos. A rota aceita a chamada sem `?type=` para uso manual.
- Q8: a regeneração roda só com até 8 arquivos indexáveis no push. Acima de 8, o webhook não regenera, registra aviso, e o reparo corrige depois (Q4 do ticket 01).
- Q9: o `MAX_FILES_PER_PUSH` de 20 fica, só para copiar notas ao R2. O limite de 8 é uma constante separada, da regeneração.
- Q10: o único sinal de push acima do limite é o `console.warn` do Worker mais o `--check` do `sb garden` e do `sb status`. O `--check` mostra o comando de reparo. Nenhum aviso grava no vault.
