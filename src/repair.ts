// Reparo dos manifests a partir do catálogo do R2 (`POST /repair/manifests`, spec 03, fase 3).
// O reparo vale quando a regeneração incremental deixou deriva: push grande, R2 defasado ou tipo antigo desconhecido.
import { type CatalogRow, rowFromMetadata } from "./catalog";
import { folderOf, indexTypes, planManifestRepair } from "./manifest";
import { Budget, type RegenDeps, type RegenResult, githubDeps, planAndCommit } from "./regenerate";
import { inManifestScope } from "./vault";

/** O que o reparo lê de cada objeto do R2. */
export type CatalogObject = { key: string; size: number; customMetadata?: Record<string, string> };

export type RepairDeps = RegenDeps & { listCatalog(): Promise<CatalogObject[]> };

/** O tipo da nota, lido do `customMetadata` sem decodificar os outros campos. */
function typeOf(o: CatalogObject): string {
	const raw = o.customMetadata?.type ?? "";
	return (raw.includes("%") ? decodeURIComponent(raw) : raw) || "unclassified";
}

/**
 * Repara um tipo (`opts.type`) ou todos. Gera os shards e o `INDEX.md` a partir do catálogo e comita só se o resultado difere do `master`.
 * As contagens por pasta saem sempre do catálogo inteiro.
 */
export async function repairManifests(deps: RepairDeps, opts: { type?: string }): Promise<RegenResult> {
	// O arquivo vazio e o `00_Inbox/` ficam fora do manifest, como no `collect_rows` do Python.
	const inScope = (await deps.listCatalog()).filter((o) => inManifestScope(o.key) && o.size > 0);
	const folderCounts = new Map<string, number>();
	for (const o of inScope) folderCounts.set(folderOf(o.key), (folderCounts.get(folderOf(o.key)) ?? 0) + 1);

	const rowsByType = new Map<string, CatalogRow[]>();
	if (opts.type !== undefined) rowsByType.set(opts.type, []);
	for (const o of inScope) {
		const type = typeOf(o);
		if (opts.type !== undefined && type !== opts.type) continue;
		const rows = rowsByType.get(type) ?? [];
		rows.push(rowFromMetadata(o.key, o.customMetadata ?? {}).row);
		rowsByType.set(type, rows);
	}

	deps.budget.spend(1);
	const parent = await deps.head();
	return planAndCommit(deps, {
		parent,
		// Sem `?type=`, os tipos que só o INDEX conhece entram com lista vazia e perdem os shards.
		types: (indexText) => new Set([...rowsByType.keys(), ...(opts.type === undefined ? indexTypes(indexText) : [])]),
		plan: ({ indexText, existing }) => {
			const all = new Map(rowsByType);
			if (opts.type === undefined) for (const t of indexTypes(indexText)) if (!all.has(t)) all.set(t, []);
			return planManifestRepair({ rowsByType: all, existing, indexText, folderCounts });
		},
		message: (n) => `chore(manifests): repair ${n} shards from the catalog`,
	});
}

async function digest(text: string): Promise<Uint8Array> {
	return new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
}

/** Compara dois textos em tempo constante, pelos hashes SHA-256 (o tamanho também não vaza). */
async function safeEqual(a: string, b: string): Promise<boolean> {
	const [da, db] = await Promise.all([digest(a), digest(b)]);
	let diff = 0;
	for (let i = 0; i < da.length; i++) diff |= da[i] ^ db[i];
	return diff === 0;
}

export function repairDeps(env: Env): RepairDeps {
	return {
		...githubDeps(env, new Budget()),
		listCatalog: async () => {
			const out: CatalogObject[] = [];
			let cursor: string | undefined;
			do {
				// Com `include`, o R2 pode devolver menos de `limit` objetos por página. Siga o cursor até o fim.
				const page = await env.VAULT_R2.list({ include: ["customMetadata"], cursor });
				for (const o of page.objects) out.push({ key: o.key, size: o.size, customMetadata: o.customMetadata });
				cursor = page.truncated ? page.cursor : undefined;
			} while (cursor);
			return out;
		},
	};
}

const json = (body: unknown, status = 200) => Response.json(body, { status });

export async function handleRepair(request: Request, env: Env, deps: RepairDeps = repairDeps(env)): Promise<Response> {
	const token = /^Bearer (.+)$/.exec(request.headers.get("Authorization") ?? "")?.[1];
	// Sem `REPAIR_TOKEN` configurado, a rota recusa todo pedido.
	if (!env.REPAIR_TOKEN || !token || !(await safeEqual(token, env.REPAIR_TOKEN))) {
		return json({ error: "unauthorized" }, 401);
	}
	const type = new URL(request.url).searchParams.get("type") ?? undefined;
	const result = await repairManifests(deps, { type });
	return json({ ...result, ...(type !== undefined ? { type } : {}) }, result.status === "skipped" ? 503 : 200);
}
