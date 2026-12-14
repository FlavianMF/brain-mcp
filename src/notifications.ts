// Linha da caixa de notificações (`00_Inbox/notificacoes.md`). Módulo puro: sem rede e sem relógio.
// Formato e regras: docs/wayfinder/04-notificacoes-spec.md (Parte B).

export const NOTIFICATIONS_PATH = "00_Inbox/notificacoes.md";
export const NOTIFICATIONS_ARCHIVE_PATH = "00_Inbox/notificacoes-arquivo.md";
export const EXPIRY_DAYS = 30;
export const MAX_SUMMARY_LENGTH = 300;

export type Notification = {
	id: string; // "n-3f9a"
	data: string; // "YYYY-MM-DD HH:MM"
	tema: string;
	origem: string; // "agente/projeto"
	resumo: string;
	nota: string; // título da nota, sem colchetes
	estado: "pendente" | "fechada";
	fechadaEm?: string; // "YYYY-MM-DD HH:MM"
	fechadaPor?: string; // origem de quem fechou
};

const TEMA = /^[A-Za-z0-9._-]+$/;
const STAMP = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/;
const ID = /^n-[0-9a-f]{4}$/;

// - [ ] [data] [tema: X] [origem: Y] resumo → [[nota]] (✓ data origem)? ^id
const LINE =
	/^- \[( |x)\] \[(\d{4}-\d{2}-\d{2} \d{2}:\d{2})\] \[tema: ([A-Za-z0-9._-]+)\] \[origem: ([^\]]+)\] (.+) → \[\[([^\]]+)\]\](?: ✓ (\d{4}-\d{2}-\d{2} \d{2}:\d{2}) (\S+))? \^(n-[0-9a-f]{4})$/;

/** Devolve a mensagem do primeiro campo inválido, ou null se todos servem. */
export function validateFields(f: { tema: string; resumo: string; nota: string; origem: string }): string | null {
	if (!TEMA.test(f.tema)) return "tema deve casar com [A-Za-z0-9._-]+";
	if (!f.resumo.trim()) return "resumo vazio";
	if (/[\r\n]/.test(f.resumo)) return "resumo não pode ter quebra de linha";
	if (f.resumo.length > MAX_SUMMARY_LENGTH) return `resumo acima de ${MAX_SUMMARY_LENGTH} caracteres`;
	if (!f.nota.trim() || /[\[\]\r\n|]/.test(f.nota)) return "nota deve ser um título sem colchetes, barra vertical ou quebra de linha";
	if (!f.origem.trim() || /[\[\]\r\n\s]/.test(f.origem)) return "origem deve ser agente/projeto, sem espaço nem colchetes";
	return null;
}

/** Gera um block id `n-xxxx` que não colide com `taken`. `rand` devolve um inteiro de 0 a 0xffff. */
export function newId(taken: Iterable<string>, rand: () => number = () => Math.floor(Math.random() * 0x10000)): string {
	const used = new Set(taken);
	if (used.size >= 0x10000) throw new Error("Sem block id livre.");
	for (;;) {
		const id = `n-${rand().toString(16).padStart(4, "0")}`;
		if (!used.has(id)) return id;
	}
}

/** Monta a linha de uma notificação. Lança erro se um campo for inválido. */
export function formatLine(n: Notification): string {
	const bad = validateFields(n);
	if (bad) throw new Error(`Notificação inválida: ${bad}`);
	if (!STAMP.test(n.data)) throw new Error(`Data inválida: ${n.data}`);
	if (!ID.test(n.id)) throw new Error(`Id inválido: ${n.id}`);
	const box = n.estado === "fechada" ? "x" : " ";
	let suffix = "";
	if (n.estado === "fechada") {
		if (!n.fechadaEm || !STAMP.test(n.fechadaEm) || !n.fechadaPor || /\s/.test(n.fechadaPor)) {
			throw new Error("Notificação fechada exige fechadaEm e fechadaPor.");
		}
		suffix = ` ✓ ${n.fechadaEm} ${n.fechadaPor}`;
	}
	return `- [${box}] [${n.data}] [tema: ${n.tema}] [origem: ${n.origem}] ${n.resumo} → [[${n.nota}]]${suffix} ^${n.id}`;
}

/** Lê uma linha. Devolve null se a linha não for uma notificação. */
export function parseLine(line: string): Notification | null {
	const m = LINE.exec(line.trimEnd());
	if (!m) return null;
	const [, box, data, tema, origem, resumo, nota, fechadaEm, fechadaPor, id] = m;
	const fechada = box === "x";
	// `[x]` sem sufixo ou `[ ]` com sufixo é uma linha editada à mão: não é notificação válida.
	if (fechada !== (fechadaEm !== undefined)) return null;
	return {
		id,
		data,
		tema,
		origem,
		resumo,
		nota,
		estado: fechada ? "fechada" : "pendente",
		...(fechada ? { fechadaEm, fechadaPor } : {}),
	};
}

/** Lê todas as notificações de um arquivo, na ordem do arquivo. Ignora o resto. */
export function parseAll(text: string): Notification[] {
	const out: Notification[] = [];
	for (const line of text.split("\n")) {
		const n = parseLine(line);
		if (n) out.push(n);
	}
	return out;
}

/** Fecha uma linha pendente. Devolve a linha nova, ou null se ela já está fechada ou não é notificação. */
export function closeLine(line: string, closedAt: string, closedBy: string): string | null {
	const n = parseLine(line);
	if (!n || n.estado === "fechada") return null;
	return formatLine({ ...n, estado: "fechada", fechadaEm: closedAt, fechadaPor: closedBy });
}

/** True se `data` está a mais de `days` dias de `now`. Os dois carimbos são `YYYY-MM-DD HH:MM` no mesmo fuso. */
export function olderThan(data: string, now: string, days: number): boolean {
	const t = (s: string) => Date.parse(`${s.replace(" ", "T")}:00Z`);
	return t(now) - t(data) > days * 86_400_000;
}

/** Pendente com mais de 30 dias, contados da data da linha. Fechada nunca expira. */
export function isExpired(n: Notification, now: string, days: number = EXPIRY_DAYS): boolean {
	return n.estado === "pendente" && olderThan(n.data, now, days);
}
