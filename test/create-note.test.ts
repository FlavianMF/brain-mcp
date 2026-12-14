import { beforeEach, describe, expect, it, vi } from "vitest";
import { type CreateNoteDeps, type CreateNoteInput, CreateNoteError, createNote, sanitizeTitle } from "../src/create-note";
import { RefMovedError, type TreeChange } from "../src/github";
import { renderTable } from "../src/manifest";
import { scanSecrets } from "../src/secrets";

const INDEX = `# Índice

## Notes by type

| Type | Count | Files |
| --- | --- | --- |
| pattern | 1 | by_type/pattern.md |

## Notes by folder (orientation only)

| Folder | Count |
| --- | --- |
| 20_Permanent_Notes | 1 |
`;

class FakeVault {
	files = new Map<string, string>();
	commits: { parent: string; changes: TreeChange[]; message: string }[] = [];
	kv = new Map<string, string>();
	hits: { key: string; score: number }[] = [];
	searchFails = false;
	/** Quantas vezes o commit falha com RefMovedError antes de aceitar. */
	moved = 0;
	headSeq = 1;

	constructor() {
		this.files.set("30_MOCs/Metodologia.md", "---\ntitle: Metodologia\ntype: moc\n---\n\n- [[Antiga]]\n");
		this.files.set("log.md", "# Log\n");
		this.files.set("00_META/manifests/INDEX.md", INDEX);
		this.files.set(
			"00_META/manifests/by_type/pattern.md",
			renderTable([{ path: "20_Permanent_Notes/Antiga.md", title: "Antiga", tags: "t", created: "2026-12-01", provenance: "p", confidence: "low", seen_in: "", summary: "s" }]),
		);
		this.files.set("20_Permanent_Notes/Antiga.md", "---\ntitle: Antiga\ntype: pattern\n---\ncorpo\n");
	}

	deps(): CreateNoteDeps {
		return {
			now: () => ({ iso: "2026-12-14", stamp: "2026-12-14 15:30" }),
			head: async () => `head${this.headSeq}`,
			read: async (path) => this.files.get(path) ?? null,
			listShards: async () => [...this.files.keys()].filter((p) => p.startsWith("00_META/manifests/by_type/")).map((p) => p.split("/").pop() as string),
			commit: async (parent, changes, message) => {
				if (this.moved > 0) {
					this.moved--;
					this.headSeq++;
					throw new RefMovedError();
				}
				this.commits.push({ parent, changes, message });
				for (const c of changes) {
					if (c.text === null) this.files.delete(c.path);
					else this.files.set(c.path, c.text);
				}
				this.headSeq++;
				return `commit${this.commits.length}`;
			},
			search: vi.fn(async () => {
				if (this.searchFails) throw new Error("busca fora do ar");
				return this.hits;
			}),
			kvGet: async (k) => this.kv.get(k) ?? null,
			kvPut: async (k, v) => void this.kv.set(k, v),
			duplicateThreshold: 0.8,
		};
	}
}

const input = (over: Partial<CreateNoteInput> = {}): CreateNoteInput => ({
	folder: "20_Permanent_Notes",
	title: "Nota Nova",
	frontmatter: { type: "pattern", tags: ["a", "b"], provenance: "teste" },
	body: "Primeiro parágrafo da nota nova.\n\nSegundo.",
	moc: "Metodologia",
	...over,
});

async function code(p: Promise<unknown>): Promise<{ code: string; details: any }> {
	try {
		await p;
	} catch (e) {
		if (e instanceof CreateNoteError) return { code: e.code, details: e.details };
		throw e;
	}
	throw new Error("esperava um CreateNoteError");
}

let v: FakeVault;
beforeEach(() => {
	v = new FakeVault();
});

