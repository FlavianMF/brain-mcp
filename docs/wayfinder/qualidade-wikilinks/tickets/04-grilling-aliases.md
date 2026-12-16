---
title: Aliases no schema e na resolução de links
type: grilling
mode: HITL
status: resolved
assignee: flv
blocked_by: []
---

## Question

Como o vault passa a usar `aliases:` no frontmatter?

- O campo é opcional ou obrigatório, e em que tipos de nota.
- Quem resolve: `link_resolves` do `sb.py`, o `create_note` e o catálogo. A busca por alias entra?
- Como evitar colisão entre alias e título de outra nota.
- Se o `sb garden` sugere aliases das menções sem link.

## Resolução

Decidido com o usuário em 2026-12-16 (Q1 a Q8). O Q5 revisa o Q3.

### Semântica

- `[[Alias]]` continua pendente em todo o vault. O Obsidian resolve só pelo nome do arquivo, e o `link_resolves` do `sb.py` não muda.
- O alias serve de fonte de alvo para sugerir e reescrever no molde `[[Stem|Alias]]`, e para o autocompletar do Obsidian.

### Campo `aliases`

- Opcional, nunca obrigatório, em qualquer tipo de nota.
- Lista em uma linha: `aliases: [Primeiro, Segundo]`. A lista em bloco do YAML perde os itens no parser plano.
- Cada item tem de 2 a 80 caracteres, sem vírgula, sem `[ ] | # ^` e sem quebra de linha. Máximo de 5 itens por nota.
- Entra no `createNoteFrontmatter` e no `FIELD_ORDER`. O `noteFrontmatter` de nota existente já aceita o campo.

### Colisão

- Compare o alias dobrado (minúsculas, sem acento) com os stems, os títulos e os aliases de outras notas, em todo o vault.
- Rejeite o alias igual ao stem da própria nota.
- O título da própria nota é um alias válido quando difere do stem. O título repetido entre duas notas gera colisão, e o `sb doctor` a avisa.

### Quem verifica

- **`create_note`:** erro novo `invalid_aliases`, com `details.items` e o motivo. Ele checa o formato, a igualdade ao stem da própria nota e a colisão com stem, via `R2.head` em `<pasta>/<alias>.md`, no mesmo passo de resolução do ticket 03. Ele não checa colisão com título ou alias de outra nota, porque o catálogo não os carrega.
- **`sb doctor`:** checa o vault inteiro e acha `alias-collision` e `alias-format`. A severidade fica com o ticket 05.
- **`sb garden`:** roda a mesma checagem antes de gravar um alias.

### Catálogo e busca

Nada propaga o alias para o catálogo do R2, para os shards ou para a busca nesta entrega. O `create_note` não resolve link por alias, então o catálogo não teria leitor. Reabra a decisão se um leitor aparecer.

### Origem dos aliases

- O agente passa `aliases` no `create_note`, a critério dele.
- O `sb garden` e o backfill gravam o alias quando o texto de `[[Stem|Texto]]` aparece em 2 ou mais notas, difere do stem e do título e passa no formato e na colisão. Isso dá 7 candidatos hoje.
- O `sb garden` não varre menção sem link no texto. A varredura gera falso positivo e briga com a regra "linke só a primeira ocorrência".
- O título da própria nota como alias é candidato do backfill. A execução fica com o ticket 06.

### Fatos medidos em 2026-12-16

- Nenhuma nota tem `aliases:`. O vault tem 1041 notas e nenhum link quebrado real.
- O título difere do stem em 487 notas das quatro pastas de criação. Desses títulos, 42 passam de 80 caracteres e 65 têm vírgula, colchete, `|`, `#` ou `^`. Cerca de 380 passam no formato.
- Há 3 pares de títulos repetidos (6 notas). Um título bate no stem de outra nota.

### Efeitos em outros tickets

- Ticket 03: o `create_note` ganha `invalid_aliases`. A checagem de formato roda no `checkInput`, e a de colisão com stem roda no passo `unresolved_links`.
- Ticket 05: define a severidade de `alias-collision` e `alias-format`.
- Ticket 06: decide se o backfill grava o título da própria nota como alias, nas cerca de 380 notas aptas.
