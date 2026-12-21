// Ferramentas MCP do second brain. Escrita é SÓ por anexação (regras do CLAUDE.md do vault):
// sem apagar, sem sobrescrever, sem editar texto existente.
// Exceção estreita: as ferramentas de notificação editam só linhas de 00_Inbox/notificacoes.md.
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { CREATE_FOLDERS, CreateNoteError, checkFactLinks, createNote } from "./create-note";
import { createNoteDeps } from "./create-note-env";
import { appendToFile, getFile } from "./github";
import {
	NotificationError,
	ackNotification,
	archiveNotifications,
	listNotifications,
	notify,
} from "./notification-ops";
import {
	APPENDABLE_PREFIXES,
	INBOX_PATH,
	LOG_PATH,
	assertSafePath,
	nowParts,
} from "./vault";

const text = (t: string) => ({ content: [{ type: "text" as const, text: t }] });
const fail = (t: string) => ({ content: [{ type: "text" as const, text: t }], isError: true });

/** Roda uma operação de notificação. Devolve o resultado em JSON, ou o erro como `{ code, message, details }`. */
async function runNotification<T>(op: () => Promise<T>) {
	try {
		return text(JSON.stringify(await op(), null, 2));
	} catch (e) {
		if (e instanceof NotificationError) {
			return fail(JSON.stringify({ code: e.code, message: e.message, details: e.details }, null, 2));
		}
		throw e;
	}
}

/** Roda o `create_note`. Devolve o resultado em JSON, ou o erro como `{ code, message, details }`. */
async function runCreateNote(op: () => Promise<unknown>) {
	try {
		return text(JSON.stringify(await op(), null, 2));
	} catch (e) {
		if (e instanceof CreateNoteError) {
			return fail(JSON.stringify({ code: e.code, message: e.message, details: e.details }, null, 2));
		}
		throw e;
	}
}

