// O arquivo de casos vem do vault (`00_META/skills/second-brain-sync/scripts/fixtures/connections_cases.json`).
// O `sb.py` e este teste leem o mesmo arquivo, para o parser de `## Conexões` não divergir.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { connectionItems, extractLinks, judgeConnection, linkStem, parseConnections } from "../src/links";

const cases = JSON.parse(readFileSync(join(__dirname, "fixtures", "connections_cases.json"), "utf8")) as {
	cases: { line: string; target: string; verdict: string }[];
};

describe("judgeConnection: casos do vault", () => {
	it.each(cases.cases.map((c) => [c.line, c] as const))("%s", (_line, c) => {
		const item = c.line.replace(/^[-*]\s+/, "");
		expect(judgeConnection(item)).toMatchObject({ target: c.target, verdict: c.verdict });
	});
});

describe("connectionItems", () => {
	it("lê só a seção `## Conexões` e junta a linha indentada", () => {
		const body = "# T\n\n## Outra\n\n- [[X]]: fora\n\n## Conexões\n\n- [[A]]: dentro do item\n  continua aqui\n- [[B]]\n\n## Fim\n\n- [[C]]: fora";
		expect(connectionItems(body)).toEqual(["[[A]]: dentro do item continua aqui", "[[B]]"]);
		expect(parseConnections(body).map((c) => c.verdict)).toEqual(["ok", "bare"]);
	});

	it("ignora a seção dentro de bloco de código", () => {
		expect(connectionItems("```\n## Conexões\n- [[A]]: x y z\n```")).toEqual([]);
	});
});

describe("extractLinks", () => {
	it("tira âncora, texto e extensão do alvo", () => {
		expect(linkStem("Nota#Seção")).toBe("Nota");
		expect(linkStem("Nota|texto")).toBe("Nota");
		expect(linkStem("Nota.md")).toBe("Nota");
		expect(linkStem("Nota#^id|x")).toBe("Nota");
	});

	it("não valida anexo, e informa a linha do problema", () => {
		const { links, problems } = extractLinks("a\n![[foto.png]] [[Real]]\n[[...]]", "Minha");
		expect(links.map((l) => l.stem)).toEqual(["Real"]);
		expect(problems).toEqual([{ link: "[[...]]", reason: "literal", line: 3 }]);
	});
});

describe("benchmark do validador", () => {
	it("avisa, sem falhar, se o CPU passa de 1 ms num corpo típico", () => {
		const body = `${"Parágrafo com [[Alvo]] e texto comum. ".repeat(60)}\n\n## Conexões\n\n${"- [[Outro]]: explica o ponto central da nota\n".repeat(8)}`;
		extractLinks(body, "Minha"); // aquece o JIT
		const start = performance.now();
		const runs = 200;
		for (let i = 0; i < runs; i++) {
			extractLinks(body, "Minha");
			parseConnections(body);
		}
		const perCall = (performance.now() - start) / runs;
		if (perCall > 1) console.warn(`validador de links: ${perCall.toFixed(2)} ms por chamada (limite de aviso: 1 ms)`);
		expect(perCall).toBeGreaterThan(0);
	});
});
