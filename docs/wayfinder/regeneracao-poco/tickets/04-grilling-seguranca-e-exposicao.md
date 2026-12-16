---
title: Segurança do daemon e da exposição pelo túnel
type: grilling
mode: HITL
status: open
assignee:
blocked_by: [02-research-tunel-e-ambiente]
---

## Question

Como o daemon valida o webhook e guarda o PAT sem expor o celular?

- O daemon verifica o `X-Hub-Signature-256` com o mesmo segredo do Worker ou com um segredo novo.
- Onde o PAT vive no celular e que escopo mínimo ele tem.
- O que o túnel expõe: só `POST /webhook/github`, ou mais.
- O que acontece quando o celular está offline: o GitHub reenvia o webhook ou o reparo cobre a perda.
