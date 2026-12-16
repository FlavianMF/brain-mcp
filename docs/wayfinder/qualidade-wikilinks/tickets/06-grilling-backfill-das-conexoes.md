---
title: Backfill de contexto nas Conexões das notas antigas
type: grilling
mode: HITL
status: resolved
assignee: flv
blocked_by: []
---

## Question

Como o vault melhora as 697 Conexões sem contexto sem reescrever notas às cegas?

- Que ferramenta roda o backfill (`sb garden` com `llm-batch`) e em lotes de quantas notas.
- Dry run por padrão e `--apply` explícito. Que revisão humana entra antes do commit.
- Que prova o commit leva e como o `verified` e o `provenance` mudam.
- O que acontece quando o LLM não acha contexto: a nota fica pendente ou o item sai.

## Resolução

Decidido com o usuário em 2026-12-16 (Q1 a Q7, todas aceitas como recomendadas).

### Fatos medidos em 2026-12-16

- `20_Permanent_Notes/` tem 783 itens `- [[X]]` sem contexto em 601 notas. O número do ticket (697) envelheceu.
- A mediana é 1 item por nota e o máximo é 6. Só 8 itens têm contexto.
- Por tipo de nota: 327 trap, 131 pattern, 123 concept, 19 decision.
- O `sb garden` não edita `## Conexões` hoje. Ele chama o `llm-batch` com o perfil `coder7b`, um job por vez, e tem `snapshot`, `--limit` e `--apply`.

### Ferramenta e lote

- O backfill é um modo novo do `sb garden`, por exemplo `sb garden --backfill-connections`. Ele reaproveita `snapshot`, `--limit`, o dry run por padrão e o aborto em ERROR.
- Cada execução edita no máximo 25 notas, cerca de 30 itens. A execução seguinte continua nas notas que ainda têm item sem contexto. Cerca de 24 execuções cobrem as 601 notas.

### Fonte do contexto

- O `llm-batch` recebe só o corpo da nota de origem e o corpo da nota alvo.
- A saída é uma frase no molde `- [[Alvo]]: por que se relaciona`, com no máximo 20 palavras, em STE-80. O texto não traz fato fora das duas notas.

### Revisão humana

- O dry run grava um arquivo de diff por lote, com a linha antiga, a linha nova e o alvo.
- O `--apply` exige uma lista de notas aprovadas, por `--notes <lista>` ou por arquivo de revisão. Sem a lista, o backfill não grava.

### Prova do commit

- Cada lote vira 1 commit `chore(vault): backfill de conexões (lote N)`.
- O corpo do commit traz a contagem de `bare-connection` antes e depois, e a saída do `sb doctor` sem ERROR novo.
- O `verified` e o `provenance` não mudam, como decidiu o ticket 02. O registro vai em `log.md`.

### Quando o LLM não acha contexto

- O item continua sem contexto e entra numa lista de pendentes para revisão manual.
- O backfill nunca remove o link e nunca escreve contexto genérico.
- O `bare-connection` continua como WARN até você tratar o pendente. Remover link é decisão sua, item a item.

### Aliases

- O título da própria nota como alias fica fora deste backfill. O ticket 08 decide se entra como etapa opcional, depois das conexões.

### Efeitos em outros tickets

- Ticket 08: ordene o backfill depois da correção do `[[...]]` literal e do `inbox.md` (ticket 05). Decida a etapa opcional de alias do título. Defina o aceite com `bare-connection` zerado, exceto os pendentes.
