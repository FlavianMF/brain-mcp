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
};

/** O que mudou numa nota. `oldType` é o tipo que o catálogo guardava (null se a nota era nova). `next` é null na remoção. */
export type NoteChange = {
	path: string;
	oldType: string | null;
	next: { type: string; row: CatalogRow } | null;
};

/** Planeja os shards de um tipo. Devolve os arquivos que o INDEX lista. Grava só o que mudou e apaga os que sobram. */
function planType(
	type: string,
	rows: CatalogRow[],
	existing: Record<string, string>,
	writes: Map<string, string>,
	deletes: string[],
): string[] {
	const files: string[] = [];
	if (rows.length) {
		for (const [suffix, list] of shardRows(rows)) {
			const name = shardFileName(type, suffix);
			files.push(`by_type/${name}`);
			const text = renderTable(list);
			if (existing[name] !== text) writes.set(`${BY_TYPE_DIR}/${name}`, text);
		}
	}
	const keep = new Set(files.map((f) => f.slice("by_type/".length)));
	for (const name of Object.keys(existing)) if (!keep.has(name)) deletes.push(`${BY_TYPE_DIR}/${name}`);
	return files;
}

/** A pasta de topo de um caminho, ou `(root)` para arquivo na raiz. */
export const folderOf = (path: string) => (path.includes("/") ? path.split("/")[0] : "(root)");

/**
 * Calcula os arquivos de manifest que mudam com um conjunto de notas.
 * `existing` traz os shards atuais de cada tipo afetado (tipo → nome do arquivo → texto) e `indexText` o `INDEX.md`.
 * As contagens do `INDEX.md` andam ±1 por linha que entra ou sai. Nunca relê os outros shards.
 */
export function planManifestChanges(opts: {
	changes: NoteChange[];
	existing: Record<string, Record<string, string>>;
	indexText: string | null;
}): ManifestPlan {
	const touched = new Set(opts.changes.map((c) => c.path));
	const types = new Set<string>();
	for (const c of opts.changes) {
		if (c.oldType !== null) types.add(c.oldType);
		if (c.next) types.add(c.next.type);
	}

	const writes = new Map<string, string>();
	const deletes: string[] = [];
	const typeRows = new Map<string, { count: number; files: string[] }>();
	const folderDelta = new Map<string, number>();
	const bump = (path: string, by: number) => folderDelta.set(folderOf(path), (folderDelta.get(folderOf(path)) ?? 0) + by);

	for (const type of types) {
		const existing = opts.existing[type] ?? {};
		const before = Object.values(existing).flatMap(parseManifestRows);
		const rows = before.filter((r) => !touched.has(r.path));
		for (const r of before) if (touched.has(r.path)) bump(r.path, -1);
		for (const c of opts.changes) {
			if (c.next?.type !== type) continue;
			rows.push(c.next.row);
			bump(c.path, 1);
		}
		rows.sort(byPath);

		const files = planType(type, rows, existing, writes, deletes);
		typeRows.set(type, { count: rows.length, files });
	}

	if (opts.indexText !== null) {
		let index = opts.indexText;
		for (const [type, { count, files }] of typeRows) index = setTypeRow(index, type, count, files);
		for (const [folder, delta] of folderDelta) index = addToFolder(index, folder, delta);
		if (index !== opts.indexText) writes.set(INDEX_PATH, index);
	}
	return { writes, deletes };
}

/** Uma nota nova entra no catálogo. Atalho de `planManifestChanges` para o `create_note`. */
export function planManifestUpdate(opts: {
	type: string;
	row: CatalogRow;
	existing: Record<string, string>;
	indexText: string | null;
}): ManifestPlan {
	return planManifestChanges({
		changes: [{ path: opts.row.path, oldType: opts.type, next: { type: opts.type, row: opts.row } }],
		existing: { [opts.type]: opts.existing },
		indexText: opts.indexText,
	});
}

