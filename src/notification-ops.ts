// Lógica das ferramentas de notificação. Sem MCP e sem zod: cada operação recebe `now` e devolve um objeto
// ou lança `NotificationError`. Contrato: docs/wayfinder/04-notificacoes-spec.md (Parte B).
import { ConflictError, FileMissingError, editFile, getFile, removeLines, replaceLine } from "./github";
import {
	NOTIFICATIONS_ARCHIVE_PATH,
	NOTIFICATIONS_PATH,
	type Notification,
	closeLine,
	formatLine,
	isExpired,
	newId,
	olderThan,
	parseAll,
	parseLine,
	validateFields,
} from "./notifications";

export type ErrorCode =
	| "invalid_input"
	| "secret_detected"
	| "inbox_missing"
	| "archive_missing"
	| "not_found"
	| "conflict";

export class NotificationError extends Error {
	constructor(
		public code: ErrorCode,
		message: string,
		public details: Record<string, unknown> = {},
	) {
		super(message);
	}
}

export const ARCHIVE_SUGGESTED_AT = 200;
const ID = /^n-[0-9a-f]{4}$/;
const ORIGEM = /^[^\s\[\]]+$/;

const SECRETS: RegExp[] = [
	/ghp_[A-Za-z0-9]{20,}/,
	/github_pat_[A-Za-z0-9_]{20,}/,
	/\bsk-[A-Za-z0-9_-]{20,}/,
	/\bAKIA[0-9A-Z]{16}\b/,
	/\bxox[abp]-[A-Za-z0-9-]{10,}/,
	/-----BEGIN [A-Z ]*PRIVATE KEY-----/,
	/\bBearer\s+[A-Za-z0-9._~+\/-]{20,}/i,
	/\b(password|senha|secret|token|api[_-]?key)\s*[:=]\s*\S{8,}/i,
];

/** Traduz os erros do `github.ts` para os códigos da spec. Repassa o resto. */
async function guard<T>(fn: () => Promise<T>): Promise<T> {
	try {
		return await fn();
	} catch (e) {
		if (e instanceof FileMissingError) {
			const code = e.path === NOTIFICATIONS_ARCHIVE_PATH ? "archive_missing" : "inbox_missing";
			throw new NotificationError(code, `O arquivo ${e.path} não existe. Peça a Flavian para criá-lo no vault.`, { path: e.path });
		}
		if (e instanceof ConflictError) {
			throw new NotificationError("conflict", `Outra gravação disputou ${e.path} nas 3 tentativas. Tente de novo.`, { path: e.path });
		}
		throw e;
	}
}

function invalid(message: string, details: Record<string, unknown> = {}): never {
	throw new NotificationError("invalid_input", message, details);
}

function checkOrigem(origem: string) {
	if (!ORIGEM.test(origem)) invalid("origem deve ser agente/projeto, sem espaço nem colchetes", { campo: "origem" });
}

const sameTema = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

// ---------------------------------------------------------------- notify

export type NotifyInput = { tema: string; resumo: string; nota: string; origem: string };
export type NotifyResult = { status: "created" | "replayed"; id: string; linha: string; commit: string | null };

export async function notify(env: Env, input: NotifyInput, now: string): Promise<NotifyResult> {
	const resumo = input.resumo.trim();
	const fields = { ...input, resumo, nota: input.nota.trim(), origem: input.origem.trim() };
	const bad = validateFields(fields);
	if (bad) invalid(bad);
	if (SECRETS.some((re) => re.test(resumo))) {
		throw new NotificationError("secret_detected", "O resumo parece conter um segredo. Remova-o e tente de novo.");
	}

	const out = await guard(() =>
		editFile<{ status: "created" | "replayed"; id: string; linha: string }>(
			env,
			NOTIFICATIONS_PATH,
			(text) => {
				const all = parseAll(text);
				const twin = all.find(
					(n) =>
						n.estado === "pendente" &&
						sameTema(n.tema, fields.tema) &&
						n.origem === fields.origem &&
						n.resumo === fields.resumo &&
						n.nota === fields.nota,
				);
				if (twin) return { text: null, result: { status: "replayed", id: twin.id, linha: formatLine(twin) } };
				const id = newId(all.map((n) => n.id));
				const linha = formatLine({ ...fields, id, data: now, estado: "pendente" });
				const base = text.endsWith("\n") ? text : `${text}\n`;
				return { text: `${base}${linha}\n`, result: { status: "created", id, linha } };
			},
			`docs(vault): notificação ${fields.tema} via MCP (${now})`,
		),
	);
	return { ...out.result, commit: out.commit };
}

