// Tipos das bindings. `npm run cf-typegen` gera um worker-configuration.d.ts completo;
// este arquivo existe para o projeto compilar mesmo antes disso.
interface AiSearchInstance {
	search(params: {
		query: string;
		ai_search_options?: {
			retrieval?: {
				max_num_results?: number;
				retrieval_type?: "vector" | "keyword" | "hybrid";
				match_threshold?: number;
			};
			query_rewrite?: { enabled: boolean };
		};
	}): Promise<{
		chunks?: Array<{
			id: string;
			score: number;
			text: string;
			item: { key: string; timestamp?: number };
		}>;
	}>;
}

interface Env {
	OAUTH_KV: KVNamespace;
	VAULT_R2: R2Bucket;
	AI_SEARCH: { get(instance: string): AiSearchInstance };

	MCP_RESOURCE: string;
	VAULT_REPO: string;
	VAULT_BRANCH: string;
	ALLOWED_GITHUB_USERS: string;
	AI_SEARCH_INSTANCE: string;
	TIMEZONE: string;
	/** Score mínimo do AI Search para a trava `duplicate` do `create_note`. Opcional. */
	DUPLICATE_SCORE_THRESHOLD?: string;

	GITHUB_CLIENT_ID: string;
	GITHUB_CLIENT_SECRET: string;
	COOKIE_ENCRYPTION_KEY: string;
	VAULT_GITHUB_TOKEN: string;
	GITHUB_WEBHOOK_SECRET: string;
	/** Token da rota `POST /repair/manifests`. Sem ele, a rota recusa todo pedido. */
	REPAIR_TOKEN: string;
}
