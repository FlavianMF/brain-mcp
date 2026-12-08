# Plano

## Etapas

1. **Esboço.** Importe o zip da conversa mobile para `docs/esboco-mobile/` e reconcilie com este plano.
2. **Scaffold.** Crie o Worker com `McpAgent` (Cloudflare Agents SDK) e `wrangler.jsonc`.
3. **Sync do vault.** Envie as notas e o índice para o Cloudflare (R2 e D1 ou Vectorize).
4. **Ferramentas de leitura.** Implemente `search`, `read_note` e `list_notes` com testes.
5. **Autenticação.** Proteja o endpoint (OAuth ou Cloudflare Access).
6. **Escrita por candidato.** Implemente `add_candidate` e o fluxo de volta ao `sb`.
7. **Deploy e clientes.** Publique e conecte Claude, Codex e os outros agentes.

## Decisões abertas

- **Armazenamento:** D1 com FTS5 (espelha o `sb`) ou Vectorize (busca semântica)?
- **Sync:** push do WSL (hook ou `vault_sync.py`) ou GitHub Action?
- **Auth:** OAuth do Cloudflare Access ou token simples por agente?
- **Privacidade:** quais pastas do vault saem do WSL? Notas com dado pessoal ficam fora?
- **Fila de candidatos:** como o WSL puxa os candidatos criados no Cloudflare?
