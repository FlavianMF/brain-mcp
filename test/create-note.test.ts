import { beforeEach, describe, expect, it, vi } from "vitest";
import { type CreateNoteDeps, type CreateNoteInput, CreateNoteError, checkFactLinks, createNote, sanitizeTitle } from "../src/create-note";
import { RefMovedError, type TreeChange } from "../src/github";
import { LINK_FOLDERS } from "../src/links";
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
	/** Caminhos que o espelho R2 ainda não recebeu, mas que o GitHub tem. */
	r2Lag = new Set<string>();
	existsCalls: string[] = [];
	readCalls: string[] = [];
	searchCalls = 0;
	inFlight = 0;
	maxInFlight = 0;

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
			exists: async (path) => {
				this.existsCalls.push(path);
				this.inFlight++;
				this.maxInFlight = Math.max(this.maxInFlight, this.inFlight);
				await Promise.resolve();
				this.inFlight--;
				return this.files.has(path) && !this.r2Lag.has(path);
			},
			read: async (path) => {
				this.readCalls.push(path);
				return this.files.get(path) ?? null;
			},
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
				this.searchCalls++;
				if (this.searchFails) throw new Error("busca fora do ar");
				return this.hits;
			}),
			kvGet: async (k) => this.kv.get(k) ?? null,
			kvPut: async (k, v) => void this.kv.set(k, v),
			duplicateThreshold: 0.8,
		};
	}
}

const CONEXOES = "## Conexões\n\n- [[Antiga]]: substitui a versão antiga do padrão";
const BODY = `Primeiro parágrafo da nota nova.\n\nSegundo.\n\n${CONEXOES}`;

const input = (over: Partial<CreateNoteInput> = {}): CreateNoteInput => ({
	folder: "20_Permanent_Notes",
	title: "Nota Nova",
	frontmatter: { type: "pattern", tags: ["a", "b"], provenance: "teste" },
	body: BODY,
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
			`---\ntitle: Nota Nova\ntype: pattern\ntags: [a, b]\ncreated: 2026-12-14\nprovenance: teste\nconfidence: low\n---\n\nPrimeiro parágrafo da nota nova.\n\nSegundo.\n\n${CONEXOES}\n`,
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
		const out = await createNote(v.deps(), input({ folder: "30_MOCs", title: "Novo MOC", moc: undefined, body: "Índice dos padrões.", frontmatter: { type: "moc", tags: ["moc"], provenance: "teste" } }));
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
		const e = await code(createNote(v.deps(), input({ body: `${BODY}\n\ntoken ghp_` + "a".repeat(36) })));
		expect(e.code).toBe("secret_detected");
		expect(JSON.stringify(e.details)).not.toContain("ghp_");
		expect(e.details).toMatchObject({ rule: "token do GitHub", where: "body", line: 9 });
		expect(v.commits).toHaveLength(0);
	});

	it("moc_not_found", async () => {
		const e = await code(createNote(v.deps(), input({ moc: "Inexistente" })));
		expect(e).toEqual({ code: "moc_not_found", details: { path: "30_MOCs/Inexistente.md" } });
	});

	it("exists nunca sobrescreve", async () => {
		v.files.set("20_Permanent_Notes/Metodologia2.md", "---\ntitle: Metodologia2\ntype: pattern\n---\ncorpo\n");
		const e = await code(createNote(v.deps(), input({ title: "Antiga", body: `Texto.\n\n## Conexões\n\n- [[Metodologia2]]: aponta para outro assunto qualquer` })));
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
		expect(e).toEqual({ code: "duplicate", details: { candidates: [{ path: "20_Permanent_Notes/Antiga.md", score: 0.91, link: "[[Antiga]]" }] } });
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
		const e = await code(createNote(v.deps(), input({ idempotency_key: "k1", body: `${BODY}\n\nOutro corpo.` })));
		expect(e).toEqual({ code: "idempotency_conflict", details: { path: "20_Permanent_Notes/Nota Nova.md" } });
	});

	it("refaz a leitura quando o ref anda e conclui", async () => {
		v.moved = 2;
		const out = await createNote(v.deps(), input());
		expect(out.status).toBe("created");
		expect(v.commits[0].parent).toBe("head3");
	});
});

const withLinks = (n: number) => {
	for (let i = 1; i <= n; i++) v.files.set(`20_Permanent_Notes/Alvo ${i}.md`, `---\ntitle: Alvo ${i}\ntype: pattern\n---\ncorpo\n`);
	return Array.from({ length: n }, (_, i) => `- [[Alvo ${i + 1}]]: explica o ponto ${i + 1} da nota`).join("\n");
};

