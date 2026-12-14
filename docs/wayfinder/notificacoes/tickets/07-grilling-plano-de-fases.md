---
title: Plano de fases e o PR de cada fase
type: grilling
mode: HITL
status: resolved
assignee: claude (sessão wayfinder 2026-12-14)
blocked_by: []
---

## Question

Em quantas fases a implementação entra e o que cada PR entrega?

- Quais peças existem: `notify`, `list_notifications`, `ack_notification`, o arquivo `00_Inbox/notificacoes.md` com frontmatter, a exclusão da busca do Worker, a migração das 3 notificações, a regra 10 e o bloco do `~/.claude/CLAUDE.md`.
- Em que ordem as peças entram, e qual peça só vale depois de outra?
- Qual repo recebe cada peça: `brain-mcp`, o vault ou os dotfiles?
- Qual verificação manual fecha cada fase?

## Aceite

A resolução traz a lista de fases, com o PR, o repo e a verificação de cada uma, pronta para a seção de fases da spec.

## Resolução

Decidido com Flavian em 2026-12-14. Base: `src/vault.ts`, `src/github.ts`, `scripts/bulk-sync.mjs`, a Parte C da spec 03 e os tickets 02, 04 e 06.

### Fatos que moldam o plano

- O `isIndexable` deixa `00_Inbox/notificacoes.md` entrar no R2, porque `00_Inbox/inbox.md` entra. A exclusão vai em `EXCLUDE_FILES` de `src/vault.ts` e no espelho de `scripts/bulk-sync.mjs`.
- O `github.ts` só tem `appendToFile`. O `ack` precisa de uma edição por linha com `sha`.
- A fase 2 da spec 03 (`create_note`) é o próximo passo do `brain-mcp` e também mexe em `src/tools.ts`. As duas frentes são independentes e podem dividir um deploy.

### Fases

Cada fase de código é um PR mesclável, em branch.

**Fase 1, PR no `brain-mcp`: base sem ferramenta nova**

- Exclusão de `00_Inbox/notificacoes.md` em `src/vault.ts` e em `scripts/bulk-sync.mjs`, com um caso novo em `test/vault.test.ts`.
- Módulo puro que formata e lê a linha da notificação, gera o block id e calcula a expiração de 30 dias, com testes.
- Função de edição de arquivo com `sha` em `src/github.ts`, para o `ack`.
- Nenhuma mudança visível para os agentes.

**Fase 2, PR no `brain-mcp`: as três ferramentas**

- `notify`, `list_notifications` e `ack_notification` em `src/tools.ts`, conforme o ticket 04, com testes.
- A lista de ferramentas no `AGENTS.md` e no `runbook-deploy.md` passa de seis para nove.
- O teste da expiração de 30 dias entra aqui, porque exige uma linha antiga.

**Fase 3, deploy e vault**

AVISO: `npx wrangler deploy` publica em produção. Peça confirmação antes. O push do vault também pede confirmação.

Ordem obrigatória:

1. Deploy do Worker com as fases 1 e 2.
2. Caso de aceite 6 (arquivo ausente).
3. Commit direto em `master` no vault: criar `00_Inbox/notificacoes.md` com frontmatter (`title`, `type: inbox`, `tags`, `created`) e migrar as 3 notificações. Marcar `- [x]` nas 3 linhas antigas de `inbox.md`.
4. Casos de aceite 1 a 5.
5. Só depois do teste real: commit no vault com a linha 17 e a regra 10 no `CLAUDE.md`. Um PR curto nos dotfiles com o bloco de início de sessão.

A regra 10 entra por último, porque ela manda usar ferramentas que só existem depois do deploy. A spec 03 já fixou esse princípio.

### Onde cada commit cai

- `brain-mcp`: um PR por fase de código.
- Vault: commit direto em `master`, porque o Worker lê `master` e o vault não usa PR. Escopo `docs(vault)`.
- Dotfiles: um PR curto, em branch.

### Migração das 3 notificações

Todas levam `origem: migracao/brain-mcp`, a data original com o ano 2026 e o resumo copiado sem mudança.

| Tema | Nota | Estado |
|---|---|---|
| `MB249` | `[[brain-mcp]]` | fechada: o texto diz "assunto encerrado" |
| `brain-mcp` | `[[brain-mcp]]` | fechada: a fase 3 aplica a regra no `CLAUDE.md` |
| `archify` | `[[Capella MBSE]]` | pendente |

`MB249` não tem nota própria no vault. O link aponta para `brain-mcp`, a nota do projeto que registrou a resenha.

### Casos de aceite da fase 3

Rode pelo conector do Claude, depois do deploy:

1. `list_notifications` sem filtro devolve só a `archify`.
2. `notify` com tema `brain-mcp` cria uma linha pendente e devolve `created`.
3. A mesma chamada devolve `replayed` com o mesmo `id` e sem commit novo.
4. `ack_notification` com esse `id` devolve `closed`. Uma segunda chamada devolve `already_closed`.
5. `search_notes` por um trecho do resumo não devolve `notificacoes.md`.
6. `notify` com o arquivo ausente devolve `inbox_missing`. Rode este caso antes de criar o arquivo.

O caso de expiração fica nos testes unitários da fase 2.

### Correção ao ticket 06

O bloco de início de sessão vai ao `~/dotfiles/agents/AGENTS.md`, seção Second brain (linha 83). O `~/.claude/CLAUDE.md` é um link para `~/dotfiles/claude/CLAUDE.md` e só importa esse arquivo. O `AGENTS.md` dos dotfiles vale para `claude`, `codex` e `agy`.
