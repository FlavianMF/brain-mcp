---
label: wayfinder:map
---

# Map: consolidar o second brain e o brain-mcp

## Destination

Uma spec pronta para implementar (`03-create-note-spec.md`): o `create_note` com commit atômico, o Worker como gerador único do catálogo e uma fonte única por tipo de dado.

## Notes

- Tracker: Markdown local em `docs/wayfinder/tickets/`. O repo não tem `docs/agents/`.
- Idioma português, estilo STE-80 (`~/.agents/skills/ste80/ste80.md`).
- Skills: `grilling` e `domain-modeling` em tickets de decisão, `research` em tickets de pesquisa.
- Premissa: as decisões do mapa `~/dotfiles/.scratch/second-brain-llm-memory/map.md` valem e não se redecidem.
  Elas cobrem o `sb consolidate`, a promoção de `confidence`, o `sb garden` e os timers `systemd`.
- Restrições: sem deploy, push, `git reset` ou remoção sem confirmação explícita do usuário.
  Não edite `20_Permanent_Notes/` direto. Use `sb candidate add` ou o `create_note`.

## Decisions so far

- [Consolidar os índices do second brain e definir o create_note](tickets/02-consolidacao-indices.md): catálogo no `customMetadata` do R2, manifests gerados só pelo Worker, `index.md` aposentado, `create_note` com commit atômico e plano em 5 fases.

- [Localizar o arquivo da migração Notion](tickets/03-task-localizar-arquivo-migracao.md): resolvido. O arquivo está em `docs/assets/`.
- [Limites da Cloudflare](tickets/04-research-limites-cloudflare.md): resolvido. O R2 usa o teto de 1000, e o `fetch` externo usa o teto de 50.
- Fase 0 da spec 03: feita em 2026-12-10. A nota "AdSense em App Flutter Web Atrás de Login" ficou ativa, porque trata de outro conceito.
- Fase 4 da spec 03 (deploy e aceite): feita em 2026-12-14, versão `3e453b67`. Os 5 casos passaram. As notas `notion-obsidian-migration` e `telefone-vps` existem. A trava `duplicate` disparou na primeira tentativa do caso 1 (score 0.862 contra `obsidian_vault`). Foi preciso `new_because`. Falta calibrar o limiar.
- Fase 2 da spec 03: código feito em 2026-12-14. A ferramenta `create_note` e o gerador de shard têm testes. Falta o deploy (fase 4).
- Fase 1 da spec 03: feita em 2026-12-11. O schema `zod` está em `src/schema.ts`, com paridade contra `Frontmatter-Schema.md`. `traycer_task` entrou nos campos de projeto, porque a nota canônica o lista.

- Fase 3 da spec 03: especificada em 2026-12-14. O mapa [`fase-3/map.md`](fase-3/map.md) está fechado e a spec 03 traz a seção reescrita. Falta implementar.
- Fase 6 da spec 03 (qualidade dos wikilinks): em implementação desde 2026-12-21. Os PRs 1 e 2 do vault e o PR do `brain-mcp` entraram, com deploy da versão `c95e31b7`. O PR 3 do vault está commitado em branch, sem push. Veja [`qualidade-wikilinks/map.md`](qualidade-wikilinks/map.md).

## Not yet specified

- `index.sqlite` e `note_edges`: o estado de co-uso não se reconstrói a partir do git. Falta decidir se ele sai do PC.
- `get_manifest`: extensão futura do `list_notes` com as linhas do catálogo.
- `create_notes_bulk`, `validate_frontmatter`, filtros de busca e `create_base`.
- Painel de Projetos como `.base`: o desenho da view depende da migração do Notion.
- Limiar de score da trava `duplicate`: a fase 4 calibra o valor com as 4 notas de AdSense.

## Out of scope

- Meta Muse com o brain-mcp: o ticket [Publicar poppy.json para o Meta Muse aceitar o brain-mcp](tickets/01-poppy-json-para-meta-muse.md) fechou em 2026-12-21. O Browser Integrity Check da zona `workers.dev` dá `403`, e a saída exige domínio próprio, além do destino do mapa.
- Automação de manutenção no Poco X3 NFC: vai para o projeto `telefone-vps` (Q20, Q29).
- LLM dentro do Worker (Q19).
