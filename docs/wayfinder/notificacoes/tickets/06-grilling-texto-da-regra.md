---
title: Texto da regra no CLAUDE.md do vault e no vault_rules
type: grilling
mode: HITL
status: resolved
assignee: claude (sessão wayfinder 2026-12-14)
blocked_by: []
---

## Question

Qual é o texto exato da regra de notificações no `CLAUDE.md` do vault e no `vault_rules`?

- A exceção à regra 5 e à regra 4 para `00_Inbox/notificacoes.md`, com a linha 17 do `CLAUDE.md`.
- A instrução de ler as pendentes ao iniciar a sessão com `list_notifications`.
- A instrução de chamar `notify` e `ack_notification`, e a saída de uso da tag `[notificação: TEMA]`.
- O texto vale igual no `CLAUDE.md` e no `vault_rules`, ou o `vault_rules` é a versão curta?

## Aceite

A resolução traz o texto final da regra, pronto para colar, em STE-80.

## Resolução

Decidido com Flavian em 2026-12-14. Base: o `CLAUDE.md` do vault, `src/tools.ts` e os tickets 03, 04 e 05. O destino do bloco de início de sessão foi corrigido em 2026-12-14, no ticket `07`.

### Decisões

- **Texto único:** a regra vive só no `CLAUDE.md` do vault. O `vault_rules` devolve esse arquivo inteiro (`src/tools.ts:25`), sem versão curta.
- **Onde fica a exceção:** uma regra 10 nova concentra a exceção às regras 4 e 5. A linha 17 aponta para ela.
- **Instrução de início de sessão:** vai ao `~/dotfiles/agents/AGENTS.md`, seção Second brain (corrigido no ticket `07`; antes dizia `~/.claude/CLAUDE.md`). O `vault_rules` roda só antes de escrever e não chega ao agente no início.
- **Migração:** as 3 notificações antigas (`inbox.md`, linhas 16 a 18) são copiadas para `00_Inbox/notificacoes.md`. Em `inbox.md`, troque só `- [ ]` por `- [x]`, como a regra 5 permite.
- **Critério do `ack`:** chame `ack_notification` só quando o assunto não exigir mais ação de nenhum agente.

### Mudança na linha 17 do `CLAUDE.md` do vault (seção Mapa)

```md
- `00_Inbox/inbox.md`: capturas rápidas por voz (`- [ ] [dd/mm HH:MM] texto`). `00_Inbox/notificacoes.md`: caixa de notificações (regra 10). Outros arquivos em `00_Inbox/` são candidatos do `sb`: **não os toque**.
```

### Regra nova no `CLAUDE.md` do vault (depois da regra 9)

```md
10. **Notificações:** `00_Inbox/notificacoes.md` é a caixa de notificações. As regras 4 e 5 não valem para este arquivo. Não edite o arquivo à mão. Use só `notify`, `list_notifications` e `ack_notification`.
    - Chame `notify` quando a escrita mudar o status de um projeto, registrar uma decisão ou encerrar um assunto. Não chame `notify` para nota nova sem decisão.
    - Escolha o `tema` só entre os projetos com status `active` no `sb projects`. Não invente tema.
    - Escreva o `resumo` em uma linha, com até 300 caracteres. Informe em `nota` o título da nota com o fato completo. Informe a `origem` no molde `agente/projeto`.
    - Chame `ack_notification` só quando o assunto não exigir mais ação de nenhum agente. O `ack` fecha a notificação para todas as sessões.
    - Se a notificação exigir outro passo, feche-a com `ack_notification` e crie uma notificação nova com `notify`.
    - Não use a tag `[notificação: TEMA]` no `capture_inbox`.
```

### Bloco novo no `~/dotfiles/agents/AGENTS.md`, seção Second brain

```md
**Notificações.** Ao iniciar a sessão, rode `sb projects list --json` e guarde os slugs com status `active`.
Chame `list_notifications({ temas: [...] })` com esses slugs. Leia as notificações pendentes.
Se uma notificação exigir ação sua, aja. Depois feche-a com `ack_notification`, se o assunto não exigir mais ação de nenhum agente.
```
