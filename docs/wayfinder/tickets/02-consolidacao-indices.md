---
title: Consolidar os índices do second brain e definir o create_note
type: grilling
mode: HITL
status: closed
assignee: flv
blocked_by: []
---

## Question

Qual é o conjunto mínimo de índices do second brain, com uma fonte única por tipo de dado?
Qual é o contrato do `create_note` que torna a criação de notas agêntica, sem humano no caminho?

## Resolution (2026-12-10)

Contrato e plano: `../03-create-note-spec.md`.

### Rodadas 1 e 2 (Q1 a Q12)

- Destino: uma spec sem código, com PRD curto e RFC do contrato.
- Sem portão humano. Travas automáticas e auditoria posterior substituem a confirmação.
- O MCP expõe só `create_note`. O fluxo de autoria fica no `vault_rules`.
- Pastas: `20_Permanent_Notes/`, `10_Literature_Notes/`, `30_MOCs/`, `40_Projects/`. Nunca `00_Inbox/`.
- `moc` obrigatório, exceto em `30_MOCs/`. Commit atômico. Sem MOC, nada é gravado.
- Schema em `zod`, com paridade contra `00_META/Frontmatter-Schema.md`.
- v1 com `idempotency_key` opcional. Caminho existente gera `exists`.
- Corpo até 20000 caracteres. O erro lista todos os campos inválidos.
- O Worker gera o índice. A triagem fica agêntica.

### Q13 a Q20, revistas na rodada 3

- Q13: o Worker gera só os manifests. O `index.md` sai (Q21).
- Q14: o commit do `create_note` leva o shard. Sem debounce (Q24).
- Q15: o catálogo fica no `customMetadata` do R2, sem `_catalog.json` (Q22).
- Q16: commit atômico pela Git Data API.
- Q17: geradores em TypeScript, com paridade. O Python passa a só checar (Q23).
- Q18: o agente autor grava a nota final (Q28).
- Q19: travas síncronas no Worker. A promoção de `confidence` fica no `sb garden` (Q29).
- Q20: sai para o projeto `telefone-vps` (Q29).

### Rodada 3 (Q21 a Q34)

- Q21: `index.md` vira `superseded`, e o `atualizar_index.py` se aposenta. A regra 9 muda.
- Q22: catálogo em `customMetadata`. A reconstrução usa o `bulk-sync`.
- Q23: o Worker é o único gravador dos manifests.
- Q24: shard no mesmo commit. O webhook regenera só em push externo, com filtro anti-loop.
- Q25: o AI Search exclui `00_META/manifests/` e os rascunhos `00_Inbox/<8 hex>-*.md`.
- Q26: `index.sqlite` fica local e em fog, porque `note_edges` não se reconstrói.
- Q27: o frontmatter de `40_Projects/*.md` é a fonte do estado de projeto. O Painel vira `.base`.
  A seção "Estado" do `AGENTS.md` de cada repo vira ponteiro para `sb projects`.
- Q28: o `sb candidate add` fica como fallback. Uma rodada do `sb consolidate` drena os 316 pendentes. O `sb-review` vira auditoria.
- Q29: o mapa em `~/dotfiles/.scratch/second-brain-llm-memory/map.md` vale como premissa.
- Q30: nova regra 1. O corpo é imutável, e o pipeline só edita `status`, `supersedes`, `confidence` e `verified`.
- Q31: o `runbook-deploy.md` é o procedimento canônico. `escopo.md`, `plano.md` e `deploy.md` saem, com confirmação na hora.
- Q32: `CLAUDE.md` guarda as regras, `Agent-Instruction.md` os comportamentos e `SKILL.md` o protocolo de busca. `META.md` vira `superseded`.
- Q33: `directives.json`, `Untitled.base` e os 16 rascunhos vão para `00_Inbox/Archive/`.
- Q34: as notas novas da deduplicação nascem pelo `create_note` na fase 4.

### Rodada 4 (Q35 a Q42)

- Q35: plano gratuito. A contagem de subrequests vira pesquisa (`04-research-limites-cloudflare.md`).
- Q36: trava `duplicate` com até 3 caminhos e escape `new_because`. As notas de AdSense calibram o limiar.
- Q37: o shard em TypeScript reproduz `shard_rows` e `semester_key`, com teste de paridade.
- Q38: `get_manifest` fica em fog, como extensão futura do `list_notes`.
- Q39: uma regra muda só na fase que a torna verdadeira.
- Q40: plano em 5 fases (0 a 4).
- Q41: o teste real usa primeiro o conector do Claude. O Muse depende do ticket 01.
- Q42: este mapa fica em `docs/wayfinder/`. O mapa antigo recebe um ponteiro.

### Deduplicação de conteúdo (fase 0)

| Duplicata | Canônica | Destino das cópias |
|---|---|---|
| Tarefa `create_note`: `00_Inbox/inbox.md:8`, `40_Projects/brain-mcp.md`, `40_Projects/obsidian_vault.md:22` | esta spec e `40_Projects/brain-mcp.md` | Inbox vira `[x]`. `obsidian_vault.md` recebe anexo com ponteiro. |
| Migração Notion: `inbox.md:14`, `obsidian_vault.md:18-20`, `workspace/your_files/migracao-notion-obsidian-2026-12-10.md` | `40_Projects/notion-obsidian-migration.md` (fase 4) | Inbox vira `[x]`. `obsidian_vault.md` recebe anexo com ponteiro. Arquivo do workspace: `03-task-localizar-arquivo-migracao.md`. |
| Arquitetura Notion × SB: `inbox.md:12` e `:13` | seção da nota de migração | As duas capturas viram `[x]`. |
| Telefone como VPS: `inbox.md:9`, `:10`, `:11` | `40_Projects/telefone-vps.md` (fase 4) | As três capturas viram `[x]`. |
| AdSense, CSP e nonce: 4 notas em `20_Permanent_Notes/` | "AdSense Só Suporta CSP Estrito com Nonce - Hosting Estático Não Gera Nonce" | As outras três recebem `status: superseded`. |
| Estado do brain-mcp: `AGENTS.md:6-9`, `docs/deploy.md:22`, frontmatter de `brain-mcp.md` | frontmatter de `40_Projects/brain-mcp.md` | `AGENTS.md` aponta para `sb projects`. O banner do `deploy.md` sai com o arquivo. |
