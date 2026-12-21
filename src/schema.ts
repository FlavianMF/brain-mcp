// Schema de frontmatter das notas do vault.
// Fonte canônica: `00_META/Frontmatter-Schema.md` no vault. O teste `test/schema-parity.test.ts`
// compara campos e enums deste arquivo com a tabela da nota.
import { z } from "zod";

export const NOTE_TYPES = [
	"meta",
	"pattern",
	"decision",
	"concept",
	"trap",
	"project",
	"literature",
	"moc",
	"inbox",
	"template",
	"unclassified",
	"article",
	"literature-note",
	"permanent",
] as const;
export const CONFIDENCE = ["low", "medium", "high"] as const;
export const SCOPES = ["global", "project"] as const;
export const STATUSES = ["active", "superseded", "completed", "archived"] as const;
export const PRIORIDADES = ["P1", "P2", "P3"] as const;

/** Campos válidos só com `type: project`. */
export const PROJECT_FIELDS = ["fase", "prioridade", "proximo_passo", "bloqueio", "traycer_task"] as const;
export const PROJECT_TEXT_MAX = 200;

const isoDate = z.iso.date();
const text = z.string().trim().min(1);

/** Um campo por linha da tabela "Campos" de `Frontmatter-Schema.md`. */
export const fieldShape = {
	title: text,
	type: z.enum(NOTE_TYPES),
	tags: z.array(z.string()),
	aliases: z.array(z.string()).optional(),
	created: isoDate,
	provenance: text.optional(),
	project: text.optional(),
	verified: z
		.string()
		.regex(/^\d{4}-\d{2}-\d{2} via \S/, "use `AAAA-MM-DD via <como foi checado>`")
		.optional(),
	confidence: z.enum(CONFIDENCE).optional(),
	seen_in: z.array(z.string()).optional(),
	scope: z.enum(SCOPES).optional(),
	status: z.enum(STATUSES).optional(),
	supersedes: z.union([text, z.array(text).min(1)]).optional(),
	fase: text.optional(),
	prioridade: z.enum(PRIORIDADES).optional(),
	proximo_passo: z.string().max(PROJECT_TEXT_MAX).optional(),
	bloqueio: z.string().max(PROJECT_TEXT_MAX).optional(),
	traycer_task: text.optional(),
};

type Shape = typeof fieldShape;
type Fields = { [K in keyof Shape]?: unknown };

function projectFieldsOnlyInProjects(data: Fields, ctx: z.RefinementCtx): void {
	if (data.type === "project") return;
	for (const field of PROJECT_FIELDS) {
		if (data[field] !== undefined) {
			ctx.addIssue({ code: "custom", path: [field], message: "campo válido só com `type: project`" });
		}
	}
}

/** Frontmatter de uma nota existente. Aceita campos extras, mas nunca `path`. */
export const noteFrontmatter = z
	.looseObject(fieldShape)
	.superRefine((data, ctx) => {
		if ("path" in data) {
			ctx.addIssue({ code: "custom", path: ["path"], message: "`path` nunca entra no frontmatter" });
		}
		projectFieldsOnlyInProjects(data, ctx);
	});

/**
 * Frontmatter aceito pelo `create_note` (spec 03, "Regras do frontmatter").
 * Mais estrito que `noteFrontmatter`: nota nova nasce `low` e `active`, com `provenance`.
 * O `created` ausente recebe a data do Worker em `parseCreateFrontmatter`.
 */
export const createNoteFrontmatter = z
	.strictObject({
		...fieldShape,
		created: isoDate.optional(),
		provenance: text,
		confidence: z.literal("low").default("low"),
		status: z.literal("active").optional(),
	})
	.superRefine(projectFieldsOnlyInProjects);

export type CreateNoteFrontmatter = z.output<typeof createNoteFrontmatter> & { created: string };

/** Um campo inválido. `field` é o caminho com pontos (`tags.0`) ou `(raiz)`. */
export type FieldIssue = { field: string; message: string };

export type ParseResult<T> = { ok: true; data: T } | { ok: false; issues: FieldIssue[] };

function toIssues(error: z.ZodError): FieldIssue[] {
	return error.issues.flatMap((issue) => {
		// `unrecognized_keys` junta várias chaves num issue só. Separe uma por campo.
		if (issue.code === "unrecognized_keys") {
			return issue.keys.map((key) => ({
				field: key,
				message: key === "path" ? "`path` nunca entra no frontmatter" : "campo fora do schema",
			}));
		}
		return [{ field: issue.path.join(".") || "(raiz)", message: issue.message }];
	});
}

/**
 * Valida o frontmatter do `create_note` e devolve todos os campos inválidos de uma vez.
 * `today` é a data do Worker (`AAAA-MM-DD`), usada quando `created` falta.
 */
export function parseCreateFrontmatter(input: unknown, today: string): ParseResult<CreateNoteFrontmatter> {
	const result = createNoteFrontmatter.safeParse(input);
	if (!result.success) return { ok: false, issues: toIssues(result.error) };
	return { ok: true, data: { ...result.data, created: result.data.created ?? today } };
}

/** Valida o frontmatter de uma nota existente. */
export function parseNoteFrontmatter(input: unknown): ParseResult<z.output<typeof noteFrontmatter>> {
	const result = noteFrontmatter.safeParse(input);
	if (!result.success) return { ok: false, issues: toIssues(result.error) };
	return { ok: true, data: result.data };
}
