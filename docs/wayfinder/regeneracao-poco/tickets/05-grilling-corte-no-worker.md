---
title: O que sai do Worker e como o GitHub chama os dois destinos
type: grilling
mode: HITL
status: open
assignee:
blocked_by: [01-grilling-desenho-do-daemon]
---

## Question

O que o Worker mantém depois da mudança, e como o GitHub entrega o push aos dois?

- O Worker mantém o sync do R2 e o `create_note`. A regeneração sai (`src/regenerate.ts` e o ramo de regeneração do `syncPush`).
- A rota `POST /repair/manifests`: fica, sai ou o daemon assume.
- O GitHub usa dois webhooks no mesmo repo (um por destino) ou o Worker repassa o push.
- O `create_note` grava o shard no próprio commit. O daemon deve ignorar esse push sem commit extra.
- Qual é o estado de produção durante a troca: hoje roda o protótipo GraphQL (`2977b883`) e há risco de dois gravadores.