describe("createNote: caminho feliz", () => {
	it("grava nota, MOC, log e manifest num commit só", async () => {
		const out = await createNote(v.deps(), input());
		expect(out).toEqual({ status: "created", path: "20_Permanent_Notes/Nota Nova.md", commit: "commit1", moc: "Metodologia" });
		expect(v.commits).toHaveLength(1);

		const note = v.files.get("20_Permanent_Notes/Nota Nova.md") ?? "";
		expect(note).toBe(
			"---\ntitle: Nota Nova\ntype: pattern\ntags: [a, b]\ncreated: 2026-12-14\nprovenance: teste\nconfidence: low\n---\n\nPrimeiro parágrafo da nota nova.\n\nSegundo.\n",
		);
		expect(v.files.get("30_MOCs/Metodologia.md")).toBe("---\ntitle: Metodologia\ntype: moc\n---\n\n- [[Antiga]]\n- [[Nota Nova]]\n");
		expect(v.files.get("log.md")).toContain("## [2026-12-14 15:30] organizacao | Criação via MCP em 20_Permanent_Notes/Nota Nova.md");
		const shard = v.files.get("00_META/manifests/by_type/pattern.md") ?? "";
		expect(shard).toContain("| 20_Permanent_Notes/Nota Nova.md | Nota Nova | a, b | 2026-12-14 | teste | low |  | Primeiro parágrafo da nota nova. |");
		expect(shard.indexOf("Antiga")).toBeLessThan(shard.indexOf("Nota Nova"));
		const index = v.files.get("00_META/manifests/INDEX.md") ?? "";
		expect(index).toContain("| pattern | 2 | by_type/pattern.md |");
		expect(index).toContain("| 20_Permanent_Notes | 2 |");
		expect(v.commits[0].changes.map((c) => c.path).sort()).toEqual([
			"00_META/manifests/INDEX.md",
			"00_META/manifests/by_type/pattern.md",
			"20_Permanent_Notes/Nota Nova.md",
			"30_MOCs/Metodologia.md",
			"log.md",
		]);
	});

	it("cria um MOC sem pedir moc e sem editar outro MOC", async () => {
		const out = await createNote(v.deps(), input({ folder: "30_MOCs", title: "Novo MOC", moc: undefined, frontmatter: { type: "moc", tags: ["moc"], provenance: "teste" } }));
		expect(out.moc).toBeNull();
		expect(v.commits[0].changes.some((c) => c.path === "30_MOCs/Metodologia.md")).toBe(false);
	});

	it("troca os caracteres proibidos do título", () => {
		expect(sanitizeTitle('A/B: "C" #d [e]^  f')).toBe("AB C d e f");
	});
});

describe("createNote: erros", () => {
	it("invalid_frontmatter lista todos os campos de uma vez", async () => {
		const e = await code(createNote(v.deps(), input({ frontmatter: { type: "nada", confidence: "high", path: "x" } })));
		expect(e.code).toBe("invalid_frontmatter");
		const fields = e.details.issues.map((i: { field: string }) => i.field);
		expect(fields).toEqual(expect.arrayContaining(["type", "tags", "provenance", "confidence", "path"]));
	});

	it("exige o título do frontmatter igual ao argumento", async () => {
		const e = await code(createNote(v.deps(), input({ frontmatter: { title: "Outro", type: "pattern", tags: [], provenance: "p" } })));
		expect(e.details.issues).toContainEqual({ field: "title", message: "deve ser igual ao argumento `title`" });
	});

	it("recusa valor que quebraria o frontmatter plano", async () => {
		const e = await code(createNote(v.deps(), input({ frontmatter: { type: "pattern", tags: ["a,b"], provenance: "linha1\nlinha2" } })));
		expect(e.code).toBe("invalid_frontmatter");
		expect(e.details.issues.map((i: { field: string }) => i.field)).toEqual(expect.arrayContaining(["tags", "provenance"]));
	});

	it.each([
		["pasta fora da lista", { folder: "00_Inbox" }],
		["título vazio", { title: "  " }],
		["título só com caracteres proibidos", { title: "///" }],
		["moc ausente", { moc: undefined }],
		["moc com caminho", { moc: "../x" }],
		["corpo vazio", { body: " " }],
		["chave inválida", { idempotency_key: "a b" }],
	])("invalid_input: %s", async (_name, over) => {
		expect((await code(createNote(v.deps(), input(over as Partial<CreateNoteInput>)))).code).toBe("invalid_input");
	});

	it("body_too_long", async () => {
		expect((await code(createNote(v.deps(), input({ body: "x".repeat(20001) })))).code).toBe("body_too_long");
	});

	it("secret_detected não devolve o valor", async () => {
		const e = await code(createNote(v.deps(), input({ body: "token ghp_" + "a".repeat(36) })));
		expect(e.code).toBe("secret_detected");
		expect(JSON.stringify(e.details)).not.toContain("ghp_");
		expect(e.details).toMatchObject({ rule: "token do GitHub", where: "body", line: 1 });
		expect(v.commits).toHaveLength(0);
	});

	it("moc_not_found", async () => {
		const e = await code(createNote(v.deps(), input({ moc: "Inexistente" })));
		expect(e).toEqual({ code: "moc_not_found", details: { path: "30_MOCs/Inexistente.md" } });
	});

	it("exists nunca sobrescreve", async () => {
		const e = await code(createNote(v.deps(), input({ title: "Antiga" })));
		expect(e.code).toBe("exists");
		expect(v.commits).toHaveLength(0);
	});

	it("conflict depois de 3 refs movidos", async () => {
		v.moved = 3;
		expect((await code(createNote(v.deps(), input()))).code).toBe("conflict");
	});
});

