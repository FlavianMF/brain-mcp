import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	NotificationError,
	ackNotification,
	archiveNotifications,
	listNotifications,
	notify,
} from "../src/notification-ops";
import { NOTIFICATIONS_ARCHIVE_PATH as ARCHIVE, NOTIFICATIONS_PATH as ACTIVE, parseAll } from "../src/notifications";
import { FakeGithub } from "./fake-github";

const env = { VAULT_GITHUB_TOKEN: "t", VAULT_REPO: "o/r", VAULT_BRANCH: "master" } as unknown as Env;
const NOW = "2026-12-14 10:00";
const HEAD = "---\ntitle: Notificações\ntype: inbox\ntags: []\ncreated: 2026-12-14\n---\n\n";
const ARCHIVE_HEAD = HEAD.replace("Notificações", "Notificações (arquivo)");

const pend = (id: string, data: string, tema = "archify", resumo = `Resumo ${id}.`) =>
	`- [ ] [${data}] [tema: ${tema}] [origem: claude/home] ${resumo} → [[Capella MBSE]] ^${id}`;
const done = (id: string, data: string, fechada: string, tema = "archify") =>
	`- [x] [${data}] [tema: ${tema}] [origem: claude/home] Resumo ${id}. → [[Capella MBSE]] ✓ ${fechada} codex/home ^${id}`;