describe("createNote: links (Fase 6)", () => {
	it("caso 1: recusa link quebrado com até 3 sugestões por alvo", async () => {
		v.hits = [
			{ key: "20_Permanent_Notes/Antiga.md", score: 0.7 },
			{ key: "10_Literature_Notes/Fonte.md", score: 0.6 },
			{ key: "20_Permanent_Notes/Outra.md", score: 0.5 },
			{ key: "20_Permanent_Notes/Quarta.md", score: 0.4 },
			{ key: "00_Inbox/inbox.md", score: 0.9 },
		];
		const e = await code(createNote(v.deps(), input({ body: `${BODY}\n- [[Fantasma]]: não existe em lugar nenhum` })));
		expect(e.code).toBe("unresolved_links");
		expect(e.details.targets).toEqual([
			{
				target: "Fantasma",
				suggestions: [
					{ path: "20_Permanent_Notes/Antiga.md", link: "[[Antiga]]", score: 0.7 },
					{ path: "10_Literature_Notes/Fonte.md", link: "[[Fonte]]", score: 0.6 },
					{ path: "20_Permanent_Notes/Outra.md", link: "[[Outra]]", score: 0.5 },
				],
			},
		]);
		expect(v.commits).toHaveLength(0);
	});

	it("aceita alvo que o GitHub tem e o espelho R2 ainda não recebeu", async () => {
		v.r2Lag.add("20_Permanent_Notes/Antiga.md");
		expect((await createNote(v.deps(), input())).status).toBe("created");
		expect(v.readCalls).toContain("20_Permanent_Notes/Antiga.md");
	});

	it("o sexto miss vale como pendente, sem confirmação, e a busca para no terceiro alvo", async () => {
		const links = Array.from({ length: 6 }, (_, i) => `- [[Fantasma ${i + 1}]]: alvo que não existe número ${i + 1}`).join("\n");
		const e = await code(createNote(v.deps(), input({ body: `${BODY}\n${links}` })));
		expect(e.details.targets.map((t: { target: string }) => t.target)).toHaveLength(6);
		expect(v.searchCalls).toBe(3);
		const confirmed = new Set(v.readCalls.filter((p) => p.includes("Fantasma")).map((p) => p.split("/")[1]));
		expect(confirmed.size).toBe(5);
	});

	it("caso 2: recusa o `[[...]]` literal e as outras formas proibidas", async () => {
		const bad = "[[...]] [[]] [[a/b]] [[a^b]] [[a:b]] [[Nota Nova]] [[#Seção]]";
		const e = await code(createNote(v.deps(), input({ body: `${BODY}\n\n${bad}` })));
		expect(e.code).toBe("invalid_links");
		expect(e.details.items.map((i: { reason: string }) => i.reason)).toEqual(["literal", "vazio", "caminho", "caractere", "caractere", "auto-link", "auto-link"]);
	});

	it("deixa passar link em código e as formas com âncora e texto", async () => {
		const body = `${BODY}\n\nExemplo: \`[[...]]\`.\n\n\`\`\`\n[[]]\n\`\`\`\n\nVeja [[Antiga#Seção]] e [[Antiga#^id]] e [[Antiga|a antiga]].`;
		expect((await createNote(v.deps(), input({ body }))).status).toBe("created");
	});

	it("recusa mais de 40 alvos distintos (41 do corpo mais o `[[Antiga]]` das conexões)", async () => {
		const links = Array.from({ length: 41 }, (_, i) => `[[X${i}]]`).join(" ");
		const e = await code(createNote(v.deps(), input({ body: `${BODY}\n\n${links}` })));
		expect(e.details.items).toContainEqual({ link: "42 alvos distintos", reason: "muitos_links" });
	});
});

describe("createNote: conexões (Fase 6)", () => {
	it("caso 3: recusa nota sem `## Conexões`", async () => {
		const e = await code(createNote(v.deps(), input({ body: "Só um parágrafo." })));
		expect(e).toEqual({ code: "invalid_connections", details: { items: [{ item: null, problem: "minimo" }] } });
	});

	it("recusa item sem contexto e item sem link", async () => {
		const body = "Texto.\n\n## Conexões\n\n- [[Antiga]]\n- texto solto sem link";
		const e = await code(createNote(v.deps(), input({ body })));
		expect(e.code).toBe("invalid_connections");
		expect(e.details.items).toEqual([
			{ item: "[[Antiga]]", problem: "sem_contexto" },
			{ item: "texto solto sem link", problem: "formato" },
			{ item: null, problem: "minimo" },
		]);
	});

	it("o link para o MOC não conta para o mínimo", async () => {
		const body = "Texto.\n\n## Conexões\n\n- [[Metodologia]]: o mapa de conteúdo desta nota";
		expect((await code(createNote(v.deps(), input({ body })))).details.items).toEqual([{ item: null, problem: "minimo" }]);
	});

	it("o MOC fica isento do mínimo, mas tem os links conferidos", async () => {
		const mocInput = { folder: "30_MOCs", title: "Novo MOC", moc: undefined, frontmatter: { type: "moc", tags: ["moc"], provenance: "teste" } };
		expect((await createNote(v.deps(), input({ ...mocInput, body: "Índice." }))).status).toBe("created");
		const e = await code(createNote(v.deps(), input({ ...mocInput, title: "Outro MOC", body: "Índice: [[Fantasma]]." })));
		expect(e.code).toBe("unresolved_links");
	});
});

