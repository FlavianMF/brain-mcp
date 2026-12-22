---
title: Publicar poppy.json para o Meta Muse aceitar o brain-mcp
type: task
mode: HITL
status: closed
assignee: unassigned
blocked_by: []
---

## Contexto

O Meta Muse não conecta ao Worker `https://brain-mcp.flavianmelquiades.workers.dev/mcp`.
O `wrangler tail` de 2026-12-08 mostrou a sequência do Muse:

- `GET /.well-known/poppy.json` com `Muse-PersonalAgent/0.3` deu `404`.
- O `meta-webindexer` leu `/.well-known/oauth-protected-resource/mcp` e `/.well-known/oauth-authorization-server`, ambos `200`.
- Nenhuma chamada a `/register`, `/authorize` ou `/token`. O Muse nunca iniciou o OAuth.

O Worker não devolve `403` em nenhuma dessas chamadas. O Muse parou antes do OAuth.

Hipótese, ainda não confirmada: o Muse exige o documento de descoberta do Personal Agent Protocol (Poppy) em `/.well-known/poppy.json`.
Fontes de terceiros dizem que o Muse manda um header `Poppy-Session` (JWT assinado) e que um servidor MCP existente entra no arquivo sem mudança.
Ninguém conferiu o esquema contra a especificação oficial da Meta.

Já feito: o deploy `ce34bd02` adicionou a rota `/robots.txt` em `src/index.ts`. A Cloudflare serve o próprio Managed robots.txt por cima, sem linhas `Disallow`. A mudança está sem commit.

## Tarefa

1. Leia a especificação oficial do Poppy 0.3 e 0.4. Confirme o esquema do `poppy.json` e como o Muse valida o `Poppy-Session`.
2. Escreva um `poppy.json` mínimo que aponte para `https://brain-mcp.flavianmelquiades.workers.dev/mcp`.
3. Sirva o arquivo em `/.well-known/poppy.json` no `defaultHandler` de `src/index.ts`, com `content-type: application/json`.
4. Decida se o Worker deve validar o `Poppy-Session`. O OAuth do GitHub continua obrigatório.
5. Decida se a rota `/robots.txt` fica ou sai. Ela é redundante com o Managed robots.txt.
6. Rode `npm run type-check`.
7. Peça confirmação ao usuário e rode `npx wrangler deploy`. O deploy publica de verdade.
8. Rode `npx wrangler tail brain-mcp --format json` e peça ao usuário para conectar o Muse. Leia o status de cada chamada.

## Aceite

- `curl https://brain-mcp.flavianmelquiades.workers.dev/.well-known/poppy.json` responde `200` com JSON válido.
- O `tail` mostra o Muse chamando `/register` ou `/authorize` depois do `poppy.json`.
- O Muse lista as ferramentas do `brain` e a busca `search_notes` funciona.
- Se o Muse continuar recusando, o ticket registra a mensagem de erro completa dele e o passo exato da falha.

## Riscos

- AVISO: não rode `npx wrangler deploy` sem a confirmação do usuário. O deploy muda o Worker em produção.
- Não coloque segredo no `poppy.json`. O arquivo é público.
- A Meta não revisa conectores próprios. Publique só o Worker do usuário.

## Resultado (2026-12-09)

Commit `cccac2b`. Deploy `f5cc25ea-e8cf-4e2f-8861-e22cea1620a5`.

- Decisões: `poppy.json` na versão 0.3, sem `auth`. O Worker não valida o `Poppy-Session`. A rota `/robots.txt` saiu.
- `curl` em `/.well-known/poppy.json` responde `200` com JSON válido.
- O `tail` mostrou o Muse (iPhone, `redirect_uri` em `agent.meta.ai`) chamando em sequência: `POST /register` 201, `GET /authorize` 200, `POST /authorize` 302, `GET /callback` 302, `POST /token` 200.
- Depois do `POST /token`, nenhuma chamada a `/mcp` chegou ao Worker em dois testes.
- Mensagem do Muse: "o servidor continua devolvendo 403 na chamada que lista as ferramentas".
- Teste com `curl` e o User-Agent `Muse-PersonalAgent/0.3` em `/mcp` com token falso responde `401` do Worker. Nenhuma regra de User-Agent bloqueia.
- Falta: o Muse listar as ferramentas e a busca `search_notes`. A origem do `403` está em aberto.

## Causa do 403 (2026-12-09, 12:46 UTC)

Commit `7db964d`. Deploy `56cfbe9c-3e4b-4795-9024-c23e2cf74dda` (descoberta de issuer na raiz).

- O Muse devolveu o corpo do `403`: `Error 1010: Access denied`, `error_name: browser_signature_banned`, `zone: brain-mcp.flavianmelquiades.workers.dev`. Headers `server: cloudflare` e `cf-ray` presentes, sem `www-authenticate`.
- A Cloudflare gera o erro 1010 antes do Worker. O Browser Integrity Check bloqueia o `User-Agent` do cliente HTTP do Muse.
- Reproduzido com `curl`: `Python-urllib/3.11` e `libwww-perl/6.0` recebem `403`. `python-requests`, `node`, `undici`, `axios` e `curl` recebem `401` do Worker.
- A zona `workers.dev` pertence à Cloudflare. O dono do Worker não desliga o Browser Integrity Check nela.
- Saída: domínio próprio numa zona da conta, com o Browser Integrity Check desligado ou uma regra WAF de exceção. Depois troque `MCP_RESOURCE`, o callback do GitHub OAuth e o webhook.


## Fechamento (2026-12-21)

O ticket sai da rota. O Muse depende de um domínio próprio, e isso fica além do destino do mapa (a spec 03). O `poppy.json` e o fluxo OAuth já funcionam. A causa do `403` fica registrada acima.
