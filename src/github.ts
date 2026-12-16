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

export function textToB64(text: string): string {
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

/** O arquivo não existe. O chamador decide o erro (ex.: `inbox_missing`). */
export class FileMissingError extends Error {
	constructor(public path: string) {
		super(`Arquivo não encontrado: ${path}`);
	}
}

/** O GitHub recusou a gravação com 409/422 nas 3 tentativas. */
export class ConflictError extends Error {
	constructor(public path: string) {
		super(`Conflito de gravação em ${path} após 3 tentativas.`);
	}
}

export type EditOutcome<T> = { result: T; commit: string | null };

/**
 * Edita um arquivo existente com a `sha` lida (controle otimista de concorrência).
 * `transform` recebe o texto atual e devolve o texto novo, ou `text: null` para não gravar.
 * Em 409/422 relê o arquivo e chama `transform` de novo, até 3 vezes. Depois lança `ConflictError`.
 * Lança `FileMissingError` se o arquivo não existir. Nunca cria arquivo.
 */
export async function editFile<T>(
	env: Env,
	path: string,
	transform: (text: string) => { text: string | null; result: T },
	message: string,
): Promise<EditOutcome<T>> {
	for (let attempt = 0; attempt < 3; attempt++) {
		const current = await getFile(env, path);
		if (!current) throw new FileMissingError(path);
		const { text, result } = transform(current.text);
		if (text === null || text === current.text) return { result, commit: null };
		const res = await putFile(env, path, text, message, current.sha);
		if (res.ok) {
			const json = (await res.json()) as { commit?: { sha?: string } };
			return { result, commit: json.commit?.sha ?? null };
		}
		if (res.status === 409 || res.status === 422) continue;
		throw new Error(`GitHub edit ${path}: ${res.status} ${await res.text()}`);
	}
	throw new ConflictError(path);
}

export type ReplaceResult = { found: boolean; before?: string; after?: string };

/** Troca a primeira linha que `match` aceita por `replace(linha)`. Não toca nas outras linhas. */
export async function replaceLine(
	env: Env,
	path: string,
	match: (line: string) => boolean,
	replace: (line: string) => string | null,
	message: string,
): Promise<EditOutcome<ReplaceResult>> {
	return editFile<ReplaceResult>(
		env,
		path,
		(text) => {
			const lines = text.split("\n");
			const i = lines.findIndex(match);
			if (i < 0) return { text: null, result: { found: false } };
			const after = replace(lines[i]);
			if (after === null) return { text: null, result: { found: true, before: lines[i] } };
			const before = lines[i];
			lines[i] = after;
			return { text: lines.join("\n"), result: { found: true, before, after } };
		},
		message,
	);
}

/** Remove as linhas que `shouldRemove` aceita. Devolve as linhas removidas, na ordem do arquivo. */
export async function removeLines(
	env: Env,
	path: string,
	shouldRemove: (line: string) => boolean,
	message: string,
): Promise<EditOutcome<string[]>> {
	return editFile(
		env,
		path,
		(text) => {
			const kept: string[] = [];
			const removed: string[] = [];
			for (const line of text.split("\n")) (shouldRemove(line) ? removed : kept).push(line);
			return { text: removed.length ? kept.join("\n") : null, result: removed };
		},
		message,
	);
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

/** O ref andou entre a leitura e a gravação. O chamador relê e tenta de novo. */
export class RefMovedError extends Error {
	constructor() {
		super("O ref do vault mudou durante a gravação.");
	}
}

async function gh(env: Env, path: string, init?: RequestInit): Promise<Response> {
	return fetch(`${API}/repos/${env.VAULT_REPO}/${path}`, {
		...init,
		headers: { ...headers(env), ...(init?.body ? { "Content-Type": "application/json" } : {}) },
	});
}

/** SHA do commit na ponta da branch do vault. */
export async function getHeadCommit(env: Env): Promise<string> {
	const res = await gh(env, `git/ref/heads/${encodeURIComponent(env.VAULT_BRANCH)}`);
	if (!res.ok) throw new Error(`GitHub getHead: ${res.status}`);
	return ((await res.json()) as { object: { sha: string } }).object.sha;
}

/** Nomes dos arquivos de uma pasta numa ref. Devolve [] se a pasta não existe. */
export async function listDir(env: Env, path: string, ref: string): Promise<string[]> {
	const res = await gh(env, `contents/${encodePath(path)}?ref=${encodeURIComponent(ref)}`);
	if (res.status === 404) return [];
	if (!res.ok) throw new Error(`GitHub listDir ${path}: ${res.status}`);
	const json = (await res.json()) as { name: string; type: string }[];
	return Array.isArray(json) ? json.filter((e) => e.type === "file").map((e) => e.name) : [];
}

export type TreeChange = { path: string; text: string | null };

/**
 * Cria um commit com vários arquivos de uma vez (Git Data API) e move a branch sem `force`.
 * `text: null` apaga o arquivo. Lança `RefMovedError` se outro commit chegou antes.
 */
export async function commitFiles(env: Env, parent: string, changes: TreeChange[], message: string): Promise<string> {
	const commitRes = await gh(env, `git/commits/${parent}`);
	if (!commitRes.ok) throw new Error(`GitHub getCommit: ${commitRes.status}`);
	const baseTree = ((await commitRes.json()) as { tree: { sha: string } }).tree.sha;

	const tree = changes.map((c) =>
		c.text === null
			? { path: c.path, mode: "100644", type: "blob", sha: null }
			: { path: c.path, mode: "100644", type: "blob", content: c.text },
	);
	const treeRes = await gh(env, "git/trees", { method: "POST", body: JSON.stringify({ base_tree: baseTree, tree }) });
	if (!treeRes.ok) throw new Error(`GitHub createTree: ${treeRes.status} ${await treeRes.text()}`);
	const treeSha = ((await treeRes.json()) as { sha: string }).sha;

	const newCommit = await gh(env, "git/commits", {
		method: "POST",
		body: JSON.stringify({ message, tree: treeSha, parents: [parent] }),
	});
	if (!newCommit.ok) throw new Error(`GitHub createCommit: ${newCommit.status} ${await newCommit.text()}`);
	const sha = ((await newCommit.json()) as { sha: string }).sha;

	const ref = await gh(env, `git/refs/heads/${encodeURIComponent(env.VAULT_BRANCH)}`, {
		method: "PATCH",
		body: JSON.stringify({ sha, force: false }),
	});
	if (ref.status === 422 || ref.status === 409) throw new RefMovedError();
	if (!ref.ok) throw new Error(`GitHub updateRef: ${ref.status} ${await ref.text()}`);
	return sha;
}
