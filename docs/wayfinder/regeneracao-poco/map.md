---
label: wayfinder:map
status: open
created: 2026-12-16
---

# Map: regeneração dos manifests num daemon Rust no Poco X3

## Destination

Uma seção "Fase 5" em `../03-create-note-spec.md`, pronta para implementar.
Ela fixa o contrato de um daemon Rust que regenera os manifests no Poco X3, o túnel que entrega o webhook, o que sai do Worker e a ordem de entrega.
O mapa não implementa nada. O código fica para PRs à parte.

## Notes

- Origem: o caso 11 da fase 4 reprovou o limite de 10 ms de CPU do Worker no plano gratuito. REST mediu 24 a 26 ms. O protótipo GraphQL mediu 17 a 23 ms (branch local `proto/graphql-regen`, commit `1f48832`, sem push). O custo fixo domina.
- Decisão do usuário (2026-12-16): sem plano pago. A regeneração sai do Worker e roda num daemon Rust no Poco X3, com o webhook entregue por túnel direto ao celular.
- Restrição do daemon: memória limitada e baixo consumo. Rust, com binário pequeno.
- Tracker: Markdown local em `docs/wayfinder/regeneracao-poco/tickets/`. O mapa da fase 3 (`../fase-3/map.md`) já chegou ao destino dele.
- Idioma português, estilo STE-80 (`~/.agents/skills/ste80/ste80.md`).
- Skills: `grilling` e `domain-modeling` em tickets de decisão, `research` em tickets de pesquisa.
- Vocabulário em `GLOSSARY.md` (Catálogo, Manifest, Shard, Regeneração, Push externo).
- Premissas que valem sem redecidir: as decisões da fase 3 sobre o escopo do manifest (`isIndexable` menos `00_Inbox/` e arquivo vazio), o `INDEX.md` ajustado por ±1, o commit `chore(manifests): regenerate <n> shards after <sha7>` sem escrita no `log.md`, e o `create_note` que já grava o shard no próprio commit.
- Restrições: sem deploy, push, `git reset` ou remoção sem confirmação explícita do usuário. Não edite `20_Permanent_Notes/` direto.
- Código de referência: `src/regenerate.ts`, `src/manifest.ts`, `src/repair.ts`, `src/sync.ts`. No vault: `00_META/skills/second-brain-sync/scripts/generate_manifests.py`.

## Decisions so far

<!-- uma linha por ticket fechado: nome com link e o gist da resposta -->

## Not yet specified

- Provisionar o Poco X3 (sistema, rede, energia): pertence ao projeto `telefone-vps`. Este mapa só precisa do contrato que ele deve cumprir.
- Como instalar e atualizar o binário no celular, e o supervisor do processo.
- Observabilidade: log, alerta de falha e como `sb status` enxerga o daemon.
- O reparo de deriva (`bulk-sync --repair-manifests`) no daemon: manter a rota do Worker, portar para o Rust ou rodar por um `--repair` local.
- Texto de governança: regra 9 do `CLAUDE.md` do vault, `SKILL.md`, `escopo` do repo e a aposentadoria do código de regeneração no Worker. Depende da ordem de entrega.

## Out of scope

- Plano pago do Cloudflare: decidido contra em 2026-12-16.
- Provisionamento do Poco X3: vai para o projeto `telefone-vps`.
- `index.sqlite`, `note_edges`, `get_manifest`, `create_notes_bulk` e filtros de busca: continuam em fog no mapa de consolidação.
- LLM dentro do daemon.