describe("createNote: aliases (Fase 6)", () => {
	const fm = (aliases: unknown) => ({ type: "pattern", tags: ["a"], provenance: "teste", aliases });

	it("grava os aliases numa linha só", async () => {
		await createNote(v.deps(), input({ frontmatter: fm(["Primeiro", "Segundo Nome"]) }));
		expect(v.files.get("20_Permanent_Notes/Nota Nova.md")).toContain("tags: [a]\naliases: [Primeiro, Segundo Nome]\ncreated:");
	});

	it.each([
		["curto", ["a"], "tamanho"],
		["com barra vertical", ["a|b"], "caractere"],
		["com vírgula", ["a, b"], "caractere"],
		["igual ao stem", ["nota nova"], "igual_ao_stem"],
		["repetido", ["Abc", "ABC"], "repetido"],
	])("invalid_aliases: %s", async (_name, aliases, reason) => {
		const e = await code(createNote(v.deps(), input({ frontmatter: fm(aliases) })));
		expect(e.code).toBe("invalid_aliases");
		expect(e.details.items[0].reason).toBe(reason);
	});

	it("mais de 5 aliases", async () => {
		const e = await code(createNote(v.deps(), input({ frontmatter: fm(["aa", "bb", "cc", "dd", "ee", "ff"]) })));
		expect(e.code).toBe("invalid_aliases");
	});

	it("caso 4: recusa alias que colide com o stem de outro arquivo, antes de gastar busca", async () => {
		const e = await code(createNote(v.deps(), input({ frontmatter: fm(["Antiga"]), body: `${BODY}\n- [[Fantasma]]: alvo que não existe` })));
		expect(e).toEqual({ code: "invalid_aliases", details: { items: [{ alias: "Antiga", reason: "colisao", path: "20_Permanent_Notes/Antiga.md" }] } });
		expect(v.searchCalls).toBe(0);
	});
});

describe("createNote: replay e orçamento (Fase 6)", () => {
	it("caso 5: o replay volta sem R2.head, sem leitura de link e sem busca", async () => {
		await createNote(v.deps(), input({ idempotency_key: "k1" }));
		v.existsCalls.length = 0;
		v.readCalls.length = 0;
		v.searchCalls = 0;
		expect((await createNote(v.deps(), input({ idempotency_key: "k1" }))).status).toBe("replayed");
		expect(v.existsCalls).toEqual([]);
		expect(v.readCalls).toEqual([]);
		expect(v.searchCalls).toBe(0);
	});

	/** Cria a mesma nota com `n` alvos e conta as chamadas de rede dos links. */
	async function run(n: number, folder: "20_Permanent_Notes" | "30_MOCs") {
		v = new FakeVault();
		const links = withLinks(n);
		const base = folder === "30_MOCs" ? { folder, moc: undefined, frontmatter: { type: "moc", tags: ["moc"], provenance: "teste" } } : {};
		const body = folder === "30_MOCs" ? Array.from({ length: n }, (_, i) => `[[Alvo ${i + 1}]]`).join(" ") || "Índice." : `Texto.\n\n## Conexões\n\n${links}`;
		await createNote(v.deps(), input({ ...base, body }));
		return { reads: v.readCalls.length, heads: v.existsCalls.length, search: v.searchCalls, maxInFlight: v.maxInFlight };
	}

	it("orçamento: alvos que resolvem no R2 não somam leitura nem busca, e o R2.head fica em L × P", async () => {
		const one = await run(1, "20_Permanent_Notes");
		for (const L of [1, 35]) {
			const many = await run(L, "20_Permanent_Notes");
			expect(many.reads - one.reads).toBe(0);
			expect(many.search - one.search).toBe(0);
			expect(many.heads).toBeLessThanOrEqual(L * LINK_FOLDERS.length);
		}
		const none = await run(0, "30_MOCs");
		const moc = await run(35, "30_MOCs");
		expect(moc.reads - none.reads).toBe(0);
	});

	it("limita o R2.head a 4 ao mesmo tempo", async () => {
		const many = await run(35, "20_Permanent_Notes");
		expect(many.maxInFlight).toBeLessThanOrEqual(4);
	});
});

describe("checkFactLinks (append_to_note)", () => {
	it("recusa forma proibida e alvo quebrado, e aceita alvo existente", async () => {
		const deps = v.deps();
		await expect(checkFactLinks(deps, "Veja [[Antiga]] e [[#x]].", "20_Permanent_Notes/Outra.md")).rejects.toMatchObject({ code: "invalid_links" });
		await expect(checkFactLinks(deps, "Veja [[Fantasma]].", "20_Permanent_Notes/Outra.md")).rejects.toMatchObject({ code: "unresolved_links" });
		await expect(checkFactLinks(deps, "Veja [[Antiga]] sem conexões.", "20_Permanent_Notes/Outra.md")).resolves.toBeUndefined();
		await expect(checkFactLinks(deps, "Veja [[Outra]].", "20_Permanent_Notes/Outra.md")).rejects.toMatchObject({ code: "invalid_links" });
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
