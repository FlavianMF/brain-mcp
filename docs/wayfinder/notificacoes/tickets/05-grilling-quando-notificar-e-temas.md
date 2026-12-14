---
title: Quando notificar e como declarar temas
type: grilling
mode: HITL
status: resolved
assignee: claude (sessão wayfinder 2026-12-14)
blocked_by: []
---

## Question

Quando um agente chama `notify` e como ele declara os temas que acompanha?

- O que conta como "escrita relevante" para notificar: nota nova, mudança de projeto, decisão, encerramento de assunto?
- O agente deve notificar a cada escrita ou só quando outro agente pode acompanhar o tema?
- Como o agente declara os temas ao iniciar a sessão: lista no `CLAUDE.md` do projeto, argumento de `list_notifications` ou outro meio?
- Quem decide o `tema` de uma notificação: o agente que escreve, a partir de uma lista conhecida, ou texto livre?

## Aceite

A resolução traz a regra de quando chamar `notify` e o meio de declarar temas, com um exemplo de cada.

## Resolução

Decidido em 2026-12-14, com o aval do usuário nas rodadas 1 e 2.

Regra para o `CLAUDE.md` do vault:

- Chame `notify` quando a escrita mudar o status de um projeto, registrar uma decisão ou encerrar um assunto.
- Não chame `notify` para nota nova sem decisão.
- Chame `notify` só para um `tema` ativo, isto é, um projeto com status `active` no `sb projects`.
- Escolha o `tema` só da lista de temas ativos. Não invente tema novo em texto livre.

Meio de declarar temas:

- Ao iniciar a sessão, rode `sb projects list --json` e guarde os slugs com status `active`.
- Passe esses slugs ao filtro `temas` de `list_notifications`.

Exemplo de `notify`:

- Depois de rodar `sb projects update brain-mcp --proximo-passo "..."`, chame `notify` com `tema: "brain-mcp"` e um `resumo` curto.

Exemplo de temas:

- Ao iniciar a sessão, chame `list_notifications({ temas: ["brain-mcp", "obsidian_vault"] })` com os slugs ativos lidos do `sb projects`.
