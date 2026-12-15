import { beforeEach, describe, expect, it, vi } from "vitest";
import { catalogMetadata } from "../src/catalog";
import { RefMovedError, type TreeChange } from "../src/github";
import { INDEX_PATH, parseManifestRows } from "../src/manifest";
import { Budget } from "../src/regenerate";
import { type CatalogObject, type RepairDeps, handleRepair, repairManifests } from "../src/repair";

const note = (type: string, title: string, extra = "") => `---\ntitle: ${title}\ntype: ${type}\ncreated: 2026-12-01\nprovenance: teste\n${extra}---\nResumo de ${title}.\n`;
const obj = (path: string, text: string): CatalogObject => ({ key: path, size: text.length, customMetadata: catalogMetadata(path, text, "c0") });

const INDEX = `# Índice

## Notes by type

| Type | Count | Files |
| --- | --- | --- |
| decision | 1 | by_type/decision.md |
| trap | 9 | by_type/trap.md |

## Notes by folder (orientation only)

| Folder | Count |
| --- | --- |
| 00_Inbox | 5 |
| 20_Permanent_Notes | 40 |
`;

class FakeRepair {
	files = new Map<string, string>();
	catalog: CatalogObject[] = [];
	reads: string[] = [];
	commits: { parent: string; changes: TreeChange[]; message: string }[] = [];
	moved = 0;
	budget = new Budget();

	constructor() {
		this.files.set(INDEX_PATH, INDEX);
		this.files.set("00_META/manifests/by_type/decision.md", "| Path | Title |\n| 20_Permanent_Notes/velha.md | x |\n");
		this.files.set("00_META/manifests/by_type/trap.md", "| Path | Title |\n");
		this.catalog = [
			obj("20_Permanent_Notes/t1.md", note("trap", "T1")),
			obj("20_Permanent_Notes/t2.md", note("trap", "T2")),
			obj("20_Permanent_Notes/p1.md", note("pattern", "P1")),
			obj("log.md", note("meta", "Log")),
			obj("00_Inbox/inbox.md", "- captura\n"),
			obj("20_Permanent_Notes/vazia.md", ""),
			obj("00_META/manifests/INDEX.md", "# x\n"),
		];
	}

	deps(): RepairDeps {
		return {
			budget: this.budget,
			listCatalog: async () => this.catalog,
			head: async () => "head0",
			read: async (path) => {
				this.reads.push(path);
				return this.files.get(path) ?? null;
			},
			commit: async (parent, changes, message) => {
				if (this.moved > 0) {
					this.moved--;
					throw new RefMovedError();
				}
				this.commits.push({ parent, changes, message });
				for (const c of changes) c.text === null ? this.files.delete(c.path) : this.files.set(c.path, c.text);
				return `commit${this.commits.length}`;
			},
		};
	}
}

