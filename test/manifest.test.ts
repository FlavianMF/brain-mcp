import { describe, expect, it } from "vitest";
import type { CatalogRow } from "../src/catalog";
import {
	SHARD_THRESHOLD,
	isShardOf,
	parseManifestRows,
	planManifestChanges,
	planManifestUpdate,
	renderTable,
	semesterKey,
	shardRows,
	setTypeRow,
} from "../src/manifest";

const row = (path: string, created = "2026-12-01"): CatalogRow => ({
	path,
	title: path,
	tags: "t",
	created,
	provenance: "p",
	confidence: "low",
	seen_in: "",
	summary: "resumo | com pipe",
});

const INDEX = `# Índice

## Notes by type

| Type | Count | Files |
| --- | --- | --- |
| decision | 1 | by_type/decision.md |
| project | 2 | by_type/project.md |

## Notes by folder (orientation only)

| Folder | Count |
| --- | --- |
| 20_Permanent_Notes | 5 |
| 40_Projects | 2 |
`;

describe("renderTable e parseManifestRows", () => {
	it("faz o ida e volta e troca o pipe", () => {
		const text = renderTable([row("a.md")]);
		expect(text).toContain("resumo ¦ com pipe");
		expect(parseManifestRows(text)).toEqual([{ ...row("a.md"), summary: "resumo ¦ com pipe" }]);
	});
});

describe("shardRows", () => {
	it("mantém um shard até o limite", () => {
		const rows = Array.from({ length: SHARD_THRESHOLD }, (_, i) => row(`${i}.md`));
		expect([...shardRows(rows).keys()]).toEqual([""]);
	});

	it("reparte por semestre, do mais novo ao mais antigo, e em blocos", () => {
		const rows = [
			...Array.from({ length: 100 }, (_, i) => row(`a${i}.md`, "2026-02-01")),
			...Array.from({ length: 160 }, (_, i) => row(`b${i}.md`, "2026-09-01")),
			row("c.md", "sem data"),
		];
		const shards = shardRows(rows);
		expect([...shards.keys()]).toEqual(["unknown", "2026H2", "2026H2-2", "2026H1"]);
		expect(shards.get("2026H2")?.length).toBe(SHARD_THRESHOLD);
		expect(shards.get("2026H2-2")?.length).toBe(10);
	});

	it("semesterKey", () => {
		expect(semesterKey("2026-06-30")).toBe("2026H1");
		expect(semesterKey("2026-07-01")).toBe("2026H2");
		expect(semesterKey("2026-xx-01")).toBe("unknown");
	});
});

describe("isShardOf", () => {
	it("casa só o tipo exato", () => {
		expect(isShardOf("trap", "trap.md")).toBe(true);
		expect(isShardOf("trap", "trap_2026H1.md")).toBe(true);
		expect(isShardOf("trap", "trap_2026H2-3.md")).toBe(true);
		expect(isShardOf("article", "article-book-paper.md")).toBe(false);
		expect(isShardOf("Article/Book", "article-book.md")).toBe(true);
	});
});

describe("planManifestUpdate", () => {
	it("insere a linha em ordem de caminho e atualiza o INDEX", () => {
		const existing = { "project.md": renderTable([row("40_Projects/a.md"), row("40_Projects/z.md")]) };
		const plan = planManifestUpdate({ type: "project", row: row("40_Projects/m.md"), existing, indexText: INDEX });
		const shard = plan.writes.get("00_META/manifests/by_type/project.md") ?? "";
		expect(parseManifestRows(shard).map((r) => r.path)).toEqual(["40_Projects/a.md", "40_Projects/m.md", "40_Projects/z.md"]);
		const index = plan.writes.get("00_META/manifests/INDEX.md") ?? "";
		expect(index).toContain("| project | 3 | by_type/project.md |");
		expect(index).toContain("| 40_Projects | 3 |");
		expect(plan.deletes).toEqual([]);
	});

	it("cria o shard e as linhas do INDEX para um tipo novo, em ordem", () => {
		const plan = planManifestUpdate({ type: "concept", row: row("20_Permanent_Notes/x.md"), existing: {}, indexText: INDEX });
		const index = plan.writes.get("00_META/manifests/INDEX.md") ?? "";
		expect(index.indexOf("| concept | 1 |")).toBeLessThan(index.indexOf("| decision | 1 |"));
		expect(index).toContain("| 20_Permanent_Notes | 6 |");
		expect(plan.writes.has("00_META/manifests/by_type/concept.md")).toBe(true);
	});

	it("reparte o tipo ao passar do limite e apaga o shard antigo", () => {
		const rows = Array.from({ length: SHARD_THRESHOLD }, (_, i) => row(`20_Permanent_Notes/n${String(i).padStart(3, "0")}.md`, "2026-03-01"));
		const plan = planManifestUpdate({
			type: "trap",
			row: row("20_Permanent_Notes/zzz.md", "2026-11-01"),
			existing: { "trap.md": renderTable(rows) },
			indexText: null,
		});
		expect(plan.deletes).toEqual(["00_META/manifests/by_type/trap.md"]);
		expect([...plan.writes.keys()].sort()).toEqual([
			"00_META/manifests/by_type/trap_2026H1.md",
			"00_META/manifests/by_type/trap_2026H2.md",
		]);
	});

	it("não grava o shard que não mudou", () => {
		const text = renderTable([row("a.md")]);
		const plan = planManifestUpdate({ type: "x", row: row("a.md"), existing: { "x.md": text }, indexText: null });
		expect(plan.writes.size).toBe(0);
	});
});

