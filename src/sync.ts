// Webhook do GitHub: a cada push, copia as notas alteradas para o R2 e regenera os manifests.
// O AI Search reindexa o bucket a partir do R2.
import { catalogMetadata, catalogRow } from "./catalog";
import { graphqlDeps } from "./regenerate-graphql";
import { type CompareFile, compareCommits, getRaw } from "./github";
import type { NoteChange } from "./manifest";
import { Budget, MAX_REGEN_FILES, type RegenResult, githubDeps, regenerateManifests } from "./regenerate";
import { inManifestScope, isIndexable } from "./vault";

// Limite por push para ficar abaixo do teto de subrequests do plano gratuito (50).
// Vale só para copiar notas ao R2. A regeneração dos manifests tem o limite próprio `MAX_REGEN_FILES`.
// Se um push mexer em mais arquivos, rode `npm run bulk-sync`.
const MAX_FILES_PER_PUSH = 20;
// A partir deste número de commits, o payload pode vir truncado (o GitHub já limitou a lista a 20).
const PAYLOAD_COMMITS_SUSPECT = 20;
const ZERO_SHA = /^0+$/;

function hexToBytes(hex: string): Uint8Array<ArrayBuffer> {
	const out = new Uint8Array(new ArrayBuffer(hex.length / 2));
	for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
	return out;
}

/** Verifica X-Hub-Signature-256 (HMAC SHA-256) em tempo constante. */
export async function verifySignature(body: string, header: string | null, secret: string): Promise<boolean> {
	if (!header?.startsWith("sha256=")) return false;
	const hex = header.slice("sha256=".length);
	if (!/^[0-9a-f]{64}$/i.test(hex)) return false;
	const key = await crypto.subtle.importKey(
		"raw",
		new TextEncoder().encode(secret),
		{ name: "HMAC", hash: "SHA-256" },
		false,
		["verify"],
	);
	return crypto.subtle.verify("HMAC", key, hexToBytes(hex), new TextEncoder().encode(body));
}

export type PushPayload = {
	ref: string;
	before: string;
	after: string;
	repository?: { full_name?: string };
	commits?: { added?: string[]; modified?: string[]; removed?: string[] }[];
};

/** Notas indexáveis que o push grava e remove. Os dois conjuntos nunca se cruzam. */
export type PushChanges = { puts: string[]; deletes: string[] };

/**
 * Lê os arquivos do push no próprio payload (`commits[].added/modified/removed`), sem chamar o GitHub.
 * O último commit que toca um caminho decide. Devolve null se o payload não serve (cai no `compare`).
 */
export function changesFromPayload(payload: PushPayload): PushChanges | null {
	const commits = payload.commits;
	if (!Array.isArray(commits) || commits.length === 0 || commits.length >= PAYLOAD_COMMITS_SUSPECT) return null;
	const last = new Map<string, "put" | "delete">();
	for (const c of commits) {
		if (!Array.isArray(c.added) || !Array.isArray(c.modified) || !Array.isArray(c.removed)) return null;
		for (const path of [...c.added, ...c.modified]) last.set(path, "put");
		for (const path of c.removed) last.set(path, "delete");
	}
	return split(last);
}

/** Traduz os status do `compare` do GitHub. */
export function changesFromCompare(files: CompareFile[]): PushChanges {
	const last = new Map<string, "put" | "delete">();
	for (const f of files) {
		if (f.status === "removed") last.set(f.filename, "delete");
		else if (f.status === "renamed") {
			if (f.previous_filename) last.set(f.previous_filename, "delete");
			last.set(f.filename, "put");
		} else if (f.status !== "unchanged") last.set(f.filename, "put");
	}
	return split(last);
}

function split(last: Map<string, "put" | "delete">): PushChanges {
	const out: PushChanges = { puts: [], deletes: [] };
	for (const [path, op] of last) if (isIndexable(path)) (op === "put" ? out.puts : out.deletes).push(path);
	return out;
}

export async function handleWebhook(
	request: Request,
	env: Env,
	ctx: ExecutionContext,
): Promise<Response> {
	const body = await request.text();
	if (!(await verifySignature(body, request.headers.get("X-Hub-Signature-256"), env.GITHUB_WEBHOOK_SECRET))) {
		return new Response("invalid signature", { status: 401 });
	}

	const event = request.headers.get("X-GitHub-Event");
	if (event === "ping") return new Response("pong");
	if (event !== "push") return new Response("ignored", { status: 202 });

	const payload = JSON.parse(body) as PushPayload;
	if (payload.ref !== `refs/heads/${env.VAULT_BRANCH}`) return new Response("ignored branch", { status: 202 });
	if (payload.repository?.full_name?.toLowerCase() !== env.VAULT_REPO.toLowerCase()) {
		return new Response("ignored repo", { status: 202 });
	}

	// O GitHub exige resposta rápida; o trabalho segue em segundo plano.
	ctx.waitUntil(syncPush(syncDeps(env), payload).catch((e) => console.error("sync falhou", String(e))));
	return new Response("accepted", { status: 202 });
}

