# brain-mcp

Versão remota do second brain. Um Worker no Cloudflare expõe o vault como servidor MCP.
Claude, ChatGPT, Cursor e outros agentes conectam pela mesma URL.

- Arquitetura e regras: `AGENTS.md`.
- Deploy, passo a passo reproduzível, com valores e armadilhas: `docs/runbook-deploy.md`.
- Plano e decisões: `docs/wayfinder/map.md` e `docs/wayfinder/03-create-note-spec.md`.

## Conectar um agente

Todos os clientes usam a mesma URL do MCP. Troque `<host>` pelo host do seu Worker.

```
https://<host>/mcp
```

Requisitos do cliente: URL pública em HTTPS, transporte Streamable HTTP e login OAuth.
No primeiro uso, o cliente abre o login do GitHub. Só os logins de `ALLOWED_GITHUB_USERS` entram.

### Claude Code

```bash
claude mcp add --transport http brain https://<host>/mcp
```

Abra `/mcp`, escolha `brain` e faça o login.

### Claude (web e celular)

1. Abra **Settings → Connectors → Add custom connector**.
2. Cole a URL do MCP e faça o login com o GitHub.

### ChatGPT

A interface mudou em 2026. Se um item abaixo não existir, seu plano ou seu workspace não permite conectores MCP próprios.
A OpenAI limita servidores MCP próprios com escrita a workspaces Business e Enterprise/Edu.

1. Abra https://chatgpt.com/plugins no navegador.
2. Clique em **+** e escolha **Add custom MCP server**.
3. Cole a URL do MCP e escolha a autenticação **OAuth**.
4. Aceite o aviso de risco, clique em **Create as a plugin** e instale.
5. Faça o login com o GitHub.

Em versões antigas, ative **Settings → Connectors → Advanced → Developer Mode** e adicione o conector ali.
O ChatGPT registra o cliente OAuth sozinho. O redirect dele é `https://chatgpt.com/connector_platform_oauth_redirect`.
Se o login falhar, confira se o Worker aceita esse redirect.

### Meta Muse

As fontes sobre o Muse divergem, e a Meta não documenta bem este fluxo. Confirme na interface do seu app.

1. Se existir **Settings → Connectors → Add custom connector**, cole a URL do MCP e faça o login.
2. Se não existir, peça no chat: `Create a Custom Connector for a remote MCP server. Transport: remote streamable HTTP. URL: https://<host>/mcp. Auth: OAuth.`

A Meta não revisa conectores próprios. Só conecte um Worker seu.
Um servidor local, em `localhost`, não funciona, porque o Muse roda na nuvem da Meta.

### Teste

Peça a ferramenta pelo nome. Um termo solto não chama a ferramenta.

```
Use a ferramenta search_notes do brain para buscar "<termo>" e liste os títulos e caminhos.
```
