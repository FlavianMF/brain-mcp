# Plano

## Etapas

1. [x] Importar o esboço do zip e fazer o projeto passar em `npm run type-check`.
2. [ ] Criar os recursos no Cloudflare e no GitHub (`docs/deploy.md`, passos 2 a 5).
3. [ ] Configurar os secrets e fazer o primeiro deploy (passo 6).
4. [ ] Rodar a carga inicial (`npm run bulk-sync`) e o webhook (passos 7 e 8).
5. [ ] Conectar um cliente e testar as seis ferramentas (passo 9).
6. [ ] Adicionar testes automáticos para `vault.ts` (caminhos seguros) e `sync.ts` (HMAC).
7. [ ] Conectar Claude Code, Codex e ChatGPT.

## Decisões abertas

- **Nome do repo:** o esboço usa `FlavianMF/obisidian_vault`. Confirme o nome real do repo no GitHub.
- **Branch:** o esboço usa `master`. Confirme.
- **Fila de candidatos:** `capture_inbox` escreve no inbox. O `sb candidate add` não é exposto no MCP.
- **Limite de 20 arquivos por push:** pushes maiores exigem `bulk-sync`. Avalie uma fila.
- **Privacidade:** decida quais pastas entram em `EXCLUDE_PREFIXES`.
