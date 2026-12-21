// Validação de links, de `## Conexões` e de `aliases` (spec 03, Fase 6).
// Este módulo é puro, exceto `resolveTargets`, que recebe as dependências de rede por `LinkDeps`.
// O `sb doctor` do vault (`sb.py`) implementa as mesmas regras. O arquivo de casos
// `test/fixtures/connections_cases.json` mantém os dois lados iguais.

export const MAX_LINK_TARGETS = 40;
export const MAX_CONFIRMATIONS = 5;
export const MAX_SUGGESTED_TARGETS = 3;
export const MAX_SUGGESTIONS = 3;
export const HEAD_CONCURRENCY = 4;
export const ALIAS_MIN = 2;
export const ALIAS_MAX = 80;
export const ALIAS_COUNT = 5;

/** Pastas onde o Worker procura o stem de um link. A ordem põe as mais prováveis primeiro. */
export const LINK_FOLDERS = ["20_Permanent_Notes", "10_Literature_Notes", "30_MOCs", "40_Projects", "00_META", "00_Inbox", ""] as const;
/** Pastas onde uma nota recém-criada pode existir antes de o espelho R2 a receber. */
const CONFIRM_FOLDERS = ["20_Permanent_Notes", "10_Literature_Notes", "30_MOCs", "40_Projects"] as const;
/** Pastas cujas notas precisam de `## Conexões`. */
export const CONNECTION_FOLDERS = ["10_Literature_Notes", "20_Permanent_Notes", "40_Projects"] as const;

export type LinkReason = "literal" | "vazio" | "caractere" | "caminho" | "auto-link" | "muitos_links";
export type LinkProblem = { link: string; reason: LinkReason; line?: number };
export type LinkRef = { link: string; stem: string; line: number };

const WIKILINK = /\[\[([^\n]*?)\]\]/g;
/** Anexo (imagem, PDF, canvas): o Worker não o resolve, porque `90_Assets/` fica fora do R2. */
const ATTACHMENT = /\.(png|jpe?g|gif|svg|webp|bmp|pdf|mp3|mp4|webm|wav|ogg|m4a|canvas|base|excalidraw)$/i;
const FORBIDDEN_STEM = /[\^:[\]]|%%/;

