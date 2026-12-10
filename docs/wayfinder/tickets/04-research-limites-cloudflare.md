---
title: Confirmar os limites da Cloudflare para o create_note e o webhook
type: research
mode: AFK
status: resolved
assignee: unassigned
blocked_by: []
---

## Question

A spec 03 depende de três limites que ninguém verificou na documentação atual da Cloudflare:

1. As operações de binding do R2 (`put`, `get`, `list`) contam no limite de 50 subrequests do plano gratuito?
2. Qual é o tamanho máximo do `customMetadata` de um objeto no R2?
3. O `R2Bucket.list` com `include: ["customMetadata"]` devolve quantos objetos por página?

## Aceite

Cada resposta cita a página oficial da Cloudflare e a data da leitura.
A resolução diz se o `create_note` (cerca de 9 chamadas ao GitHub mais 1 ao AI Search) e a regeneração por push cabem no plano gratuito.

## Resolução

Leitura feita em 2026-12-10.

### 1. Subrequests e R2

Fonte: https://developers.cloudflare.com/workers/platform/limits/ (lida em 2026-12-10).

- A página define: "A subrequest is any request a Worker makes using the Fetch API or to Cloudflare services like R2, KV, or D1."
- Portanto as operações de binding do R2 contam como subrequests.
- A tabela traz "Subrequests per invocation | 50 | 10,000 (up to 10M)" para Free e Paid.
- A tabela traz também "Subrequests to internal services | 1,000" para Free.
- A página não diz quais serviços são "internal". Não confirmamos se o R2 usa o teto de 1.000 ou o de 50.

### 2. Tamanho do `customMetadata`

Fonte: https://developers.cloudflare.com/r2/platform/limits/ (lida em 2026-12-10).

- "Object metadata size" é 8.192 bytes por objeto.
- A página não dá limite separado para chave ou valor.

### 3. Objetos por página do `list`

Fonte: https://developers.cloudflare.com/r2/api/workers/workers-api-reference/ (lida em 2026-12-10).

- `limit` tem padrão 1000 e máximo 1000.
- Com `include` definido, a página pode ter menos objetos que `limit`, porque há um teto no total de dados por `list`.
- A página não publica o número exato com `customMetadata`.
- O código deve ignorar o tamanho da página e seguir o `cursor` até `truncated` ser `false`.

### Conclusão para o plano gratuito

- `create_note`: cabe. São cerca de 10 subrequests externos (9 ao GitHub e 1 ao AI Search). Mesmo que as poucas operações de R2 contem no teto de 50, o total fica abaixo dele.
- Regeneração por push: não confirmada. O custo cresce com o número de chamadas ao GitHub e de páginas do `list`. Se o R2 contar no teto de 50, um vault grande pode estourar o limite.
- Ação pendente: medir as chamadas da regeneração na spec 03.

## Teste empírico

Data: 2026-12-10. Um Worker descartável (`cf-limits-test`) com um bucket R2 próprio rodou na conta do dono.
O plano da conta não foi confirmado no painel. O teste de `fetch` parou em 50, o que indica o plano gratuito.
O Worker e o bucket foram apagados ao final.

| Teste | Resultado |
| --- | --- |
| 100 `fetch` externos numa invocação | 50 passaram, depois `Too many subrequests by single Worker invocation` |
| 1000 `R2.head` numa invocação | 1000 passaram, sem erro |
| 1001 e 1100 `R2.head` numa invocação | A requisição não respondeu em 60 s. A causa não foi identificada |
| `put` com `customMetadata` de 8191 bytes (valor) | Aceito |
| `put` com `customMetadata` de 8192 bytes (valor) | `Your metadata headers exceed the maximum allowed metadata size. (10012)` |
| `list` com `include: ["customMetadata"]`, 1000 objetos de cerca de 1,5 KB de metadata, `limit` 100, 300, 350, 400, 450 | Páginas cheias, do tamanho do `limit` |
| O mesmo `list` com `limit` 500 | Funcionou em duas de três tentativas, e falhou com `internal error` na outra |
| O mesmo `list` com `limit` 1000 | Falhou sempre com `internal error`. A página não veio truncada |

### Conclusões do teste

- O R2 não usa o teto de 50. Ele usa o teto de 1000 de "internal services". Os 50 valem só para `fetch` externo (GitHub, AI Search).
- O limite de 8192 bytes inclui a chave. Com a chave `m` de 1 byte, o valor aceito chega a 8191 bytes.
- O `list` com `customMetadata` não devolve página curta. Ele devolve `limit` objetos ou falha. Com metadata de 1,5 KB, use `limit` de 300 ou menos.
- O limite seguro depende do tamanho da metadata. Se a metadata for menor, o `limit` pode subir. Meça com a metadata real da spec 03.

### Conclusão final para o plano gratuito

- `create_note`: cabe. São 10 subrequests externos, abaixo de 50. As operações de R2 não entram nessa conta.
- Regeneração por push: cada chamada ao GitHub conta nos 50. As leituras e escritas de R2 têm folga até 1000. O gargalo é o número de chamadas ao GitHub por push, que a spec 03 deve limitar.
