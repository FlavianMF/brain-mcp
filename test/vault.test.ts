import { describe, expect, it } from "vitest";
import { assertSafePath, inManifestScope, isIndexable } from "../src/vault";

describe("isIndexable", () => {
	it.each([
		["20_Permanent_Notes/Nota.md", true],
		["00_Inbox/inbox.md", true],
		["00_Inbox/notificacoes.md", false],
		["00_Inbox/notificacoes-arquivo.md", false],
		["00_Inbox/Archive/notificacoes.md", true],
		["40_Projects/brain-mcp.md", true],
		["20_Permanent_Notes/img.png", false],
		["index.md", false],
		["00_META/manifests/concept.md", false],
		["00_Inbox/4191a28d-titulo.md", false],
		["00_Inbox/Archive/4191a28d-titulo.md", true],
		[".obsidian/app.md", false],
		["90_Assets/Template.md", false],
	])("%s -> %s", (path, expected) => {
		expect(isIndexable(path)).toBe(expected);
	});
});

describe("inManifestScope", () => {
	it.each([
		["20_Permanent_Notes/Nota.md", true],
		["log.md", true],
		["30_MOCs/Painel.md", true],
		["00_Inbox/inbox.md", false],
		["00_Inbox/Archive/antiga.md", false],
		["00_META/manifests/INDEX.md", false],
		["index.md", false],
		["20_Permanent_Notes/img.png", false],
	])("%s -> %s", (path, expected) => {
		expect(inManifestScope(path)).toBe(expected);
	});
});

describe("assertSafePath", () => {
	it("remove o ./ inicial e aceita .md", () => {
		expect(assertSafePath("./20_Permanent_Notes/Nota.md")).toBe("20_Permanent_Notes/Nota.md");
	});

	it.each(["", "/etc/passwd.md", "a/../b.md", "a//b.md", "a\\b.md", "a/./b.md", "nota.txt", "a\0b.md"])(
		"recusa %j",
		(path) => {
			expect(() => assertSafePath(path)).toThrow();
		},
	);
});