/** Os arquivos de shard que o `INDEX.md` lista para o tipo (nomes em `by_type/`). Vazio se o tipo não consta. */
export function indexShardFiles(indexText: string, type: string): string[] {
	const line = indexText.split("\n").find((l) => l.startsWith(`| ${type} | `));
	const cell = line?.split("|")[3]?.trim() ?? "";
	return cell
		.split(",")
		.map((f) => f.trim().replace(/^by_type\//, ""))
		.filter(Boolean);
}

/** Linhas da tabela que começa em `header`: `[primeira linha de dados, fim)`. Null se a tabela não existe. */
function tableRange(lines: string[], header: string): [number, number] | null {
	const start = lines.findIndex((l) => l === header);
	if (start < 0) return null;
	const end = lines.findIndex((l, i) => i > start + 1 && !l.startsWith("| "));
	return [start + 2, end < 0 ? lines.length : end];
}

/** Insere, troca ou apaga (contagem 0) uma linha da tabela, mantendo a ordem pela primeira coluna. */
function upsertRow(lines: string[], range: [number, number], key: string, row: string | null): void {
	const [from, to] = range;
	const at = lines.findIndex((l, i) => i >= from && i < to && l.startsWith(`| ${key} | `));
	if (at >= 0) {
		if (row === null) lines.splice(at, 1);
		else lines[at] = row;
		return;
	}
	if (row === null) return;
	let pos = to;
	for (let i = from; i < to; i++) {
		if ((lines[i].split("|")[1] ?? "").trim() > key) {
			pos = i;
			break;
		}
	}
	lines.splice(pos, 0, row);
}

/** Troca a contagem e os arquivos do tipo no `INDEX.md`. Contagem 0 apaga a linha. */
export function setTypeRow(text: string, type: string, count: number, files: string[]): string {
	const lines = text.split("\n");
	const range = tableRange(lines, "| Type | Count | Files |");
	if (!range || !tableRange(lines, "| Folder | Count |")) return text; // formato desconhecido: não mexa
	upsertRow(lines, range, type, count > 0 ? `| ${type} | ${count} | ${files.join(", ")} |` : null);
	return lines.join("\n");
}

/** Soma `delta` à contagem da pasta no `INDEX.md`. Contagem 0 apaga a linha. */
export function addToFolder(text: string, folder: string, delta: number): string {
	const lines = text.split("\n");
	const range = tableRange(lines, "| Folder | Count |");
	if (!range || delta === 0) return text;
	const current = lines.find((l, i) => i >= range[0] && i < range[1] && l.startsWith(`| ${folder} | `));
	const n = Number(current?.split("|")[2]?.trim() ?? "0") + delta;
	upsertRow(lines, range, folder, n > 0 ? `| ${folder} | ${n} |` : null);
	return lines.join("\n");
}

/** Troca a tabela de pastas inteira pelas contagens dadas. Contagem 0 não entra. */
export function setFolderCounts(text: string, counts: Map<string, number>): string {
	const lines = text.split("\n");
	const range = tableRange(lines, "| Folder | Count |");
	if (!range) return text;
	const rows = [...counts]
		.filter(([, n]) => n > 0)
		.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
		.map(([folder, n]) => `| ${folder} | ${n} |`);
	lines.splice(range[0], range[1] - range[0], ...rows);
	return lines.join("\n");
}

/**
 * Plano de reparo: as linhas de cada tipo vêm inteiras do catálogo, e as pastas são recontadas.
 * Um tipo com lista vazia perde os shards e a linha do INDEX.
 */
export function planManifestRepair(opts: {
	rowsByType: Map<string, CatalogRow[]>;
	existing: Record<string, Record<string, string>>;
	indexText: string | null;
	folderCounts: Map<string, number>;
}): ManifestPlan {
	const writes = new Map<string, string>();
	const deletes: string[] = [];
	const typeRows = new Map<string, { count: number; files: string[] }>();
	for (const [type, unsorted] of opts.rowsByType) {
		const rows = [...unsorted].sort(byPath);
		typeRows.set(type, { count: rows.length, files: planType(type, rows, opts.existing[type] ?? {}, writes, deletes) });
	}
	if (opts.indexText !== null) {
		let index = opts.indexText;
		for (const [type, { count, files }] of typeRows) index = setTypeRow(index, type, count, files);
		index = setFolderCounts(index, opts.folderCounts);
		if (index !== opts.indexText) writes.set(INDEX_PATH, index);
	}
	return { writes, deletes };
}

/** Os tipos que o `INDEX.md` lista. */
export function indexTypes(indexText: string): string[] {
	const lines = indexText.split("\n");
	const range = tableRange(lines, "| Type | Count | Files |");
	if (!range) return [];
	return lines.slice(range[0], range[1]).map((l) => (l.split("|")[1] ?? "").trim()).filter(Boolean);
}