describe("createNote: duplicate", () => {
	beforeEach(() => {
		v.hits = [
			{ key: "20_Permanent_Notes/Antiga.md", score: 0.91 },
			{ key: "20_Permanent_Notes/Antiga.md", score: 0.85 },
			{ key: "00_Inbox/inbox.md", score: 0.99 },
			{ key: "20_Permanent_Notes/Fraca.md", score: 0.5 },
		];
	});

	it("barra nota parecida e lista até 3 caminhos com score", async () => {
		const e = await code(createNote(v.deps(), input()));
		expect(e).toEqual({ code: "duplicate", details: { candidates: [{ path: "20_Permanent_Notes/Antiga.md", score: 0.91 }] } });
	});

	it("deixa passar com new_because e registra a justificativa no log", async () => {
		await createNote(v.deps(), input({ new_because: "Trata outro conceito: CSP em app Flutter." }));
		expect(v.files.get("log.md")).toContain("- Justificativa: Trata outro conceito: CSP em app Flutter.");
	});

	it("fica sem efeito se a busca falha", async () => {
		v.searchFails = true;
		const err = vi.spyOn(console, "error").mockImplementation(() => {});
		expect((await createNote(v.deps(), input())).status).toBe("created");
		err.mockRestore();
	});
});

describe("createNote: idempotência e concorrência", () => {
	it("repete a chamada sem novo commit", async () => {
		const first = await createNote(v.deps(), input({ idempotency_key: "k1" }));
		const again = await createNote(v.deps(), input({ idempotency_key: "k1" }));
		expect(again).toEqual({ ...first, status: "replayed" });
		expect(v.commits).toHaveLength(1);
	});

	it("idempotency_conflict com conteúdo diferente", async () => {
		await createNote(v.deps(), input({ idempotency_key: "k1" }));
		const e = await code(createNote(v.deps(), input({ idempotency_key: "k1", body: "Outro corpo." })));
		expect(e).toEqual({ code: "idempotency_conflict", details: { path: "20_Permanent_Notes/Nota Nova.md" } });
	});

	it("refaz a leitura quando o ref anda e conclui", async () => {
		v.moved = 2;
		const out = await createNote(v.deps(), input());
		expect(out.status).toBe("created");
		expect(v.commits[0].parent).toBe("head3");
	});
});

describe("scanSecrets", () => {
	it("acha chave privada, AWS e atribuição de senha", () => {
		expect(scanSecrets({ body: "-----BEGIN RSA PRIVATE KEY-----" })?.rule).toBe("chave privada PEM");
		expect(scanSecrets({ body: "x AKIAABCDEFGHIJKLMNOP" })?.rule).toBe("chave de acesso da AWS");
		expect(scanSecrets({ body: "a\npassword = hunter2hunter2" })).toMatchObject({ rule: "atribuição de segredo", line: 2 });
	});

	it("deixa passar texto comum", () => {
		expect(scanSecrets({ body: "Use `wrangler secret put`. A senha fica no .dev.vars." })).toBeNull();
	});
});
