---
title: Estudo de um proxy para o Meta Muse chamar o brain-mcp
type: study
status: done (estudo, nada aplicado)
date: 2026-12-09
follows: tickets/01-poppy-json-para-meta-muse.md
---

# Estudo: proxy para o Meta Muse

## Resposta

Sim, um proxy em outro provedor evita o erro 1010. Ele só funciona se duas condições valerem:

- O proxy reescreve o `User-Agent` da chamada ao Worker.
- O host do proxy não passa pelo mesmo Browser Integrity Check (BIC) da Cloudflare.

O provedor recomendado é o **Vercel Hobby**. O Worker precisa de uma mudança de código pequena, porque o `OAuthProvider` gera as URLs a partir do host que o Worker recebe.

O estudo não alterou o Worker nem o repositório. Com a sua confirmação, ele criou um projeto Vercel de teste, `brain-proxy-test` (seção 8.1). A seção 8 lista o que o teste provou e o que falta.

## 1. Evidência do bloqueio

Comando base: `curl -s -o /dev/null -w '%{http_code}' -A "<UA>" -X POST $W/mcp -H 'content-type: application/json' -d '{}'`.
`$W` é `https://brain-mcp.flavianmelquiades.workers.dev`. Rodado em 2026-12-09 às 12:53 UTC.

| User-Agent | Status | Quem respondeu |
|---|---|---|
| `Python-urllib/3.11` | 403 | Cloudflare (`error code: 1010`, `server: cloudflare`) |
| `libwww-perl/6.0` | 403 | Cloudflare |
| `python-requests/2.31` | 401 | Worker |
| `node`, `undici`, `axios/1.6`, `curl/8.5` | 401 | Worker |
| `Muse-PersonalAgent/0.3` | 401 | Worker |
| `Mozilla/5.0 (compatible; proxy)` | 401 | Worker |
| `brain-mcp-proxy/1.0` (UA descritivo) | 401 | Worker |
| sem `User-Agent` | 401 | Worker |

Conclusões:

- Um `User-Agent` descritivo passa pelo BIC. Não precisa imitar um navegador.
- O 403 vem da Cloudflare, antes do Worker. O corpo é só `error code: 1010`.
- O documento oficial da Cloudflare confirma: "You cannot turn off this check for a `workers.dev` hostname." As regras da sua própria zona não afetam a zona `workers.dev`.
- O bloqueio nunca aparece no `wrangler tail`.

Repasse com o `User-Agent` descritivo e todos os headers do Muse (token falso):

```
curl -s -D - -o /dev/null -A "brain-mcp-proxy/1.0" -X POST $W/mcp \
  -H 'Authorization: Bearer fake-token' -H 'Poppy-Session: fake.jwt.value' \
  -H 'Mcp-Session-Id: abc' -H 'Mcp-Protocol-Version: 2025-06-18' \
  -H 'Accept: application/json, text/event-stream' -H 'content-type: application/json' -d '{}'
HTTP/2 401
www-authenticate: Bearer realm="OAuth", resource_metadata="https://brain-mcp...workers.dev/.well-known/oauth-protected-resource/mcp", error="invalid_token"
```

O Worker recebeu a chamada e respondeu o 401 do OAuth. O 1010 não apareceu.

O webhook do GitHub não sofre o bloqueio. `curl -A "GitHub-Hookshot/abc123" -X POST $W/webhook/github` responde `401` do Worker (`invalid signature`).

## 2. Provedores gratuitos como proxy reverso

Critério eliminatório: o provedor precisa servir o host público sem BIC, aceitar uma função que reescreve o `User-Agent` e fazer streaming.

