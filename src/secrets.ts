// Varredura de segredo para o `create_note`. Devolve a regra e a linha, nunca o valor.

const RULES: { rule: string; re: RegExp }[] = [
	{ rule: "chave privada PEM", re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
	{ rule: "token do GitHub", re: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{30,}\b|\bgithub_pat_[A-Za-z0-9_]{40,}\b/ },
	{ rule: "chave de acesso da AWS", re: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/ },
	{ rule: "chave de API (sk-)", re: /\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{24,}\b/ },
	{ rule: "token do Slack", re: /\bxox[abprs]-[A-Za-z0-9-]{10,}\b/ },
	{ rule: "token do Google", re: /\bAIza[0-9A-Za-z_-]{35}\b/ },
	{ rule: "JWT", re: /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/ },
	{
		rule: "atribuição de segredo",
		re: /\b(?:password|passwd|senha|secret|api[_-]?key|access[_-]?token|auth[_-]?token)\s*[:=]\s*["']?[A-Za-z0-9/+_.-]{12,}/i,
	},
];

export type SecretHit = { rule: string; line: number; where: string };

/** Procura segredo em cada trecho. `where` nomeia o trecho (`title`, `frontmatter`, `body`). */
export function scanSecrets(parts: Record<string, string>): SecretHit | null {
	for (const [where, text] of Object.entries(parts)) {
		const lines = text.split("\n");
		for (let i = 0; i < lines.length; i++) {
			for (const { rule, re } of RULES) {
				if (re.test(lines[i])) return { rule, line: i + 1, where };
			}
		}
	}
	return null;
}
