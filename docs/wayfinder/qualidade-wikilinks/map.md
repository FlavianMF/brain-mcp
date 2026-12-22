---
label: wayfinder:map
status: resolved
created: 2026-12-16
updated: 2026-12-21
---

# Map: qualidade dos wikilinks e das notas ao longo do tempo

## Destination

Uma seção "Fase 6" em `../03-create-note-spec.md` e um texto de governança, prontos para implementar.
Eles fixam a regra nova do `CLAUDE.md` do vault, a validação de links no `create_note`, as checagens do `sb doctor` e o backfill das notas antigas.
O mapa não implementa nada. O código e a edição do vault ficam para PRs à parte.

## Notes

- Origem: um subagente comparou as regras do Obsidian com o vault e o `create_note` em 2026-12-16. Achados: o `create_note` não valida nenhum `[[...]]` do corpo. 697 itens de `## Conexões` são `- [[X]]` sem contexto. Nenhuma nota usa `aliases:`. O `sb doctor` aponta um `[[...]]` literal em `40_Projects/brain-mcp.md`.
- Decisão do usuário (2026-12-16): atualizar a regra do `CLAUDE.md` do vault sobre o corpo imutável das notas, para melhorar as notas ao longo do tempo. O texto exato é decisão do ticket 02.
- Tracker: Markdown local em `docs/wayfinder/qualidade-wikilinks/tickets/`. Os mapas da fase 3 e da regeneração (`../regeneracao-poco/map.md`) ficam separados.
- Idioma português, estilo STE-80 (`~/.agents/skills/ste80/ste80.md`).
- Skills: `grilling` e `domain-modeling` em tickets de decisão, `research` em tickets de pesquisa.
- Vocabulário em `GLOSSARY.md` (Catálogo, Manifest, Shard). Termos novos entram no glossário por este mapa.
- Restrições: sem deploy, push, `git reset` ou remoção sem confirmação explícita. Não edite `20_Permanent_Notes/` direto. O vault muda por PR ou pelo fluxo `sb`.
- Código de referência: `src/create-note.ts`, `src/catalog.ts`, `src/manifest.ts`. No vault: `CLAUDE.md`, `00_META/Agent-Instruction.md`, `00_META/skills/second-brain-sync/SKILL.md`, `scripts/sb.py` (`link_resolves`, `doctor`) e `scripts/garden.py`.

## Decisions so far

<!-- uma linha por ticket fechado: nome com link e o gist da resposta -->

- [O catálogo do brain-mcp expõe stems, títulos e aliases?](tickets/01-research-catalogo-expoe-stems.md): resolvido. O stem sai do `path`. O título difere do stem em 508 das 992 linhas. `aliases` não existe em nenhuma camada. Ler os 19 shards custa 15 a 18 `fetch` a mais. `R2.head` custa 0 `fetch` e até `L × P` chamadas internas. A busca só sugere, não prova existência.
- [Texto original do kepano/obsidian-skills](tickets/07-research-kepano-obsidian-skills.md): resolvido, commit `43d0e1f`. Link de vault usa `[[wikilink]]`. "A bare `[[Alias]]` stays unresolved": o link resolve pelo nome do arquivo, e o texto de exibição vai em `[[Nota|Alias]]`. O `obsidian-cli` tem `backlinks`, `unresolved`, `orphans`, `links` e `deadends`, todos com o app aberto.
- [Nova regra do CLAUDE.md sobre editar notas ao longo do tempo](tickets/02-grilling-regra-do-claude-md.md): o corpo fica imutável para fatos. A Edição de manutenção (link, `## Conexões`, `aliases`, erro de digitação) vale in place em nota `active`. O `sb garden` e o backfill editam, com checagem determinista e `snapshot`. O registro é `log.md` mais commit `chore(vault):`, sem mudar `verified`. Link novo exige alvo existente e `## Conexões` com contexto. O texto das regras 1 e 7 está no ticket.
- [Contrato da validação de links no create_note](tickets/03-grilling-validacao-no-create-note.md): o `create_note` resolve alvo por `R2.head` com confirmação no GitHub, sem `allow_unresolved`. Três erros novos: `invalid_links`, `invalid_connections` e `unresolved_links` (com sugestões). Mínimo de 1 conexão com contexto, MOC isento. O `append_to_note` valida link no `fact`.
- [Aliases no schema e na resolução de links](tickets/04-grilling-aliases.md): `[[Alias]]` continua pendente, como no Obsidian. O campo `aliases` é opcional, em lista de uma linha, com colisão checada contra stems, títulos e aliases. O `create_note` ganha `invalid_aliases`, e o catálogo não carrega alias. O `sb garden` grava alias só de `[[Stem|Texto]]` em 2 ou mais notas.
- [Checagens novas do sb doctor](tickets/05-grilling-checagens-do-doctor.md): `literal-placeholder` e `alias-collision` são ERROR. `unresolved-link` é ERROR em nota de até 7 dias e WARN depois. `bare-connection` (um achado por nota, sem `--strict`), `orphan-note` e `alias-format` são WARN. `sb status` não muda. Pré-requisito: corrigir o `[[...]]` literal e o `inbox.md` antes de ativar os ERROR.
- [Backfill de contexto nas Conexões das notas antigas](tickets/06-grilling-backfill-das-conexoes.md): modo novo do `sb garden`, dry run por padrão, lotes de 25 notas. O `llm-batch` lê só as duas notas e escreve uma frase de até 20 palavras. O `--apply` exige lista de notas aprovadas no diff. Cada lote é 1 commit `chore(vault):` com a contagem de `bare-connection` e o `sb doctor`, sem mudar `verified`. Sem contexto, o item fica pendente e o link nunca sai. Alias do título fica para o ticket 08.
- [Ordem de entrega e casos de aceite da fase 6](tickets/08-grilling-ordem-de-entrega-e-aceite.md): 5 PRs (4 no vault, 1 no `brain-mcp`), nesta ordem: limpar `inbox.md` e `[[...]]` literal, checagens do `doctor`, validação do `create_note`, regras do `CLAUDE.md`, modo de backfill e lotes como commits. 12 casos de aceite. O teste de orçamento conta `fetch` e `R2.head` e bloqueia o CI. O deploy não espera a regeneração e pede confirmação. O `router` não muda.

