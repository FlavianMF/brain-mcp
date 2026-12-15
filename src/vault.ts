// Regras do vault compartilhadas entre o sync, as ferramentas e o controle de acesso.

/** Pastas e arquivos que não entram no R2/índice (código, binários, ruído). */
const EXCLUDE_PREFIXES = [
	".git/",
	".obsidian/",
	"copilot/",
	"evaluator-bin/",
	"90_Assets/",
	"00_META/skills/",
	"outputs/",
	"node_modules/",
	"00_META/manifests/", // resumos repetidos de cada nota, geram ruído na busca
];
const EXCLUDE_FILES = new Set([
	"index.md", // catálogo gerado (~196 KB), gera ruído na busca
	"00_Inbox/notificacoes.md", // caixa de notificações: o conteúdo não pode voltar na busca
	"00_Inbox/notificacoes-arquivo.md",
]);
const SB_DRAFT = /^00_Inbox\/[0-9a-f]{8}-[^/]*\.md$/; // rascunhos do `sb` antes da consolidação

export function isIndexable(path: string): boolean {
	if (!path.endsWith(".md")) return false;
	if (EXCLUDE_FILES.has(path)) return false;
	if (SB_DRAFT.test(path)) return false;
	return !EXCLUDE_PREFIXES.some((p) => path.startsWith(p));
}

/** O escopo do manifest: `isIndexable`, menos `00_Inbox/`. O arquivo vazio fica fora por outro teste (tamanho). */
export function inManifestScope(path: string): boolean {
	return isIndexable(path) && !path.startsWith("00_Inbox/");
}

/** Pastas onde agentes podem ANEXAR (nunca sobrescrever) conteúdo a notas existentes. */
export const APPENDABLE_PREFIXES = [
	"20_Permanent_Notes/",
	"10_Literature_Notes/",
	"30_MOCs/",
	"40_Projects/",
];

export const INBOX_PATH = "00_Inbox/inbox.md";
export const LOG_PATH = "log.md";

/** Valida um caminho relativo dentro do vault. Lança erro se for suspeito. */
export function assertSafePath(path: string): string {
	const p = path.trim().replace(/^\.\//, "");
	if (
		!p ||
		p.startsWith("/") ||
		p.includes("\0") ||
		p.includes("\\") ||
		p.split("/").some((seg) => seg === ".." || seg === "." || seg === "")
	) {
		throw new Error(`Caminho inválido: ${path}`);
	}
	if (!p.endsWith(".md")) throw new Error("Só notas .md são permitidas.");
	return p;
}

/** Datas no fuso configurado (padrão America/Sao_Paulo). */
export function nowParts(tz: string) {
	const parts = new Intl.DateTimeFormat("en-GB", {
		timeZone: tz,
		year: "numeric",
		month: "2-digit",
		day: "2-digit",
		hour: "2-digit",
		minute: "2-digit",
		hour12: false,
	}).formatToParts(new Date());
	const get = (t: string) => parts.find((x) => x.type === t)?.value ?? "00";
	const hh = get("hour") === "24" ? "00" : get("hour");
	return {
		iso: `${get("year")}-${get("month")}-${get("day")}`, // AAAA-MM-DD
		inbox: `${get("day")}/${get("month")} ${hh}:${get("minute")}`, // dd/mm HH:MM
		stamp: `${get("year")}-${get("month")}-${get("day")} ${hh}:${get("minute")}`,
	};
}

export function allowedUsers(env: Env): Set<string> {
	return new Set(
		(env.ALLOWED_GITHUB_USERS ?? "")
			.split(",")
			.map((s) => s.trim().toLowerCase())
			.filter(Boolean),
	);
}

export function isAllowedUser(env: Env, login: string | undefined): boolean {
	if (!login) return false;
	return allowedUsers(env).has(login.toLowerCase());
}
