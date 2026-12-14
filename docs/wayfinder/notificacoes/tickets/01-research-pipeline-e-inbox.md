---
title: Como o pipeline do vault trata o inbox hoje
type: research
mode: AFK
status: resolved
assignee: claude (sessão wayfinder 2026-12-12)
blocked_by: []
---

## Question

Quais scripts leem, processam ou alteram `00_Inbox/inbox.md`?
Leia `consolidate.py`, `generate_manifests.py`, o `vault_sync.py` e o CLI `sb` no vault.

1. Algum deles marca linhas `- [ ]` como `- [x]` ou as remove?
2. Uma linha com a tag `[notificação: TEMA]` receberia tratamento diferente de uma captura comum?
3. O `inbox.md` não tem frontmatter e o `sb doctor` aponta erro. Isso muda se o arquivo mudar de lugar?

## Aceite

Cada resposta cita o arquivo e a função lida, com a data da leitura.
A resolução diz se uma notificação pendente corre risco de fechar antes de um agente ler.

## Resolução

Leitura feita em 2026-12-12. Os achados completos, com arquivo, função e linha, estão em `research/01-pipeline-e-inbox.md`.

1. Nenhum script (`consolidate.py`, `generate_manifests.py`, `vault_sync.py`, `sb.py`) lê, marca `[x]` ou remove linhas de `00_Inbox/inbox.md`. Quem fecha é o agente, pela regra 5 de `~/obsidian_vault/CLAUDE.md`, ou uma pessoa (precedente: commit `7941e0c`).
2. `[notificação: TEMA]` não recebe tratamento diferente. Nenhum código a reconhece. As 3 notificações atuais são capturas comuns do `capture_inbox`.
3. O erro `no frontmatter block` vem de `check_note` (`sb.py:156`) e não depende do caminho. Um arquivo novo em `00_Inbox/` precisa de `title`, `type: inbox`, `tags` e `created`.
4. Um arquivo novo em `00_Inbox/` fica fora dos manifests por tipo, do FTS local e do `garden`. Ele entra no `doctor`, na contagem do `INDEX.md` e na busca do Worker. Nenhum script o arquiva.
5. Risco de fechar antes da leitura: existe. A regra 5 manda marcar `[x]` após "processar", sem exceção para notificações, e a linha não guarda quem leu. O código automático não fecha a linha.

Fatos para os próximos tickets:

- O `CLAUDE.md` do vault manda não tocar em outros arquivos de `00_Inbox/` (linha 17). Um arquivo novo exige mudar essa regra.
- O `capture_inbox` grava só em `INBOX_PATH` (`vault.ts:33`) e cria o arquivo sem frontmatter. Um arquivo novo exige constante nova e frontmatter na criação.
- Um `[x]` local sem push pode divergir de uma captura nova do Worker (`vault_sync.py` usa `git pull --ff-only`).