| Provedor | Limite gratuito | Streaming e timeout | Veredito |
|---|---|---|---|
| **Vercel Hobby** | 1M invocações/mês, 4 h de CPU ativa, 100 GB de transferência. Uso não comercial. | Duração máxima de 300 s, incluindo a resposta em stream. No runtime Edge, o primeiro byte sai em até 25 s e o stream dura até 300 s. | **Escolha.** Fonte oficial. |
| Netlify Free | 300 créditos/mês, limite duro. Com 0 crédito, todos os projetos pausam. | Função síncrona de 60 s. Resposta em stream de até 20 MB. | Reserva. Só achei esses números em fontes de terceiros, e a página oficial não os traz. |
| Render Free | 750 h/mês por workspace. | O serviço dorme após 15 min sem tráfego. O primeiro pedido espera cerca de 1 min. | Descartado. O Muse estoura o timeout na partida a frio. |
| Fly.io | Sem camada gratuita para conta nova. Uma VM `shared-cpu-1x` de 256 MB custa cerca de US$ 2,19/mês. | Sem limite relevante. | Descartado. Não é gratuito. |
| Deno Deploy | 1M requisições/mês, 20 GiB, 10 h de CPU. | Sem limite de stream publicado. | Descartado. O aviso oficial diz "Deno Deploy will be sunset in April 2027". |
| Cloudflare Pages ou Worker em outra conta | 100 mil requisições/dia, 10 ms de CPU. | 50 subrequests por invocação. | Descartado. O host `pages.dev` ou `workers.dev` sofre o mesmo BIC. O Muse receberia o 1010 no proxy. |

Observações:

- A linha da Cloudflare vale para `workers.dev`, que a documentação oficial confirma. Para `pages.dev`, só um rascunho de documentação cita o mesmo BIC. Trate como provável, sem teste.
- O recurso `rewrites` do `vercel.json` aceita destino externo, mas copia o `User-Agent` do cliente. O Muse enviaria o mesmo `User-Agent` bloqueado. Use uma função, não um `rewrite`.
- Latência medida direto ao Worker: `curl -w '%{time_total}'` em `GET /health`, 5 amostras, de 72 ms a 87 ms (WSL, Brasil). A latência com o proxy **não foi medida**, porque exige um deploy. Espere um salto a mais entre o Vercel e a Cloudflare.

## 3. O que muda quando o host público é o do proxy

### 3.1 O `OAuthProvider` não aceita um host público por header

O Worker usa o `OAuthProvider` 1.4.0 no modo legado (sem `authorizationServer`). Neste modo:

- `issuer`, `authorization_endpoint`, `token_endpoint` e `registration_endpoint` saem de `requestUrl.origin` (`oauth-provider.js:3430` e `3437`).
- O documento `protected-resource` só responde se `url.origin` for igual à origem de `MCP_RESOURCE` (`oauth-provider.js:3181`).
- O token fica preso ao recurso configurado. Um token com outro `audience` recebe `invalid_token` (`oauth-provider.js:4631`).

O Cloudflare reescreve o `Host` para o host do Worker. O `request.url` no Worker é sempre o do `workers.dev`, não o do proxy.

Prova com `X-Forwarded-Host` contra produção:

```
curl -s -H 'X-Forwarded-Host: proxy.example.test' -H 'Host: brain-mcp.flavianmelquiades.workers.dev' $W/.well-known/oauth-authorization-server
"issuer": "https://brain-mcp.flavianmelquiades.workers.dev"
"authorization_endpoint": ".../authorize"   (host do workers.dev)
```

O Worker ignora o header. O proxy não corrige isso sozinho.

Prova do estrago em um protótipo local descartável (cópia do `src/` no scratchpad, `wrangler dev --local`, `MCP_RESOURCE=https://proxy.example.test/mcp`, nenhum recurso criado):

| Chamada | Sem ajuste | Com o ajuste da seção 3.2 |
|---|---|---|
| `GET /.well-known/oauth-authorization-server`, `issuer` | `http://127.0.0.1:8799` (host de origem) | `https://proxy.example.test` |
| `authorization_endpoint`, `token_endpoint`, `registration_endpoint` | host de origem | `https://proxy.example.test/...` |
| `GET /.well-known/oauth-protected-resource/mcp` | **404** | **200**, `resource` = `https://proxy.example.test/mcp` |
| `POST /mcp` sem token, `WWW-Authenticate` | `Bearer realm="OAuth"` (sem `resource_metadata`) | `... resource_metadata="https://proxy.example.test/.well-known/oauth-protected-resource/mcp"` |
| `POST /register` | n/d | 201 com `client_id` |
| `X-Forwarded-Host: evil.test` | n/d | `issuer` continua `https://proxy.example.test` |

