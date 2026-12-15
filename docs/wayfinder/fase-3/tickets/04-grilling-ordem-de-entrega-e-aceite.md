---
title: Ordem de entrega entre os repos e casos de aceite da fase 3
type: grilling
mode: HITL
status: closed
assignee: flv
blocked_by: []
---

## Question

A fase 3 mexe em três lugares: o `brain-mcp` (webhook), o vault (`CLAUDE.md`, `index.md`, scripts do `second-brain-sync`) e `~/projetos/llm/router` (`atualizar_index.py`).
A regra Q39 diz que uma regra de governança muda só na fase que a torna verdadeira.
Qual é a ordem de entrega, quantos PRs a fase 3 tem e quais casos de aceite provam que ela funciona?

Pontos a decidir:

- A ordem entre o deploy do Worker, o `--check` no `vault_sync.py`, a regra 9 nova e a aposentadoria do `atualizar_index.py`. Cada passo deve ser verdadeiro quando entra.
- O que acontece com o `index.md` e com a regra 9 antiga entre o deploy e a troca.
- Os casos de aceite em produção: push externo de uma nota, push acima do limite, remoção e renomeação, e o push do `create_note` sem commit extra.
- O aceite do reparo: `bulk-sync --repair-manifests`, e a prova de paridade do TypeScript contra o `--check` no vault real, com o escopo novo.
- O que o texto de governança precisa dizer (fog do mapa), já com a ordem fixa.

## Resolução (2026-12-14)

Duas rodadas de grilling. Flavian respondeu "sim" a todas as perguntas.

### Decisões

- Q1: a ordem de entrega é: (1) código do webhook e da rota de reparo no `brain-mcp`, com deploy e aceite em produção, (2) regra 9 nova, `index.md` como `superseded`, `SKILL.md` e scripts em modo de checagem no vault, (3) aposentadoria do `atualizar_index.py` no `router`.
- Q2: três PRs de implementação, um por repo. A reescrita da seção "Fase 3" da spec 03 é um PR de documentação à parte e fecha este mapa.
- Q3: entre o passo 1 e o passo 2, o `vault_sync.py` e o Worker gravam manifests. Isso é seguro, porque a regeneração não faz commit com resultado igual. O `index.md` e a regra 9 antiga ficam até o passo 2.
- Q4: sete casos de aceite em produção: push externo de uma nota, push com 9 ou mais arquivos, remoção e renomeação com troca de tipo, push do `create_note` sem commit extra, reparo repetido sem commit, paridade do TypeScript contra o `--check` no vault real e CPU logado no Workers real. A conferência do payload real entra no primeiro caso.
- Q5: os casos entram na seção "Fase 4: deploy e teste real" da spec, depois do caso 5. O deploy exige confirmação explícita.
- Q6: a regra 9 nova diz: "**Manifests:** o Worker regenera `00_META/manifests/` depois de cada push. Não rode script para regenerar. Se o `sb garden` ou o `sb status` reportar deriva, rode `npm run bulk-sync -- --repair-manifests`."
- Q7: o `index.md` ganha `status: superseded` e um ponteiro no topo para `00_META/manifests/INDEX.md`. O corpo de 767 notas fica congelado, com a data da troca. O `provenance` cita o `atualizar_index.py` como aposentado.
- Q8: o PR do `router` troca o corpo do `atualizar_index.py` por uma mensagem de aposentadoria que aponta para o Worker, e o script sai com código 1. O arquivo não é apagado sem confirmação.
- Q9: o `SKILL.md` ganha uma linha no Behavior 1 ("o Worker gera os manifests e o agente só os lê") e entra no PR do vault. O `escopo` do `brain-mcp` entra no PR 1, num commit depois do aceite.
