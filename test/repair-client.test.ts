import { describe, expect, it, vi } from "vitest";
import { repairAll, typesFromIndex } from "../scripts/repair-client.mjs";

const ok = (body: unknown = { status: "unchanged" }) => new Response(JSON.stringify(body), { status: 200 });

describe("repairAll", () => {
	it("chama a rota uma vez por tipo, em série, com o token e o tipo codificado", async () => {
		const calls: { url: string; auth: string | null; method: string | undefined }[] = [];
		const fetchFn = vi.fn(async (url: string, init: RequestInit) => {
			calls.push({ url, auth: new Headers(init.headers).get("Authorization"), method: init.method });
			return ok();
		});
		const r = await repairAll({
			url: "https://w.example/repair/manifests",
			token: "tok",
			types: ["trap", "article/book/paper"],
			fetchFn,
			log: () => {},
		});
		expect(calls).toEqual([
			{ url: "https://w.example/repair/manifests?type=trap", auth: "Bearer tok", method: "POST" },
			{ url: "https://w.example/repair/manifests?type=article%2Fbook%2Fpaper", auth: "Bearer tok", method: "POST" },
		]);
		expect(r.failed).toEqual([]);
	});

	it("continua depois de uma falha e a devolve em `failed`", async () => {
		const fetchFn = vi.fn(async (url: string) => (url.endsWith("=trap") ? new Response("{}", { status: 503 }) : ok()));
		const r = await repairAll({ url: "https://w/r", token: "t", types: ["trap", "pattern"], fetchFn, log: () => {} });
		expect(fetchFn).toHaveBeenCalledTimes(2);
		expect(r.failed).toEqual(["trap"]);
	});

	it("trata erro de rede como falha do tipo", async () => {
		const fetchFn = vi.fn(async () => {
			throw new Error("rede");
		});
		const r = await repairAll({ url: "https://w/r", token: "t", types: ["a"], fetchFn, log: () => {} });
		expect(r.failed).toEqual(["a"]);
	});
});

describe("typesFromIndex", () => {
	it("lê os tipos da tabela do INDEX", () => {
		const text = "| Type | Count | Files |\n| --- | --- | --- |\n| decision | 1 | by_type/decision.md |\n| trap | 9 | a, b |\n\n| Folder | Count |\n| --- | --- |\n| 20_x | 3 |\n";
		expect(typesFromIndex(text)).toEqual(["decision", "trap"]);
	});
});
