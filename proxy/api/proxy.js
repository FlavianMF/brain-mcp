// Proxy de teste descartável. Não guarda nem loga headers.
const ORIGIN = process.env.UPSTREAM_ORIGIN;
const DROP = new Set(["host", "connection", "content-length", "transfer-encoding", "keep-alive", "upgrade"]);

export default {
	async fetch(req) {
		const url = new URL(req.url);
		const headers = new Headers();
		for (const [k, v] of req.headers) {
			const key = k.toLowerCase();
			if (!DROP.has(key) && !key.startsWith("x-vercel-") && !key.startsWith("x-forwarded-")) headers.set(k, v);
		}
		headers.set("user-agent", "brain-mcp-proxy/1.0");
		const upstream = await fetch(ORIGIN + url.pathname + url.search, {
			method: req.method,
			headers,
			body: req.method === "GET" || req.method === "HEAD" ? undefined : req.body,
			redirect: "manual",
			duplex: "half",
		});
		const out = new Headers(upstream.headers);
		out.delete("content-encoding");
		out.delete("content-length");
		return new Response(upstream.body, { status: upstream.status, headers: out });
	},
};