Sem o ajuste, o Muse não acha o `protected-resource` de `/mcp` e não recebe o `resource_metadata`. O fluxo OAuth falha mesmo com o 1010 resolvido.

### 3.2 O ajuste no Worker

O `export default` de `src/index.ts` reescreve a origem do pedido antes de chamar o provider. A origem vem de `MCP_RESOURCE`, nunca de um header do cliente.

```ts
async fetch(incoming: Request, bindings: Env, ctx: ExecutionContext) {
	const incomingUrl = new URL(incoming.url);
	const publicUrl = new URL(incomingUrl.pathname + incomingUrl.search, new URL(bindings.MCP_RESOURCE).origin);
	const request = new Request(publicUrl, incoming);
	const url = new URL(request.url);
	// ... resto igual
```

Uma armadilha achada no protótipo: `publicUrl.host = "..."` mantém a porta do pedido original. Monte a URL a partir da origem, como no código acima.

O `defaultHandler` recebe o pedido já reescrito. Por isso `src/github-handler.ts:114` e `:167` (`new URL("/callback", request.url)`) passam a gerar o callback com o host do proxy. Eu li esse código e **não executei** o fluxo com GitHub.

### 3.3 Lista do que muda

| Item | Muda? | Detalhe |
|---|---|---|
| `MCP_RESOURCE` em `wrangler.jsonc` | Sim | `https://<projeto>.vercel.app/mcp`. Deploy do Worker depois. |
| `resource` do OAuth | Automático | Vem de `MCP_RESOURCE` (`resourceMetadata`). |
| `issuer`, `authorization_endpoint`, `token_endpoint`, `registration_endpoint` | Automático, com o ajuste 3.2 | Sem o ajuste, saem com o host errado. |
| `protected_resources` | Automático | Já vem de `MCP_RESOURCE` e de `src/poppy.ts`. O protótipo mostrou os dois valores com o host do proxy. |
| `organization.domain` e `apis[0].url` no `poppy.json` | Automático | `src/poppy.ts` lê `new URL(mcpResource).host`. O protótipo mostrou `proxy.example.test`. |
| Callback do GitHub OAuth App | Sim | `https://<projeto>.vercel.app/callback`. Um OAuth App tem uma só callback URL, então o login direto pelo `workers.dev` deixa de funcionar. |
| URL do webhook do vault | **Não** | O GitHub chama o `workers.dev` direto e o BIC não bloqueia (teste da seção 1). Mantenha. |
| Tokens e clientes já emitidos | Sim | O `audience` muda. Todo token atual recebe `invalid_token`. Reconecte Claude, Claude Code, ChatGPT e Muse. Clientes registrados por `/register` continuam no KV. |
| Conectores nos clientes | Sim | Troque a URL para `https://<projeto>.vercel.app/mcp`. Um cliente que usa o `workers.dev` recebe um `resource` com outro host e pode recusar. |

## 4. Headers e streaming

O proxy repassa os headers sem lista fixa. Ele remove só os headers de salto (`host`, `connection`, `content-length`, `transfer-encoding`, `keep-alive`, `upgrade`) e troca o `User-Agent`. Isso cobre `Authorization`, `Poppy-Session`, `Mcp-Session-Id`, `Mcp-Protocol-Version` e `Accept`.

Pontos que o código do proxy precisa cumprir:

- Chame `fetch` com `redirect: "manual"`. O Worker devolve `302` para `/callback` e para o `redirect_uri` do cliente. O proxy repassa o `Location` sem seguir.
- Passe `upstream.body` direto para o `Response`. Não use `await upstream.text()` nem `.json()`. Isso preserva o SSE.
- Remova `content-encoding` e `content-length` da resposta. O `fetch` já descomprimiu o corpo.
- Repasse todos os `Set-Cookie`. O fluxo de consentimento usa o cookie `__Host-CONSENTED_STATE`, que o navegador liga ao host do proxy.

O Worker responde em modo sem estado. `createMcpHandler` usa `WebStandardStreamableHTTPServerTransport` com `sessionIdGenerator: undefined` (`agents/dist/handler-stateless-*.js:116`). O SDK devolve `text/event-stream` por padrão em `POST /mcp`. As ferramentas do vault respondem em segundos, então o limite de 300 s do Vercel basta.

