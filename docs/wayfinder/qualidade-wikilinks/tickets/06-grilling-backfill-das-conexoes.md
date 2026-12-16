---
title: Backfill de contexto nas Conexões das notas antigas
type: grilling
mode: HITL
status: open
assignee:
blocked_by: [02-grilling-regra-do-claude-md, 05-grilling-checagens-do-doctor]
---

## Question

Como o vault melhora as 697 Conexões sem contexto sem reescrever notas às cegas?

- Que ferramenta roda o backfill (`sb garden` com `llm-batch`) e em lotes de quantas notas.
- Dry run por padrão e `--apply` explícito. Que revisão humana entra antes do commit.
- Que prova o commit leva e como o `verified` e o `provenance` mudam.
- O que acontece quando o LLM não acha contexto: a nota fica pendente ou o item sai.
