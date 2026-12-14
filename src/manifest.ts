// Shards de `00_META/manifests/by_type/` e o `INDEX.md`. Módulo puro.
// Reproduz `generate_manifests.py` (`shard_rows`, `render_table`, `read_manifest_rows`).
// O `create_note` reescreve só o tipo afetado e o `INDEX.md`, no mesmo commit da nota.
import type { CatalogRow } from "./catalog";

export const MANIFEST_DIR = "00_META/manifests";
export const BY_TYPE_DIR = `${MANIFEST_DIR}/by_type`;
export const INDEX_PATH = `${MANIFEST_DIR}/INDEX.md`;
export const SHARD_THRESHOLD = 150;
const PIPE_REPLACEMENT = "¦"; // consumidores `awk -F'|'` quebram em todo pipe
const COLUMNS = ["path", "title", "tags", "created", "provenance", "confidence", "seen_in", "summary"] as const;
const SHARD_SUFFIX = /_(?:\d{4}H[12]|unknown)(?:-\d+)?$/;

export function escapeCell(text: string): string {
	return text.replace(/\|/g, PIPE_REPLACEMENT).split(/\s+/).filter(Boolean).join(" ");
}

export function sanitizeTypeName(type: string): string {
	const safe = type.trim().toLowerCase().replace(/[ /\\]/g, "-");
	return safe || "unclassified";
}

export function semesterKey(created: string): string {
	if (created.length >= 7 && created[4] === "-") {
		const month = Number(created.slice(5, 7));
		if (!/^\d{2}$/.test(created.slice(5, 7)) || Number.isNaN(month)) return "unknown";
		return `${created.slice(0, 4)}${month <= 6 ? "H1" : "H2"}`;
	}
	return "unknown";
}

/** Os shards de um tipo, na ordem em que o Python os escreve. A chave vazia é o shard único. */
export function shardRows(rows: CatalogRow[]): Map<string, CatalogRow[]> {
	if (rows.length <= SHARD_THRESHOLD) return new Map([["", rows]]);
	const bySemester = new Map<string, CatalogRow[]>();
	for (const row of rows) {
		const key = semesterKey(row.created);
		bySemester.set(key, [...(bySemester.get(key) ?? []), row]);
	}
	const shards = new Map<string, CatalogRow[]>();
	for (const key of [...bySemester.keys()].sort().reverse()) {
		const list = bySemester.get(key) as CatalogRow[];
		if (list.length <= SHARD_THRESHOLD) {
			shards.set(key, list);
			continue;
		}
		for (let i = 0; i < list.length; i += SHARD_THRESHOLD) {
			const n = i / SHARD_THRESHOLD + 1;
			shards.set(n === 1 ? key : `${key}-${n}`, list.slice(i, i + SHARD_THRESHOLD));
		}
	}
	return shards;
}

export function renderTable(rows: CatalogRow[]): string {
	const lines = [
		"| Path | Title | Tags | Created | Provenance | Confidence | Seen in | Summary |",
		"| --- | --- | --- | --- | --- | --- | --- | --- |",
	];
	for (const r of rows) {
		lines.push(`| ${COLUMNS.map((c) => escapeCell(r[c])).join(" | ")} |`);
	}
	return `${lines.join("\n")}\n`;
}

/** Inverso de `renderTable`: as linhas de um shard. */
export function parseManifestRows(text: string): CatalogRow[] {
	const rows: CatalogRow[] = [];
	for (const line of text.split("\n")) {
		if (!line.startsWith("| ")) continue;
		const cells = line.split("|").slice(1, -1).map((c) => c.trim());
		if (cells.length !== COLUMNS.length || cells[0] === "" || cells[0] === "Path" || /^-+$/.test(cells[0])) continue;
		rows.push(Object.fromEntries(COLUMNS.map((c, i) => [c, cells[i]])) as CatalogRow);
	}
	return rows;
}

export function shardFileName(type: string, suffix: string): string {
	const safe = sanitizeTypeName(type);
	return suffix === "" ? `${safe}.md` : `${safe}_${suffix}.md`;
}