export function registerVaultTools(server: McpServer, env: Env) {
	server.registerTool(
		"vault_rules",
		{
			description:
				"Lê as regras de governança do vault (CLAUDE.md). Chame ANTES de escrever qualquer coisa no vault.",
		},
		async () => {
			const f = await getFile(env, "CLAUDE.md");
			return f ? text(f.text) : fail("CLAUDE.md não encontrado no repositório.");
		},
	);

	server.registerTool(
		"search_notes",
		{
			description:
				"Busca híbrida (semântica + palavra-chave) nas notas do second brain. Retorna trechos com o caminho de cada nota.",
			inputSchema: z.object({
				query: z.string().min(2).describe("Pergunta ou termos de busca, em linguagem natural."),
				max_results: z.number().int().min(1).max(20).default(6),
			}),
		},
		async ({ query, max_results }) => {
			const res = await env.AI_SEARCH.get(env.AI_SEARCH_INSTANCE).search({
				query,
				ai_search_options: {
					retrieval: { max_num_results: max_results, retrieval_type: "hybrid" },
					query_rewrite: { enabled: true },
				},
			});
			const chunks = res.chunks ?? [];
			if (chunks.length === 0) return text("Nenhum resultado.");
			return text(
				chunks
					.map((c, i) => `${i + 1}. [[${c.item.key.replace(/\.md$/, "")}]]  (${c.item.key}, score ${c.score.toFixed(2)})\n${c.text}`)
					.join("\n\n---\n\n"),
			);
		},
	);

	server.registerTool(
		"read_note",
		{
			description: "Lê uma nota inteira pelo caminho relativo (ex.: 20_Permanent_Notes/Agentic AI.md).",
			inputSchema: z.object({ path: z.string().describe("Caminho relativo do .md no vault.") }),
		},
		async ({ path }) => {
			let p: string;
			try {
				p = assertSafePath(path);
			} catch (e) {
				return fail(String((e as Error).message));
			}
			const obj = await env.VAULT_R2.get(p);
			if (obj) return text(await obj.text());
			// Fora do R2 (ex.: ainda não sincronizado, ou excluído do índice): busca no GitHub.
			const f = await getFile(env, p);
			return f ? text(f.text) : fail(`Nota não encontrada: ${p}`);
		},
	);

	server.registerTool(
		"list_notes",
		{
			description: "Lista caminhos de notas por prefixo de pasta (ex.: 30_MOCs/ ou 20_Permanent_Notes/Flutter).",
			inputSchema: z.object({
				prefix: z.string().default("").describe("Prefixo do caminho. Vazio lista a raiz."),
				limit: z.number().int().min(1).max(200).default(100),
				cursor: z.string().optional().describe("Cursor devolvido por uma chamada anterior."),
			}),
		},
		async ({ prefix, limit, cursor }) => {
			if (prefix.includes("..")) return fail("Prefixo inválido.");
			const res = await env.VAULT_R2.list({ prefix, limit, cursor });
			const keys = res.objects.map((o) => o.key);
			const more = res.truncated ? `\n\n(há mais; cursor: ${res.cursor})` : "";
			return text((keys.join("\n") || "Nenhuma nota.") + more);
		},
	);

	server.registerTool(
		"capture_inbox",
		{
			description:
				"Registra uma captura rápida no inbox (00_Inbox/inbox.md) no formato '- [ ] [dd/mm HH:MM] texto'. O pipeline do vault processa depois.",
			inputSchema: z.object({
				text: z.string().min(1).max(2000).describe("Texto da captura, em uma linha."),
			}),
		},
		async ({ text: raw }) => {
			const t = nowParts(env.TIMEZONE);
			const line = `- [ ] [${t.inbox}] ${raw.replace(/\s*\n\s*/g, " ").trim()}\n`;
			await appendToFile(env, INBOX_PATH, line, `docs(vault): captura via MCP (${t.inbox})`, {
				createIfMissing: "",
			});
			return text(`Capturado no inbox: ${line.trim()}`);
		},
	);

	server.registerTool(
		"append_to_note",
		{
			description:
				"Anexa ao FIM de uma nota existente uma seção '### [AAAA-MM-DD] Atualização' com o fato novo e a fonte. Não edita nem remove nada do texto existente. Se o fato contradiz a nota, NÃO use esta ferramenta: registre no inbox para tratamento de conflito. Todo [[link]] do fato precisa apontar para uma nota existente. Erros de link voltam como { code, message, details }: invalid_links (forma proibida) e unresolved_links (alvo sem nota, com sugestões).",
			inputSchema: z.object({
				path: z.string().describe("Caminho de uma nota existente em 20_Permanent_Notes/, 10_Literature_Notes/, 30_MOCs/ ou 40_Projects/."),
				fact: z.string().min(5).max(6000).describe("O fato novo, em Markdown."),
				source: z.string().min(2).max(500).describe("De onde vem o fato (URL, conversa, documento)."),
			}),
		},
		async ({ path, fact, source }) => {
			let p: string;
			try {
				p = assertSafePath(path);
			} catch (e) {
				return fail(String((e as Error).message));
			}
			if (!APPENDABLE_PREFIXES.some((x) => p.startsWith(x))) {
				return fail(`Escrita não permitida fora de: ${APPENDABLE_PREFIXES.join(", ")}`);
			}
			try {
				await checkFactLinks(createNoteDeps(env), fact, p);
			} catch (e) {
				if (e instanceof CreateNoteError) return fail(JSON.stringify({ code: e.code, message: e.message, details: e.details }, null, 2));
				throw e;
			}
			const t = nowParts(env.TIMEZONE);
			const block = `\n### [${t.iso}] Atualização\n\n${fact.trim()}\n\nFonte: ${source.trim()}\n`;
			try {
				await appendToFile(env, p, block, `docs(vault): atualização em ${p.split("/").pop()} via MCP`);
			} catch (e) {
				return fail(String((e as Error).message));
			}
			// Trilha de auditoria (regra 8): log.md é só de acréscimo.
			try {
				const entry = `\n## [${t.stamp}] organizacao | Atualização via MCP em ${p}\n\n- Enriquecido: \`${p}\`\n`;
				await appendToFile(env, LOG_PATH, entry, "docs(vault): log de auditoria (MCP)");
			} catch (e) {
				console.error("falha ao anexar log.md", String(e));
			}
			return text(`Anexado em ${p}. O índice (index.md) ainda precisa ser regenerado pelo seu script.`);
		},
	);

	server.registerTool(
		"create_note",
		{
			description:
				"Cria uma nota nova no vault, com commit atômico: a nota, a linha no MOC, o log.md e o manifest. Nunca sobrescreve. Chame vault_rules antes e leia a seção de frontmatter. Nota nova nasce com confidence low e provenance obrigatória. Erros voltam como { code, message, details }: use o code para decidir o próximo passo (duplicate: leia as notas citadas e, se a nova se justifica, repita com new_because). Erros de link: invalid_links (forma proibida), invalid_connections (## Conexões sem item no molde '- [[Alvo]]: por que se relaciona' com contexto de 3 palavras ou mais), unresolved_links (alvo sem nota: crie o alvo antes, use uma das sugestões de details.targets ou troque o link por texto) e invalid_aliases (formato ou colisão de aliases).",
			inputSchema: z.object({
				folder: z.enum(CREATE_FOLDERS).describe("Pasta de destino. Nunca 00_Inbox."),
				title: z.string().describe("Título da nota. Vira o nome do arquivo, sem / \\ : * ? \" < > | # ^ [ ]."),
				frontmatter: z
					.record(z.string(), z.unknown())
					.describe("Campos do Frontmatter-Schema: type, tags e provenance são obrigatórios. confidence só aceita low. aliases é opcional: lista de até 5 nomes, de 2 a 80 caracteres."),
				body: z.string().describe("Corpo em Markdown, sem frontmatter, até 20000 caracteres. Use [[Título]] na primeira ocorrência: o alvo precisa existir. Notas em 10_Literature_Notes, 20_Permanent_Notes e 40_Projects precisam de uma seção '## Conexões' com itens '- [[Alvo]]: por que se relaciona'."),
				moc: z.string().optional().describe("Título de um MOC em 30_MOCs/. Obrigatório, exceto com folder 30_MOCs."),
				idempotency_key: z.string().optional().describe("Repetir a chamada com a mesma chave e o mesmo conteúdo devolve 'replayed' sem commit."),
				new_because: z.string().optional().describe("Por que a nota é nova, quando a trava duplicate disparar."),
			}),
		},
		async (input) => runCreateNote(() => createNote(createNoteDeps(env), input)),
	);

	server.registerTool(
		"notify",
		{
			description:
				"Grava uma notificação em 00_Inbox/notificacoes.md. Use só ao mudar o status de um projeto, registrar uma decisão ou encerrar um assunto, e só com tema de projeto ativo. Chame vault_rules antes. Se já existe uma notificação pendente idêntica, devolve 'replayed' sem gravar.",
			inputSchema: z.object({
				tema: z.string().describe("Slug do projeto ativo (letras, números, ponto, hífen e sublinhado)."),
				resumo: z.string().describe("Uma linha, até 300 caracteres. Sem segredo."),
				nota: z.string().describe("Título da nota com o fato completo, sem colchetes."),
				origem: z.string().describe("Quem notifica, no molde agente/projeto (ex.: claude/home)."),
			}),
		},
		async (input) => runNotification(() => notify(env, input, nowParts(env.TIMEZONE).stamp)),
	);

	server.registerTool(
		"list_notifications",
		{
			description:
				"Lista as notificações de 00_Inbox/notificacoes.md, da mais nova para a mais antiga. Por padrão devolve só as pendentes e esconde as expiradas (mais de 30 dias). Só lê.",
			inputSchema: z.object({
				temas: z.array(z.string()).optional().describe("Filtra por tema. Sem valor, devolve todos os temas."),
				estado: z.enum(["pendente", "fechada", "todas"]).optional().describe("Padrão: pendente."),
				include_expired: z.boolean().optional().describe("Padrão: false."),
				limit: z.number().optional().describe("Padrão 50, de 1 a 200."),
			}),
		},
		async (input) => runNotification(() => listNotifications(env, input, nowParts(env.TIMEZONE).stamp)),
	);

	server.registerTool(
		"ack_notification",
		{
			description:
				"Fecha uma notificação para todas as sessões. Chame só quando o assunto não exigir mais ação de nenhum agente. Se exigir outro passo, feche esta e crie uma nova com notify. Repetir a chamada devolve 'already_closed'.",
			inputSchema: z.object({
				id: z.string().describe("Block id da notificação (ex.: n-3f9a)."),
				origem: z.string().describe("Quem fecha, no molde agente/projeto."),
			}),
		},
		async (input) => runNotification(() => ackNotification(env, input, nowParts(env.TIMEZONE).stamp)),
	);

	server.registerTool(
		"archive_notifications",
		{
			description:
				"Move as notificações fechadas há mais de 'dias' dias para 00_Inbox/notificacoes-arquivo.md. Chame só quando Flavian pedir. Use dry_run para ver o efeito antes.",
			inputSchema: z.object({
				dias: z.number().optional().describe("Padrão 30, mínimo 1."),
				dry_run: z.boolean().optional().describe("Padrão false. Com true, não grava."),
			}),
		},
		async (input) => runNotification(() => archiveNotifications(env, input, nowParts(env.TIMEZONE).stamp)),
	);
}
