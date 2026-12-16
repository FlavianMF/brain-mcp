---
title: Ordem de entrega e casos de aceite da fase 6
type: grilling
mode: HITL
status: open
assignee:
blocked_by: [03-grilling-validacao-no-create-note, 05-grilling-checagens-do-doctor, 06-grilling-backfill-das-conexoes]
---

## Question

Qual é a ordem de entrega, quantos PRs a fase 6 tem e que casos de aceite a provam?

- A ordem entre a regra do `CLAUDE.md`, o schema de `aliases`, o `sb doctor`, o `create_note` e o backfill. Cada passo deve ser verdadeiro quando entra.
- Os casos de aceite: nota com link quebrado recusada, `[[...]]` recusado, alias resolvido, `bare-connection` reportado e um lote de backfill revisado.
- Que repos mudam: `brain-mcp`, o vault e `~/projetos/llm/router`, se houver.
