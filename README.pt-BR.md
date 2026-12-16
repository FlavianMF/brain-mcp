# brain-mcp: a memória compartilhada dos seus agentes de IA

![MCP](https://img.shields.io/badge/MCP-Streamable%20HTTP-5A67D8)
![Cloudflare Workers](https://img.shields.io/badge/Cloudflare-Workers-F38020?logo=cloudflare&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)
![Obsidian](https://img.shields.io/badge/Obsidian-vault-7C3AED?logo=obsidian&logoColor=white)
![OAuth](https://img.shields.io/badge/auth-GitHub%20OAuth-181717?logo=github&logoColor=white)

**Português** | [English](README.md)

Uma memória compartilhada para agentes de IA. O vault do Obsidian fica atrás de uma URL MCP, e vários agentes leem e escrevem nele.

## Por que existe

Cada agente (Claude, ChatGPT, Google Antigravity, Meta Muse) começa a conversa sem lembrar das anteriores. O vault guarda as notas, as decisões e as armadilhas do autor. O brain-mcp publica esse vault num Worker do Cloudflare como servidor MCP remoto. Qualquer agente que fale MCP conecta pela mesma URL e usa a mesma memória.

O vault não perde dono nem histórico. O GitHub guarda a fonte da verdade, e a escrita remota só acrescenta conteúdo.

## Arquitetura

```mermaid
flowchart LR
    GH[(GitHub<br/>fonte da verdade)]
    WH[Webhook de push]
    R2[(R2<br/>notas .md)]
    AIS[AI Search<br/>busca híbrida]
    W[Worker MCP<br/>Cloudflare]
    OA[OAuth do GitHub]

    subgraph Agentes
        A1[Claude Code]
        A2[Claude web]
        A3[ChatGPT]
        A4[Meta Muse]
        A5[Google Antigravity]
    end

    GH -- push --> WH --> R2
    R2 --> AIS
    AIS -- busca --> W
    R2 -- leitura --> W
    W -- leitura e escrita por API --> GH
    Agentes -- "/mcp (Streamable HTTP)" --> W
    W -- login --> OA
```

O fluxo tem estes passos:

1. O Worker grava no GitHub pela API, com um PAT de um só repo.
2. Um webhook de push copia as notas `.md` para o R2.
3. O AI Search indexa o R2 e responde às buscas.
4. O agente cliente chama o Worker em `/mcp` e faz o login pelo OAuth do GitHub.
5. Só os logins de `ALLOWED_GITHUB_USERS` entram.

## Documentação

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

O Muse conecta hoje a um Worker próprio.

1. Se existir **Settings → Connectors → Add custom connector**, cole a URL do MCP e faça o login.
2. Se não existir, peça no chat: `Create a Custom Connector for a remote MCP server. Transport: remote streamable HTTP. URL: https://<host>/mcp. Auth: OAuth.`

A Meta não revisa conectores próprios. Só conecte um Worker seu.
Um servidor local, em `localhost`, não funciona, porque o Muse roda na nuvem da Meta.

### Google Antigravity

O Antigravity (CLI `agy`, IDE e app) aceita servidor MCP remoto com transporte Streamable HTTP.
Ele não aceita o transporte HTTP+SSE antigo nem os campos `httpUrl` e `sseUrl`.
Ele faz o OAuth 2.0 com PKCE sozinho quando o servidor aceita registro dinâmico de cliente (DCR). O mesmo registro dinâmico serve ao ChatGPT.
O redirect do Antigravity é `https://antigravity.google/oauth-callback`. Se o login falhar, confira se o Worker aceita esse redirect.

Pelo CLI:

```bash
agy mcp add --type http brain https://<host>/mcp
```

Ou edite o `mcp_config.json`. O arquivo global fica em `~/.gemini/config/mcp_config.json`. O arquivo do workspace fica em `<workspace>/.agents/mcp_config.json`.

```json
{
  "mcpServers": {
    "brain": {
      "serverUrl": "https://<host>/mcp"
    }
  }
}
```

Para autenticar:

1. No CLI, rode `/mcp`, escolha `brain` (marcado como `[Auth Needed]`) e escolha **Authenticate**.
2. No app, abra **Customizations → Installed → MCP Servers** e clique em **Authenticate** ao lado de `brain`.
3. Faça o login com o GitHub no navegador.
4. Cole o código de autorização no terminal ou em **Enter authorization code**.

Fonte: [documentação de MCP do Antigravity](https://antigravity.google/docs/mcp/).

### Teste

Peça a ferramenta pelo nome. Um termo solto não chama a ferramenta.

```
Use a ferramenta search_notes do brain para buscar "<termo>" e liste os títulos e caminhos.
```
