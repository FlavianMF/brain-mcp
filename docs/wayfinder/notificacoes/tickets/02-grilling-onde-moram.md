---
title: Onde as notificações moram
type: grilling
mode: HITL
status: resolved
assignee: claude (sessão wayfinder 2026-12-12)
blocked_by: []
---

## Question

As notificações ficam em `00_Inbox/inbox.md`, junto das capturas comuns, ou num arquivo próprio, como `00_Inbox/notificacoes.md`?

Pontos para decidir, depois da pesquisa:

- O risco de o pipeline fechar uma notificação antes de um agente ler.
- Cada agente lê o inbox inteiro ao iniciar a sessão. Um arquivo próprio reduz esse custo?
- O erro de frontmatter do `inbox.md` e a regra de que a escrita remota só anexa.
- O que muda em `capture_inbox` e no `vault_rules`.

## Aceite

A resolução fixa o caminho do arquivo e diz o que o pipeline faz com ele.

## Resolução

Decidido com Flavian em 2026-12-12. Base: `research/01-pipeline-e-inbox.md`.

- **Caminho:** as notificações moram em `00_Inbox/notificacoes.md`, arquivo próprio. Saem do `inbox.md`.
- **Regra 5:** a regra 5 do `CLAUDE.md` do vault vale só para capturas. Ela não fecha notificações. A linha 17 do `CLAUDE.md` ganha uma exceção para este arquivo.
- **Frontmatter:** o arquivo tem `title`, `type: inbox`, `tags` e `created`. O `sb doctor` o aceita. O pipeline o valida e não o arquiva.
- **Criação:** o agente cria o arquivo uma vez, com um commit manual. O Worker nunca o cria e devolve erro se ele faltar. A criação entra na fase 1 do plano da spec. O mapa não a executa.
- **Migração:** as 3 notificações do `inbox.md` (MB249, brain-mcp, archify) migram para o arquivo novo, no formato do ticket "Formato e ciclo de vida da notificação". O Worker só anexa, então um agente faz a migração no vault. Depois ele marca `- [x]` nas linhas antigas, o que a regra 5 permite. Nenhum texto de captura muda.
- **Busca:** o `isIndexable` do Worker exclui `00_Inbox/notificacoes.md`, como já exclui `index.md`. Só `list_notifications` lê o arquivo.
- **Entrada:** uma ferramenta nova, `notify`, grava no arquivo novo. O `capture_inbox` continua só para capturas, e a tag `[notificação: TEMA]` sai de uso. O `vault_rules` e o `CLAUDE.md` mandam usar `notify`.

Fora desta decisão: formato da linha, estados, contrato de `notify`, `list_notifications` e `ack_notification`.
