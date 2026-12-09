// Documento de descoberta do Personal Agent Protocol (Poppy) 0.3.
// Spec: https://personalagentprotocol.org/docs/0.3/spec
//
// O Muse manda `User-Agent: Muse-PersonalAgent/0.3`. Ele só usa um documento com `protocol_version` "0.3".
// O documento não declara `auth`. O Worker também não publica `/.well-known/oauth-protected-resource` na raiz.
// Por isso o Muse trata o Worker como "sem issuer", o que a spec permite.
// O OAuth do GitHub continua obrigatório em `/mcp`. O 401 de lá devolve `resource_metadata`.
//
// O Worker não valida o header `Poppy-Session`. A spec só exige essa validação quando o Worker usa as claims da sessão.
// O Worker não usa nenhuma claim.

function poppyDocument(mcpResource: string) {
	const resource = new URL(mcpResource);
	return {
		protocol_version: "0.3",
		organization: {
			name: "Second Brain",
			// A spec exige o host que serve o documento, com a porta se não for 443.
			domain: resource.host,
		},
		apis: [
			{
				type: "mcp",
				url: resource.href,
				description: "Busca e captura de notas do second brain pessoal",
			},
		],
	};
}

export function poppyResponse(mcpResource: string) {
	return new Response(JSON.stringify(poppyDocument(mcpResource)), {
		headers: { "content-type": "application/json", "cache-control": "public, max-age=300" },
	});
}

// Issuer binding do Poppy 0.3. O Muse lê os dois documentos abaixo antes do sign-in.
// A biblioteca OAuth só publica o recurso `/mcp`, então o Worker completa os dois.

const PRM_ROOT = "/.well-known/oauth-protected-resource";
const AS_METADATA = "/.well-known/oauth-authorization-server";

/** `resource` deve ser exatamente `https://{domain}`, sem barra final. */
export function protectedResourceRootResponse(mcpResource: string) {
	const origin = new URL(mcpResource).origin;
	return Response.json(
		{ resource: origin, authorization_servers: [origin], bearer_methods_supported: ["header"] },
		{ headers: { "cache-control": "public, max-age=300" } },
	);
}

/** Acrescenta `https://{domain}` a `protected_resources` no metadata do servidor de autorização. */
export async function withRootProtectedResource(response: Response, mcpResource: string) {
	if (!response.ok) return response;
	const origin = new URL(mcpResource).origin;
	const metadata = (await response.json()) as { protected_resources?: string[] };
	const resources = metadata.protected_resources ?? [];
	if (!resources.includes(origin)) metadata.protected_resources = [origin, ...resources];
	const headers = new Headers(response.headers);
	headers.delete("content-length");
	return new Response(JSON.stringify(metadata), { status: response.status, headers });
}

export function isRootProtectedResource(url: URL) {
	return url.pathname === PRM_ROOT;
}

export function isAuthorizationServerMetadata(url: URL) {
	return url.pathname === AS_METADATA;
}
