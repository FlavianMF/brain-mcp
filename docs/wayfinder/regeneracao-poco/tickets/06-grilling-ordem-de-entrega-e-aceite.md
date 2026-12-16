---
title: Ordem de entrega e casos de aceite da fase 5
type: grilling
mode: HITL
status: open
assignee:
blocked_by: [01-grilling-desenho-do-daemon, 04-grilling-seguranca-e-exposicao, 05-grilling-corte-no-worker]
---

## Question

Qual é a ordem de entrega, quantos PRs a fase 5 tem e que casos de aceite a provam?

- A ordem entre o daemon, o túnel, o segundo webhook, o corte no Worker e o texto de governança. Cada passo deve ser verdadeiro quando entra.
- Os casos de aceite: push externo de uma nota, push de muitos arquivos, remoção e renomeação com troca de tipo, push do `create_note` sem commit extra, paridade contra o `--check` e consumo de memória medido no celular.
- O que acontece com os casos 6 a 11 da fase 4.
