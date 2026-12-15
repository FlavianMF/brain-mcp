---
title: Contar os subrequests da regeneração e fixar o limite de arquivos por push
type: research
mode: AFK
status: resolved
assignee: flv
blocked_by: []
---

## Question

Quantas chamadas externas (GitHub) e de binding (R2) a regeneração incremental gasta por push, no pior caso, com o R2 contando nos 50 subrequests?
Qual é o maior número de arquivos por push com que a regeneração ainda cabe no teto de 50?

Parta do desenho do ticket `01-grilling-desenho-da-regeneracao.md`.
Conte, para o `syncPush` de `src/sync.ts` mais a regeneração: o `compare`, a leitura de cada nota, o `put` no R2, a leitura dos shards afetados (um tipo pode ter até 4 shards) e do `INDEX.md`, os blobs, a tree, o commit e o ref.
Inclua o retry de ref (até 3 vezes), que relê os shards no novo `head`.

## Aceite

- Uma tabela com as chamadas por etapa e a fórmula em função do número de arquivos `N` e do número de shards lidos `S`.
- O pior caso de um push do `create_note` (nota, MOC e `log.md`).
- O limite de `N` que cabe nos 50, com e sem o retry.
- Se existir uma forma de cortar chamadas (por exemplo, ler os shards por uma só chamada de tree ou de contents), cite a forma e o ganho. Não decida por ela.
- Fontes: o código do repo e, para a contagem do R2, a página de limites da Cloudflare com a data da leitura.

## Resolução

Pesquisa feita em 2026-12-14. Detalhes em [`../research/02-subrequests-por-push.md`](../research/02-subrequests-por-push.md).

- O R2 conta como subrequest, mas no plano gratuito usa o teto de 1.000 de serviços internos. O `fetch` ao GitHub usa o teto de 50 (limites do Workers e post de 2026-02-11).
- Fórmula do GitHub: `F = 1 + P + k × (S + T + 6)`. `P` são as notas lidas, `S` os shards lidos, `T` os tipos afetados e `k` as tentativas. Os blobs custam zero, porque a tree leva o texto inline.
- Pior caso com o R2 nos 50 e 1 tentativa: o maior `N` é 7 (`N = 9` sem a leitura de tipo antigo). Com 3 tentativas, só 1 arquivo cabe.
- Com o R2 fora dos 50 (caso real), o maior `N` é 12 sem retry, e 2 com 3 tentativas, no pior caso de tipos.
- `create_note`: pior caso de 42 chamadas ao GitHub mais 1 ao AI Search. O push dele regenera com 15 chamadas, ou 49 se precisar de 3 commits.
- Formas de cortar: ler os shards pelo `INDEX.md` (sem `listDir`), orçamento dinâmico de retry e a API GraphQL (2 chamadas por tentativa). O arquivo traz o ganho de cada uma. Nenhuma foi escolhida.
- Limite sugerido de `N`: 6 com o desenho atual, ou 20 com GraphQL. A decisão fica para o ticket 04.
