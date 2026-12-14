import { afterEach, describe, expect, it, vi } from "vitest";
import { ConflictError, FileMissingError, editFile, removeLines, replaceLine } from "../src/github";

const env = { VAULT_GITHUB_TOKEN: "t", VAULT_REPO: "o/r", VAULT_BRANCH: "master" } as unknown as Env;
const PATH = "00_Inbox/notificacoes.md";

const b64 = (s: string) => Buffer.from(s, "utf8").toString("base64");
const getRes = (text: string, sha: string) =>
	new Response(JSON.stringify({ content: b64(text), sha, encoding: "base64" }), { status: 200 });
const putOk = (commit: string) => new Response(JSON.stringify({ commit: { sha: commit } }), { status: 200 });
const put = (status: number) => new Response("{}", { status });

type Call = { method: string; body?: { sha?: string; content?: string } };

/** Responde as chamadas em ordem. Guarda método e corpo de cada uma. */
function mockFetch(responses: Response[]): Call[] {
	const calls: Call[] = [];
	vi.stubGlobal(
		"fetch",
		vi.fn(async (_url: string, init?: RequestInit) => {
			calls.push({ method: init?.method ?? "GET", body: init?.body ? JSON.parse(init.body as string) : undefined });
			const next = responses.shift();
			if (!next) throw new Error("fetch inesperado");
			return next;
		}),
	);
	return calls;
}

const decode = (call: Call) => Buffer.from(call.body?.content ?? "", "base64").toString("utf8");

afterEach(() => vi.unstubAllGlobals());

describe("editFile", () => {
	it("grava com a sha lida e devolve o commit", async () => {
		const calls = mockFetch([getRes("a\n", "sha1"), putOk("c1")]);
		const out = await editFile(env, PATH, () => ({ text: "b\n", result: 7 }), "msg");
		expect(out).toEqual({ result: 7, commit: "c1" });
		expect(calls[1].method).toBe("PUT");
		expect(calls[1].body?.sha).toBe("sha1");
		expect(decode(calls[1])).toBe("b\n");
	});

	it("não grava quando transform devolve null ou o mesmo texto", async () => {
		const calls = mockFetch([getRes("a\n", "s"), getRes("a\n", "s")]);
		expect(await editFile(env, PATH, () => ({ text: null, result: 1 }), "m")).toEqual({ result: 1, commit: null });
		expect(await editFile(env, PATH, (t) => ({ text: t, result: 2 }), "m")).toEqual({ result: 2, commit: null });
		expect(calls.every((c) => c.method === "GET")).toBe(true);
	});

	it("lança FileMissingError se o arquivo não existe", async () => {
		mockFetch([new Response("", { status: 404 })]);
		await expect(editFile(env, PATH, () => ({ text: "x", result: 0 }), "m")).rejects.toBeInstanceOf(FileMissingError);
	});

	it("relê e repete em 409, com a sha nova", async () => {
		const calls = mockFetch([getRes("a\n", "s1"), put(409), getRes("a2\n", "s2"), putOk("c2")]);
		const vistos: string[] = [];
		const out = await editFile(env, PATH, (t) => (vistos.push(t), { text: `${t}+`, result: null }), "m");
		expect(out.commit).toBe("c2");
		expect(vistos).toEqual(["a\n", "a2\n"]);
		expect(calls[3].body?.sha).toBe("s2");
	});

	it("repete em 422 e lança ConflictError na terceira falha", async () => {
		const calls = mockFetch([getRes("a", "s"), put(422), getRes("a", "s"), put(409), getRes("a", "s"), put(409)]);
		await expect(editFile(env, PATH, () => ({ text: "b", result: 0 }), "m")).rejects.toBeInstanceOf(ConflictError);
		expect(calls.filter((c) => c.method === "PUT")).toHaveLength(3);
	});

	it("não repete em erro que não é conflito", async () => {
		const calls = mockFetch([getRes("a", "s"), put(500)]);
		await expect(editFile(env, PATH, () => ({ text: "b", result: 0 }), "m")).rejects.toThrow(/500/);
		expect(calls).toHaveLength(2);
	});
});

describe("replaceLine", () => {
	const texto = "cab\n- A\n- B\n- C\n";

	it("troca só a linha que casa", async () => {
		const calls = mockFetch([getRes(texto, "s"), putOk("c")]);
		const out = await replaceLine(env, PATH, (l) => l === "- B", (l) => `${l}!`, "m");
		expect(out.result).toEqual({ found: true, before: "- B", after: "- B!" });
		expect(decode(calls[1])).toBe("cab\n- A\n- B!\n- C\n");
	});

	it("não grava se a linha não existe", async () => {
		const calls = mockFetch([getRes(texto, "s")]);
		const out = await replaceLine(env, PATH, (l) => l === "- Z", (l) => l, "m");
		expect(out).toEqual({ result: { found: false }, commit: null });
		expect(calls).toHaveLength(1);
	});

	it("não grava se replace devolve null (já fechada)", async () => {
		const calls = mockFetch([getRes(texto, "s")]);
		const out = await replaceLine(env, PATH, (l) => l === "- B", () => null, "m");
		expect(out.result).toEqual({ found: true, before: "- B" });
		expect(out.commit).toBeNull();
		expect(calls).toHaveLength(1);
	});

	it("na repetição acha a linha já fechada por outra sessão e não grava", async () => {
		const calls = mockFetch([getRes("- B\n", "s1"), put(409), getRes("- B fechada\n", "s2")]);
		const out = await replaceLine(
			env,
			PATH,
			(l) => l.startsWith("- B"),
			(l) => (l.endsWith("fechada") ? null : `${l} fechada`),
			"m",
		);
		expect(out.commit).toBeNull();
		expect(out.result.found).toBe(true);
		expect(calls.filter((c) => c.method === "PUT")).toHaveLength(1);
	});
});

describe("removeLines", () => {
	it("remove as linhas que casam e devolve as removidas", async () => {
		const calls = mockFetch([getRes("cab\n- x1\n- keep\n- x2\n", "s"), putOk("c")]);
		const out = await removeLines(env, PATH, (l) => l.startsWith("- x"), "m");
		expect(out.result).toEqual(["- x1", "- x2"]);
		expect(decode(calls[1])).toBe("cab\n- keep\n");
	});

	it("não grava se nada casa", async () => {
		const calls = mockFetch([getRes("cab\n- keep\n", "s")]);
		const out = await removeLines(env, PATH, () => false, "m");
		expect(out).toEqual({ result: [], commit: null });
		expect(calls).toHaveLength(1);
	});
});
