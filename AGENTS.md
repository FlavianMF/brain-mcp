# brain-mcp

Second brain como servidor MCP remoto no Cloudflare. Qualquer agente acessa o vault por uma URL.
Frente: agents. Home: `~/projetos/agents/home`.

## Estado

O frontmatter de `40_Projects/brain-mcp.md` no vault é a fonte do estado (fase, próximo passo, bloqueio).
Leia com `sb projects list`. Atualize com `sb projects update brain-mcp`.
O plano atual está em `docs/wayfinder/map.md` e `docs/wayfinder/03-create-note-spec.md`.

## Arquitetura

- GitHub é a fonte da verdade do vault. O Worker lê e escreve por API com um PAT de um só repo.
- Um webhook de push copia as notas `.md` para o R2. O AI Search indexa o R2 (busca híbrida).
- Autenticação: OAuth do GitHub. Só os logins de `ALLOWED_GITHUB_USERS` usam o MCP.
- Ferramentas: `vault_rules`, `search_notes`, `read_note`, `list_notes`, `capture_inbox`, `append_to_note`, `create_note`, `notify`, `list_notifications`, `ack_notification`, `archive_notifications`.

## Arquivos

- `src/index.ts`: entrada, OAuth e rotas. `src/tools.ts`: ferramentas MCP. `src/poppy.ts`: `/.well-known/poppy.json` (Poppy 0.3, para o Meta Muse).
- `src/notifications.ts`: formato da linha de notificação (puro). `src/notification-ops.ts`: lógica das quatro ferramentas de notificação.
- `src/create-note.ts`: núcleo do `create_note` (validação, travas, commit atômico, validação de links e `aliases`). `src/links.ts`: parser de links, de `## Conexões` e de aliases, e a resolução de alvos por `R2.head`. O `test/fixtures/connections_cases.json` é cópia do arquivo do vault: mude os dois juntos. `src/create-note-env.ts`: liga o núcleo ao GitHub, ao AI Search e ao KV.
- `src/catalog.ts` (frontmatter plano, resumo, `customMetadata`), `src/manifest.ts` (shards de `by_type/` e `INDEX.md`), `src/secrets.ts` (varredura de segredo). O `scripts/bulk-sync.mjs` importa `src/catalog.ts` direto.
- `src/regenerate.ts` (regeneração dos manifests no webhook, orçamento de 50 chamadas), `src/repair.ts` (rota `POST /repair/manifests`, `REPAIR_TOKEN`), `scripts/repair-client.mjs` (laço do `bulk-sync --repair-manifests`).
- `src/vault.ts`: regras de caminho. `src/github.ts`: API do GitHub. `src/sync.ts`: webhook.
- `scripts/bulk-sync.mjs`: carga inicial no R2. `docs/runbook-deploy.md`: passo a passo e armadilhas.

## Regras

- O vault `~/obsidian_vault` segue o `CLAUDE.md` dele. A escrita remota só anexa. Nunca apague nem sobrescreva.
- Exceção: `create_note` só cria nota nova. Nunca sobrescreve nem apaga nota (só reescreve os shards do manifest).
- Exceção estreita: `ack_notification` e `archive_notifications` editam só linhas de `00_Inbox/notificacoes.md`. Nenhuma ferramenta edita nota nem apaga conteúdo.
- O Worker é o único gravador de `00_META/manifests/`: o webhook regenera e a rota de reparo recompõe a partir do R2.
- O Worker nunca cria `00_Inbox/notificacoes.md` nem `notificacoes-arquivo.md`. Um commit manual no vault cria cada um.
- Mantenha `EXCLUDE_PREFIXES`, `EXCLUDE_FILES` e `inManifestScope` iguais em `src/vault.ts` e `scripts/bulk-sync.mjs`.
- Nenhum segredo entra no repo. Use `wrangler secret put` e `.dev.vars` (ignorado pelo git).
- `wrangler.jsonc` fica fora do git (ids da conta). Copie de `wrangler.example.jsonc` num clone novo.
- Rode `npm run cf-typegen` depois de mudar `wrangler.jsonc`.
- `npx wrangler deploy` publica de verdade. Peça confirmação antes.

## Comandos

- `npm run dev`: sobe o Worker local na porta 8788.
- `npm run type-check`: confere os tipos do Worker e de `test/`.
- `npm test`: roda o `vitest`. O teste de paridade lê `$VAULT_DIR/00_META/Frontmatter-Schema.md` (padrão `~/obsidian_vault`). Sem o vault, ele pula.
- Se mudar `src/schema.ts`, mude a tabela de `Frontmatter-Schema.md` no vault junto. O inverso também vale.
