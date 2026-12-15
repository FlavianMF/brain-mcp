// Frontmatter plano, resumo e metadados de catálogo de uma nota. Módulo puro, sem imports.
// O `scripts/bulk-sync.mjs` importa este arquivo direto (Node 22 remove os tipos), então não
// use sintaxe que o Node não apaga (enum, namespace) nem importe outro módulo daqui.
// Reproduz `lib/frontmatter.py` e `generate_manifests.py` do vault. O teste de paridade confere.

export type FlatValue = string | string[];
export type FlatFrontmatter = Record<string, FlatValue>;

const SUMMARY_MAX_CHARS = 160;
const WIKILINK = /\[\[([^\]|]*)(?:\|([^\]]*))?\]\]/g;
const MD_LINK = /\[([^\]]*)\]\([^)]*\)/g;
const MD_EMPHASIS = /(\*\*|__|\*|`)/g;
const LIST_MARKER = /^\s*(?:[-*+]|\d+[.)])\s+/;
const NON_PROSE_PREFIXES = ["#", ">", "|", "![[", "<!--", "[←", "---"];
// Python `str.splitlines()` quebra nestes separadores.
const LINE_BREAK = new RegExp("\\r\\n|[\\n\\r\\v\\f\\x1c-\\x1e\\x85\\u2028\\u2029]");

/** Separa o bloco de frontmatter do corpo. `lines` é null se a nota não tem frontmatter. */
export function splitFrontmatter(text: string): { lines: string[] | null; body: string } {
	if (!(text.startsWith("---\n") || text.startsWith("---\r\n"))) return { lines: null, body: text };
	const all = text.match(/[^\n]*\n|[^\n]+$/g) ?? [];
	for (let i = 1; i < all.length; i++) {
		if (all[i].trim() === "---") return { lines: all.slice(1, i), body: all.slice(i + 1).join("") };
	}
	return { lines: null, body: text };
}

/** Lê `chave: valor` e `chave: [a, b]`. O vault não usa YAML aninhado. */
export function parseFlatFrontmatter(lines: string[]): FlatFrontmatter {
	const data: FlatFrontmatter = {};
	for (const raw of lines) {
		const line = raw.replace(/\n$/, "").replace(/\r$/, "");
		const colon = line.indexOf(":");
		if (!line.trim() || colon < 0) continue;
		const key = line.slice(0, colon).trim();
		const value = line.slice(colon + 1).trim();
		if (value.startsWith("[") && value.endsWith("]")) {
			const inner = value.slice(1, -1).trim();
			data[key] = inner ? inner.split(",").map((s) => s.trim()) : [];
		} else {
			data[key] = value;
		}
	}
	return data;
}

export function readNote(text: string): { data: FlatFrontmatter; body: string } {
	const { lines, body } = splitFrontmatter(text);
	return { data: lines ? parseFlatFrontmatter(lines) : {}, body };
}

const chars = (s: string) => Array.from(s);

function truncate(text: string, limit: number): string {
	const all = chars(text);
	if (all.length <= limit) return text;
	const head = all.slice(0, limit - 1).join("");
	const space = head.lastIndexOf(" ");
	const cut = (space < 0 ? head : head.slice(0, space)).replace(/[ ,;:.]+$/, "");
	return `${cut || head}…`;
}

function stripMarkdown(text: string): string {
	const plain = text
		.replace(WIKILINK, (_m, a: string, b?: string) => b || a)
		.replace(MD_LINK, "$1")
		.replace(MD_EMPHASIS, "");
	return plain.split(/\s+/).filter(Boolean).join(" ");
}

/** Primeiro parágrafo em prosa do corpo, sem Markdown, com até 160 caracteres. */
export function extractSummary(body: string): string {
	const paragraph: string[] = [];
	let firstItem = "";
	let inFence = false;
	for (const raw of body.split(LINE_BREAK)) {
		const line = raw.trim();
		if (line.startsWith("```") || line.startsWith("~~~")) {
			inFence = !inFence;
			continue;
		}
		if (inFence) continue;
		if (!line) {
			if (paragraph.length) break;
			continue;
		}
		if (NON_PROSE_PREFIXES.some((p) => line.startsWith(p))) {
			if (paragraph.length) break;
			continue;
		}
		if (LIST_MARKER.test(line)) {
			if (paragraph.length) break;
			firstItem ||= line.replace(LIST_MARKER, "");
			continue;
		}
		paragraph.push(line);
	}
	const text = paragraph.length ? paragraph.join(" ") : firstItem;
	return truncate(stripMarkdown(text), SUMMARY_MAX_CHARS);
}

