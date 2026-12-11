import { describe, expect, it } from "vitest";
import { parseCreateFrontmatter, parseNoteFrontmatter } from "../src/schema";

const TODAY = "2026-12-11";
const base = { title: "Nota", type: "concept", tags: ["a"], provenance: "brain-mcp" };
const fields = (r: ReturnType<typeof parseCreateFrontmatter>) => (r.ok ? [] : r.issues.map((i) => i.field).sort());

describe("parseCreateFrontmatter", () => {
	it("preenche created e confidence", () => {
		const r = parseCreateFrontmatter(base, TODAY);
		expect(r).toEqual({ ok: true, data: { ...base, created: TODAY, confidence: "low" } });
	});

	it("mantém o created informado", () => {
		const r = parseCreateFrontmatter({ ...base, created: "2026-01-02" }, TODAY);
		expect(r.ok && r.data.created).toBe("2026-01-02");
	});

	it("exige provenance", () => {
		const { provenance: _, ...semProvenance } = base;
		expect(fields(parseCreateFrontmatter(semProvenance, TODAY))).toEqual(["provenance"]);
	});

	it.each(["medium", "high"])("recusa confidence %s", (confidence) => {
		expect(fields(parseCreateFrontmatter({ ...base, confidence }, TODAY))).toEqual(["confidence"]);
	});

	it.each(["superseded", "archived", "completed"])("recusa status %s", (status) => {
		expect(fields(parseCreateFrontmatter({ ...base, status }, TODAY))).toEqual(["status"]);
	});

	it("aceita status active", () => {
		expect(parseCreateFrontmatter({ ...base, status: "active" }, TODAY).ok).toBe(true);
	});

	it("recusa path e campo desconhecido, um por campo", () => {
		const r = parseCreateFrontmatter({ ...base, path: "x.md", foo: 1 }, TODAY);
		expect(r.ok).toBe(false);
		if (!r.ok) {
			expect(r.issues).toContainEqual({ field: "path", message: "`path` nunca entra no frontmatter" });
			expect(r.issues.map((i) => i.field).sort()).toEqual(["foo", "path"]);
		}
	});

	it("devolve todos os campos inválidos de uma vez", () => {
		const r = parseCreateFrontmatter({ title: "", type: "nota", tags: "a", created: "11/12/2026" }, TODAY);
		expect(fields(r)).toEqual(["created", "provenance", "tags", "title", "type"]);
	});

	it("aceita os campos de projeto com type project", () => {
		const r = parseCreateFrontmatter(
			{ ...base, type: "project", fase: "spec", prioridade: "P1", proximo_passo: "x", bloqueio: "", traycer_task: "t" },
			TODAY,
		);
		expect(r.ok).toBe(true);
	});

	it("recusa campos de projeto fora de type project", () => {
		const r = parseCreateFrontmatter({ ...base, fase: "spec", prioridade: "P1" }, TODAY);
		expect(fields(r)).toEqual(["fase", "prioridade"]);
	});

	it("recusa prioridade fora de P1 a P3 e texto acima de 200 caracteres", () => {
		const r = parseCreateFrontmatter(
			{ ...base, type: "project", prioridade: "P4", proximo_passo: "x".repeat(201), bloqueio: "y".repeat(200) },
			TODAY,
		);
		expect(fields(r)).toEqual(["prioridade", "proximo_passo"]);
	});

	it("valida verified e supersedes", () => {
		expect(parseCreateFrontmatter({ ...base, verified: "2026-12-10 via teste", supersedes: ["A"] }, TODAY).ok).toBe(true);
		expect(fields(parseCreateFrontmatter({ ...base, verified: "ontem", supersedes: [] }, TODAY))).toEqual([
			"supersedes",
			"verified",
		]);
	});
});

describe("parseNoteFrontmatter", () => {
	const note = { title: "Nota", type: "trap", tags: [], created: "2026-12-10" };

	it("aceita nota existente com status superseded e campo extra", () => {
		expect(parseNoteFrontmatter({ ...note, status: "superseded", confidence: "high", aliases: ["x"] }).ok).toBe(true);
	});

	it("recusa path", () => {
		const r = parseNoteFrontmatter({ ...note, path: "x.md" });
		expect(r.ok ? [] : r.issues.map((i) => i.field)).toEqual(["path"]);
	});
});