Esboço do proxy, **não testado**:

```ts
// proxy/api/proxy.ts (Vercel Function, runtime Node com Fluid compute)
const ORIGIN = process.env.UPSTREAM_ORIGIN!; // https://brain-mcp.<sub>.workers.dev
const DROP = new Set(["host", "connection", "content-length", "transfer-encoding", "keep-alive", "upgrade"]);

export default {
	async fetch(req: Request) {
		const url = new URL(req.url);
		const headers = new Headers();
		for (const [k, v] of req.headers) if (!DROP.has(k.toLowerCase()) && !k.toLowerCase().startsWith("x-vercel-")) headers.set(k, v);
		headers.set("user-agent", "brain-mcp-proxy/1.0");
		const upstream = await fetch(ORIGIN + url.pathname + url.search, {
			method: req.method, headers, body: ["GET", "HEAD"].includes(req.method) ? undefined : req.body,
			redirect: "manual", duplex: "half",
		} as RequestInit);
		const out = new Headers(upstream.headers);
		out.delete("content-encoding"); out.delete("content-length");
		return new Response(upstream.body, { status: upstream.status, headers: out });
	},
};
// vercel.json: { "rewrites": [{ "source": "/(.*)", "destination": "/api/proxy" }] }
```

Dúvida aberta: se o caminho original chega intacto à função depois do `rewrite`. O teste de deploy da seção 8 confirma.

## 5. Segurança

### O proxy não guarda nem loga o token

- O código do proxy não grava nada e não usa `console.log` em headers. Revise isso antes do deploy.
- O Vercel guarda logs de requisição com caminho e status, não com headers. Não ative nenhum log de corpo.
- **O proxy vê tudo em texto claro.** O TLS termina no Vercel. O `Authorization` e o conteúdo das notas do vault passam por um terceiro. Essa é a troca real deste desenho. Aceite-a de forma consciente.
- Sem `UPSTREAM_ORIGIN` ou outro segredo no repositório. Use as variáveis de ambiente do projeto Vercel.

### Segredo compartilhado entre o proxy e o Worker

Avaliei um header `X-Proxy-Key` que o Worker exige em todo pedido.

| Pergunta | Resposta |
|---|---|
| Ele melhora a autorização? | Não. O OAuth do GitHub e `ALLOWED_GITHUB_USERS` já barram quem não é você. |
| O que ele evita? | Pedidos diretos ao `workers.dev` que consomem CPU do Worker antes do 401. |
| O que ele quebra? | O webhook do GitHub, porque o GitHub não envia header customizado. A rota `/webhook/github` e `/health` precisam de exceção. Também quebra qualquer cliente que fale direto com o `workers.dev`. |
| O fluxo OAuth quebra? | Não. O navegador, o Muse e o `/callback` passam todos pelo proxy. |

Recomendação: **não adicione o segredo na primeira versão.** Ele soma pouco e abre uma exceção a manter. Adicione depois, se aparecer abuso de tráfego no `workers.dev`. O desenho é este: `wrangler secret put PROXY_KEY`, a mesma chave como variável no Vercel, comparação em tempo constante, exceção para `/webhook/github`.

## 6. Alternativas sem proxy

| Alternativa | Evita o proxy? | Por quê |
|---|---|---|
| Custom Domain do Worker em uma zona sua | **Sim** | O BIC passa a seguir as suas regras. Desligue com uma regra de configuração ou use uma regra de skip. Exige uma zona na sua conta, ou seja, um domínio. |
| Subdomínio gratuito (DuckDNS, is-a.dev, FreeDNS) | Não | A Cloudflare só aceita a zona inteira no plano gratuito. Subdomínio é recurso Enterprise. Um CNAME para o `workers.dev` não vira Custom Domain. Inferido da documentação, sem teste. |
| Domínio gratuito com delegação de NS (`nome.eu.org`) | Talvez | Guias dizem que a Cloudflare aceita a zona `nome.eu.org` no plano gratuito. Eu não confirmei, e o `eu.org` aprova o registro à mão, em dias ou semanas. Se funcionar, o Worker não precisa do ajuste 3.2. Só `MCP_RESOURCE`, o callback e os conectores mudam. |
| Cloudflare Tunnel nomeado | Não | O hostname público exige uma zona na conta. É o mesmo requisito do Custom Domain. |
| Quick Tunnel (`trycloudflare.com`) | Não | Aponta para um serviço local, não para o Worker. O hostname muda a cada partida. Não suporta SSE e limita 200 pedidos simultâneos. |