/** Título sem aspas externas. Vazio cai no nome do arquivo. */
export function cleanTitle(value: FlatValue | undefined, fallback: string): string {
	let title = String(Array.isArray(value) ? "" : (value ?? "")).trim();
	if (title.length >= 2 && title[0] === title[title.length - 1] && (title[0] === '"' || title[0] === "'")) {
		title = title.slice(1, -1).trim();
	}
	return title || fallback;
}

export function asListStr(value: FlatValue | undefined): string {
	if (Array.isArray(value)) return value.filter(Boolean).join(", ");
	return String(value ?? "");
}

export type CatalogRow = {
	path: string;
	title: string;
	tags: string;
	created: string;
	provenance: string;
	confidence: string;
	seen_in: string;
	summary: string;
};

/** O tipo da nota como o `generate_manifests.py` calcula. */
export function noteType(data: FlatFrontmatter): string {
	return String(Array.isArray(data.type) ? "" : (data.type ?? "")).trim() || "unclassified";
}

/** A linha de catálogo de uma nota. `path` é o caminho relativo no vault. */
export function catalogRow(path: string, text: string): { type: string; row: CatalogRow } {
	const { data, body } = readNote(text);
	const stem = (path.split("/").pop() ?? path).replace(/\.md$/, "");
	return {
		type: noteType(data),
		row: {
			path,
			title: cleanTitle(data.title, stem),
			tags: asListStr(data.tags),
			created: String(Array.isArray(data.created) ? "" : (data.created ?? "")),
			provenance: String(Array.isArray(data.provenance) ? "" : (data.provenance ?? "")),
			confidence: String(Array.isArray(data.confidence) ? "" : (data.confidence ?? "")),
			seen_in: asListStr(data.seen_in),
			summary: extractSummary(body),
		},
	};
}

// O R2 aceita 8192 bytes de metadados por objeto. Deixe folga para as chaves.
const METADATA_BUDGET = 6000;

/** `customMetadata` do R2 para uma nota: os campos do catálogo mais o commit. */
export function catalogMetadata(path: string, text: string, commit: string): Record<string, string> {
	const { type, row } = catalogRow(path, text);
	const { data } = readNote(text);
	const meta: Record<string, string> = {
		commit,
		title: row.title,
		type,
		tags: row.tags,
		created: row.created,
		confidence: row.confidence,
		status: String(Array.isArray(data.status) ? "" : (data.status ?? "")),
		summary: row.summary,
		provenance: row.provenance,
		seen_in: row.seen_in,
	};
	// Teto por campo. O resumo já tem 160 caracteres. Título e tags longos perdem o excedente.
	meta.title = truncate(meta.title, 400);
	meta.tags = truncate(meta.tags, 1000);
	meta.provenance = truncate(meta.provenance, 400);
	meta.seen_in = truncate(meta.seen_in, 1000);
	// O cabeçalho `x-amz-meta-*` do S3 só aceita ASCII. Os dois gravadores (webhook e bulk-sync) codificam igual.
	const encoded = Object.fromEntries(Object.entries(meta).map(([k, v]) => [k, encodeURIComponent(v)]));
	const size = () => Object.entries(encoded).reduce((n, [k, v]) => n + k.length + v.length, 0);
	// Acima do teto, os campos mais longos e menos úteis saem, um a um.
	for (const key of ["tags", "seen_in", "provenance"]) if (size() > METADATA_BUDGET) encoded[key] = "";
	return encoded;
}

/** Inverso de `catalogMetadata`: o valor legível de cada campo. */
export function decodeCatalogMetadata(meta: Record<string, string>): Record<string, string> {
	return Object.fromEntries(Object.entries(meta).map(([k, v]) => [k, decodeURIComponent(v)]));
}

/** A linha de catálogo e o tipo a partir do `customMetadata` de um objeto do R2. `path` é a chave do objeto. */
export function rowFromMetadata(path: string, meta: Record<string, string>): { type: string; row: CatalogRow } {
	const m = decodeCatalogMetadata(meta);
	return {
		type: m.type || "unclassified",
		row: {
			path,
			title: m.title ?? "",
			tags: m.tags ?? "",
			created: m.created ?? "",
			provenance: m.provenance ?? "",
			confidence: m.confidence ?? "",
			seen_in: m.seen_in ?? "",
			summary: m.summary ?? "",
		},
	};
}
