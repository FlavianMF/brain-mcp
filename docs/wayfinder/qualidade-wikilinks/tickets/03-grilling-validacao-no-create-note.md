---
title: Contrato da validação de links no create_note
type: grilling
mode: HITL
status: resolved
assignee: flv
blocked_by: [01-research-catalogo-expoe-stems, 02-grilling-regra-do-claude-md]
---

## Question

Que erros e campos novos o `create_note` ganha para validar os links do corpo?

Pontos a decidir:

- Erro `unresolved_links` com sugestões por alvo e o campo `allow_unresolved`.
- Rejeitar `[[...]]`, `[[]]` e alvo com `^ : %% [` fora das formas `#` e `^id`.
- Mínimo de links de saída para nota existente, por pasta. MOC fica de fora?
- O campo `connections: [{target, why}]` e o formato `- [[Alvo]]: por que se relaciona`.
- Sugestões de `duplicate` já como wikilinks.
- O orçamento de CPU e de chamadas, com base no ticket 01.

## Resolução

Decidido com o usuário em 2026-12-16 (Q1 a Q11).

### Resolução do alvo

- O `create_note` usa `R2.head` em `<pasta>/<stem>.md` nas pastas do vault. Cada miss confirma com `deps.read` no `head` do GitHub, para cobrir o atraso do espelho R2. O limite é 5 confirmações por chamada.
- A busca (`deps.search`) só sugere alvos. Ela não prova existência.
- Deduplique os alvos. O limite é 40 por chamada, com o motivo `muitos_links` em `invalid_links`. Rode os `R2.head` em paralelo, no máximo 4 por vez.

### Regras de link em nota nova

- Sem `allow_unresolved`. O agente cria o alvo antes ou troca o link por texto. O `sb garden` adiciona o link de volta depois.
- Rejeite fora de bloco de código e de código inline: `[[...]]`, `[[]]`, alvo com `^ : %% [ ]` no nome, link com caminho e auto-link.
- Aceite `[[Nota#Seção]]`, `[[Nota#^id]]` e `[[Nota|texto]]`. Valide só o stem. A validação da âncora continua em "Not yet specified".
- O link para o MOC é aceito e não conta para o mínimo.
- Mínimo de 1 alvo distinto e existente em `## Conexões`: `20_Permanent_Notes`, `10_Literature_Notes` e `40_Projects`. `30_MOCs` é isento, mas o validador confere cada link.
- Sem campo `connections`. O agente escreve `- [[Alvo]]: por que se relaciona` no corpo. O mesmo parser serve ao `sb doctor` e ao backfill.
- O contexto tem pelo menos 3 palavras e traz palavras além do título do alvo. A checagem é determinista, sem LLM. A qualidade do contexto fica com o `sb doctor` e o backfill.

### Erros novos

Todos seguem `{ code, message, details }`.

- `invalid_links`: `details.items` lista cada link com o motivo (`literal`, `vazio`, `caractere`, `caminho`, `auto-link`, `muitos_links`).
- `invalid_connections`: `details.items` aponta o item com formato, contexto ou mínimo errado.
- `unresolved_links`: `details.targets` traz, por alvo, até 3 sugestões `{ path, link: "[[Stem]]", score }`. O Worker chama `deps.search` uma vez por alvo quebrado, no máximo 3 alvos por chamada.
- A lista `candidates` do erro `duplicate` ganha o campo `link: "[[Stem]]"`.

### Ordem das checagens no `createNote`

1. `checkInput`: `invalid_links` e `invalid_connections`, sem rede.
2. Segredo, idempotência, `exists` e `moc_not_found`, como hoje. O replay de idempotência volta antes de tudo e não valida de novo.
3. Na primeira tentativa do loop, uma vez: `unresolved_links`.
4. Por último: a trava `duplicate`.

### `append_to_note`

O `fact` passa por `invalid_links` e `unresolved_links`, com a mesma regra 7. Ele não passa pelo mínimo nem por `invalid_connections`.

### Orçamento

- Caso comum: menos de 1 ms de CPU extra e 0 `fetch` extra, sem contar a regeneração. O Worker de produção já passa de 10 ms por causa da regeneração, tema do mapa `../regeneracao-poco/map.md`.
- O ticket de ordem de entrega e aceite fixa o teste que mede esse orçamento.

### Efeitos em outros tickets

- Ticket 05: o `sb doctor` herda o parser de `## Conexões` e mede a qualidade do contexto.
- Ticket 08: fixa o teste de orçamento e a ordem de entrega do validador, do parser e do `doctor`.
