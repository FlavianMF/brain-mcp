import { existsSync, readFileSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { catalogMetadata, catalogRow, decodeCatalogMetadata, extractSummary, readNote, rowFromMetadata } from "../src/catalog";
import { parseManifestRows } from "../src/manifest";

const NOTE = `---
title: "Uma nota"
type: pattern
tags: [a, b, ]
created: 2026-12-14
confidence: low
---

# Título

Primeiro **parágrafo** com [[Link|apelido]] e [texto](http://x.y).
Segunda linha.

Outro parágrafo.
`;

describe("readNote", () => {
	it("lê frontmatter plano e listas", () => {
		const { data, body } = readNote(NOTE);
		expect(data.type).toBe("pattern");
		expect(data.tags).toEqual(["a", "b", ""]);
		expect(body.startsWith("\n# Título")).toBe(true);
	});

	it("sem frontmatter devolve o texto como corpo", () => {
		expect(readNote("só texto\n")).toEqual({ data: {}, body: "só texto\n" });
	});
});

describe("extractSummary", () => {
	it("pula título e limpa o Markdown", () => {
		expect(extractSummary(readNote(NOTE).body)).toBe("Primeiro parágrafo com apelido e texto. Segunda linha.");
	});

	it("cai no primeiro item de lista e ignora cerca de código", () => {
		expect(extractSummary("```\ncódigo\n```\n- item um\n- item dois\n")).toBe("item um");
	});

	it("trunca em 160 caracteres com reticências", () => {
		const out = extractSummary(`${"palavra ".repeat(60)}\n`);
		expect(Array.from(out).length).toBeLessThanOrEqual(160);
		expect(out.endsWith("…")).toBe(true);
	});
});

describe("catalogRow e catalogMetadata", () => {
	it("tira as aspas do título e junta as tags", () => {
		const { type, row } = catalogRow("20_Permanent_Notes/Uma nota.md", NOTE);
		expect(type).toBe("pattern");
		expect(row.title).toBe("Uma nota");
		expect(row.tags).toBe("a, b");
	});

	it("codifica o metadata em ASCII e decodifica de volta", () => {
		const meta = catalogMetadata("20_Permanent_Notes/Uma nota.md", NOTE, "abc123");
		expect(Object.values(meta).every((v) => /^[\x20-\x7e]*$/.test(v))).toBe(true);
		const back = decodeCatalogMetadata(meta);
		expect(back).toMatchObject({ commit: "abc123", title: "Uma nota", type: "pattern", tags: "a, b", created: "2026-12-14", confidence: "low" });
		expect(back.summary).toContain("parágrafo");
	});

	it("a linha volta do metadata igual à linha da nota, com provenance e seen_in", () => {
		const note = "---\ntitle: T\ntype: trap\ntags: [a]\ncreated: 2026-12-01\nprovenance: sb-pipeline\nconfidence: low\nseen_in: [x, y]\n---\nResumo da nota.\n";
		const meta = catalogMetadata("20_Permanent_Notes/T.md", note, "c1");
		const back = rowFromMetadata("20_Permanent_Notes/T.md", meta);
		expect(back.type).toBe("trap");
		expect(back.row).toEqual(catalogRow("20_Permanent_Notes/T.md", note).row);
		expect(back.row).toMatchObject({ provenance: "sb-pipeline", seen_in: "x, y" });
	});

	it("objeto antigo sem provenance e seen_in dá colunas vazias", () => {
		const { row } = rowFromMetadata("a.md", { title: "A", type: "x", tags: "", created: "", confidence: "", status: "", summary: "s", commit: "c" });
		expect(row).toMatchObject({ provenance: "", seen_in: "", title: "A" });
	});

	it("cabe nos 8192 bytes do R2 com título e tags enormes", () => {
		const big = `---\ntitle: ${"ã".repeat(2000)}\ntype: x\ntags: [${"ç".repeat(3000)}]\n---\ncorpo\n`;
		const meta = catalogMetadata("a.md", big.replace("---\ncorpo", `provenance: ${"é".repeat(3000)}\nseen_in: [${"ü".repeat(3000)}]\n---\ncorpo`), "c");
		const bytes = Object.entries(meta).reduce((n, [k, v]) => n + k.length + v.length, 0);
		expect(bytes).toBeLessThan(8192);
	});
});

// Paridade com o `generate_manifests.py`: cada linha dos manifests do vault real tem de sair igual.
const vaultDir = process.env.VAULT_DIR ?? join(homedir(), "obsidian_vault");
const byType = join(vaultDir, "00_META", "manifests", "by_type");

describe.skipIf(!existsSync(byType))("paridade com os manifests do vault", () => {
	it("recalcula as linhas dos manifests a partir das notas", () => {
		let checked = 0;
		const diffs: string[] = [];
		for (const file of readdirSync(byType).filter((f) => f.endsWith(".md"))) {
			for (const row of parseManifestRows(readFileSync(join(byType, file), "utf8"))) {
				const notePath = join(vaultDir, row.path);
				if (!existsSync(notePath)) continue; // o manifest pode estar em DRIFT
				const { row: mine } = catalogRow(row.path, readFileSync(notePath, "utf8"));
				const escaped = Object.fromEntries(
					Object.entries(mine).map(([k, v]) => [k, v.replace(/\|/g, "¦").split(/\s+/).filter(Boolean).join(" ")]),
				);
				if (JSON.stringify(escaped) !== JSON.stringify(row)) diffs.push(row.path);
				checked++;
			}
		}
		expect(checked).toBeGreaterThan(100);
		// O manifest pode estar um pouco atrás das notas (DRIFT). Aceite até 2% de divergência.
		expect(diffs.length / checked, `divergentes: ${diffs.slice(0, 5).join(", ")}`).toBeLessThan(0.02);
	}, 120_000); // o vault fica em /mnt/c no WSL, e a leitura é lenta
});