/** Troca o texto de blocos e de código inline por linhas vazias, para o `[[x]]` de exemplo não valer como link. */
export function stripCode(text: string): string {
	const out: string[] = [];
	let fence: string | null = null;
	for (const line of text.split(/\r?\n/)) {
		const marker = line.trimStart().slice(0, 3);
		if (fence === null && (marker === "```" || marker === "~~~")) {
			fence = marker;
			out.push("");
			continue;
		}
		if (fence !== null) {
			if (marker === fence) fence = null;
			out.push("");
			continue;
		}
		out.push(line.replace(/`[^`\n]*`/g, ""));
	}
	return out.join("\n");
}

/** O alvo de um link sem texto de exibição, sem âncora e sem `.md`. */
export function linkStem(inner: string): string {
	const target = inner.split("|", 1)[0];
	const stem = target.split("#", 1)[0].trim().replace(/\\$/, "").trim();
	return stem.replace(/\.md$/i, "");
}

/** Chave sem caixa nem acento, como o `sb.py` compara aliases. */
export function fold(text: string): string {
	return text.normalize("NFKD").toLowerCase().replace(/\p{M}/gu, "").trim();
}

/**
 * Lê os links de um texto. Devolve os links válidos e os problemas de forma.
 * `ownStem` é o stem da nota que contém o texto: um link para ele é `auto-link`.
 */
export function extractLinks(text: string, ownStem: string): { links: LinkRef[]; problems: LinkProblem[] } {
	const links: LinkRef[] = [];
	const problems: LinkProblem[] = [];
	const own = fold(ownStem);
	stripCode(text)
		.split("\n")
		.forEach((line, i) => {
			for (const match of line.matchAll(WIKILINK)) {
				const inner = match[1];
				const link = `[[${inner}]]`;
				const at = i + 1;
				const stem = linkStem(inner);
				const hasAnchor = inner.split("|", 1)[0].includes("#");
				if (inner.trim() === "..." || inner.trim() === "…") problems.push({ link, reason: "literal", line: at });
				else if (!stem && hasAnchor) problems.push({ link, reason: "auto-link", line: at });
				else if (!stem) problems.push({ link, reason: "vazio", line: at });
				else if (/[\\/]/.test(stem)) problems.push({ link, reason: "caminho", line: at });
				else if (FORBIDDEN_STEM.test(stem)) problems.push({ link, reason: "caractere", line: at });
				else if (fold(stem) === own) problems.push({ link, reason: "auto-link", line: at });
				else if (!ATTACHMENT.test(stem)) links.push({ link, stem, line: at });
			}
		});
	const distinct = new Set(links.map((l) => l.stem));
	if (distinct.size > MAX_LINK_TARGETS) {
		problems.push({ link: `${distinct.size} alvos distintos`, reason: "muitos_links" });
	}
	return { links, problems };
}

export function distinctStems(links: LinkRef[]): string[] {
	return [...new Set(links.map((l) => l.stem))];
}

// ---------------------------------------------------------------- `## Conexões`

export type ConnectionVerdict = "ok" | "bare" | "format";
export type Connection = { line: string; target: string; verdict: ConnectionVerdict };

const CONNECTION_SEPARATORS = " \t:—–-,;·|";
const CONNECTION_ITEM = /^[-*]\s+(.*)$/;
const CONNECTION_LINK = /^\[\[([^\]|]*)(?:\|([^\]]*))?\]\](.*)$/s;
const WORD = /[\p{L}\p{N}_]+/gu;

/** Itens da seção `## Conexões`. Uma linha indentada continua o item de cima. */
export function connectionItems(body: string): string[] {
	const items: string[] = [];
	let inside = false;
	for (const raw of stripCode(body).split("\n")) {
		if (/^#{1,2}\s/.test(raw)) {
			inside = /^##\s+Conexões\s*$/i.test(raw);
			continue;
		}
		if (!inside || !raw.trim()) continue;
		const match = CONNECTION_ITEM.exec(raw);
		if (match) items.push(match[1].trim());
		else if ((raw.startsWith(" ") || raw.startsWith("\t")) && items.length) items[items.length - 1] += ` ${raw.trim()}`;
	}
	return items;
}

function trimLeading(text: string, chars: string): string {
	let i = 0;
	while (i < text.length && chars.includes(text[i])) i++;
	return text.slice(i);
}

export function judgeConnection(item: string): Connection {
	const match = CONNECTION_LINK.exec(item);
	const target = match ? linkStem(match[1]) : "";
	if (!match || !target) return { line: item, target: "", verdict: "format" };
	let rest = trimLeading(match[3], CONNECTION_SEPARATORS);
	rest = rest.replace(/\[\[([^\]|]*)\|([^\]]*)\]\]/g, "$2").replace(/\[\[([^\]]*)\]\]/g, "$1");
	const words = rest.match(WORD) ?? [];
	const titleWords = new Set((target.match(WORD) ?? []).map(fold));
	if (words.length >= 3 && words.some((w) => !titleWords.has(fold(w)))) return { line: item, target, verdict: "ok" };
	return { line: item, target, verdict: "bare" };
}

export function parseConnections(body: string): Connection[] {
	return connectionItems(body).map(judgeConnection);
}

export type ConnectionProblem = { item: string | null; problem: "sem_contexto" | "formato" | "minimo" };

/**
 * Confere `## Conexões` de uma nota que a exige. O mínimo é 1 alvo distinto, fora a própria nota
 * e o MOC informado em `moc`. A existência do alvo vem depois, em `resolveTargets`.
 */
export function checkConnections(body: string, ownStem: string, moc: string | null): ConnectionProblem[] {
	const problems: ConnectionProblem[] = [];
	const counted = new Set<string>();
	for (const c of parseConnections(body)) {
		if (c.verdict === "format") problems.push({ item: c.line, problem: "formato" });
		else if (c.verdict === "bare") problems.push({ item: c.line, problem: "sem_contexto" });
		else if (fold(c.target) !== fold(ownStem) && (!moc || fold(c.target) !== fold(moc))) counted.add(fold(c.target));
	}
	if (counted.size < 1) problems.push({ item: null, problem: "minimo" });
	return problems;
}

// ---------------------------------------------------------------- aliases

export type AliasProblem = { alias: string; reason: "tamanho" | "caractere" | "repetido" | "igual_ao_stem" | "colisao"; path?: string };

