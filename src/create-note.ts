// `create_note`: cria uma nota perene com um commit atômico (spec 03, partes B e C).
// O commit leva a nota, a linha no MOC, a linha no `log.md` e os shards do manifest.
// Este módulo não conhece o Worker. As dependências entram por `CreateNoteDeps`, e os testes as trocam.
import { catalogRow, extractSummary } from "./catalog";
import { BY_TYPE_DIR, INDEX_PATH, isShardOf, planManifestUpdate } from "./manifest";
import { type FieldIssue, type CreateNoteFrontmatter, parseCreateFrontmatter } from "./schema";
import { scanSecrets } from "./secrets";
import { type TreeChange, RefMovedError } from "./github";
import {
	type LinkDeps,
	type SearchHit,
	CONNECTION_FOLDERS,
	checkAliasFormat,
	checkConnections,
	distinctStems,
	extractLinks,
	findAliasCollisions,
	findUnresolved,
	stemOfPath,
	suggestTargets,
} from "./links";

export const CREATE_FOLDERS = ["20_Permanent_Notes", "10_Literature_Notes", "30_MOCs", "40_Projects"] as const;
export type CreateFolder = (typeof CREATE_FOLDERS)[number];

export const BODY_MAX = 20000;
export const DEFAULT_DUPLICATE_THRESHOLD = 0.8;
const MAX_ATTEMPTS = 3;
const TITLE_MAX = 150;
const KEY_RE = /^[A-Za-z0-9._:-]{1,128}$/;
const UNSAFE_TITLE_CHARS = /[\\/:*?"<>|#^[\]]/g;
const LOG_PATH = "log.md";

export type CreateNoteInput = {
	folder: string;
	title: string;
	frontmatter: unknown;
	body: string;
	moc?: string;
	idempotency_key?: string;
	new_because?: string;
};

export type CreateNoteResult = { status: "created" | "replayed"; path: string; commit: string; moc: string | null };

export type ErrorCode =
	| "invalid_frontmatter"
	| "invalid_input"
	| "body_too_long"
	| "secret_detected"
	| "moc_not_found"
	| "exists"
	| "duplicate"
	| "idempotency_conflict"
	| "conflict"
	| "invalid_links"
	| "invalid_connections"
	| "unresolved_links"
	| "invalid_aliases";

export class CreateNoteError extends Error {
	constructor(
		public code: ErrorCode,
		message: string,
		public details?: unknown,
	) {
		super(message);
	}
}

export type { SearchHit } from "./links";

export type CreateNoteDeps = LinkDeps & {
	now(): { iso: string; stamp: string };
	/** Nomes dos arquivos de `00_META/manifests/by_type/` numa ref. */
	listShards(ref: string): Promise<string[]>;
	/** Cria o commit e move a branch. Lança `RefMovedError` se o ref andou. */
	commit(parent: string, changes: TreeChange[], message: string): Promise<string>;
	kvGet(key: string): Promise<string | null>;
	kvPut(key: string, value: string): Promise<void>;
	duplicateThreshold: number;
};

/** Tira os caracteres que o nome de arquivo ou o link `[[...]]` não aceitam. */
export function sanitizeTitle(title: string): string {
	return title.replace(UNSAFE_TITLE_CHARS, "").split(/\s+/).filter(Boolean).join(" ");
}

function stableStringify(value: unknown): string {
	if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
	if (value && typeof value === "object") {
		const entries = Object.entries(value as Record<string, unknown>)
			.filter(([, v]) => v !== undefined)
			.sort(([a], [b]) => (a < b ? -1 : 1));
		return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableStringify(v)}`).join(",")}}`;
	}
	return JSON.stringify(value);
}