// ---------------------------------------------------------------- list_notifications

export type ListInput = {
	temas?: string[];
	estado?: "pendente" | "fechada" | "todas";
	include_expired?: boolean;
	limit?: number;
};

export type ListedNotification = {
	id: string;
	data: string;
	tema: string;
	origem: string;
	resumo: string;
	nota: string;
	estado: "pendente" | "fechada";
	expirada: boolean;
	fechada_em?: string;
	fechada_por?: string;
};

export type ListResult = {
	notificacoes: ListedNotification[];
	total: number; // depois dos filtros, antes do limit
	ocultas_por_expiracao: number;
	linhas_ativas: number;
	arquivar_sugerido: boolean;
};

export async function listNotifications(env: Env, input: ListInput, now: string): Promise<ListResult> {
	const limit = input.limit ?? 50;
	if (!Number.isInteger(limit) || limit < 1 || limit > 200) invalid("limit deve ser um inteiro de 1 a 200", { campo: "limit" });
	const estado = input.estado ?? "pendente";
	const temas = input.temas?.map((t) => t.toLowerCase());

	const file = await getFile(env, NOTIFICATIONS_PATH);
	if (!file) throw new NotificationError("inbox_missing", `O arquivo ${NOTIFICATIONS_PATH} não existe.`, { path: NOTIFICATIONS_PATH });

	const all = parseAll(file.text);
	const matched = all
		.map((n, index) => ({ n, index }))
		.filter(({ n }) => (!temas || temas.includes(n.tema.toLowerCase())) && (estado === "todas" || n.estado === estado));

	const visible = matched.filter(({ n }) => input.include_expired || !isExpired(n, now));
	// Mais nova primeiro. Na mesma data, a linha mais abaixo no arquivo vem antes.
	visible.sort((a, b) => (a.n.data === b.n.data ? b.index - a.index : a.n.data < b.n.data ? 1 : -1));

	return {
		notificacoes: visible.slice(0, limit).map(({ n }) => ({
			id: n.id,
			data: n.data,
			tema: n.tema,
			origem: n.origem,
			resumo: n.resumo,
			nota: n.nota,
			estado: n.estado,
			expirada: isExpired(n, now),
			...(n.fechadaEm ? { fechada_em: n.fechadaEm, fechada_por: n.fechadaPor } : {}),
		})),
		total: visible.length,
		ocultas_por_expiracao: matched.length - visible.length,
		linhas_ativas: all.length,
		arquivar_sugerido: all.length >= ARCHIVE_SUGGESTED_AT,
	};
}

// ---------------------------------------------------------------- ack_notification

export type AckResult = {
	status: "closed" | "already_closed";
	id: string;
	closed_at: string;
	closed_by: string;
	commit?: string;
};

export async function ackNotification(env: Env, input: { id: string; origem: string }, now: string): Promise<AckResult> {
	const id = input.id.trim();
	const origem = input.origem.trim();
	if (!ID.test(id)) invalid("id deve ter o molde n-xxxx (4 dígitos hexadecimais)", { campo: "id" });
	checkOrigem(origem);

	const out = await guard(() =>
		replaceLine(
			env,
			NOTIFICATIONS_PATH,
			(line) => parseLine(line)?.id === id,
			(line) => closeLine(line, now, origem),
			`docs(vault): fecha notificação ${id} via MCP (${now})`,
		),
	);
	const r = out.result;
	if (!r.found) throw new NotificationError("not_found", `Nenhuma notificação com o id ${id}.`, { id });
	if (r.after !== undefined && out.commit) return { status: "closed", id, closed_at: now, closed_by: origem, commit: out.commit };

	// Já estava fechada: devolve os dados do primeiro fechamento.
	const first = r.before ? parseLine(r.before) : null;
	if (!first?.fechadaEm || !first.fechadaPor) {
		throw new Error(`Linha ${id} sem dados de fechamento.`); // não deve ocorrer: parseLine exige o sufixo
	}
	return { status: "already_closed", id, closed_at: first.fechadaEm, closed_by: first.fechadaPor };
}