describe("repairManifests", () => {
	let repo: FakeRepair;
	beforeEach(() => {
		repo = new FakeRepair();
		vi.spyOn(console, "warn").mockImplementation(() => {});
	});

	it("com ?type= grava só o shard do tipo e o INDEX, lendo só os shards desse tipo", async () => {
		const res = await repairManifests(repo.deps(), { type: "trap" });
		expect(res).toMatchObject({ status: "committed", commit: "commit1" });
		expect(repo.reads).toEqual([INDEX_PATH, "00_META/manifests/by_type/trap.md"]);
		expect(repo.commits[0].changes.map((c) => c.path).sort()).toEqual([INDEX_PATH, "00_META/manifests/by_type/trap.md"]);
		expect(parseManifestRows(repo.files.get("00_META/manifests/by_type/trap.md") ?? "").map((r) => [r.path, r.title, r.provenance])).toEqual([
			["20_Permanent_Notes/t1.md", "T1", "teste"],
			["20_Permanent_Notes/t2.md", "T2", "teste"],
		]);
		expect(repo.files.get("00_META/manifests/by_type/decision.md")).toContain("velha.md");
	});

	it("recalcula as pastas pelo catálogo: sem 00_Inbox, sem arquivo vazio, sem manifests, com (root)", async () => {
		await repairManifests(repo.deps(), { type: "trap" });
		const index = repo.files.get(INDEX_PATH) ?? "";
		expect(index).toContain("| trap | 2 | by_type/trap.md |");
		expect(index).toContain("| (root) | 1 |");
		expect(index).toContain("| 20_Permanent_Notes | 3 |");
		expect(index).not.toContain("00_Inbox");
	});

	it("o segundo reparo não gera commit", async () => {
		await repairManifests(repo.deps(), { type: "trap" });
		const again = await repairManifests(repo.deps(), { type: "trap" });
		expect(again.status).toBe("unchanged");
		expect(repo.commits).toHaveLength(1);
	});

	it("tipo que sumiu do catálogo perde o shard e a linha do INDEX", async () => {
		await repairManifests(repo.deps(), { type: "decision" });
		expect(repo.files.has("00_META/manifests/by_type/decision.md")).toBe(false);
		expect(repo.files.get(INDEX_PATH)).not.toContain("| decision |");
	});

	it("sem ?type= repara todos os tipos, inclusive os que só o INDEX conhece", async () => {
		await repairManifests(repo.deps(), {});
		expect(repo.commits).toHaveLength(1);
		const index = repo.files.get(INDEX_PATH) ?? "";
		for (const t of ["trap", "pattern", "meta"]) expect(index).toContain(`| ${t} | `);
		expect(index).not.toContain("| decision |");
		expect(repo.files.has("00_META/manifests/by_type/pattern.md")).toBe(true);
	});

	it("tenta de novo quando o ref anda", async () => {
		repo.moved = 1;
		const res = await repairManifests(repo.deps(), { type: "trap" });
		expect(res.status).toBe("committed");
	});
});

describe("handleRepair", () => {
	const env = { REPAIR_TOKEN: "segredo-do-reparo" } as Env;
	const req = (auth: string | null, query = "") =>
		new Request(`https://x/repair/manifests${query}`, { method: "POST", headers: auth ? { Authorization: auth } : {} });
	let repo: FakeRepair;
	beforeEach(() => {
		repo = new FakeRepair();
		vi.spyOn(console, "warn").mockImplementation(() => {});
	});

	it.each([[null], ["Bearer errado"], ["Bearer segredo-do-reparo-extra"], ["segredo-do-reparo"], ["Bearer "]])("recusa o cabeçalho %j com 401", async (auth) => {
		const res = await handleRepair(req(auth), env, repo.deps());
		expect(res.status).toBe(401);
		expect(repo.commits).toHaveLength(0);
	});

	it("sem REPAIR_TOKEN configurado, recusa até o cabeçalho vazio", async () => {
		const res = await handleRepair(req("Bearer "), {} as Env, repo.deps());
		expect(res.status).toBe(401);
	});

	it("com o token certo repara o tipo de ?type= e devolve JSON", async () => {
		const res = await handleRepair(req("Bearer segredo-do-reparo", "?type=trap"), env, repo.deps());
		expect(res.status).toBe(200);
		expect(await res.json()).toMatchObject({ status: "committed", type: "trap", commit: "commit1" });
		expect(repo.commits[0].changes.some((c) => c.path.endsWith("trap.md"))).toBe(true);
	});

	it("aceita o tipo com barra, como article/book/paper", async () => {
		repo.catalog.push(obj("20_Permanent_Notes/a.md", note("article/book/paper", "A")));
		const res = await handleRepair(req("Bearer segredo-do-reparo", `?type=${encodeURIComponent("article/book/paper")}`), env, repo.deps());
		expect(await res.json()).toMatchObject({ status: "committed" });
		expect(repo.files.has("00_META/manifests/by_type/article-book-paper.md")).toBe(true);
	});
});
