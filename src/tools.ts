// Ferramentas MCP do second brain. Escrita é SÓ por anexação (regras do CLAUDE.md do vault):
// sem apagar, sem sobrescrever, sem editar texto existente.
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { appendToFile, getFile } from "./github";
import {
	APPENDABLE_PREFIXES,
	INBOX_PATH,
	LOG_PATH,
	assertSafePath,
	nowParts,
} from "./vault";

const text = (t: string) => ({ content: [{ type: "text" as const, text: t }] });
const fail = (t: string) => ({ content: [{ type: "text" as const, text: t }], isError: true });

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
				"Anexa ao FIM de uma nota existente uma seção '### [AAAA-MM-DD] Atualização' com o fato novo e a fonte. Não edita nem remove nada do texto existente. Se o fato contradiz a nota, NÃO use esta ferramenta: registre no inbox para tratamento de conflito.",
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
}
