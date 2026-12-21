// Liga o `create_note` ao Worker: GitHub, AI Search e KV.
import { type CreateNoteDeps, DEFAULT_DUPLICATE_THRESHOLD } from "./create-note";
import { commitFiles, getFile, getHeadCommit, listDir } from "./github";
import { BY_TYPE_DIR } from "./manifest";
import { nowParts } from "./vault";

const IDEMPOTENCY_TTL_SECONDS = 30 * 24 * 60 * 60;

export function createNoteDeps(env: Env): CreateNoteDeps {
	const threshold = Number(env.DUPLICATE_SCORE_THRESHOLD);
	return {
		now: () => nowParts(env.TIMEZONE),
		head: () => getHeadCommit(env),
		exists: async (path) => (await env.VAULT_R2.head(path)) !== null,
		read: async (path, ref) => (await getFile(env, path, ref))?.text ?? null,
		listShards: (ref) => listDir(env, BY_TYPE_DIR, ref),
		commit: (parent, changes, message) => commitFiles(env, parent, changes, message),
		search: async (query) => {
			const res = await env.AI_SEARCH.get(env.AI_SEARCH_INSTANCE).search({
				query,
				ai_search_options: { retrieval: { max_num_results: 10, retrieval_type: "hybrid" } },
			});
			return (res.chunks ?? []).map((c) => ({ key: c.item.key, score: c.score }));
		},
		kvGet: (key) => env.OAUTH_KV.get(key),
		kvPut: (key, value) => env.OAUTH_KV.put(key, value, { expirationTtl: IDEMPOTENCY_TTL_SECONDS }),
		duplicateThreshold: Number.isFinite(threshold) && threshold > 0 ? threshold : DEFAULT_DUPLICATE_THRESHOLD,
	};
}