// ---------------------------------------------------------------- archive_notifications

export type ArchiveInput = { dias?: number; dry_run?: boolean };
export type ArchiveResult = { movidas: number; ja_no_arquivo: number; restantes: number; ids: string[]; dry_run: boolean };

const isEligible = (n: Notification, now: string, dias: number) =>
	n.estado === "fechada" && !!n.fechadaEm && olderThan(n.fechadaEm, now, dias);

type Eligible = { id: string; raw: string };

/** Linhas elegíveis que ainda não estão no arquivo de arquivo. */
function missingFromArchive(archiveText: string, eligible: Eligible[]): Eligible[] {
	const there = new Set(parseAll(archiveText).map((n) => n.id));
	return eligible.filter((e) => !there.has(e.id));
}

export async function archiveNotifications(env: Env, input: ArchiveInput, now: string): Promise<ArchiveResult> {
	const dias = input.dias ?? 30;
	if (!Number.isInteger(dias) || dias < 1) invalid("dias deve ser um inteiro maior ou igual a 1", { campo: "dias" });
	const dry = input.dry_run ?? false;

	// Passo 1: lê o arquivo ativo e escolhe as linhas elegíveis.
	const active = await getFile(env, NOTIFICATIONS_PATH);
	if (!active) throw new NotificationError("inbox_missing", `O arquivo ${NOTIFICATIONS_PATH} não existe.`, { path: NOTIFICATIONS_PATH });
	const archive = await getFile(env, NOTIFICATIONS_ARCHIVE_PATH);
	if (!archive) {
		throw new NotificationError("archive_missing", `O arquivo ${NOTIFICATIONS_ARCHIVE_PATH} não existe.`, {
			path: NOTIFICATIONS_ARCHIVE_PATH,
		});
	}

	// Guarda o texto original de cada linha: o arquivo recebe a linha idêntica.
	const eligible: Eligible[] = [];
	let total = 0;
	for (const raw of active.text.split("\n")) {
		const n = parseLine(raw);
		if (!n) continue;
		total++;
		if (isEligible(n, now, dias)) eligible.push({ id: n.id, raw: raw.trimEnd() });
	}
	const ids = eligible.map((e) => e.id);
	const restantes = total - eligible.length;

	// Passo 2: descarta os ids que já estão no arquivo de arquivo.
	const toAppend = missingFromArchive(archive.text, eligible);
	if (dry) return { movidas: toAppend.length, ja_no_arquivo: eligible.length - toAppend.length, restantes, ids, dry_run: true };
	if (eligible.length === 0) return { movidas: 0, ja_no_arquivo: 0, restantes, ids: [], dry_run: false };

	// Passo 3: anexa ao arquivo de arquivo ANTES de remover. A leitura se repete a cada tentativa.
	const appended = await guard(() =>
		editFile<number>(
			env,
			NOTIFICATIONS_ARCHIVE_PATH,
			(text) => {
				const fresh = missingFromArchive(text, eligible);
				if (fresh.length === 0) return { text: null, result: 0 };
				const base = text.endsWith("\n") ? text : `${text}\n`;
				return { text: `${base}${fresh.map((e) => e.raw).join("\n")}\n`, result: fresh.length };
			},
			`docs(vault): arquiva ${eligible.length} notificações via MCP (${now})`,
		),
	);

	// Passo 4: remove do arquivo ativo as linhas elegíveis. Se falhar, a próxima chamada pula o passo 3.
	const idSet = new Set(ids);
	await guard(() =>
		removeLines(
			env,
			NOTIFICATIONS_PATH,
			(line) => {
				const n = parseLine(line);
				return !!n && n.estado === "fechada" && idSet.has(n.id);
			},
			`docs(vault): remove ${eligible.length} notificações arquivadas via MCP (${now})`,
		),
	);

	return { movidas: appended.result, ja_no_arquivo: eligible.length - appended.result, restantes, ids, dry_run: false };
}
