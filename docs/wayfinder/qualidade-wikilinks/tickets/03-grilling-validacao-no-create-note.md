---
title: Contrato da validação de links no create_note
type: grilling
mode: HITL
status: open
assignee:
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
