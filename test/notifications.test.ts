import { describe, expect, it } from "vitest";
import {
	type Notification,
	closeLine,
	formatLine,
	isExpired,
	newId,
	olderThan,
	parseAll,
	parseLine,
	validateFields,
} from "../src/notifications";

const PENDENTE: Notification = {
	id: "n-3f9a",
	data: "2026-12-12 09:12",
	tema: "archify",
	origem: "claude/home",
	resumo: "Resumo curto.",
	nota: "Capella MBSE",
	estado: "pendente",
};
const LINHA = "- [ ] [2026-12-12 09:12] [tema: archify] [origem: claude/home] Resumo curto. → [[Capella MBSE]] ^n-3f9a";
const FECHADA_LINHA =
	"- [x] [2026-12-12 09:12] [tema: archify] [origem: claude/home] Resumo curto. → [[Capella MBSE]] ✓ 2026-12-13 08:40 claude/home ^n-3f9a";

describe("formatLine e parseLine", () => {
	it("formata a linha pendente como na spec", () => {
		expect(formatLine(PENDENTE)).toBe(LINHA);
	});

	it("formata a linha fechada com o sufixo antes do id", () => {
		const n: Notification = { ...PENDENTE, estado: "fechada", fechadaEm: "2026-12-13 08:40", fechadaPor: "claude/home" };
		expect(formatLine(n)).toBe(FECHADA_LINHA);
	});

	it("ida e volta preservam a notificação", () => {
		expect(parseLine(LINHA)).toEqual(PENDENTE);
		const fechada = parseLine(FECHADA_LINHA);
		expect(fechada).toMatchObject({ estado: "fechada", fechadaEm: "2026-12-13 08:40", fechadaPor: "claude/home" });
		expect(formatLine(fechada as Notification)).toBe(FECHADA_LINHA);
	});

	it("mantém seta e colchetes dentro do resumo", () => {
		const resumo = "Mudou a → fase e o [x] ficou.";
		const n = { ...PENDENTE, resumo };
		expect(parseLine(formatLine(n))?.resumo).toBe(resumo);
	});

	it.each([
		["linha de captura comum", "- [ ] [12/12 09:12] texto da captura"],
		["sem block id", LINHA.replace(" ^n-3f9a", "")],
		["id fora do molde", LINHA.replace("n-3f9a", "x-3f9a")],
		["fechada sem sufixo", LINHA.replace("- [ ]", "- [x]")],
		["pendente com sufixo", FECHADA_LINHA.replace("- [x]", "- [ ]")],
		["sem link", LINHA.replace(" → [[Capella MBSE]]", "")],
		["texto solto", "# Notificações"],
	])("recusa %s", (_nome, linha) => {
		expect(parseLine(linha)).toBeNull();
	});

	it("tolera espaço no fim da linha", () => {
		expect(parseLine(`${LINHA}  `)).toEqual(PENDENTE);
	});

	it("recusa formatar campo inválido", () => {
		expect(() => formatLine({ ...PENDENTE, tema: "dois temas" })).toThrow();
		expect(() => formatLine({ ...PENDENTE, id: "abc" })).toThrow();
		expect(() => formatLine({ ...PENDENTE, estado: "fechada" })).toThrow();
	});
});

describe("parseAll", () => {
	it("lê só as linhas de notificação, na ordem do arquivo", () => {
		const texto = `---\ntitle: Notificações\n---\n\n${LINHA}\nlixo\n${FECHADA_LINHA.replace("n-3f9a", "n-0001")}\n`;
		expect(parseAll(texto).map((n) => n.id)).toEqual(["n-3f9a", "n-0001"]);
	});
});

describe("closeLine", () => {
	it("fecha a linha pendente", () => {
		expect(closeLine(LINHA, "2026-12-13 08:40", "claude/home")).toBe(FECHADA_LINHA);
	});

	it("devolve null se já está fechada ou não é notificação", () => {
		expect(closeLine(FECHADA_LINHA, "2026-12-14 10:00", "codex/home")).toBeNull();
		expect(closeLine("- [ ] captura comum", "2026-12-14 10:00", "codex/home")).toBeNull();
	});
});

describe("validateFields", () => {
	const ok = { tema: "brain-mcp", resumo: "Fase 1 pronta.", nota: "brain-mcp", origem: "claude/home" };

	it("aceita campos válidos", () => {
		expect(validateFields(ok)).toBeNull();
	});

	it.each([
		["tema com espaço", { tema: "brain mcp" }],
		["tema vazio", { tema: "" }],
		["resumo vazio", { resumo: "  " }],
		["resumo com quebra de linha", { resumo: "a\nb" }],
		["resumo com 301 caracteres", { resumo: "a".repeat(301) }],
		["nota com colchetes", { nota: "[[x]]" }],
		["nota com barra vertical", { nota: "a|b" }],
		["origem com espaço", { origem: "claude home" }],
		["origem vazia", { origem: "" }],
	])("recusa %s", (_nome, parte) => {
		expect(validateFields({ ...ok, ...parte })).not.toBeNull();
	});

	it("aceita resumo com 300 caracteres", () => {
		expect(validateFields({ ...ok, resumo: "a".repeat(300) })).toBeNull();
	});
});

describe("newId", () => {
	it("gera n- mais 4 hex", () => {
		expect(newId([], () => 0x3f9a)).toBe("n-3f9a");
		expect(newId([], () => 1)).toBe("n-0001");
	});

	it("pula um id já usado", () => {
		const seq = [0x3f9a, 0x3f9a, 0x0002];
		expect(newId(["n-3f9a"], () => seq.shift() as number)).toBe("n-0002");
	});

	it("falha se os 65536 ids estão usados", () => {
		const todos = Array.from({ length: 0x10000 }, (_, i) => `n-${i.toString(16).padStart(4, "0")}`);
		expect(() => newId(todos)).toThrow();
	});
});

describe("expiração", () => {
	it("passa de 30 dias só depois de 30 dias completos", () => {
		expect(olderThan("2026-11-14 09:12", "2026-12-14 09:12", 30)).toBe(false); // exatamente 30 dias
		expect(olderThan("2026-11-14 09:12", "2026-12-14 09:13", 30)).toBe(true);
		expect(olderThan("2026-11-14 09:12", "2026-12-14 09:11", 30)).toBe(false);
	});

	it("cruza a virada do ano", () => {
		expect(olderThan("2026-11-30 10:00", "2027-01-05 10:00", 30)).toBe(true);
		expect(olderThan("2026-12-20 10:00", "2027-01-05 10:00", 30)).toBe(false);
	});

	it("só a pendente expira", () => {
		const velha = { ...PENDENTE, data: "2026-10-01 09:00" };
		const agora = "2026-12-14 09:00";
		expect(isExpired(velha, agora)).toBe(true);
		expect(isExpired({ ...velha, estado: "fechada", fechadaEm: "2026-10-02 09:00", fechadaPor: "x/y" }, agora)).toBe(false);
		expect(isExpired(PENDENTE, agora)).toBe(false);
	});
});
