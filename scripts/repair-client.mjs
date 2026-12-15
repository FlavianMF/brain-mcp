// Cliente do `POST /repair/manifests`. Usado pelo `bulk-sync --repair-manifests`.
// Um tipo por chamada mantém cada chamada abaixo do teto de CPU do Worker.

/** Os tipos da tabela "Notes by type" de um `INDEX.md`. */
export function typesFromIndex(text) {
	const lines = text.split("\n");
	const start = lines.indexOf("| Type | Count | Files |");
	if (start < 0) return [];
	const types = [];
	for (let i = start + 2; i < lines.length && lines[i].startsWith("| "); i++) {
		const type = (lines[i].split("|")[1] ?? "").trim();
		if (type) types.push(type);
	}
	return types;
}

/**
 * Repara cada tipo em série. Continua depois de uma falha e devolve os tipos que falharam.
 * @param {{ url: string, token: string, types: string[], fetchFn?: (...args: any[]) => Promise<Response>, log?: (msg: string) => void }} opts
 * @returns {Promise<{ failed: string[] }>}
 */
export async function repairAll({ url, token, types, fetchFn = fetch, log = console.log }) {
	const failed = [];
	for (const type of types) {
		try {
			const res = await fetchFn(`${url}?type=${encodeURIComponent(type)}`, {
				method: "POST",
				headers: { Authorization: `Bearer ${token}` },
			});
			const body = await res.text();
			if (!res.ok) throw new Error(`HTTP ${res.status} ${body.slice(0, 200)}`);
			log(`  reparo ${type}: ${body}`);
		} catch (e) {
			console.error(`  reparo ${type} falhou: ${String(e)}`);
			failed.push(type);
		}
	}
	return { failed };
}
