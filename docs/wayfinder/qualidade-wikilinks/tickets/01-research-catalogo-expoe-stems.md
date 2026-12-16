---
title: O catálogo do brain-mcp expõe stems, títulos e aliases?
type: research
mode: AFK
status: open
assignee:
blocked_by: []
---

## Question

O `create_note` consegue resolver um `[[alvo]]` com os dados que já tem, sem uma chamada nova ao GitHub?

- Leia `src/catalog.ts`, `src/manifest.ts` e `src/create-note.ts`. Diga que campos o catálogo do R2 e os shards guardam: stem, título, caminho, tipo, `aliases`.
- Conte as chamadas e o CPU extras de resolver N alvos: `R2.head`, `R2.list` ou leitura de shard.
- Diga se a busca (`deps.search`) serve para sugerir alvos e que custo ela tem.
- Fontes: o código do repo e os limites do Workers, com a data da leitura. Não decida.
