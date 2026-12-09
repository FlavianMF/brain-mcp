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