Nenhuma opção gratuita e imediata evita o proxy. A única saída permanente é uma zona sua. O proxy no Vercel serve de ponte até lá. Se o `eu.org` funcionar, troque o proxy por ele.

## 7. Conclusão

Resposta à pergunta do estudo: um proxy em outro provedor repassa as chamadas do Muse ao Worker sem o erro 1010. Eu provei as duas metades em separado:

- O Worker aceita um `User-Agent` descritivo com os headers do Muse (seção 1).
- O Worker, com o ajuste da seção 3.2, gera todas as URLs com o host público (protótipo local).

O deploy de teste (seção 8.1) provou o repasse e a ausência do 1010. Falta provar o OAuth completo e o SSE com o Muse real.

## 8.1 Resultado do deploy de teste (2026-12-09, 13:46 UTC)

Projeto `brain-proxy-test` em `https://brain-proxy-test.vercel.app`, com a função da seção 4 em JavaScript e `UPSTREAM_ORIGIN` igual ao Worker atual. O Worker não mudou.

| Teste | Resultado |
|---|---|
| `Python-urllib/3.11` e `libwww-perl/6.0` pelo proxy | 401 do Worker (direto davam 403) |
| `Muse-PersonalAgent/0.3` pelo proxy | 401 do Worker |
| `/health`, `/.well-known/poppy.json`, PRM de `/mcp` | 200, caminho e query intactos |
| Headers do Muse (`Authorization`, `Poppy-Session`, `Mcp-Session-Id`, `Mcp-Protocol-Version`, `Accept`) | O `www-authenticate` do Worker voltou |
| `POST /register` | 201, o corpo passou |
| `POST /webhook/github` sem assinatura | 401 `invalid signature` |
| Latência de `GET /health`, 5 amostras | Direto: 110 a 244 ms. Proxy: 207 a 535 ms. |

Fatos novos:

- A Cloudflare não bloqueia o IP do Vercel.
- O projeto novo vem com a Deployment Protection (SSO) ligada. Ela dá 401 a todo cliente anônimo. Desligue com `vercel project protection disable <projeto> --sso`.
- O teste de `/register` criou o cliente OAuth `proxy-test` no KV de produção.
- O `rewrite` `/(.*)` para `/api/proxy` preserva o caminho e a query.

## 8. O que o estudo não verificou

| Lacuna | Como fechar | Exige confirmação |
|---|---|---|
| ~~O Vercel chega ao `workers.dev` sem outro bloqueio~~ | Fechado na seção 8.1 | |
| O SSE passa sem buffer pelo Vercel | `curl -N` com `Accept: text/event-stream` e um token real, depois do ajuste de origem | Sim |
| ~~O caminho original chega depois do `rewrite`~~ | Fechado na seção 8.1 | |
| ~~Latência extra do proxy~~ | Fechado na seção 8.1: cerca de 100 ms | |
| O host do proxy não bloqueia o `User-Agent` do Muse | Teste real com o Muse | Sim |
| O callback do GitHub com o host do proxy | Teste real do login | Sim, e muda o OAuth App |
| `pages.dev` sofre o BIC | Página de teste em `pages.dev` | Sim, cria um recurso |
| `eu.org` aceito como zona gratuita na Cloudflare | Pedido de registro e "Add site" | Sim |
| Webhook com `new Request(publicUrl, incoming)` | Hoje o HMAC lê `request.text()` e a mudança preserva o corpo. Teste com um push real. | Sim, após o deploy |

## 9. Recomendação

**Proxy: sim. Provedor: Vercel Hobby. Reserva: Netlify Free. Saída permanente: domínio próprio na Cloudflare.**

