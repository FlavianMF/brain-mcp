# brain-mcp

Second brain como servidor MCP remoto no Cloudflare. Qualquer agente acessa o vault por uma URL.
Frente: agents. Home: `~/projetos/agents/home`.

## Estado

- Fase: código importado de um esboço feito no Claude mobile (zip em `docs/assets/`).
- O código passa em `npm run type-check`. Ninguém implantou nem testou o Worker de ponta a ponta.
- Próximo passo: siga `docs/deploy.md` e depois os testes do passo 9.

## Arquitetura

- GitHub é a fonte da verdade do vault. O Worker lê e escreve por API com um PAT de um só repo.
- Um webhook de push copia as notas `.md` para o R2. O AI Search indexa o R2 (busca híbrida).
- Autenticação: OAuth do GitHub. Só os logins de `ALLOWED_GITHUB_USERS` usam o MCP.
- Ferramentas: `vault_rules`, `search_notes`, `read_note`, `list_notes`, `capture_inbox`, `append_to_note`.

## Arquivos

- `src/index.ts`: entrada, OAuth e rotas. `src/tools.ts`: ferramentas MCP.
- `src/vault.ts`: regras de caminho. `src/github.ts`: API do GitHub. `src/sync.ts`: webhook.
- `scripts/bulk-sync.mjs`: carga inicial no R2. `docs/deploy.md`: passo a passo.

## Regras

- O vault `~/obsidian_vault` segue o `CLAUDE.md` dele. A escrita remota só anexa. Nunca apague nem sobrescreva.
- Mantenha `EXCLUDE_PREFIXES` igual em `src/vault.ts` e `scripts/bulk-sync.mjs`.
- Nenhum segredo entra no repo. Use `wrangler secret put` e `.dev.vars` (ignorado pelo git).
- Rode `npm run cf-typegen` depois de mudar `wrangler.jsonc`.
- `npx wrangler deploy` publica de verdade. Peça confirmação antes.

## Comandos

- `npm run dev`: sobe o Worker local na porta 8788.
- `npm run type-check`: confere os tipos. Ainda não há testes automáticos.
