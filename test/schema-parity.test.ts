// Paridade entre `src/schema.ts` e a tabela "Campos" de `00_META/Frontmatter-Schema.md`.
// O teste lê o vault local em `$VAULT_DIR` (padrão `~/obsidian_vault`). Sem o vault, ele pula.
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
	CONFIDENCE,
	fieldShape,
	NOTE_TYPES,
	PRIORIDADES,
	PROJECT_FIELDS,
	PROJECT_TEXT_MAX,
	SCOPES,
	STATUSES,
} from "../src/schema";

const vaultDir = process.env.VAULT_DIR ?? join(homedir(), "obsidian_vault");
const schemaPath = join(vaultDir, "00_META", "Frontmatter-Schema.md");

type Row = { field: string; required: string; notes: string };

/** Lê as linhas da primeira tabela depois de "## ... Campos". */
function readRows(markdown: string): Row[] {
	const section = markdown.split(/^## .*Campos\s*$/m)[1]?.split(/^## /m)[0] ?? "";
	return section
		.split("\n")
		.filter((line) => /^\| `[a-z_]+` \|/.test(line))
		.map((line) => {
			const [field, required, ...notes] = line.split("|").slice(1, -1).map((c) => c.trim());
			return { field: field.replace(/`/g, ""), required, notes: notes.join("|") };
		});
}

/** Tokens entre crases. Um token com vírgulas vira vários. */
function backticked(text: string): Set<string> {
	const tokens = [...text.matchAll(/`([^`]+)`/g)].flatMap((m) => m[1].split(",").map((t) => t.trim()));
	return new Set(tokens);
}

describe.skipIf(!existsSync(schemaPath))(`paridade com ${schemaPath}`, () => {
	const rows = existsSync(schemaPath) ? readRows(readFileSync(schemaPath, "utf8")) : [];
	const row = (field: string) => {
		const r = rows.find((x) => x.field === field);
		if (!r) throw new Error(`campo ${field} ausente da tabela`);
		return r;
	};

	it("tem os mesmos campos", () => {
		expect(rows.map((r) => r.field).sort()).toEqual(Object.keys(fieldShape).sort());
	});

	it("tem os mesmos campos obrigatórios", () => {
		const required = rows.filter((r) => r.required === "sim").map((r) => r.field).sort();
		const inSchema = Object.entries(fieldShape)
			.filter(([, s]) => !s.safeParse(undefined).success)
			.map(([k]) => k)
			.sort();
		expect(required).toEqual(inSchema);
	});

	it("tem os mesmos valores de type", () => {
		// A célula cita pastas (`20_Permanent_Notes/`) como exemplo. Elas não são valores.
		const types = [...backticked(row("type").notes)].filter((t) => !t.endsWith("/"));
		expect(types.sort()).toEqual([...NOTE_TYPES].sort());
	});

	it.each([
		["confidence", CONFIDENCE],
		["scope", SCOPES],
		["status", STATUSES],
		["prioridade", PRIORIDADES],
	] as const)("a nota cita todos os valores de %s", (field, values) => {
		const tokens = backticked(row(field).notes);
		expect(values.filter((v) => !tokens.has(v))).toEqual([]);
	});

	it("marca os mesmos campos de projeto", () => {
		const doc = rows.filter((r) => r.notes.includes("Específico para `type: project`")).map((r) => r.field);
		expect(doc.sort()).toEqual([...PROJECT_FIELDS].sort());
	});

	it.each(["proximo_passo", "bloqueio"])("%s tem o mesmo limite de caracteres", (field) => {
		expect(row(field).notes).toContain(`máx. ${PROJECT_TEXT_MAX} caracteres`);
	});
});
