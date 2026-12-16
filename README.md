# brain-mcp: the shared memory of your AI agents

![MCP](https://img.shields.io/badge/MCP-Streamable%20HTTP-5A67D8)
![Cloudflare Workers](https://img.shields.io/badge/Cloudflare-Workers-F38020?logo=cloudflare&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)
![Obsidian](https://img.shields.io/badge/Obsidian-vault-7C3AED?logo=obsidian&logoColor=white)
![OAuth](https://img.shields.io/badge/auth-GitHub%20OAuth-181717?logo=github&logoColor=white)

[Português](README.pt-BR.md) | **English**

A shared memory for AI agents. The Obsidian vault sits behind one MCP URL, and many agents read and write it.

## Why it exists

Every agent (Claude, ChatGPT, Google Antigravity, Meta Muse) starts each chat with no memory of the earlier ones. The vault holds the author's notes, decisions, and pitfalls. brain-mcp publishes that vault as a remote MCP server on a Cloudflare Worker. Any agent that speaks MCP connects through the same URL and uses the same memory.

The vault keeps its owner and its history. GitHub holds the source of truth, and remote writes only append content.

## Architecture

```mermaid
flowchart LR
    GH[(GitHub<br/>source of truth)]
    WH[Push webhook]
    R2[(R2<br/>.md notes)]
    AIS[AI Search<br/>hybrid search]
    W[MCP Worker<br/>Cloudflare]
    OA[GitHub OAuth]

    subgraph Agents
        A1[Claude Code]
        A2[Claude web]
        A3[ChatGPT]
        A4[Meta Muse]
        A5[Google Antigravity]
    end

    GH -- push --> WH --> R2
    R2 --> AIS
    AIS -- search --> W
    R2 -- read --> W
    W -- read and write via API --> GH
    Agents -- "/mcp (Streamable HTTP)" --> W
    W -- login --> OA
```

The flow has these steps:

1. The Worker writes to GitHub through the API, with a PAT scoped to one repo.
2. A push webhook copies the `.md` notes to R2.
3. AI Search indexes R2 and answers searches.
4. The client agent calls the Worker at `/mcp` and logs in through GitHub OAuth.
5. Only the logins in `ALLOWED_GITHUB_USERS` get in.

## Documentation

- Architecture and rules: `AGENTS.md`.
- Reproducible deploy steps, with values and pitfalls: `docs/runbook-deploy.md`.
- Plan and decisions: `docs/wayfinder/map.md` and `docs/wayfinder/03-create-note-spec.md`.

The project docs are in Portuguese.

## Connect an agent

All clients use the same MCP URL. Replace `<host>` with the host of your Worker.

```
https://<host>/mcp
```

Client requirements: a public HTTPS URL, the Streamable HTTP transport, and OAuth login.
On first use, the client opens the GitHub login. Only the logins in `ALLOWED_GITHUB_USERS` get in.

### Claude Code

```bash
claude mcp add --transport http brain https://<host>/mcp
```

Open `/mcp`, choose `brain`, and log in.

### Claude (web and mobile)

1. Open **Settings → Connectors → Add custom connector**.
2. Paste the MCP URL and log in with GitHub.

### ChatGPT

The interface changed in 2026. If an item below does not exist, your plan or workspace does not allow custom MCP connectors.
OpenAI limits custom MCP servers with write access to Business and Enterprise/Edu workspaces.

1. Open https://chatgpt.com/plugins in the browser.
2. Click **+** and choose **Add custom MCP server**.
3. Paste the MCP URL and choose **OAuth** authentication.
4. Accept the risk warning, click **Create as a plugin**, and install.
5. Log in with GitHub.

In older versions, enable **Settings → Connectors → Advanced → Developer Mode** and add the connector there.
ChatGPT registers the OAuth client by itself. Its redirect is `https://chatgpt.com/connector_platform_oauth_redirect`.
If the login fails, check that the Worker accepts this redirect.

### Meta Muse

Muse connects today to a Worker of your own.

1. If **Settings → Connectors → Add custom connector** exists, paste the MCP URL and log in.
2. If it does not exist, ask in the chat: `Create a Custom Connector for a remote MCP server. Transport: remote streamable HTTP. URL: https://<host>/mcp. Auth: OAuth.`

Meta does not review custom connectors. Connect only a Worker you own.
A local server on `localhost` does not work, because Muse runs in the Meta cloud.

### Google Antigravity

Antigravity (the `agy` CLI, the IDE, and the app) accepts a remote MCP server over the Streamable HTTP transport.
It does not accept the old HTTP+SSE transport or the `httpUrl` and `sseUrl` fields.
It runs OAuth 2.0 with PKCE by itself when the server supports dynamic client registration (DCR). ChatGPT uses the same registration.
The Antigravity redirect is `https://antigravity.google/oauth-callback`. If the login fails, check that the Worker accepts this redirect.

With the CLI:

```bash
agy mcp add --type http brain https://<host>/mcp
```

Or edit `mcp_config.json`. The global file is at `~/.gemini/config/mcp_config.json`. The workspace file is at `<workspace>/.agents/mcp_config.json`.

```json
{
  "mcpServers": {
    "brain": {
      "serverUrl": "https://<host>/mcp"
    }
  }
}
```

To authenticate:

1. In the CLI, run `/mcp`, choose `brain` (marked `[Auth Needed]`), and choose **Authenticate**.
2. In the app, open **Customizations → Installed → MCP Servers** and click **Authenticate** next to `brain`.
3. Log in with GitHub in the browser.
4. Paste the authorization code in the terminal or in **Enter authorization code**.

Source: [Antigravity MCP documentation](https://antigravity.google/docs/mcp/).

### Test

Ask for the tool by name. A loose term does not call the tool.

```
Use the search_notes tool of brain to search for "<term>" and list the titles and paths.
```
