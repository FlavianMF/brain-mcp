---
label: wayfinder:map
status: closed
created: 2026-12-14
---

# Map: fase 3, o Worker como gerador dos manifests

## Destination

A seção "Fase 3" de `../03-create-note-spec.md` reescrita e pronta para implementar.
Ela fixa o contrato da regeneração no webhook, o modo de checagem dos scripts Python, o reparo de deriva e a ordem de entrega entre os repos.
O mapa não implementa nada. O código da fase 3 fica para um PR à parte.

## Notes

- Tracker: Markdown local em `docs/wayfinder/fase-3/tickets/`. O mapa de consolidação (`docs/wayfinder/map.md`) já chegou ao destino dele e continua separado.
- Idioma português, estilo STE-80 (`~/.agents/skills/ste80/ste80.md`).
- Skills: `grilling` e `domain-modeling` em tickets de decisão, `research` em tickets de pesquisa.
- Vocabulário em `GLOSSARY.md` na raiz do repo (Catálogo, Manifest, Shard, Regeneração, Push externo).
- Premissas que valem sem redecidir: as decisões Q1 a Q42 de `../tickets/02-consolidacao-indices.md` e as decisões de implementação da fase 2.
  Em especial, o Worker é o único gravador dos manifests e o `create_note` já grava o shard no próprio commit.
- Restrições: sem deploy, push, `git reset` ou remoção sem confirmação explícita do usuário.
  Não edite `20_Permanent_Notes/` direto.
- Código de referência: `src/sync.ts` (webhook), `src/manifest.ts` (`planManifestUpdate`, `updateIndex`), `src/catalog.ts`, `src/vault.ts` (`isIndexable`).
  No vault: `00_META/skills/second-brain-sync/scripts/generate_manifests.py` e `vault_sync.py`.

## Decisions so far

- [Desenho da regeneração dos manifests](tickets/01-grilling-desenho-da-regeneracao.md): mapa separado. O escopo do manifest é o de `isIndexable`. A regeneração é incremental, sem marca no commit, com `INDEX.md` ajustado por ±1. O `vault_sync.py` só avisa. O commit de regeneração não escreve no `log.md`.

- [Contar os subrequests da regeneração](tickets/02-research-subrequests-por-push.md): resolvido. O R2 usa o teto de 1.000 e só o `fetch` ao GitHub conta nos 50. Com o desenho atual, `N = 12` sem retry e `N = 2` com 3 tentativas. A premissa "R2 nos 50" do primeiro ticket cai. A regeneração também precisa do tipo antigo da nota editada.
- [Medir o CPU e o prazo da regeneração](tickets/06-research-cpu-e-prazo-da-regeneracao.md): resolvido. O prazo de 30 s do `waitUntil` cabe se cada chamada ao GitHub ficar abaixo de 600 ms. O CPU de 10 ms provavelmente não cabe: a regeneração completa de 370 KB mediu 15 a 22 ms em Node, e a leitura base64 atual (`getFile`) soma 28 a 30 ms.
- [Como o bulk-sync e o --check reparam a deriva dos manifests](tickets/03-grilling-reparo-de-deriva.md): o Worker repara por `POST /repair/manifests` (`REPAIR_TOKEN`), a partir do catálogo do R2. O `bulk-sync --repair-manifests` dispara a rota. O tipo antigo vem de `R2.head`. O manifest exclui `00_Inbox/` e arquivo vazio. A CLI do Python perde o modo de escrita. O `sb garden` só reporta.
- [Estratégia de leitura e commit da regeneração](tickets/05-grilling-estrategia-de-chamadas.md): o R2 fica fora dos 50. A regeneração lê os shards pelo `INDEX.md`, usa o payload do webhook e só tenta de novo se couber nos 50. Só REST. Limite de 8 arquivos por regeneração e 20 para o R2. O CPU vira caso de aceite no Workers real. O reparo roda por tipo.
- [Ordem de entrega entre os repos e casos de aceite](tickets/04-grilling-ordem-de-entrega-e-aceite.md): três PRs de implementação em ordem: `brain-mcp` com deploy e aceite, depois o vault, depois o `router`. A regra 9 nova, o `index.md` como `superseded` e a aposentadoria do `atualizar_index.py` entram quando cada passo vira verdade. Onze casos de aceite entram na Fase 4 da spec.

## Not yet specified

Nada. A frontier está vazia.

## Out of scope

- `index.sqlite`, `note_edges`, `get_manifest`, `create_notes_bulk`, `validate_frontmatter`, filtros de busca e `create_base`: continuam em fog no mapa de consolidação.
- Automação no Poco X3 NFC: vai para o projeto `telefone-vps`.
- LLM dentro do Worker.
- Calibrar o limiar da trava `duplicate`: pertence ao mapa de consolidação.