Ordem de execução sugerida, cada passo com a sua confirmação:

1. Deploy descartável do proxy no Vercel com `UPSTREAM_ORIGIN` igual ao host do Worker atual. Rode os `curl` da seção 8. Apague o projeto se algum falhar.
2. Só se o passo 1 passar, aplique as mudanças do repositório abaixo.
3. Troque o callback do GitHub OAuth App, faça o deploy do Worker e reconecte os clientes.

### Mudanças exatas no repositório (nada foi aplicado)

1. `src/index.ts`: no `export default { fetch }`, reescreva a origem do pedido a partir de `MCP_RESOURCE`, como na seção 3.2. Acrescente um comentário curto com o motivo.
2. `wrangler.jsonc` (fora do git): troque `MCP_RESOURCE` para `https://<projeto>.vercel.app/mcp`. Rode `npm run cf-typegen`.
3. `wrangler.example.jsonc`: atualize o comentário de `MCP_RESOURCE`. Ele deve dizer que o valor é o host público, que pode ser o de um proxy.
4. `proxy/api/proxy.ts` e `proxy/vercel.json`: crie o proxy conforme a seção 4. Defina `UPSTREAM_ORIGIN` só no painel do Vercel.
5. `src/poppy.ts`: nenhuma mudança de lógica. Atualize o comentário do topo para dizer que o host vem de `MCP_RESOURCE`.
6. `docs/runbook-deploy.md`: acrescente o proxy ao desenho. Atualize a tabela "Valores desta instalação", o passo 5 (Homepage URL e callback do GitHub OAuth App), o passo 8 (`MCP_RESOURCE`) e a nota do webhook (continua no `workers.dev`).
7. `docs/deploy.md` e `README.md`: troque as URLs de conexão do Claude, do ChatGPT e do Muse para o host do proxy.
8. `AGENTS.md`: registre o estado ("host público no Vercel, Worker no `workers.dev`") e o próximo passo.
9. GitHub OAuth App (fora do repo): `Authorization callback URL` = `https://<projeto>.vercel.app/callback` e a Homepage URL igual.
10. Sem mudança: URL do webhook do vault, `src/github-handler.ts`, `src/sync.ts`, os cinco secrets do Worker.

Teste de aceite depois do deploy (todos com `curl`):

- `GET https://<projeto>.vercel.app/.well-known/poppy.json` responde 200 com `organization.domain` igual ao host do proxy.
- `GET .../.well-known/oauth-authorization-server` traz `issuer` e endpoints com o host do proxy.
- `GET .../.well-known/oauth-protected-resource/mcp` responde 200.
- `curl -A "Python-urllib/3.11" -X POST https://<projeto>.vercel.app/mcp` responde 401 do Worker, não 403.
- O Muse conclui o OAuth e chama `/mcp` com sucesso. O `wrangler tail` mostra `POST /mcp`.

## Fontes

- [Cloudflare: workers.dev e o BIC](https://developers.cloudflare.com/workers/configuration/routing/workers-dev/)
- [Cloudflare: Browser Integrity Check](https://developers.cloudflare.com/waf/tools/browser-integrity-check/)
- [Vercel Functions Limits](https://vercel.com/docs/functions/limitations)
- [Vercel: vercel.json, rewrites](https://vercel.com/docs/project-configuration/vercel-json)
- [Deno Deploy: preços](https://deno.com/deploy/pricing)
- [Netlify: créditos do plano gratuito](https://docs.netlify.com/manage/accounts-and-billing/billing/billing-for-credit-based-plans/credit-based-pricing-plans/)
- [Render: sleep e cold start](https://render.com/articles/do-render-apps-sleep-or-have-cold-starts)
- [Fly.io: preços](https://fly.io/pricing/)
- [Cloudflare: erro 1042](https://developers.cloudflare.com/workers/observability/errors/)
- [Cloudflare DNS: FAQ de subdomínios](https://developers.cloudflare.com/dns/faq/)
- Código lido: `node_modules/@cloudflare/workers-oauth-provider/dist/oauth-provider.js` (1.4.0) e `src/index.ts`, `src/poppy.ts`, `src/github-handler.ts`, `src/sync.ts`.