let gh: FakeGithub;
beforeEach(() => {
	gh = new FakeGithub();
	gh.install();
});
afterEach(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

const code = async (p: Promise<unknown>) => {
	try {
		await p;
	} catch (e) {
		if (e instanceof NotificationError) return e.code;
		throw e;
	}
	return "ok";
};

describe("notify", () => {
	const input = { tema: "brain-mcp", resumo: "Fase 2 pronta.", nota: "brain-mcp", origem: "claude/home" };

	it("cria a linha pendente com data do Worker e id novo", async () => {
		gh.set(ACTIVE, HEAD);
		const r = await notify(env, input, NOW);
		expect(r.status).toBe("created");
		expect(r.id).toMatch(/^n-[0-9a-f]{4}$/);
		expect(r.commit).toBe("commit1");
		expect(gh.text(ACTIVE)).toBe(
			`${HEAD}- [ ] [${NOW}] [tema: brain-mcp] [origem: claude/home] Fase 2 pronta. → [[brain-mcp]] ^${r.id}\n`,
		);
	});

	it("devolve replayed com o mesmo id e sem commit novo", async () => {
		gh.set(ACTIVE, HEAD);
		const a = await notify(env, input, NOW);
		const b = await notify(env, { ...input, tema: "Brain-MCP" }, "2026-12-14 11:00");
		expect(b).toMatchObject({ status: "replayed", id: a.id, commit: null });
		expect(gh.commits).toHaveLength(1);
	});

	it("não repete contra uma linha já fechada", async () => {
		gh.set(ACTIVE, `${HEAD}${done("n-0001", "2026-12-01 09:00", "2026-12-02 09:00", "brain-mcp").replace("Resumo n-0001.", "Fase 2 pronta.").replace("Capella MBSE", "brain-mcp")}\n`);
		const r = await notify(env, input, NOW);
		expect(r.status).toBe("created");
	});

	it("não reaproveita um id existente", async () => {
		gh.set(ACTIVE, `${HEAD}${pend("n-0000", "2026-12-01 09:00")}\n`);
		vi.spyOn(Math, "random").mockReturnValueOnce(0).mockReturnValueOnce(1 / 0x10000);
		const r = await notify(env, input, NOW);
		expect(r.id).toBe("n-0001");
	});

	it("falha com inbox_missing sem criar o arquivo", async () => {
		expect(await code(notify(env, input, NOW))).toBe("inbox_missing");
		expect(gh.files.size).toBe(0);
	});

	it.each([
		["tema inválido", { tema: "dois temas" }],
		["resumo com quebra de linha", { resumo: "a\nb" }],
		["resumo com 301 caracteres", { resumo: "a".repeat(301) }],
		["origem vazia", { origem: "" }],
	])("recusa %s com invalid_input", async (_n, parte) => {
		gh.set(ACTIVE, HEAD);
		expect(await code(notify(env, { ...input, ...parte }, NOW))).toBe("invalid_input");
		expect(gh.commits).toHaveLength(0);
	});

	it.each(["ghp_" + "a".repeat(30), "token: abcdefgh12345", "AKIA" + "A".repeat(16)])("detecta segredo %#", async (segredo) => {
		gh.set(ACTIVE, HEAD);
		expect(await code(notify(env, { ...input, resumo: `Chave ${segredo} no log.` }, NOW))).toBe("secret_detected");
		expect(gh.commits).toHaveLength(0);
	});

	it("relê e grava de novo quando outra sessão grava no meio", async () => {
		gh.set(ACTIVE, HEAD);
		let first = true;
		gh.failPut = () => {
			if (!first) return undefined;
			first = false;
			gh.set(ACTIVE, `${HEAD}${pend("n-0abc", "2026-12-14 09:00")}\n`); // outra sessão gravou
			return 409;
		};
		const r = await notify(env, input, NOW);
		expect(parseAll(gh.text(ACTIVE) as string).map((n) => n.id)).toContain("n-0abc");
		expect(parseAll(gh.text(ACTIVE) as string)).toHaveLength(2);
		expect(r.status).toBe("created");
	});

	it("devolve conflict depois de 3 tentativas", async () => {
		gh.set(ACTIVE, HEAD);
		gh.failPut = () => 409;
		expect(await code(notify(env, input, NOW))).toBe("conflict");
	});
});

describe("list_notifications", () => {
	const corpo = [
		pend("n-0001", "2026-12-10 09:00", "archify"),
		pend("n-0002", "2026-12-12 09:00", "brain-mcp"),
		pend("n-0003", "2026-10-01 09:00", "archify"), // expirada
		done("n-0004", "2026-12-01 09:00", "2026-12-02 09:00", "brain-mcp"),
		pend("n-0005", "2026-12-12 09:00", "archify"), // mesma data de n-0002
	].join("\n");

	beforeEach(() => gh.set(ACTIVE, `${HEAD}${corpo}\n`));

	it("padrão: só pendentes, sem expiradas, da mais nova para a mais antiga", async () => {
		const r = await listNotifications(env, {}, NOW);
		expect(r.notificacoes.map((n) => n.id)).toEqual(["n-0005", "n-0002", "n-0001"]);
		expect(r).toMatchObject({ total: 3, ocultas_por_expiracao: 1, linhas_ativas: 5, arquivar_sugerido: false });
	});

	it("include_expired mostra a expirada, marcada", async () => {
		const r = await listNotifications(env, { include_expired: true }, NOW);
		expect(r.notificacoes.find((n) => n.id === "n-0003")?.expirada).toBe(true);
		expect(r.ocultas_por_expiracao).toBe(0);
	});

	it("filtra por temas sem diferença de maiúscula", async () => {
		const r = await listNotifications(env, { temas: ["ARCHIFY"] }, NOW);
		expect(r.notificacoes.map((n) => n.id)).toEqual(["n-0005", "n-0001"]);
		expect(r.ocultas_por_expiracao).toBe(1);
	});

	it("estado fechada traz os dados do fechamento", async () => {
		const r = await listNotifications(env, { estado: "fechada" }, NOW);
		expect(r.notificacoes).toEqual([
			expect.objectContaining({ id: "n-0004", estado: "fechada", fechada_em: "2026-12-02 09:00", fechada_por: "codex/home", expirada: false }),
		]);
	});

	it("estado todas soma pendentes e fechadas", async () => {
		expect((await listNotifications(env, { estado: "todas" }, NOW)).total).toBe(4);
	});

	it("aplica limit mas mantém o total", async () => {
		const r = await listNotifications(env, { limit: 1 }, NOW);
		expect(r.notificacoes).toHaveLength(1);
		expect(r.total).toBe(3);
	});

	it.each([0, 201, 1.5])("recusa limit %s", async (limit) => {
		expect(await code(listNotifications(env, { limit }, NOW))).toBe("invalid_input");
	});

	it("avisa para arquivar com 200 linhas", async () => {
		const muitas = Array.from({ length: 200 }, (_, i) => pend(`n-${i.toString(16).padStart(4, "0")}`, "2026-12-13 09:00")).join("\n");
		gh.set(ACTIVE, `${HEAD}${muitas}\n`);
		expect(await listNotifications(env, { limit: 1 }, NOW)).toMatchObject({ linhas_ativas: 200, arquivar_sugerido: true });
	});

	it("devolve inbox_missing", async () => {
		gh.files.clear();
		expect(await code(listNotifications(env, {}, NOW))).toBe("inbox_missing");
	});

	it("não grava nada", async () => {
		await listNotifications(env, {}, NOW);
		expect(gh.commits).toHaveLength(0);
	});
});

describe("ack_notification", () => {
	beforeEach(() => gh.set(ACTIVE, `${HEAD}${pend("n-0001", "2026-12-10 09:00")}\n${pend("n-0002", "2026-12-11 09:00")}\n`));

	it("fecha só a linha do id", async () => {
		const r = await ackNotification(env, { id: "n-0002", origem: "codex/home" }, NOW);
		expect(r).toEqual({ status: "closed", id: "n-0002", closed_at: NOW, closed_by: "codex/home", commit: "commit1" });
		expect(gh.text(ACTIVE)).toBe(
			`${HEAD}${pend("n-0001", "2026-12-10 09:00")}\n${done("n-0002", "2026-12-11 09:00", NOW)}\n`,
		);
	});

	it("a segunda chamada devolve already_closed com o primeiro fechamento e sem commit", async () => {
		await ackNotification(env, { id: "n-0001", origem: "claude/home" }, NOW);
		const r = await ackNotification(env, { id: "n-0001", origem: "codex/home" }, "2026-12-15 08:00");
		expect(r).toEqual({ status: "already_closed", id: "n-0001", closed_at: NOW, closed_by: "claude/home" });
		expect(gh.commits).toHaveLength(1);
	});

	it("devolve not_found, inbox_missing e invalid_input", async () => {
		expect(await code(ackNotification(env, { id: "n-ffff", origem: "a/b" }, NOW))).toBe("not_found");
		expect(await code(ackNotification(env, { id: "xx", origem: "a/b" }, NOW))).toBe("invalid_input");
		expect(await code(ackNotification(env, { id: "n-0001", origem: "a b" }, NOW))).toBe("invalid_input");
		gh.files.clear();
		expect(await code(ackNotification(env, { id: "n-0001", origem: "a/b" }, NOW))).toBe("inbox_missing");
	});

	it("devolve already_closed se outra sessão fechou durante a disputa", async () => {
		let first = true;
		gh.failPut = () => {
			if (!first) return undefined;
			first = false;
			gh.set(ACTIVE, `${HEAD}${done("n-0001", "2026-12-10 09:00", "2026-12-14 09:59")}\n`);
			return 409;
		};
		const r = await ackNotification(env, { id: "n-0001", origem: "claude/home" }, NOW);
		expect(r.status).toBe("already_closed");
		expect(r.closed_by).toBe("codex/home");
		expect(gh.commits).toHaveLength(0);
	});

	it("devolve conflict depois de 3 tentativas", async () => {
		gh.failPut = () => 422;
		expect(await code(ackNotification(env, { id: "n-0001", origem: "a/b" }, NOW))).toBe("conflict");
	});
});

describe("archive_notifications", () => {
	const ativo = [
		pend("n-0001", "2026-10-01 09:00"), // pendente expirada: fica
		done("n-0002", "2026-10-01 09:00", "2026-11-01 09:00"), // fechada há 43 dias: sai
		done("n-0003", "2026-12-01 09:00", "2026-12-10 09:00"), // fechada há 4 dias: fica
		done("n-0004", "2026-10-02 09:00", "2026-11-05 09:00"), // sai
	];

	beforeEach(() => {
		gh.set(ACTIVE, `${HEAD}${ativo.join("\n")}\n`);
		gh.set(ARCHIVE, ARCHIVE_HEAD);
	});

	it("dry_run devolve os números e não grava", async () => {
		const r = await archiveNotifications(env, { dry_run: true }, NOW);
		expect(r).toEqual({ movidas: 2, ja_no_arquivo: 0, restantes: 2, ids: ["n-0002", "n-0004"], dry_run: true });
		expect(gh.commits).toHaveLength(0);
	});

	it("anexa as linhas idênticas ao arquivo e remove do ativo", async () => {
		const r = await archiveNotifications(env, {}, NOW);
		expect(r).toEqual({ movidas: 2, ja_no_arquivo: 0, restantes: 2, ids: ["n-0002", "n-0004"], dry_run: false });
		expect(gh.text(ARCHIVE)).toBe(`${ARCHIVE_HEAD}${ativo[1]}\n${ativo[3]}\n`);
		expect(gh.text(ACTIVE)).toBe(`${HEAD}${ativo[0]}\n${ativo[2]}\n`);
		expect(gh.commits.map((c) => c.path)).toEqual([ARCHIVE, ACTIVE]); // anexa antes de remover
	});

	it("a segunda chamada não move nada", async () => {
		await archiveNotifications(env, {}, NOW);
		const r = await archiveNotifications(env, {}, NOW);
		expect(r).toEqual({ movidas: 0, ja_no_arquivo: 0, restantes: 2, ids: [], dry_run: false });
		expect(gh.commits).toHaveLength(2);
	});

	it("respeita dias: com 60 dias nada sai, com 1 sai também a fechada recente", async () => {
		expect((await archiveNotifications(env, { dias: 60, dry_run: true }, NOW)).ids).toEqual([]);
		expect((await archiveNotifications(env, { dias: 1, dry_run: true }, NOW)).ids).toEqual(["n-0002", "n-0003", "n-0004"]);
	});

	it("nunca move pendente, mesmo expirada", async () => {
		expect((await archiveNotifications(env, { dias: 1 }, NOW)).ids).not.toContain("n-0001");
		expect(gh.text(ACTIVE)).toContain("^n-0001");
	});

	it("se a remoção falha, a linha fica nos dois arquivos e a chamada seguinte conclui sem duplicar", async () => {
		gh.failPut = (path) => (path === ACTIVE ? 500 : undefined);
		await expect(archiveNotifications(env, {}, NOW)).rejects.toThrow(/500/);
		expect(gh.text(ARCHIVE)).toContain("^n-0002");
		expect(gh.text(ACTIVE)).toContain("^n-0002");

		gh.failPut = () => undefined;
		const r = await archiveNotifications(env, {}, NOW);
		expect(r).toMatchObject({ movidas: 0, ja_no_arquivo: 2, restantes: 2 });
		expect(gh.text(ACTIVE)).not.toContain("^n-0002");
		expect(gh.text(ARCHIVE)?.match(/\^n-0002/g)).toHaveLength(1);
	});

	it("dry_run depois da falha parcial conta as linhas como ja_no_arquivo", async () => {
		gh.failPut = (path) => (path === ACTIVE ? 500 : undefined);
		await expect(archiveNotifications(env, {}, NOW)).rejects.toThrow();
		gh.failPut = () => undefined;
		expect(await archiveNotifications(env, { dry_run: true }, NOW)).toMatchObject({ movidas: 0, ja_no_arquivo: 2 });
	});

	it("devolve inbox_missing antes de archive_missing", async () => {
		gh.files.clear();
		expect(await code(archiveNotifications(env, {}, NOW))).toBe("inbox_missing");
		gh.set(ACTIVE, HEAD);
		expect(await code(archiveNotifications(env, {}, NOW))).toBe("archive_missing");
	});

	it.each([0, -1, 1.5])("recusa dias %s", async (dias) => {
		expect(await code(archiveNotifications(env, { dias }, NOW))).toBe("invalid_input");
	});

	it("devolve conflict se o arquivo de arquivo disputa 3 vezes", async () => {
		gh.failPut = (path) => (path === ARCHIVE ? 409 : undefined);
		expect(await code(archiveNotifications(env, {}, NOW))).toBe("conflict");
		expect(gh.text(ACTIVE)).toContain("^n-0002");
	});
});