/** Tudo que o `syncPush` toca fora de si. O Worker usa `syncDeps`, e os testes trocam por falsos. */
export type SyncDeps = {
	/** Chamadas ao GitHub desta invocação, somadas entre o sync e a regeneração. */
	budget: Budget;
	getRaw(path: string, ref: string): Promise<string | null>;
	compare(before: string, after: string): Promise<CompareFile[]>;
	r2: {
		head(path: string): Promise<{ customMetadata?: Record<string, string> } | null>;
		put(path: string, text: string, customMetadata: Record<string, string>): Promise<void>;
		delete(path: string): Promise<void>;
	};
	regenerate(changes: NoteChange[], after: string): Promise<RegenResult>;
};

export function syncDeps(env: Env): SyncDeps {
	const budget = new Budget();
	return {
		budget,
		getRaw: (path, ref) => getRaw(env, path, ref),
		compare: (before, after) => compareCommits(env, before, after),
		r2: {
			head: async (path) => {
				const o = await env.VAULT_R2.head(path);
				return o ? { customMetadata: o.customMetadata } : null;
			},
			put: async (path, text, customMetadata) => {
				await env.VAULT_R2.put(path, text, { httpMetadata: { contentType: "text/markdown; charset=utf-8" }, customMetadata });
			},
			delete: (path) => env.VAULT_R2.delete(path),
		},
		regenerate: (changes, after) =>
			regenerateManifests((env as unknown as { REGEN_GRAPHQL?: string }).REGEN_GRAPHQL ? graphqlDeps(env, budget) : githubDeps(env, budget), { changes, after }),
	};
}

export async function syncPush(deps: SyncDeps, payload: PushPayload): Promise<void> {
	const { before, after } = payload;
	if (ZERO_SHA.test(before)) {
		console.warn("Push sem commit anterior (branch nova). Rode `npm run bulk-sync`.");
		return;
	}

	let changes = changesFromPayload(payload);
	if (!changes) {
		deps.budget.spend(1);
		changes = changesFromCompare(await deps.compare(before, after));
	}
	const { puts, deletes } = changes;

	// A regeneração só roda com poucas notas no escopo do manifest. Acima disso, o reparo corrige depois.
	const inScope = new Set([...puts, ...deletes].filter(inManifestScope)).size;
	let regenerate = inScope > 0 && inScope <= MAX_REGEN_FILES;
	if (inScope > MAX_REGEN_FILES) {
		console.warn(`Push com ${inScope} notas no escopo do manifest (limite ${MAX_REGEN_FILES}). Os manifests não foram regenerados. Rode \`npm run bulk-sync -- --repair-manifests\`.`);
	}

	const notes: NoteChange[] = [];
	// O tipo antigo vem do R2 e precisa ser lido antes do `put` ou do `delete`.
	const oldTypeOf = async (path: string): Promise<string | null> => {
		if (!regenerate || !inManifestScope(path)) return null;
		const type = (await deps.r2.head(path))?.customMetadata?.type;
		return type ? decodeURIComponent(type) : null;
	};
	const remove = async (path: string) => {
		const oldType = await oldTypeOf(path);
		await deps.r2.delete(path);
		if (regenerate && inManifestScope(path)) notes.push({ path, oldType, next: null });
	};

	let budget = MAX_FILES_PER_PUSH;
	let truncated = false;
	for (const path of deletes) {
		if (budget-- <= 0) {
			truncated = true;
			break;
		}
		await remove(path);
	}
	let synced = 0;
	for (const path of puts) {
		if (budget-- <= 0 || !deps.budget.fits(1)) {
			truncated = true;
			console.warn(`Limite de ${MAX_FILES_PER_PUSH} arquivos ou de chamadas ao GitHub por push atingido. Rode \`npm run bulk-sync\`.`);
			break;
		}
		deps.budget.spend(1);
		const text = await deps.getRaw(path, after);
		if (text === null) {
			await remove(path); // o arquivo não existe mais no `after`
			continue;
		}
		const oldType = await oldTypeOf(path);
		await deps.r2.put(path, text, catalogMetadata(path, text, after));
		synced++;
		// Arquivo vazio fica no R2, mas fora do manifest.
		if (regenerate && inManifestScope(path)) notes.push({ path, oldType, next: text === "" ? null : catalogRow(path, text) });
	}
	console.log(`sync ok: ${synced} gravados, ${deletes.length} removidos (commit ${after.slice(0, 7)})`);

	if (truncated) regenerate = false;
	if (regenerate && notes.length) {
		const result = await deps.regenerate(notes, after);
		console.log(`manifests: ${result.status}${result.status === "committed" ? ` ${result.commit.slice(0, 7)}` : ""}`);
	}
}