const ALIAS_FORBIDDEN = /[[\]|#^,\r\n]/;

/** Formato dos aliases, sem rede. */
export function checkAliasFormat(aliases: string[] | undefined, ownStem: string): AliasProblem[] {
	if (!aliases) return [];
	const problems: AliasProblem[] = [];
	if (aliases.length > ALIAS_COUNT) problems.push({ alias: `${aliases.length} aliases`, reason: "tamanho" });
	const seen = new Set<string>();
	for (const alias of aliases) {
		const length = Array.from(alias).length;
		if (length < ALIAS_MIN || length > ALIAS_MAX) problems.push({ alias, reason: "tamanho" });
		else if (ALIAS_FORBIDDEN.test(alias)) problems.push({ alias, reason: "caractere" });
		else if (fold(alias) === fold(ownStem)) problems.push({ alias, reason: "igual_ao_stem" });
		else if (seen.has(fold(alias))) problems.push({ alias, reason: "repetido" });
		seen.add(fold(alias));
	}
	return problems;
}

// ---------------------------------------------------------------- resolução de alvos

export type SearchHit = { key: string; score: number };

export type LinkDeps = {
	head(): Promise<string>;
	/** `R2.head`: o arquivo existe no espelho R2? */
	exists(path: string): Promise<boolean>;
	/** Lê um arquivo do GitHub numa ref. Devolve null se não existe. */
	read(path: string, ref: string): Promise<string | null>;
	search(query: string): Promise<SearchHit[]>;
};

export type Suggestion = { path: string; link: string; score: number };
export type UnresolvedTarget = { target: string; suggestions: Suggestion[] };

export function stemOfPath(path: string): string {
	return (path.split("/").pop() ?? path).replace(/\.md$/, "");
}

function candidatePath(folder: string, stem: string): string {
	return folder ? `${folder}/${stem}.md` : `${stem}.md`;
}

/** Roda `work` sobre os itens, no máximo `limit` ao mesmo tempo. */
export async function pool<T, R>(items: T[], limit: number, work: (item: T) => Promise<R>): Promise<R[]> {
	const out: R[] = new Array(items.length);
	let next = 0;
	const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
		while (next < items.length) {
			const i = next++;
			out[i] = await work(items[i]);
		}
	});
	await Promise.all(runners);
	return out;
}

/** O stem existe em alguma pasta do vault, segundo o R2? */
async function existsInR2(deps: LinkDeps, stem: string): Promise<boolean> {
	for (const folder of LINK_FOLDERS) {
		if (await deps.exists(candidatePath(folder, stem))) return true;
	}
	return false;
}

/**
 * Devolve os alvos sem nota no vault. O R2 decide o caso comum. Cada miss, até `MAX_CONFIRMATIONS`
 * por chamada, confirma no GitHub, para cobrir o atraso do espelho. Passado o limite, o miss vale como pendente.
 */
export async function findUnresolved(deps: LinkDeps, stems: string[]): Promise<string[]> {
	const found = await pool(stems, HEAD_CONCURRENCY, (stem) => existsInR2(deps, stem));
	const misses = stems.filter((_, i) => !found[i]);
	if (!misses.length) return [];
	const ref = await deps.head();
	const unresolved: string[] = [];
	let confirmations = 0;
	for (const stem of misses) {
		if (confirmations >= MAX_CONFIRMATIONS) {
			unresolved.push(stem);
			continue;
		}
		confirmations++;
		let exists = false;
		for (const folder of CONFIRM_FOLDERS) {
			if ((await deps.read(candidatePath(folder, stem), ref)) !== null) {
				exists = true;
				break;
			}
		}
		if (!exists) unresolved.push(stem);
	}
	return unresolved;
}

/** Sugere alvos para os primeiros links quebrados. A busca só sugere. Ela não prova que o alvo existe. */
export async function suggestTargets(deps: LinkDeps, unresolved: string[]): Promise<UnresolvedTarget[]> {
	return Promise.all(
		unresolved.map(async (target, i) => {
			if (i >= MAX_SUGGESTED_TARGETS) return { target, suggestions: [] };
			try {
				const hits = await deps.search(target);
				const seen = new Set<string>();
				const suggestions = hits
					.filter((h) => CONFIRM_FOLDERS.some((f) => h.key.startsWith(`${f}/`)))
					.sort((a, b) => b.score - a.score)
					.filter((h) => !seen.has(h.key) && !!seen.add(h.key))
					.slice(0, MAX_SUGGESTIONS)
					.map((h) => ({ path: h.key, link: `[[${stemOfPath(h.key)}]]`, score: Number(h.score.toFixed(3)) }));
				return { target, suggestions };
			} catch (e) {
				console.error("sugestão de link: busca falhou", String(e));
				return { target, suggestions: [] };
			}
		}),
	);
}

/** Aliases cujo stem já existe no vault (colisão com o nome de outro arquivo). */
export async function findAliasCollisions(deps: LinkDeps, aliases: string[]): Promise<AliasProblem[]> {
	const found = await pool(aliases, HEAD_CONCURRENCY, async (alias) => {
		for (const folder of LINK_FOLDERS) {
			const path = candidatePath(folder, alias);
			if (await deps.exists(path)) return path;
		}
		return null;
	});
	return aliases.flatMap((alias, i) => (found[i] ? [{ alias, reason: "colisao" as const, path: found[i] as string }] : []));
}
