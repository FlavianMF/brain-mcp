---
title: Checagens novas do sb doctor
type: grilling
mode: HITL
status: resolved
assignee: flv
blocked_by: []
---

## Question

Que checagens o `sb doctor` ganha e com que severidade?

- `orphan-note`: nota sem link de entrada e fora de MOC.
- `bare-connection`: item de `## Conexões` sem texto. São cerca de 697 achados, então decida `--strict` ou limite por execução.
- `literal-placeholder` como ERROR.
- `unresolved-link` como ERROR só em nota criada há pouco, e quantos dias.
- O reflexo no `sb status` e no alerta do `sb garden`.

## Resolução

Decidido com o usuário em 2026-12-16.

### Tabela de checagens

| Checagem | Severidade | Escopo |
| --- | --- | --- |
| `literal-placeholder` | ERROR | Vault inteiro. |
| `unresolved-link` | ERROR em nota criada há até 7 dias. WARN em nota mais velha. | Vault inteiro. |
| `bare-connection` | WARN | Um achado por nota, com a contagem de itens sem contexto. Sem `--strict`. |
| `orphan-note` | WARN | Vault inteiro, sem prazo de carência. |
| `alias-collision` | ERROR | Vault inteiro. |
| `alias-format` | WARN | Vault inteiro. |

### Fatos que sustentam a decisão

- Todo ERROR faz o `sb doctor` sair com código 1 e faz o `sb garden` abortar (`garden.py`, `aborted-errors`).
- O `unresolved-link` já existe como WARN em `sb.py`. A mudança é só a severidade por idade da nota.
- A idade da nota vem do campo `created` do frontmatter.
- O `bare-connection` agrupa por nota para não gerar cerca de 1170 linhas.
- O `bare-connection` herda o parser de `## Conexões` do ticket 03. O `alias-collision` e o `alias-format` vêm do ticket 04.

### Status e alerta

- O `sb status` não muda. O `status_alerts` não ganha tag nova.
- O `sb garden` já aborta em ERROR e registra `aborted-errors`. Isso basta como alerta.

### Pré-requisitos da entrega

- Corrija o `[[...]]` literal em `40_Projects/brain-mcp.md` antes de ativar `literal-placeholder`. Senão o `garden` aborta.
- O `doctor` já tem 1 ERROR hoje: `00_Inbox/inbox.md` sem frontmatter. O `garden` aborta por causa dele. O ticket 08 decide se corrige o `inbox.md` antes ou isenta o arquivo.
- Há 3 pares de títulos repetidos. O `duplicate-title` continua WARN e o `alias-collision` não os conta duas vezes.

### Efeitos em outros tickets

- Ticket 06: o backfill zera o `bare-connection` por nota. A ordem entre backfill e ativação não bloqueia o `garden`, porque a checagem é WARN.
- Ticket 08: ordene a correção do `[[...]]` literal e do `inbox.md` antes de ativar os ERROR. Defina o aceite com `sb doctor` sem ERROR.
