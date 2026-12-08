// Acesso ao repositório do vault pela API de Contents do GitHub (PAT com escopo mínimo).

const API = "https://api.github.com";

function headers(env: Env, accept = "application/vnd.github+json"): HeadersInit {
	return {
		Authorization: `Bearer ${env.VAULT_GITHUB_TOKEN}`,
		Accept: accept,
		"User-Agent": "brain-mcp",
		"X-GitHub-Api-Version": "2022-11-28",
	};
}

function encodePath(path: string): string {
	return path.split("/").map(encodeURIComponent).join("/");
}

function b64ToText(b64: string): string {
	const bin = atob(b64.replace(/\n/g, ""));
	return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}

function textToB64(text: string): string {
	const bytes = new TextEncoder().encode(text);
	let bin = "";
	for (let i = 0; i < bytes.length; i += 0x8000) {
		bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
	}
	return btoa(bin);
}

export type RepoFile = { text: string; sha: string };

/** Lê um arquivo. Retorna null se não existir. */
export async function getFile(env: Env, path: string, ref?: string): Promise<RepoFile | null> {
	const url = `${API}/repos/${env.VAULT_REPO}/contents/${encodePath(path)}?ref=${encodeURIComponent(ref ?? env.VAULT_BRANCH)}`;
	const res = await fetch(url, { headers: headers(env) });
	if (res.status === 404) return null;
	if (!res.ok) throw new Error(`GitHub getFile ${path}: ${res.status}`);
	const json = (await res.json()) as { content?: string; sha: string; encoding?: string };
	if (!json.content || json.encoding !== "base64") {
		// Arquivos > 1 MB não vêm em base64 na API JSON; busca o bruto.
		const raw = await getRaw(env, path, ref);
		return raw === null ? null : { text: raw, sha: json.sha };
	}
	return { text: b64ToText(json.content), sha: json.sha };
}

/** Lê o conteúdo bruto de um arquivo numa ref específica. */
export async function getRaw(env: Env, path: string, ref: string = env.VAULT_BRANCH): Promise<string | null> {
	const url = `${API}/repos/${env.VAULT_REPO}/contents/${encodePath(path)}?ref=${encodeURIComponent(ref)}`;
	const res = await fetch(url, { headers: headers(env, "application/vnd.github.raw+json") });
	if (res.status === 404) return null;
	if (!res.ok) throw new Error(`GitHub getRaw ${path}: ${res.status}`);
	return await res.text();
}

async function putFile(
	env: Env,
	path: string,
	text: string,
	message: string,
	sha?: string,
): Promise<Response> {
	const url = `${API}/repos/${env.VAULT_REPO}/contents/${encodePath(path)}`;
	return fetch(url, {
		method: "PUT",
		headers: { ...headers(env), "Content-Type": "application/json" },
		body: JSON.stringify({
			message,
			content: textToB64(text),
			branch: env.VAULT_BRANCH,
			...(sha ? { sha } : {}),
		}),
	});
}

/**
 * Anexa texto ao fim de um arquivo (nunca sobrescreve conteúdo existente).
 * `createIfMissing` define o conteúdo inicial se o arquivo não existir.
 * Refaz a leitura se outro commit chegar no meio (409/422).
 */
export async function appendToFile(
	env: Env,
	path: string,
	addition: string,
	message: string,
	opts: { createIfMissing?: string } = {},
): Promise<void> {
	for (let attempt = 0; attempt < 3; attempt++) {
		const current = await getFile(env, path);
		if (!current && opts.createIfMissing === undefined) {
			throw new Error(`Nota não encontrada: ${path}`);
		}
		const base = current ? current.text : (opts.createIfMissing as string);
		const body = base.endsWith("\n") ? base : `${base}\n`;
		const res = await putFile(env, path, `${body}${addition}`, message, current?.sha);
		if (res.ok) return;
		if ((res.status === 409 || res.status === 422) && attempt < 2) continue;
		throw new Error(`GitHub append ${path}: ${res.status} ${await res.text()}`);
	}
}

export type CompareFile = {
	filename: string;
	status: "added" | "modified" | "removed" | "renamed" | "copied" | "changed" | "unchanged";
	previous_filename?: string;
};

/** Arquivos alterados entre dois commits (primeira página, até 100). */
export async function compareCommits(env: Env, base: string, head: string): Promise<CompareFile[]> {
	const url = `${API}/repos/${env.VAULT_REPO}/compare/${base}...${head}?per_page=100`;
	const res = await fetch(url, { headers: headers(env) });
	if (!res.ok) throw new Error(`GitHub compare: ${res.status}`);
	const json = (await res.json()) as { files?: CompareFile[] };
	return json.files ?? [];
}
