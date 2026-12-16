---
title: Checagens novas do sb doctor
type: grilling
mode: HITL
status: open
assignee:
blocked_by: [04-grilling-aliases]
---

## Question

Que checagens o `sb doctor` ganha e com que severidade?

- `orphan-note`: nota sem link de entrada e fora de MOC.
- `bare-connection`: item de `## Conexões` sem texto. São cerca de 697 achados, então decida `--strict` ou limite por execução.
- `literal-placeholder` como ERROR.
- `unresolved-link` como ERROR só em nota criada há pouco, e quantos dias.
- O reflexo no `sb status` e no alerta do `sb garden`.
