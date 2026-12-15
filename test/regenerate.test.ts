import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CatalogRow } from "../src/catalog";
import { RefMovedError, type TreeChange } from "../src/github";
import { INDEX_PATH, renderTable } from "../src/manifest";
import { Budget, GITHUB_CALL_LIMIT, type RegenDeps, regenerateManifests } from "../src/regenerate";

const row = (path: string, title = path): CatalogRow => ({
	path,
	title,
	tags: "t",
	created: "2026-12-01",
	provenance: "p",
	confidence: "low",
	seen_in: "",
	summary: "s",
});

const INDEX = `# Índice

## Notes by type

| Type | Count | Files |
| --- | --- | --- |
| pattern | 2 | by_type/pattern.md |
| trap | 1 | by_type/trap.md |

## Notes by folder (orientation only)

| Folder | Count |
| --- | --- |
| 20_Permanent_Notes | 3 |
`;

class FakeRepo {
	files = new Map<string, string>();
	reads: string[] = [];
	commits: { parent: string; changes: TreeChange[]; message: string }[] = [];
	moved = 0;
	headCalls = 0;
	budget = new Budget();

	constructor() {
		this.files.set(INDEX_PATH, INDEX);
		this.files.set("00_META/manifests/by_type/pattern.md", renderTable([row("20_Permanent_Notes/a.md"), row("20_Permanent_Notes/b.md")]));
		this.files.set("00_META/manifests/by_type/trap.md", renderTable([row("20_Permanent_Notes/t.md")]));
	}

	deps(): RegenDeps {
		return {
			budget: this.budget,
			head: async () => `head${++this.headCalls}`,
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
				return `commit${this.commits.length}`;
			},
		};
	}
}

const edited = { path: "20_Permanent_Notes/a.md", oldType: "pattern", next: { type: "pattern", row: row("20_Permanent_Notes/a.md", "Novo") } };
const AFTER = "abcdef0123456789";

describe("regenerateManifests", () => {
	let repo: FakeRepo;
	let warn: ReturnType<typeof vi.spyOn>;
	beforeEach(() => {
		repo = new FakeRepo();
		warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	});

	it("comita o shard mudado sobre o `after`, com a mensagem do spec", async () => {
		const res = await regenerateManifests(repo.deps(), { changes: [edited], after: AFTER });
		expect(res).toMatchObject({ status: "committed", commit: "commit1" });
		expect(repo.commits).toHaveLength(1);
		expect(repo.commits[0].parent).toBe(AFTER);
		expect(repo.commits[0].message).toBe("chore(manifests): regenerate 1 shards after abcdef0");
		expect(repo.commits[0].changes.map((c) => c.path)).toEqual(["00_META/manifests/by_type/pattern.md"]);
		expect(repo.headCalls).toBe(0);
	});

	it("lê só o INDEX e os shards do tipo afetado", async () => {
		await regenerateManifests(repo.deps(), { changes: [edited], after: AFTER });
		expect(repo.reads).toEqual([INDEX_PATH, "00_META/manifests/by_type/pattern.md"]);
	});

	it("não comita quando o resultado é igual ao arquivo atual", async () => {
		const same = { path: "20_Permanent_Notes/a.md", oldType: "pattern", next: { type: "pattern", row: row("20_Permanent_Notes/a.md") } };
		const res = await regenerateManifests(repo.deps(), { changes: [same], after: AFTER });
		expect(res.status).toBe("unchanged");
		expect(repo.commits).toHaveLength(0);
	});

	it("tipo novo cujo shard existe fora do INDEX: lê o arquivo e não o sobrescreve às cegas", async () => {
		repo.files.set("00_META/manifests/by_type/concept.md", renderTable([row("20_Permanent_Notes/c1.md")]));
		const add = { path: "20_Permanent_Notes/c2.md", oldType: null, next: { type: "concept", row: row("20_Permanent_Notes/c2.md") } };
		await regenerateManifests(repo.deps(), { changes: [add], after: AFTER });
		const shard = repo.commits[0].changes.find((c) => c.path.endsWith("concept.md"))?.text ?? "";
		expect(shard).toContain("c1.md");
		expect(shard).toContain("c2.md");
	});

	it("tenta de novo sobre o head quando o ref andou", async () => {
		repo.moved = 1;
		const res = await regenerateManifests(repo.deps(), { changes: [edited], after: AFTER });
		expect(res.status).toBe("committed");
		expect(repo.commits[0].parent).toBe("head1");
	});

	it("desiste depois de 3 tentativas e avisa", async () => {
		repo.moved = 3;
		const res = await regenerateManifests(repo.deps(), { changes: [edited], after: AFTER });
		expect(res.status).toBe("skipped");
		expect(warn).toHaveBeenCalled();
	});

	it("só tenta de novo se a próxima tentativa cabe nos 50", async () => {
		repo.moved = 1;
		repo.budget.spend(GITHUB_CALL_LIMIT - 12); // a tentativa 1 gasta 6 e deixa 6; a 2 gastaria 7 (head, INDEX, shard, commit)
		const res = await regenerateManifests(repo.deps(), { changes: [edited], after: AFTER });
		expect(res.status).toBe("skipped");
		expect(repo.headCalls).toBe(0);
		expect(warn).toHaveBeenCalled();
	});

	it("sem orçamento para a primeira tentativa, avisa e não comita", async () => {
		repo.budget.spend(GITHUB_CALL_LIMIT - 1);
		const res = await regenerateManifests(repo.deps(), { changes: [edited], after: AFTER });
		expect(res.status).toBe("skipped");
		expect(repo.commits).toHaveLength(0);
	});

	it("sem INDEX.md não regenera", async () => {
		repo.files.delete(INDEX_PATH);
		const res = await regenerateManifests(repo.deps(), { changes: [edited], after: AFTER });
		expect(res.status).toBe("skipped");
		expect(warn).toHaveBeenCalled();
	});

	it("conta as chamadas ao GitHub no orçamento", async () => {
		await regenerateManifests(repo.deps(), { changes: [edited], after: AFTER });
		expect(repo.budget.used).toBe(2 + 4); // INDEX + 1 shard + commit (4 chamadas)
	});
});

describe("Budget", () => {
	it("recusa o gasto que passa do limite e não o registra", () => {
		const b = new Budget(5);
		b.spend(3);
		expect(() => b.spend(3)).toThrow();
		expect(b.used).toBe(3);
		expect(b.fits(2)).toBe(true);
		expect(b.fits(3)).toBe(false);
	});
});
