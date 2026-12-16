---
title: Ordem de entrega e casos de aceite da fase 6
type: grilling
mode: HITL
status: resolved
assignee: flv
blocked_by: []
---

## Question

Qual é a ordem de entrega, quantos PRs a fase 6 tem e que casos de aceite a provam?

- A ordem entre a regra do `CLAUDE.md`, o schema de `aliases`, o `sb doctor`, o `create_note` e o backfill. Cada passo deve ser verdadeiro quando entra.
- Os casos de aceite: nota com link quebrado recusada, `[[...]]` recusado, alias resolvido, `bare-connection` reportado e um lote de backfill revisado.
- Que repos mudam: `brain-mcp`, o vault e `~/projetos/llm/router`, se houver.

## Resolução

Decidido com o usuário em 2026-12-16 (Q1 a Q7, todas aceitas como recomendadas).

### Ordem de entrega

Cada passo só entra quando o anterior o sustenta.

1. Vault, PR 1: corrija o `00_Inbox/inbox.md` (frontmatter) e o `[[...]]` literal em `40_Projects/brain-mcp.md`. Sem isso, o `sb garden` aborta no ERROR do `doctor`.
2. Vault, PR 2: as seis checagens do `sb doctor` do ticket 05 (`literal-placeholder`, `unresolved-link`, `bare-connection`, `orphan-note`, `alias-collision`, `alias-format`).
3. `brain-mcp`, PR: a validação do `create_note` e do `append_to_note` (ticket 03) e o campo `aliases` (ticket 04).
4. Vault, PR 3: as regras 1 e 7 do `CLAUDE.md` (ticket 02), o `Agent-Instruction.md` e o Behavior 2b do `SKILL.md`. O texto só vale depois que o servidor recusa o link ruim.
5. Vault, PR 4: o modo `--backfill-connections` do `sb garden` (ticket 06). Depois, os lotes de 25 notas entram como commits `chore(vault):` na branch, sem PR.

Total: 4 PRs no vault e 1 PR no `brain-mcp`.

### Deploy

- O deploy do Worker não espera o mapa `../regeneracao-poco/map.md`. A produção roda a versão `99f35a1f` com 24 a 26 ms de CPU, por causa da regeneração.
- A validação soma menos de 1 ms. O aceite mede só esse custo extra.
- O deploy só roda com a confirmação explícita do usuário.

### Teste de orçamento

- O teste do `create_note` conta as chamadas no caso comum. O limite é 0 `fetch` extra e no máximo `L × P` chamadas `R2.head`. Esse teste bloqueia o CI do `brain-mcp`.
- Um benchmark do validador, sobre um corpo típico, avisa acima de 1 ms de CPU. Ele não bloqueia, porque o tempo varia entre máquinas.

### Casos de aceite

A fase 6 está pronta quando estes 12 casos passam:

1. O `create_note` recusa link quebrado (`unresolved_links`, com sugestões).
2. O `create_note` recusa `[[...]]` literal (`invalid_links`).
3. O `create_note` recusa nota sem conexão com contexto (`invalid_connections`). O MOC fica isento.
4. O `create_note` recusa alias inválido ou em colisão (`invalid_aliases`).
5. O replay de idempotência volta antes da validação.
6. O `append_to_note` recusa link quebrado no `fact`.
7. O `doctor` marca `[[...]]` literal como ERROR.
8. O `doctor` marca link pendente de nota nova como ERROR e o de nota antiga como WARN.
9. O `doctor` reporta `bare-connection` por nota.
10. O `doctor` marca `alias-collision` como ERROR.
11. O dry run do backfill não escreve nada, e o `--apply` sem lista aprovada recusa.
12. Um lote revisado gera 1 commit com a contagem antes e depois, e o `doctor` sem ERROR novo.

Aceite final: o `sb doctor` não tem ERROR, e o `bare-connection` lista só os itens pendentes.

### Repos que mudam

- `brain-mcp`: código e spec.
- Vault `~/obsidian_vault`: `CLAUDE.md`, `Agent-Instruction.md`, `SKILL.md`, `sb.py`, `garden.py`, `inbox.md` e as notas editadas pelo backfill.
- `~/projetos/llm/router`: não muda. O `llm-batch` já existe.

### Fora da fase 6

- A etapa que grava o título como alias nas cerca de 380 notas sai da fase. O ganho é só autocompletar, e o `create_note` não resolve alias. Reabra se um leitor de alias aparecer.

### Próximo passo

Não resta ticket. Uma sessão de síntese separada escreve a Fase 6 na Parte C de `../03-create-note-spec.md` e o texto de governança. O mapa só decide, então essa escrita não é ticket.
