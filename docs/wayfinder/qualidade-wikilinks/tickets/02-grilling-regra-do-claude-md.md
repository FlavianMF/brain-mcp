---
title: Nova regra do CLAUDE.md sobre editar notas ao longo do tempo
type: grilling
mode: HITL
status: open
assignee:
blocked_by: []
---

## Question

Que texto a regra do `CLAUDE.md` do vault passa a ter, para as notas melhorarem sem perder o histórico?

Pontos a decidir:

- O que a regra 1 (corpo imutável) vira. Quais mudanças um agente pode fazer in place: links, `## Conexões`, `aliases`, correção de erro. Quais continuam como seção `### [data] Atualização`.
- Quem pode editar: o `sb garden`, o `create_note`, um agente de sessão ou só o fluxo `sb`. E com que prova (diff, `verified`, `provenance`).
- Como o `git log` e o campo `verified` registram a melhoria.
- A regra 7 (wikilinks): alias com texto de contexto, primeira ocorrência, MOC obrigatório e nenhum `[[...]]` literal.
- O que a regra diz sobre nota antiga com link pendente deliberado.
