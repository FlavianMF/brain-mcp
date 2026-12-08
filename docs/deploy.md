# brain-mcp: second brain (GitHub) para agentes de IA via Cloudflare

```
GitHub (fonte da verdade)
   │ push ─► webhook ─► Worker ─► R2 (cópia das notas .md) ─► AI Search (índice híbrido)
   ▲                                                                  │
   └── commits de captura/anexo ◄── Worker (MCP /mcp, OAuth GitHub) ◄─┘
                                          ▲
                              Claude (web/celular/Code), ChatGPT, Cursor...
```

**Ferramentas MCP:** `vault_rules`, `search_notes`, `read_note`, `list_notes`, `capture_inbox`, `append_to_note`.

**Regras do seu `CLAUDE.md` aplicadas no código (não só no prompt):**
- não existe ferramenta de apagar ou sobrescrever; a escrita é só por anexação;
- `append_to_note` só aceita notas já existentes em `20_Permanent_Notes/`, `10_Literature_Notes/`, `30_MOCs/`, `40_Projects/` e grava a seção `### [AAAA-MM-DD] Atualização` com fonte;
- cada anexo também acrescenta uma entrada em `log.md` (só acréscimo);
- `capture_inbox` grava `- [ ] [dd/mm HH:MM] texto` em `00_Inbox/inbox.md`;
- só os logins listados em `ALLOWED_GITHUB_USERS` conseguem token (a checagem é feita no login e de novo no MCP).

**Fora de escopo (de propósito):** criar nota nova (o schema de frontmatter exige campos que o seu pipeline `sb` já preenche; use `capture_inbox`) e rodar `atualizar_index.py` (o `index.md` continua sendo regenerado por você).

> **Estado (2026-12-08):** o Worker foi implantado e testado de ponta a ponta. Verificados: login OAuth, `search_notes`, `capture_inbox` (commit no vault) e o webhook (`sync ok`). Pendentes: `append_to_note`, a causa de 11 erros de indexação e a confirmação da busca híbrida. Siga `docs/runbook-deploy.md`, que traz os comandos, os valores reais e as armadilhas. Os passos abaixo mostram o desenho original.

## Deploy (≈20 min)

Pré-requisito: Node 20+, conta Cloudflare (plano gratuito basta para o tamanho do seu vault).

1. **Instalar**
   ```bash
   cd brain-mcp && npm install && npx wrangler login
   npm run cf-typegen      # opcional: gera worker-configuration.d.ts
   npm run type-check
   ```
2. **Recursos**
   ```bash
   npx wrangler r2 bucket create brain-vault
   npx wrangler kv namespace create OAUTH_KV   # cole o id em wrangler.jsonc
   ```
3. **AI Search** (painel Cloudflare → AI Search → Create): nome `brain-vault`, fonte de dados **R2 → bucket `brain-vault`**, busca híbrida. Se o namespace não for `default`, ajuste `ai_search_namespaces` no `wrangler.jsonc`. O bucket só recebe `.md` relevantes (ver `src/vault.ts`).
4. **OAuth App no GitHub** (Settings → Developer settings → OAuth Apps): callback `https://brain-mcp.<seu-subdominio>.workers.dev/callback`.
5. **PAT fine-grained** (Settings → Developer settings → Fine-grained tokens): acesso **apenas** ao repo `obisidian_vault`, permissão **Contents: Read and write**.
6. **Secrets e primeiro deploy**
   ```bash
   npx wrangler secret put GITHUB_CLIENT_ID
   npx wrangler secret put GITHUB_CLIENT_SECRET
   npx wrangler secret put COOKIE_ENCRYPTION_KEY    # openssl rand -hex 32
   npx wrangler secret put VAULT_GITHUB_TOKEN       # o PAT do passo 5
   npx wrangler secret put GITHUB_WEBHOOK_SECRET    # openssl rand -hex 32 (guarde, vai no passo 8)
   npm run deploy
   ```
   Depois do deploy, edite `MCP_RESOURCE` no `wrangler.jsonc` para `https://brain-mcp.<seu-subdominio>.workers.dev/mcp` e rode `npm run deploy` de novo.
7. **Carga inicial** (com o vault clonado localmente; as chaves R2 vêm de R2 → Manage API tokens):
   ```bash
   R2_ACCOUNT_ID=... R2_ACCESS_KEY_ID=... R2_SECRET_ACCESS_KEY=... R2_BUCKET=brain-vault \
   npm run bulk-sync -- /caminho/do/obisidian_vault
   ```
   No painel do AI Search, use **Sync** para indexar na hora.
8. **Webhook no repo** (Settings → Webhooks → Add): URL `https://brain-mcp.<seu-subdominio>.workers.dev/webhook/github`, content type `application/json`, secret = o do passo 6, evento **push**.
9. **Conectar e testar**
   - Claude: Settings → Connectors → Add custom connector → `https://brain-mcp.<seu-subdominio>.workers.dev/mcp` (faça login com o GitHub).
   - Claude Code: `claude mcp add --transport http brain https://brain-mcp.<seu-subdominio>.workers.dev/mcp`
   - ChatGPT: conector/app MCP com a mesma URL.
   - Teste: `search_notes` ("AdSense CSP nonce"), `read_note`, `capture_inbox`, e confira o commit no GitHub; depois dê um push e veja nos logs (`npx wrangler tail`) a linha `sync ok`.

## Limites e cuidados

- **Sincronização:** cada push copia até 20 arquivos (teto de subrequests do plano gratuito). Pushes maiores avisam no log; rode `bulk-sync`. Para branch nova, idem.
- **Atraso de índice:** o AI Search reindexa o bucket por conta própria; use **Sync** no painel se precisar na hora. `read_note` não depende do índice (lê R2/GitHub).
- **Privacidade:** o texto das notas passa por Cloudflare (R2, AI Search) e pelo cliente de IA conectado. Se algo for sensível, adicione o prefixo em `EXCLUDE_PREFIXES` (`src/vault.ts` e `scripts/bulk-sync.mjs`, mantenha iguais).
- **Excluídos do índice:** `index.md`, `copilot/`, `evaluator-bin/`, `90_Assets/`, `00_META/skills/`, `.obsidian/`.
- **Conflitos de escrita:** commits do pipeline noturno e do MCP no mesmo arquivo são refeitos até 3 vezes.
- **Segurança:** o PAT só enxerga um repo; o login OAuth pede apenas `read:user`; o webhook valida HMAC.
