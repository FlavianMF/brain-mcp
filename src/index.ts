import { env } from "cloudflare:workers";
import OAuthProvider from "@cloudflare/workers-oauth-provider";
import { McpServer } from "@modelcontextprotocol/server";
import { createMcpHandler, getMcpAuthContext } from "agents/mcp/server";
import { GitHubHandler } from "./github-handler";
import {
	isAuthorizationServerMetadata,
	isRootProtectedResource,
	poppyResponse,
	protectedResourceRootResponse,
	withRootProtectedResource,
} from "./poppy";
import { handleRepair } from "./repair";
import { handleWebhook } from "./sync";
import { registerVaultTools } from "./tools";
import type { Props } from "./utils";
import { isAllowedUser } from "./vault";

function createServer() {
	const server = new McpServer({ name: "Second Brain", version: "0.1.0" });
	const props = getMcpAuthContext()?.props as Props | undefined;

	// Defesa em profundidade: o callback OAuth já barra quem não está na lista,
	// mas aqui garantimos que um token de outro usuário nunca ganhe ferramentas.
	if (props && isAllowedUser(env, props.login)) {
		registerVaultTools(server, env);
	}
	return server;
}

const mcpHandler = createMcpHandler(createServer);

const apiHandler = {
	fetch(request: Request, bindings: Env, ctx: ExecutionContext) {
		return mcpHandler(request, bindings, ctx);
	},
} satisfies ExportedHandler<Env>;

// Rotas fora do OAuth/MCP: webhook do GitHub, reparo dos manifests (token próprio), health check e as telas de login.
const defaultHandler = {
	async fetch(request: Request, bindings: Env, ctx: ExecutionContext) {
		const url = new URL(request.url);
		if (url.pathname === "/webhook/github" && request.method === "POST") {
			return handleWebhook(request, bindings, ctx);
		}
		if (url.pathname === "/repair/manifests" && request.method === "POST") {
			return handleRepair(request, bindings);
		}
		if (url.pathname === "/health") return new Response("ok");
		if (url.pathname === "/.well-known/poppy.json" && (request.method === "GET" || request.method === "HEAD")) {
			return poppyResponse(bindings.MCP_RESOURCE);
		}
		return GitHubHandler.fetch(request, bindings, ctx);
	},
};

const provider = new OAuthProvider<Env>({
	apiHandler,
	apiRoute: "/mcp",
	authorizeEndpoint: "/authorize",
	clientRegistrationEndpoint: "/register",
	defaultHandler: defaultHandler as any,
	tokenEndpoint: "/token",
	// A URL que os clientes MCP usam. Todo token fica atrelado a ela.
	resourceMetadata: { resource: env.MCP_RESOURCE },
});

// O OAuthProvider gera issuer, endpoints e callback a partir de `request.url`.
// Atrás de um proxy, o Worker sempre vê o host do workers.dev. Por isso a origem vem de
// `MCP_RESOURCE` e nunca de um header do cliente (`X-Forwarded-Host` seria forjável).
// Monte a URL a partir da origem: `url.host = ...` manteria a porta do pedido original.
function withPublicOrigin(request: Request, mcpResource: string) {
	const url = new URL(request.url);
	return new Request(new URL(url.pathname + url.search, new URL(mcpResource).origin), request);
}

// Antes do provider, completa a descoberta que o Poppy exige (ver src/poppy.ts).
export default {
	async fetch(incoming: Request, bindings: Env, ctx: ExecutionContext) {
		const request = withPublicOrigin(incoming, bindings.MCP_RESOURCE);
		const url = new URL(request.url);
		if (request.method === "GET" && isRootProtectedResource(url)) {
			return protectedResourceRootResponse(bindings.MCP_RESOURCE);
		}
		const response = await provider.fetch(request, bindings, ctx);
		if (request.method === "GET" && isAuthorizationServerMetadata(url)) {
			return withRootProtectedResource(response, bindings.MCP_RESOURCE);
		}
		return response;
	},
} satisfies ExportedHandler<Env>;