/** O arquivo de `by_type/` pertence a este tipo? `trap_2026H1.md` pertence a `trap`, `trap-x.md` não. */
export function isShardOf(type: string, fileName: string): boolean {
	if (!fileName.endsWith(".md")) return false;
	return fileName.slice(0, -3).replace(SHARD_SUFFIX, "") === sanitizeTypeName(type);
}

const byPath = (a: CatalogRow, b: CatalogRow) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0);

export type ManifestPlan = {
	/** Caminhos completos no repo com o texto novo. Só entram os arquivos que mudaram. */
	writes: Map<string, string>;
	/** Caminhos de shards que deixam de existir (o tipo passou do limite e foi repartido). */
	deletes: string[];
	rowCount: number;
};

/**
 * Calcula os arquivos de manifest que mudam ao entrar uma nota.
 * `existing` traz os shards atuais do tipo (nome do arquivo → texto) e `indexText` o `INDEX.md`.
 */
export function planManifestUpdate(opts: {
	type: string;
	row: CatalogRow;
	existing: Record<string, string>;
	indexText: string | null;
}): ManifestPlan {
	const rows = Object.values(opts.existing).flatMap(parseManifestRows).filter((r) => r.path !== opts.row.path);
	rows.push(opts.row);
	rows.sort(byPath);

	const writes = new Map<string, string>();
	const shardFiles: string[] = [];
	for (const [suffix, list] of shardRows(rows)) {
		const name = shardFileName(opts.type, suffix);
		shardFiles.push(`by_type/${name}`);
		const text = renderTable(list);
		if (opts.existing[name] !== text) writes.set(`${BY_TYPE_DIR}/${name}`, text);
	}
	const keep = new Set(shardFiles.map((f) => f.slice("by_type/".length)));
	const deletes = Object.keys(opts.existing)
		.filter((name) => !keep.has(name))
		.map((name) => `${BY_TYPE_DIR}/${name}`);

	if (opts.indexText !== null) {
		const index = updateIndex(opts.indexText, opts.type, rows.length, shardFiles, opts.row.path.split("/")[0]);
		if (index !== opts.indexText) writes.set(INDEX_PATH, index);
	}
	return { writes, deletes, rowCount: rows.length };
}

/** Atualiza a contagem e os arquivos do tipo, e a contagem da pasta, no `INDEX.md`. */
export function updateIndex(text: string, type: string, count: number, files: string[], folder: string): string {
	const lines = text.split("\n");
	const typeRow = `| ${type} | ${count} | ${files.join(", ")} |`;
	const typeStart = lines.findIndex((l) => l === "| Type | Count | Files |");
	const folderStart = lines.findIndex((l) => l === "| Folder | Count |");
	if (typeStart < 0 || folderStart < 0) return text; // formato desconhecido: não mexa

	const sameType = (l: string) => l.startsWith(`| ${type} | `);
	const typeEnd = lines.findIndex((l, i) => i > typeStart + 1 && !l.startsWith("| "));
	const existingType = lines.findIndex((l, i) => i > typeStart + 1 && i < typeEnd && sameType(l));
	if (existingType >= 0) {
		lines[existingType] = typeRow;
	} else {
		let at = typeEnd;
		for (let i = typeStart + 2; i < typeEnd; i++) {
			if ((lines[i].split("|")[1] ?? "").trim() > type) {
				at = i;
				break;
			}
		}
		lines.splice(at, 0, typeRow);
	}

	const start = lines.findIndex((l) => l === "| Folder | Count |");
	const end = lines.findIndex((l, i) => i > start + 1 && !l.startsWith("| "));
	const stop = end < 0 ? lines.length : end;
	const prefix = `| ${folder} | `;
	const at = lines.findIndex((l, i) => i > start + 1 && i < stop && l.startsWith(prefix));
	if (at >= 0) {
		const n = Number(lines[at].split("|")[2]?.trim() ?? "0") + 1;
		lines[at] = `| ${folder} | ${n} |`;
	} else {
		let pos = stop;
		for (let i = start + 2; i < stop; i++) {
			if ((lines[i].split("|")[1] ?? "").trim() > folder) {
				pos = i;
				break;
			}
		}
		lines.splice(pos, 0, `| ${folder} | 1 |`);
	}
	return lines.join("\n");
}
