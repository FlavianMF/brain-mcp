# bran-mcp

Second brain como servidor MCP remoto no Cloudflare. Qualquer agente acessa o vault por uma URL.
Frente: agents. Home: `~/projetos/agents/home`.

## Estado

- Fase: organização. Nenhum código existe ainda.
- O esboço veio de uma conversa no Claude mobile. Coloque o zip em `docs/esboco-mobile/`.
- Leia `docs/escopo.md` e `docs/plano.md` antes de implementar.

## Regras

- O vault `~/obsidian_vault` é a fonte da verdade. O bran-mcp só lê e propõe. Ele não reescreve notas perenes.
- Escrita remota vira candidato, como `sb candidate add`. A consolidação continua local.
- Nenhum segredo entra no repo. Use `wrangler secret put`.
- Siga as regras do vault em `~/obsidian_vault/CLAUDE.md`.
- Stack alvo: TypeScript, Cloudflare Workers, `wrangler`.

## Comandos (após o scaffold)

- `npm run dev`: sobe o Worker local.
- `npm test`: roda os testes.
- `npx wrangler deploy`: publica. Peça confirmação antes.