describe("setTypeRow", () => {
	it("deixa o texto igual se o formato é desconhecido", () => {
		expect(setTypeRow("outro formato", "a", 1, ["by_type/a.md"])).toBe("outro formato");
	});
});

describe("planManifestChanges", () => {
	const PROJECT_DIR = "00_META/manifests/by_type/project.md";
	const INDEX_FILE = "00_META/manifests/INDEX.md";
	const shardOf = (rows: CatalogRow[]) => ({ project: { "project.md": renderTable(rows) } });

	it("nota nova: insere a linha e soma 1 no tipo e na pasta", () => {
		const plan = planManifestChanges({
			changes: [{ path: "40_Projects/m.md", oldType: null, next: { type: "project", row: row("40_Projects/m.md") } }],
			existing: shardOf([row("40_Projects/a.md"), row("40_Projects/z.md")]),
			indexText: INDEX,
		});
		expect(parseManifestRows(plan.writes.get(PROJECT_DIR) ?? "").map((r) => r.path)).toEqual([
			"40_Projects/a.md",
			"40_Projects/m.md",
			"40_Projects/z.md",
		]);
		const index = plan.writes.get(INDEX_FILE) ?? "";
		expect(index).toContain("| project | 3 | by_type/project.md |");
		expect(index).toContain("| 40_Projects | 3 |");
	});

	it("nota editada: troca a linha e deixa o INDEX igual", () => {
		const edited = { ...row("40_Projects/a.md"), title: "Novo título" };
		const plan = planManifestChanges({
			changes: [{ path: "40_Projects/a.md", oldType: "project", next: { type: "project", row: edited } }],
			existing: shardOf([row("40_Projects/a.md"), row("40_Projects/z.md")]),
			indexText: INDEX,
		});
		expect(plan.writes.get(PROJECT_DIR)).toContain("Novo título");
		expect(plan.writes.has(INDEX_FILE)).toBe(false);
	});

	it("nota removida: tira a linha e subtrai 1 do tipo e da pasta", () => {
		const plan = planManifestChanges({
			changes: [{ path: "40_Projects/a.md", oldType: "project", next: null }],
			existing: shardOf([row("40_Projects/a.md"), row("40_Projects/z.md")]),
			indexText: INDEX,
		});
		expect(parseManifestRows(plan.writes.get(PROJECT_DIR) ?? "").map((r) => r.path)).toEqual(["40_Projects/z.md"]);
		const index = plan.writes.get(INDEX_FILE) ?? "";
		expect(index).toContain("| project | 1 | by_type/project.md |");
		expect(index).toContain("| 40_Projects | 1 |");
	});

	it("a última nota do tipo apaga o shard e a linha do tipo no INDEX", () => {
		const plan = planManifestChanges({
			changes: [{ path: "20_Permanent_Notes/d.md", oldType: "decision", next: null }],
			existing: { decision: { "decision.md": renderTable([row("20_Permanent_Notes/d.md")]) } },
			indexText: INDEX,
		});
		expect(plan.deletes).toEqual(["00_META/manifests/by_type/decision.md"]);
		const index = plan.writes.get(INDEX_FILE) ?? "";
		expect(index).not.toContain("| decision |");
		expect(index).toContain("| 20_Permanent_Notes | 4 |");
	});

	it("troca de tipo: a linha sai do tipo antigo e entra no novo, com a pasta igual", () => {
		const plan = planManifestChanges({
			changes: [{ path: "20_Permanent_Notes/d.md", oldType: "decision", next: { type: "project", row: row("20_Permanent_Notes/d.md") } }],
			existing: { ...shardOf([row("40_Projects/a.md")]), decision: { "decision.md": renderTable([row("20_Permanent_Notes/d.md")]) } },
			indexText: INDEX,
		});
		expect(plan.deletes).toEqual(["00_META/manifests/by_type/decision.md"]);
		const index = plan.writes.get(INDEX_FILE) ?? "";
		expect(index).toContain("| project | 2 | by_type/project.md |");
		expect(index).not.toContain("| decision |");
		expect(index).toContain("| 20_Permanent_Notes | 5 |");
	});

	it("renomeação entre pastas move a contagem da pasta", () => {
		const plan = planManifestChanges({
			changes: [
				{ path: "40_Projects/a.md", oldType: "project", next: null },
				{ path: "20_Permanent_Notes/a.md", oldType: null, next: { type: "project", row: row("20_Permanent_Notes/a.md") } },
			],
			existing: shardOf([row("40_Projects/a.md"), row("40_Projects/z.md")]),
			indexText: INDEX,
		});
		const index = plan.writes.get(INDEX_FILE) ?? "";
		expect(index).toContain("| project | 2 | by_type/project.md |");
		expect(index).toContain("| 40_Projects | 1 |");
		expect(index).toContain("| 20_Permanent_Notes | 6 |");
	});

	it("arquivo na raiz conta em (root), antes das pastas", () => {
		const plan = planManifestChanges({
			changes: [{ path: "log.md", oldType: null, next: { type: "project", row: row("log.md") } }],
			existing: shardOf([]),
			indexText: INDEX,
		});
		const index = plan.writes.get(INDEX_FILE) ?? "";
		expect(index.indexOf("| (root) | 1 |")).toBeLessThan(index.indexOf("| 20_Permanent_Notes |"));
	});

	it("sem INDEX, grava só os shards", () => {
		const plan = planManifestChanges({
			changes: [{ path: "a.md", oldType: null, next: { type: "x", row: row("a.md") } }],
			existing: {},
			indexText: null,
		});
		expect([...plan.writes.keys()]).toEqual(["00_META/manifests/by_type/x.md"]);
	});
});