async function sha256(text: string): Promise<string> {
	const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
	return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

const FIELD_ORDER = [
	"title", "type", "tags", "aliases", "created", "provenance", "project", "confidence", "scope", "status",
	"seen_in", "verified", "supersedes", "fase", "prioridade", "proximo_passo", "bloqueio", "traycer_task",
] as const;

/** O frontmatter do vault é plano e lido à mão. Valor com quebra de linha ou vírgula numa lista o corrompe. */
function unsafeValues(data: Record<string, unknown>): FieldIssue[] {
	const issues: FieldIssue[] = [];
	for (const [field, value] of Object.entries(data)) {
		if (field === "aliases") continue; // o formato dos aliases tem código próprio: `invalid_aliases`
		const items = Array.isArray(value) ? value : [value];
		for (const item of items) {
			if (typeof item !== "string") continue;
			if (/[\r\n]/.test(item)) issues.push({ field, message: "o valor não pode ter quebra de linha" });
			else if (Array.isArray(value) && /[,[\]]/.test(item)) issues.push({ field, message: "item de lista sem vírgula nem colchete" });
			else if (!Array.isArray(value) && item.trimStart().startsWith("[")) issues.push({ field, message: "o valor não pode começar com `[`" });
		}
	}
	return issues;
}

export function serializeFrontmatter(data: CreateNoteFrontmatter): string {
	const record = data as Record<string, unknown>;
	const lines = ["---"];
	for (const key of FIELD_ORDER) {
		const value = record[key];
		if (value === undefined) continue;
		lines.push(`${key}: ${Array.isArray(value) ? `[${value.join(", ")}]` : String(value)}`);
	}
	lines.push("---");
	return `${lines.join("\n")}\n`;
}

type Checked = {
	folder: CreateFolder;
	stem: string;
	path: string;
	mocStem: string | null;
	mocPath: string | null;
	frontmatter: CreateNoteFrontmatter;
	frontmatterText: string;
	body: string;
	/** Alvos distintos dos links do corpo, ainda sem conferir se existem. */
	linkStems: string[];
};

function appendLine(text: string | null, addition: string): string {
	const base = text ?? "";
	return `${base}${base === "" || base.endsWith("\n") ? "" : "\n"}${addition}`;
}

export function checkInput(input: CreateNoteInput, today: string): Checked {
	const folder = input.folder as CreateFolder;
	if (!CREATE_FOLDERS.includes(folder)) {
		throw new CreateNoteError("invalid_input", `folder deve ser um de: ${CREATE_FOLDERS.join(", ")}.`, { field: "folder" });
	}
	if (typeof input.title !== "string" || !input.title.trim()) {
		throw new CreateNoteError("invalid_input", "title não pode ser vazio.", { field: "title" });
	}
	const stem = sanitizeTitle(input.title);
	if (!stem || stem.startsWith(".") || Array.from(stem).length > TITLE_MAX) {
		throw new CreateNoteError("invalid_input", `title vira um nome de arquivo inválido (use até ${TITLE_MAX} caracteres, sem ponto no início).`, { field: "title" });
	}
	if (typeof input.body !== "string" || !input.body.trim()) {
		throw new CreateNoteError("invalid_input", "body não pode ser vazio.", { field: "body" });
	}
	if (input.body.length > BODY_MAX) {
		throw new CreateNoteError("body_too_long", `O corpo passa de ${BODY_MAX} caracteres.`, { size: input.body.length, max: BODY_MAX });
	}
	if (input.idempotency_key !== undefined && !KEY_RE.test(input.idempotency_key)) {
		throw new CreateNoteError("invalid_input", "idempotency_key aceita 1 a 128 caracteres: letras, números, ponto, dois-pontos, hífen e sublinhado.", { field: "idempotency_key" });
	}
	let mocStem: string | null = null;
	if (folder === "30_MOCs") {
		if (input.moc !== undefined) {
			throw new CreateNoteError("invalid_input", "moc não se aplica a uma nota em 30_MOCs.", { field: "moc" });
		}
	} else {
		const raw = (input.moc ?? "").trim().replace(/\.md$/, "");
		if (!raw || sanitizeTitle(raw) !== raw) {
			throw new CreateNoteError("invalid_input", "moc deve ser o título de um MOC em 30_MOCs/, sem caminho.", { field: "moc" });
		}
		mocStem = raw;
	}

	if (!input.frontmatter || typeof input.frontmatter !== "object" || Array.isArray(input.frontmatter)) {
		throw new CreateNoteError("invalid_input", "frontmatter deve ser um objeto.", { field: "frontmatter" });
	}
	const raw = { ...(input.frontmatter as Record<string, unknown>) };
	const issues: FieldIssue[] = [];
	if (raw.title === undefined) raw.title = input.title.trim();
	else if (raw.title !== input.title.trim()) issues.push({ field: "title", message: "deve ser igual ao argumento `title`" });
	const parsed = parseCreateFrontmatter(raw, today);
	if (!parsed.ok) issues.push(...parsed.issues);
	else issues.push(...unsafeValues(parsed.data as Record<string, unknown>));
	if (!parsed.ok || issues.length) {
		throw new CreateNoteError("invalid_frontmatter", "O frontmatter não passou no schema.", { issues });
	}

	const body = input.body.trim();
	const { links, problems } = extractLinks(body, stem);
	if (problems.length) {
		throw new CreateNoteError("invalid_links", "O corpo tem link com forma proibida. Escreva o alvo como `[[Título da nota]]` ou troque o link por texto.", { items: problems });
	}
	if ((CONNECTION_FOLDERS as readonly string[]).includes(folder)) {
		const bad = checkConnections(body, stem, mocStem);
		if (bad.length) {
			throw new CreateNoteError(
				"invalid_connections",
				"`## Conexões` precisa de pelo menos 1 item no formato `- [[Alvo]]: por que se relaciona`, com contexto de 3 palavras ou mais.",
				{ items: bad },
			);
		}
	}
	const aliasProblems = checkAliasFormat(parsed.data.aliases, stem);
	if (aliasProblems.length) {
		throw new CreateNoteError("invalid_aliases", "O campo `aliases` não passou na validação de formato.", { items: aliasProblems });
	}
	return {
		folder,
		stem,
		path: `${folder}/${stem}.md`,
		mocStem,
		mocPath: mocStem ? `30_MOCs/${mocStem}.md` : null,
		frontmatter: parsed.data,
		frontmatterText: serializeFrontmatter(parsed.data),
		body,
		linkStems: distinctStems(links),
	};
}

async function findDuplicates(deps: CreateNoteDeps, c: Checked): Promise<SearchHit[]> {
	let hits: SearchHit[];
	try {
		hits = await deps.search(`${c.frontmatter.title}\n${extractSummary(c.body)}`);
	} catch (e) {
		// A busca fora do ar não deve travar a escrita. A trava de duplicata fica sem efeito nesta chamada.
		console.error("trava duplicate: busca falhou", String(e));
		return [];
	}
	const seen = new Set<string>();
	return hits
		.filter((h) => h.score >= deps.duplicateThreshold && h.key !== c.path)
		.filter((h) => CREATE_FOLDERS.some((f) => h.key.startsWith(`${f}/`)))
		.sort((a, b) => b.score - a.score)
		.filter((h) => !seen.has(h.key) && !!seen.add(h.key))
		.slice(0, 3);
}

/** O `fact` do `append_to_note` segue as regras de link do `create_note`: forma válida e alvo existente. */
export async function checkFactLinks(deps: LinkDeps, fact: string, path: string): Promise<void> {
	const { links, problems } = extractLinks(fact, stemOfPath(path));
	if (problems.length) {
		throw new CreateNoteError("invalid_links", "O fato tem link com forma proibida. Escreva `[[Título da nota]]` ou troque o link por texto.", { items: problems });
	}
	const unresolved = await findUnresolved(deps, distinctStems(links));
	if (unresolved.length) {
		throw new CreateNoteError(
			"unresolved_links",
			"O fato liga a nota que não existe. Crie o alvo antes, use uma sugestão ou troque o link por texto.",
			{ targets: await suggestTargets(deps, unresolved) },
		);
	}
}

/** Passo de rede dos links: colisão de alias primeiro (sem busca), depois alvo quebrado com sugestões. */
async function checkLinkTargets(deps: CreateNoteDeps, c: Checked): Promise<void> {
	const aliases = c.frontmatter.aliases ?? [];
	if (aliases.length) {
		const collisions = await findAliasCollisions(deps, aliases);
		if (collisions.length) {
			throw new CreateNoteError("invalid_aliases", "Um alias tem o mesmo nome de um arquivo do vault. Escolha outro alias.", { items: collisions });
		}
	}
	const unresolved = await findUnresolved(deps, c.linkStems);
	if (unresolved.length) {
		throw new CreateNoteError(
			"unresolved_links",
			"O corpo liga a nota que não existe. Crie o alvo antes, use uma sugestão ou troque o link por texto.",
			{ targets: await suggestTargets(deps, unresolved) },
		);
	}
}

export async function createNote(deps: CreateNoteDeps, input: CreateNoteInput): Promise<CreateNoteResult> {
	const now = deps.now();
	const c = checkInput(input, now.iso);
	const noteText = `${c.frontmatterText}\n${c.body}\n`;

	const hit = scanSecrets({
		title: input.title,
		frontmatter: c.frontmatterText,
		body: c.body,
		new_because: input.new_because ?? "",
	});
	if (hit) {
		throw new CreateNoteError("secret_detected", "A varredura achou algo parecido com um segredo. Remova e tente de novo.", hit);
	}

	const idemKey = input.idempotency_key ? `idem:${input.idempotency_key}` : null;
	const hash = await sha256(stableStringify({ folder: c.folder, title: input.title, frontmatter: input.frontmatter, body: input.body, moc: input.moc }));
	if (idemKey) {
		const stored = await deps.kvGet(idemKey);
		if (stored) {
			const prev = JSON.parse(stored) as { hash: string; path: string; commit: string; moc: string | null };
			if (prev.hash !== hash) {
				throw new CreateNoteError("idempotency_conflict", "A mesma idempotency_key chegou com conteúdo diferente.", { path: prev.path });
			}
			return { status: "replayed", path: prev.path, commit: prev.commit, moc: prev.moc };
		}
	}

	let linksChecked = false;
	let duplicatesChecked = false;
	for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
		const head = await deps.head();
		if ((await deps.read(c.path, head)) !== null) {
			throw new CreateNoteError("exists", `A nota já existe: ${c.path}.`, { path: c.path });
		}
		const mocText = c.mocPath ? await deps.read(c.mocPath, head) : null;
		if (c.mocPath && mocText === null) {
			throw new CreateNoteError("moc_not_found", `O MOC não existe: ${c.mocPath}.`, { path: c.mocPath });
		}

		if (!linksChecked) {
			linksChecked = true;
			await checkLinkTargets(deps, c);
		}

		if (!duplicatesChecked) {
			duplicatesChecked = true;
			const dupes = await findDuplicates(deps, c);
			if (dupes.length && !input.new_because?.trim()) {
				throw new CreateNoteError("duplicate", "O vault tem nota parecida. Leia as notas e, se a nova se justifica, repita com new_because.", {
					candidates: dupes.map((d) => ({ path: d.key, score: Number(d.score.toFixed(3)), link: `[[${stemOfPath(d.key)}]]` })),
				});
			}
		}

		const { type, row } = catalogRow(c.path, noteText);
		const names = (await deps.listShards(head)).filter((n) => isShardOf(type, n));
		const existing: Record<string, string> = {};
		for (const name of names) existing[name] = (await deps.read(`${BY_TYPE_DIR}/${name}`, head)) ?? "";
		const plan = planManifestUpdate({ type, row, existing, indexText: await deps.read(INDEX_PATH, head) });

		const logLine = [
			`\n## [${now.stamp}] organizacao | Criação via MCP em ${c.path}`,
			"",
			`- Criada: \`${c.path}\``,
			...(c.mocStem ? [`- MOC: [[${c.mocStem}]]`] : []),
			...(input.new_because?.trim() ? [`- Justificativa: ${input.new_because.trim().replace(/\s+/g, " ")}`] : []),
			"",
		].join("\n");

		const changes: TreeChange[] = [
			{ path: c.path, text: noteText },
			{ path: LOG_PATH, text: appendLine(await deps.read(LOG_PATH, head), logLine) },
			...[...plan.writes].map(([path, text]) => ({ path, text })),
			...plan.deletes.map((path) => ({ path, text: null })),
		];
		if (c.mocPath && mocText !== null && !mocText.includes(`[[${c.stem}]]`)) {
			changes.push({ path: c.mocPath, text: appendLine(mocText, `- [[${c.stem}]]\n`) });
		}

		let commit: string;
		try {
			commit = await deps.commit(head, changes, `docs(vault): cria ${c.stem} via MCP`);
		} catch (e) {
			if (e instanceof RefMovedError) continue;
			throw e;
		}
		const result: CreateNoteResult = { status: "created", path: c.path, commit, moc: c.mocStem };
		if (idemKey) {
			await deps
				.kvPut(idemKey, JSON.stringify({ hash, path: c.path, commit, moc: c.mocStem }))
				.catch((e) => console.error("idempotência: KV falhou", String(e)));
		}
		return result;
	}
	throw new CreateNoteError("conflict", "O vault mudou três vezes seguidas durante a gravação. Tente de novo.");
}
