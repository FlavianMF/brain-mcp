// Webhook do GitHub: a cada push, copia as notas alteradas para o R2.
// O AI Search reindexa o bucket a partir do R2.
import { catalogMetadata } from "./catalog";
import { compareCommits, getRaw } from "./github";
import { isIndexable } from "./vault";

// Limite por push para ficar abaixo do teto de subrequests do plano gratuito (50).
// Se um push mexer em mais arquivos, rode `npm run bulk-sync`.
const MAX_FILES_PER_PUSH = 20;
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

type PushPayload = {
	ref: string;
	before: string;
	after: string;
	repository?: { full_name?: string };
};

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
	ctx.waitUntil(
		syncPush(env, payload.before, payload.after).catch((e) => console.error("sync falhou", String(e))),
	);
	return new Response("accepted", { status: 202 });
}

async function syncPush(env: Env, before: string, after: string): Promise<void> {
	if (ZERO_SHA.test(before)) {
		console.warn("Push sem commit anterior (branch nova). Rode `npm run bulk-sync`.");
		return;
	}

	const files = await compareCommits(env, before, after);
	const puts = new Set<string>();
	const deletes = new Set<string>();

	for (const f of files) {
		if (f.status === "removed") {
			if (isIndexable(f.filename)) deletes.add(f.filename);
		} else if (f.status === "renamed") {
			if (f.previous_filename && isIndexable(f.previous_filename)) deletes.add(f.previous_filename);
			if (isIndexable(f.filename)) puts.add(f.filename);
		} else if (f.status !== "unchanged") {
			if (isIndexable(f.filename)) puts.add(f.filename);
		}
	}

	let budget = MAX_FILES_PER_PUSH;
	for (const path of deletes) {
		if (budget-- <= 0) break;
		await env.VAULT_R2.delete(path);
	}
	let synced = 0;
	for (const path of puts) {
		if (budget-- <= 0) {
			console.warn(`Limite de ${MAX_FILES_PER_PUSH} arquivos por push atingido. Rode \`npm run bulk-sync\`.`);
			break;
		}
		const text = await getRaw(env, path, after);
		if (text === null) continue;
		await env.VAULT_R2.put(path, text, {
			httpMetadata: { contentType: "text/markdown; charset=utf-8" },
			customMetadata: catalogMetadata(path, text, after),
		});
		synced++;
	}
	console.log(`sync ok: ${synced} gravados, ${deletes.size} removidos (commit ${after.slice(0, 7)})`);
}