## Not yet specified

<!-- vazio: o mapa não tem mais névoa nem ticket aberto -->

- Feito em 2026-12-16: a Fase 6 e o texto de governança estão na Parte C de `../03-create-note-spec.md`. A seção "Pontos de atenção da síntese" lista 11 itens para o usuário confirmar. Validação de âncoras `[[Nota#Seção]]` fica adiada: nenhuma nota usa `#` hoje.

## Implementação

A spec está na Fase 6 de `../03-create-note-spec.md`. O vault recebe 4 PRs e o `brain-mcp` recebe 1.

- Vault, PR 1 (limpeza do `inbox.md` e do `[[...]]` literal): mesclado em 2026-12-21, PR #2 do vault. O `sb doctor` saiu com 0 erros.
- Vault, PR 2 (seis checagens do `sb doctor`, linha `aliases` no schema e arquivo de casos do parser): mesclado em 2026-12-21, PR #3 do vault. O arquivo é `00_META/skills/second-brain-sync/scripts/fixtures/connections_cases.json`.
- `brain-mcp`, PR (validação de links e `aliases`): mesclado em 2026-12-21, PR #18. Deploy feito em 2026-12-21, versão `c95e31b7`. Falta o aceite real contra a produção (casos 1 a 6 e a medida de CPU).
- Vault, PR 3 (regras 1 e 7, `Agent-Instruction.md` e Behavior 2b): commit `3e818b6` na branch `chore/vault-governanca-wikilinks` (worktree `/mnt/c/Users/User/obsidian_vault-governanca`), em 2026-12-21. Sem push nem PR: aguarda a confirmação do usuário. O `sb doctor` saiu com 0 erros. A suíte tem as mesmas falhas que já existiam (5 nesta execução, sem `test_patches`).
- Vault, PR 4 (modo `--backfill-connections` e os lotes): não iniciado.

Medidas depois do PR 2: `bare-connection` em 605 notas e `orphan-note` em 44 notas. O `consolidate.py` ainda escreve itens `- [[stem]]` sem contexto, e o PR 4 trata disso.
A suíte completa dos scripts do vault tem 6 falhas que já existiam: `test_patches`, `test_projects_bootstrap` (2), `test_projects_scan` (2) e a latência de `test_prompt_hint`.

## Out of scope

- O daemon Rust de regeneração: pertence ao mapa `../regeneracao-poco/map.md`.
- `index.sqlite`, `note_edges`, `get_manifest` e filtros de busca: continuam em fog no mapa de consolidação.
- LLM dentro do Worker.
- Reescrever notas inteiras com LLM sem revisão.
- Gravar o título da nota como `aliases` nas cerca de 380 notas aptas: o ganho é só autocompletar e o `create_note` não resolve alias. Veja [Ordem de entrega e casos de aceite da fase 6](tickets/08-grilling-ordem-de-entrega-e-aceite.md).
