import { vi } from "vitest";

/** GitHub falso em memória: GET/PUT de contents com controle de `sha`. */
export class FakeGithub {
	files = new Map<string, { text: string; sha: number }>();
	commits: { path: string; message: string }[] = [];
	/** Devolve um status para recusar o PUT (ex.: 500 ou 409), ou undefined para aceitar. */
	failPut: (path: string, attempt: number) => number | undefined = () => undefined;
	private puts = 0;
	private shaSeq = 1;

	set(path: string, text: string) {
		this.files.set(path, { text, sha: this.shaSeq++ });
	}

	text(path: string): string | undefined {
		return this.files.get(path)?.text;
	}

	install() {
		vi.stubGlobal(
			"fetch",
			vi.fn(async (url: string, init?: RequestInit) => {
				const path = decodeURIComponent(new URL(url).pathname.split("/contents/")[1]);
				if (!init?.method || init.method === "GET") {
					const f = this.files.get(path);
					if (!f) return new Response("", { status: 404 });
					return new Response(
						JSON.stringify({ content: Buffer.from(f.text).toString("base64"), sha: String(f.sha), encoding: "base64" }),
						{ status: 200 },
					);
				}
				const body = JSON.parse(init.body as string) as { content: string; sha?: string; message: string };
				const forced = this.failPut(path, this.puts++);
				if (forced) return new Response("{}", { status: forced });
				const cur = this.files.get(path);
				if (cur && body.sha !== String(cur.sha)) return new Response("{}", { status: 409 });
				const text = Buffer.from(body.content, "base64").toString("utf8");
				this.files.set(path, { text, sha: this.shaSeq++ });
				this.commits.push({ path, message: body.message });
				return new Response(JSON.stringify({ commit: { sha: `commit${this.commits.length}` } }), { status: 200 });
			}),
		);
	}
}
