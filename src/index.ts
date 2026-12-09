import { env } from "cloudflare:workers";
import OAuthProvider from "@cloudflare/workers-oauth-provider";
import { McpServer } from "@modelcontextprotocol/server";
import { createMcpHandler, getMcpAuthContext } from "agents/mcp/server";
import { GitHubHandler } from "./github-handler";
import { poppyResponse } from "./poppy";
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

// Rotas fora do OAuth/MCP: webhook do GitHub, health check e as telas de login.
const defaultHandler = {
	async fetch(request: Request, bindings: Env, ctx: ExecutionContext) {
		const url = new URL(request.url);
		if (url.pathname === "/webhook/github" && request.method === "POST") {
			return handleWebhook(request, bindings, ctx);
		}
		if (url.pathname === "/health") return new Response("ok");
		if (url.pathname === "/.well-known/poppy.json" && (request.method === "GET" || request.method === "HEAD")) {
			return poppyResponse(bindings.MCP_RESOURCE);
		}
		return GitHubHandler.fetch(request, bindings, ctx);
	},
};

export default new OAuthProvider<Env>({
	apiHandler,
	apiRoute: "/mcp",
	authorizeEndpoint: "/authorize",
	clientRegistrationEndpoint: "/register",
	defaultHandler: defaultHandler as any,
	tokenEndpoint: "/token",
	// A URL que os clientes MCP usam. Todo token fica atrelado a ela.
	resourceMetadata: { resource: env.MCP_RESOURCE },
});
