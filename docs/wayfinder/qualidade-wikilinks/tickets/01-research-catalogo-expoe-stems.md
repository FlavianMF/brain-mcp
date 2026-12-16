---
title: O catálogo do brain-mcp expõe stems, títulos e aliases?
type: research
mode: AFK
status: resolved
assignee: flv
blocked_by: []
---

## Question

O `create_note` consegue resolver um `[[alvo]]` com os dados que já tem, sem uma chamada nova ao GitHub?

- Leia `src/catalog.ts`, `src/manifest.ts` e `src/create-note.ts`. Diga que campos o catálogo do R2 e os shards guardam: stem, título, caminho, tipo, `aliases`.
- Conte as chamadas e o CPU extras de resolver N alvos: `R2.head`, `R2.list` ou leitura de shard.
- Diga se a busca (`deps.search`) serve para sugerir alvos e que custo ela tem.
- Fontes: o código do repo e os limites do Workers, com a data da leitura. Não decida.

## Resolução

Pesquisa feita em 2026-12-16. Detalhes em [`../research/01-catalogo-expoe-stems.md`](../research/01-catalogo-expoe-stems.md).

- Campos: o catálogo guarda caminho, título, tipo, tags, datas, confiança, `provenance`, `seen_in` e resumo. O stem não tem campo e sai do último segmento do `path`. `aliases` não existe no R2, no shard, no `FIELD_ORDER` nem no schema do `create_note` (`strictObject` recusa o campo).
- Título não serve como chave: 508 das 992 linhas dos shards têm título diferente do stem. Os stems são únicos hoje (0 repetidos).
- O `create_note` lê só os shards do tipo da nota nova. Um alvo pode estar em qualquer um dos 13 tipos, e 3 dos alvos que resolvem estão fora das 4 pastas de criação (raiz e `00_META`).
- Ler os 19 shards: 15 a 18 chamadas `fetch` a mais, qualquer que seja o número de alvos `L`. Fórmula: `F = k × (10 + S) + (A − S)`, com `A = 19`. No plano gratuito (teto 50), `k = 3` passa do teto: 51 com `S = 1` e 57 com `S = 4`. CPU local de analisar os shards: 2,5 a 5,2 ms (Node, não Workers).
- `R2.head` por candidato: 0 `fetch` e até `L × P` chamadas internas, com `P` de 4 a 11 pastas. Mediana de `L` no vault: 1. Máximo: 35. Cabe no teto de 1.000 chamadas internas. Não resolve alias.
- `R2.list` do catálogo: 2 chamadas só com chaves, ou páginas desconhecidas com `customMetadata`. Árvore recursiva do GitHub: 1 chamada `fetch`, só caminhos.
- Busca (`deps.search`): sugere alvos por similaridade, sem provar existência. Reusar a consulta da duplicata custa 0 consultas extras. Uma consulta por alvo quebrado custa 1 cada, do 1.000 mensal (cobrança desde 2026-12-01). Um stem novo só aparece depois do webhook e da reindexação.
- Passar `aliases` pelo catálogo exige: campo no schema e no `FIELD_ORDER`, campo no `customMetadata` (cabe: máximo de 666 bytes contra 6.000) e, para o shard, uma coluna nova que invalida os shards antigos até o reparo.
- Nenhuma opção foi escolhida. A decisão fica para o ticket 04 (aliases) e para o desenho da validação do `create_note`.
