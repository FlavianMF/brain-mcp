---
title: Nova regra do CLAUDE.md sobre editar notas ao longo do tempo
type: grilling
mode: HITL
status: resolved
assignee: flv
blocked_by: []
---

## Question

Que texto a regra do `CLAUDE.md` do vault passa a ter, para as notas melhorarem sem perder o histórico?

Pontos a decidir:

- O que a regra 1 (corpo imutável) vira. Quais mudanças um agente pode fazer in place: links, `## Conexões`, `aliases`, correção de erro. Quais continuam como seção `### [data] Atualização`.
- Quem pode editar: o `sb garden`, o `create_note`, um agente de sessão ou só o fluxo `sb`. E com que prova (diff, `verified`, `provenance`).
- Como o `git log` e o campo `verified` registram a melhoria.
- A regra 7 (wikilinks): alias com texto de contexto, primeira ocorrência, MOC obrigatório e nenhum `[[...]]` literal.
- O que a regra diz sobre nota antiga com link pendente deliberado.

## Resolução

Decidido com o usuário em 2026-12-16 (Q1 a Q10). Termos novos no `GLOSSARY.md`: Edição de manutenção e Atualização.

### Texto da regra 1 (substitui a atual)

1. **O corpo de uma nota perene é imutável para fatos.** Nunca reescreva um fato. Para um fato novo, anexe ao fim da nota uma seção `### [AAAA-MM-DD] Atualização` com o fato e a fonte.
   - **Exceção, a Edição de manutenção:** muda link, `## Conexões`, `aliases` ou erro de digitação, sem alterar nenhum fato. Vale só em nota com `status: active`.
   - **Quem edita:** o `sb garden` e o backfill editam link, `## Conexões` e `aliases`. O agente de sessão corrige erro de digitação só a pedido do usuário, com o diff mostrado antes. O MCP não edita o corpo.
   - **Prova:** fora de `## Conexões`, o corpo sem a sintaxe de link (`[[X|Y]]` vira `Y`, `[[X]]` vira `X`) fica idêntico ao original. Dentro de `## Conexões`, só entra o contexto da relação. Se a checagem falhar, restaure o `snapshot` e não grave.
   - **Registro:** uma linha no `log.md` (`## [AAAA-MM-DD HH:MM] organizacao | Manutenção em <caminho>`, com `- Manutenção: <classe>`) e um commit `chore(vault):`. O campo `verified` não muda.
   - **Alvo do link:** vem da regra determinista (stem exato, título dobrado, `supersedes`, `aliases`) ou da escolha explícita de um agente de sessão. O link ambíguo vira aviso do `doctor`. A regra não depende de LLM.
   - O pipeline edita no frontmatter só `status`, `supersedes`, `confidence`, `verified` e `aliases`. Cada edição grava uma linha no `log.md`.

### Texto da regra 7 (substitui a atual)

7. **Links:** use `[[Nome da Nota]]` e linke só a primeira ocorrência de cada termo.
   - Use `[[Nota|texto]]` quando o texto da frase difere do título.
   - Linke só nota que existe. Nunca escreva `[[...]]` literal fora de bloco de código.
   - Cada item de `## Conexões` segue `- [[Alvo]]: por que se relaciona`. Em nota nova, o contexto é obrigatório.
   - Toda nota nova entra em pelo menos um MOC de `30_MOCs/`.
   - Nota nova não tem link pendente. Em nota antiga, o link pendente é tolerado e o `sb doctor` o avisa. Ao tocar a nota, crie o alvo com conteúdo real ou troque o link por texto. Não crie nota vazia.

### Efeitos em outros arquivos (para os tickets seguintes)

- `00_META/Agent-Instruction.md`: a regra "linkagem densa, ao longo do texto" sai e cede à regra 7.
- Nota `superseded` ou arquivada: sem correção automática. O `doctor` avisa.
- Ticket 03: valida o formato de `## Conexões` e o link pendente em nota nova.
- Ticket 04: `aliases` vira fonte do alvo determinista.
- Ticket 06: decide se o fallback Jev e `coder7b` continua como opção de implementação.
