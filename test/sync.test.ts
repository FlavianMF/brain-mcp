import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { beforeEach, vi } from "vitest";
import type { CompareFile } from "../src/github";
import { Budget, type RegenResult } from "../src/regenerate";
import { type SyncDeps, type PushPayload, changesFromCompare, changesFromPayload, syncPush, verifySignature } from "../src/sync";

const SECRET = "segredo-de-teste";
const BODY = JSON.stringify({ ref: "refs/heads/master" });
const sign = (body: string, secret = SECRET) =>
	`sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;

describe("verifySignature", () => {
	it("aceita a assinatura certa", async () => {
		expect(await verifySignature(BODY, sign(BODY), SECRET)).toBe(true);
	});

	it("aceita hex em maiúsculas", async () => {
		const header = sign(BODY).replace(/[0-9a-f]{64}$/, (h) => h.toUpperCase());
		expect(await verifySignature(BODY, header, SECRET)).toBe(true);
	});

	it("recusa corpo alterado", async () => {
		expect(await verifySignature(`${BODY} `, sign(BODY), SECRET)).toBe(false);
	});

	it("recusa segredo errado", async () => {
		expect(await verifySignature(BODY, sign(BODY, "outro"), SECRET)).toBe(false);
	});

	it.each([null, "", "sha1=abc", "sha256=", "sha256=zz", `sha256=${"0".repeat(63)}`])("recusa o header %j", async (header) => {
		expect(await verifySignature(BODY, header, SECRET)).toBe(false);
	});
});

// Forma documentada do evento `push` do GitHub (docs.github.com, webhook events, `push`).
// Os campos do payload real ainda precisam ser conferidos na fase 4.
const commit = (id: string, added: string[], modified: string[], removed: string[]) => ({
	id,
	tree_id: "t",
	distinct: true,
	message: "m",
	added,
	removed,
	modified,
});
const payload = (commits: unknown[], over: Partial<PushPayload> = {}): PushPayload =>
	({ ref: "refs/heads/master", before: "b".repeat(40), after: "a".repeat(40), repository: { full_name: "x/y" }, commits, ...over }) as PushPayload;

describe("changesFromPayload", () => {
	it("junta added e modified em puts e removed em deletes, só do que é indexável", () => {
		const r = changesFromPayload(
			payload([commit("1", ["20_Permanent_Notes/a.md", "90_Assets/x.md", "foto.png"], ["30_MOCs/m.md"], ["20_Permanent_Notes/velha.md"])]),
		);
		expect(r).toEqual({ puts: ["20_Permanent_Notes/a.md", "30_MOCs/m.md"], deletes: ["20_Permanent_Notes/velha.md"] });
	});

	it("o último commit do push decide: criar e depois remover vira remoção", () => {
		const r = changesFromPayload(
			payload([commit("1", ["a.md"], [], []), commit("2", [], [], ["a.md"]), commit("3", ["b.md"], [], []), commit("4", [], ["b.md"], [])]),
		);
		expect(r).toEqual({ puts: ["b.md"], deletes: ["a.md"] });
	});

	it("renomeação chega como removed mais added", () => {
		const r = changesFromPayload(payload([commit("1", ["20_Permanent_Notes/novo.md"], [], ["20_Permanent_Notes/antigo.md"])]));
		expect(r).toEqual({ puts: ["20_Permanent_Notes/novo.md"], deletes: ["20_Permanent_Notes/antigo.md"] });
	});

	it.each([
		["sem commits", payload(undefined as unknown as unknown[])],
		["commits vazio num push com before e after", payload([])],
		["commit sem a lista de arquivos", payload([{ id: "1" }])],
		["20 commits ou mais, o payload pode estar truncado", payload(Array.from({ length: 20 }, (_, i) => commit(String(i), ["a.md"], [], [])))],
	])("devolve null (cai no compare): %s", (_name, p) => {
		expect(changesFromPayload(p)).toBeNull();
	});
});

describe("changesFromCompare", () => {
	it("traduz os status do compare", () => {
		const files: CompareFile[] = [
			{ filename: "a.md", status: "added" },
			{ filename: "b.md", status: "modified" },
			{ filename: "c.md", status: "removed" },
			{ filename: "novo.md", status: "renamed", previous_filename: "velho.md" },
			{ filename: "d.md", status: "unchanged" },
			{ filename: "00_META/manifests/INDEX.md", status: "modified" },
		];
		expect(changesFromCompare(files)).toEqual({ puts: ["a.md", "b.md", "novo.md"], deletes: ["c.md", "velho.md"] });
	});
});

const note = (type: string, title = "T", body = "Resumo.") => `---\ntitle: ${title}\ntype: ${type}\ncreated: 2026-12-01\n---\n${body}\n`;

class FakeSync {
	raw = new Map<string, string>();
	r2 = new Map<string, { text: string; meta: Record<string, string> }>();
	events: string[] = [];
	budget = new Budget();
	compareFiles: CompareFile[] = [];
	regen = vi.fn(async (): Promise<RegenResult> => ({ status: "unchanged" }));

	deps(): SyncDeps {
		return {
			budget: this.budget,
			getRaw: async (path) => {
				this.events.push(`raw ${path}`);
				return this.raw.get(path) ?? null;
			},
			compare: async () => {
				this.events.push("compare");
				return this.compareFiles;
			},
			r2: {
				head: async (path) => {
					this.events.push(`head ${path}`);
					const o = this.r2.get(path);
					return o ? { customMetadata: o.meta } : null;
				},
				put: async (path, text, meta) => void (this.events.push(`put ${path}`), this.r2.set(path, { text, meta })),
				delete: async (path) => void (this.events.push(`delete ${path}`), this.r2.delete(path)),
			},
			regenerate: this.regen,
		};
	}
}

describe("syncPush", () => {
	let fake: FakeSync;
	let warn: ReturnType<typeof vi.spyOn>;
	beforeEach(() => {
		fake = new FakeSync();
		warn = vi.spyOn(console, "warn").mockImplementation(() => {});
		vi.spyOn(console, "log").mockImplementation(() => {});
	});

	it("nota editada: lê o tipo antigo do R2 antes do put e regenera com os dois tipos", async () => {
		fake.r2.set("20_Permanent_Notes/a.md", { text: "", meta: { type: "pattern" } });
		fake.raw.set("20_Permanent_Notes/a.md", note("trap", "Nova"));
		await syncPush(fake.deps(), payload([commit("1", [], ["20_Permanent_Notes/a.md"], [])]));
		expect(fake.events.indexOf("head 20_Permanent_Notes/a.md")).toBeLessThan(fake.events.indexOf("put 20_Permanent_Notes/a.md"));
		expect(fake.r2.get("20_Permanent_Notes/a.md")?.meta.type).toBe("trap");
		const [changes, after] = fake.regen.mock.calls[0] as unknown as [unknown[], string];
		expect(after).toBe("a".repeat(40));
		expect(changes).toMatchObject([{ path: "20_Permanent_Notes/a.md", oldType: "pattern", next: { type: "trap", row: { title: "Nova" } } }]);
	});

	it("nota removida: lê o tipo antigo antes do delete e regenera com next null", async () => {
		fake.r2.set("20_Permanent_Notes/a.md", { text: "", meta: { type: encodeURIComponent("article/book/paper") } });
		await syncPush(fake.deps(), payload([commit("1", [], [], ["20_Permanent_Notes/a.md"])]));
		expect(fake.events.indexOf("head 20_Permanent_Notes/a.md")).toBeLessThan(fake.events.indexOf("delete 20_Permanent_Notes/a.md"));
		expect(fake.r2.has("20_Permanent_Notes/a.md")).toBe(false);
		const [changes] = fake.regen.mock.calls[0] as unknown as [unknown[]];
		expect(changes).toEqual([{ path: "20_Permanent_Notes/a.md", oldType: "article/book/paper", next: null }]);
	});

	it("nota nova não tem tipo antigo", async () => {
		fake.raw.set("20_Permanent_Notes/n.md", note("concept"));
		await syncPush(fake.deps(), payload([commit("1", ["20_Permanent_Notes/n.md"], [], [])]));
		const [changes] = fake.regen.mock.calls[0] as unknown as [{ oldType: unknown }[]];
		expect(changes[0].oldType).toBeNull();
	});

	it("arquivo vazio copia para o R2 mas sai do manifest", async () => {
		fake.raw.set("20_Permanent_Notes/v.md", "");
		await syncPush(fake.deps(), payload([commit("1", ["20_Permanent_Notes/v.md"], [], [])]));
		expect(fake.r2.has("20_Permanent_Notes/v.md")).toBe(true);
		const [changes] = fake.regen.mock.calls[0] as unknown as [{ next: unknown }[]];
		expect(changes[0].next).toBeNull();
	});

	it("arquivo que sumiu no `after` vira remoção", async () => {
		fake.r2.set("20_Permanent_Notes/s.md", { text: "", meta: { type: "pattern" } });
		await syncPush(fake.deps(), payload([commit("1", [], ["20_Permanent_Notes/s.md"], [])]));
		expect(fake.r2.has("20_Permanent_Notes/s.md")).toBe(false);
		const [changes] = fake.regen.mock.calls[0] as unknown as [unknown[]];
		expect(changes).toMatchObject([{ oldType: "pattern", next: null }]);
	});

	it("push só de 00_Inbox copia para o R2 e não regenera nem lê tipo", async () => {
		fake.raw.set("00_Inbox/inbox.md", "- captura\n");
		await syncPush(fake.deps(), payload([commit("1", [], ["00_Inbox/inbox.md"], [])]));
		expect(fake.r2.has("00_Inbox/inbox.md")).toBe(true);
		expect(fake.regen).not.toHaveBeenCalled();
		expect(fake.events.some((e) => e.startsWith("head"))).toBe(false);
	});

	it("push só de manifests não faz nada", async () => {
		await syncPush(fake.deps(), payload([commit("1", [], ["00_META/manifests/by_type/trap.md"], [])]));
		expect(fake.events).toEqual([]);
		expect(fake.regen).not.toHaveBeenCalled();
	});

	it("com mais de 8 notas no escopo copia para o R2, não regenera e avisa", async () => {
		const paths = Array.from({ length: 9 }, (_, i) => `20_Permanent_Notes/n${i}.md`);
		for (const p of paths) fake.raw.set(p, note("pattern"));
		await syncPush(fake.deps(), payload([commit("1", paths, [], [])]));
		expect(fake.r2.size).toBe(9);
		expect(fake.regen).not.toHaveBeenCalled();
		expect(warn).toHaveBeenCalled();
	});

	it("com 8 notas no escopo regenera", async () => {
		const paths = Array.from({ length: 8 }, (_, i) => `20_Permanent_Notes/n${i}.md`);
		for (const p of paths) fake.raw.set(p, note("pattern"));
		await syncPush(fake.deps(), payload([commit("1", paths, [], [])]));
		expect(fake.regen).toHaveBeenCalledOnce();
	});

	it("o R2 copia até 20 arquivos, e o push truncado não regenera", async () => {
		const paths = Array.from({ length: 7 }, (_, i) => `20_Permanent_Notes/n${i}.md`);
		const inbox = Array.from({ length: 15 }, (_, i) => `00_Inbox/Archive/c${i}.md`);
		for (const p of [...paths, ...inbox]) fake.raw.set(p, note("pattern"));
		await syncPush(fake.deps(), payload([commit("1", [...inbox, ...paths], [], [])]));
		expect(fake.r2.size).toBe(20);
		expect(fake.regen).not.toHaveBeenCalled();
		expect(warn).toHaveBeenCalled();
	});

	it("cai no compare quando o payload não serve, e o compare gasta 1 chamada", async () => {
		fake.compareFiles = [{ filename: "20_Permanent_Notes/c.md", status: "added" }];
		fake.raw.set("20_Permanent_Notes/c.md", note("concept"));
		await syncPush(fake.deps(), payload([]));
		expect(fake.events[0]).toBe("compare");
		expect(fake.regen).toHaveBeenCalledOnce();
		expect(fake.budget.used).toBe(1 + 1); // compare + getRaw
	});

	it("branch nova (before zerado) só avisa", async () => {
		await syncPush(fake.deps(), payload([commit("1", ["a.md"], [], [])], { before: "0".repeat(40) }));
		expect(fake.events).toEqual([]);
		expect(warn).toHaveBeenCalled();
	});
});
