# Pesquisa: CPU e prazo da regeneração no plano gratuito

Ticket: [`06-research-cpu-e-prazo-da-regeneracao.md`](../tickets/06-research-cpu-e-prazo-da-regeneracao.md).
Data da pesquisa: 2026-12-14.
Esta pesquisa entrega limites e medidas. Ela não decide a estratégia. O ticket `05-grilling-estrategia-de-chamadas.md` decide.

## Conclusão

Depende. O prazo cabe, o CPU provavelmente não cabe.

- Prazo: o `waitUntil` dá 30 s depois da resposta. Cinquenta chamadas em série cabem se cada chamada gastar menos de 600 ms.
- CPU: o plano gratuito dá 10 ms. A leitura completa dos 19 arquivos (370 KB) gastou 15 a 22 ms só no parse, no `shardRows` e no `renderTable`, em Node.
- A decodificação base64 do `getFile` atual soma cerca de 30 ms. O total estimado passa então de 45 ms.
- A conclusão sobre o CPU só mudaria se o Workers rodasse o código mais de 2 vezes mais rápido que o Node. Nenhuma fonte lida mostra isso.

Números principais:

| Item | Valor |
| --- | --- |
| CPU por requisição HTTP, plano gratuito | 10 ms |
| Prazo do `waitUntil` depois da resposta | 30 s, dividido entre todas as chamadas do `waitUntil` |
| Parse, shard e render dos 19 arquivos (Node, processo novo, mediana de 30) | 21,6 ms de CPU do processo, 15,2 ms de relógio da thread principal |
| O mesmo, com o JIT aquecido (mediana de 200 passadas) | 9,7 ms |
| Decodificação base64 de 370 KB com o `b64ToText` atual | 28 a 30 ms |
| Uma nota entra no tipo `trap` (3 shards, 150 KB), só `planManifestUpdate` | 6 ms |
| Latência média por chamada que esgota os 30 s com 50 chamadas em série | 600 ms |

## 1. Limites oficiais

Todas as páginas foram lidas em 2026-12-14. A leitura usou o `WebFetch` e, para conferir o texto, o Markdown de origem em `raw.githubusercontent.com/cloudflare/cloudflare-docs/production/src/content/docs/...`.

| Fato | Fonte | Citação |
| --- | --- | --- |
| CPU por requisição HTTP, plano gratuito: 10 ms | https://developers.cloudflare.com/workers/platform/limits/ (seção "CPU time") | Linha "CPU time per HTTP request": Free `10 ms`, Paid `5 min (default: 30 seconds)` |
| A espera de rede não conta como CPU | A mesma seção | "Waiting on network requests (such as `fetch()` calls, KV reads, or database queries) does **not** count toward CPU time." |
| O que conta como CPU | A mesma seção | "CPU time measures how long the CPU spends executing your Worker code." |
| Referência de carga | A mesma seção | "The average Worker uses approximately 2.2 ms per request. Heavier workloads that handle authentication, server-side rendering, or parse large payloads typically use 10-20 ms." |
| Folga do isolate | A mesma seção (trecho `isolate-cpu-flexibility`) | "Each isolate has some built-in flexibility to allow for cases where your Worker infrequently runs over the configured limit. If your Worker starts hitting the limit consistently, its execution will be terminated according to the limit configured." |
| O que acontece ao estourar | A mesma seção | O cliente recebe o erro 1102, "Worker exceeded resource limits". O resultado da invocação é `exceededCpu`. |
| Aumentar o limite de CPU | A mesma seção e https://developers.cloudflare.com/workers/wrangler/configuration/ (chave `limits.cpu_ms`) | A página de limites cita só o plano Paid para subir o teto. A página do Wrangler define `cpu_ms` como "The maximum CPU time allowed per invocation, in milliseconds." e não cita o plano gratuito. |
| Prazo do `waitUntil` | https://developers.cloudflare.com/workers/runtime-apis/context/ (seção `waitUntil`) | "`ctx.waitUntil()` can extend execution for up to 30 seconds after the response is sent or the client disconnects." |
| O prazo é dividido | A mesma seção | "This time limit is shared across all `waitUntil()` calls within the same request." |
| O que acontece ao estourar o prazo | A mesma seção | "If any Promises have not settled after 30 seconds, they are canceled." O aviso `waitUntil() tasks did not complete within the allowed time after invocation end and have been cancelled.` vai para o Workers Logs. A página recomenda uma Queue para trabalho que não cabe no prazo. |
| Duração de uma requisição HTTP | https://developers.cloudflare.com/workers/platform/limits/ (seção "Duration") | "There is no hard limit on duration for HTTP-triggered Workers." Ao fim da resposta, o trabalho pendente "may be canceled". |
| Subrequests | A mesma página (seção "Subrequests") | Free: 50 por invocação. Serviços internos: 1.000. Cada salto de redirecionamento conta. Ver a pesquisa `02-subrequests-por-push.md`. |
| Conexões simultâneas | A mesma página (seção "Simultaneous open connections") | "Each Worker invocation can have up to six connections simultaneously waiting for response headers." A sétima espera na fila. |
| Preço e CPU | https://developers.cloudflare.com/workers/platform/pricing/ | A linha do plano gratuito diz "10 milliseconds of CPU time per invocation". A página não explica como o CPU é medido. |

### Lacuna: o `waitUntil` soma ao CPU da resposta?

A documentação não responde. Estes fatos valem:

- A tabela dá o limite "por requisição HTTP". O `waitUntil` roda na mesma invocação da requisição.
- A página do `waitUntil` fala só do prazo de 30 s e não cita CPU.
- A página de limites não cita o `waitUntil` na seção "CPU time". A página de preços também não.

Duas leituras cabem. Nenhuma fonte oficial lida decide entre elas:

1. Os 10 ms valem para a invocação inteira, resposta mais `waitUntil`.
2. Os 10 ms valem só até a resposta, e o `waitUntil` tem outro orçamento.

A regeneração roda inteira no `waitUntil`. A resposta `202` gasta pouco CPU (HMAC e `JSON.parse` do payload, sem medida).
Na leitura 1, o `waitUntil` herda quase todos os 10 ms. Na leitura 2, a regeneração pode ter um orçamento próprio, de tamanho desconhecido.
Só um teste no Workers real fecha a dúvida (ver a seção 4).

Limite de leitura: a página do Wrangler tem 114.776 caracteres, e o `WebFetch` leu os primeiros 100.000.

## 2. Medição local do CPU

### O que a medição é

- Uma estimativa. O código roda em Node v22.23.5 (V8), não no `workerd`.
- O Workers não fornece o relógio de CPU em desenvolvimento. O `Date.now()` do Workers só avança depois de I/O (comportamento conhecido do `workerd`, não conferido nas páginas lidas). Por isso a medição não roda no `workerd`.
- O código medido é o real: `src/manifest.ts`, importado direto pelo Node (o Node 22 apaga os tipos). Nada foi copiado.
- Os dados são os 19 arquivos de `/home/flv/obsidian_vault/00_META/manifests/by_type/`, lidos sem editar: 368.840 bytes, 988 linhas, 13 tipos.
- Prova de fidelidade: o `renderTable(shardRows(...))` reproduziu os 19 arquivos byte a byte (`diff = 0`).

### Método

- Cada fase usa `process.cpuUsage()` (CPU do processo inteiro, com as threads de JIT e de GC) e `process.hrtime` (relógio da thread principal). O CPU do Workers fica entre os dois números, porque o Workers também tem um JIT.
- O "processo novo" imita um isolate frio: 30 processos Node novos, um por amostra. O "aquecido" repete a passada 200 vezes no mesmo processo.
- Uma passada faz o pior caso do ticket: `parseManifestRows` nos 19 arquivos, `shardRows` por tipo e `renderTable` por shard.
- A fase `shardRows` inclui a ordenação das linhas por caminho que o `planManifestUpdate` faz.

### Resultados

Valores em ms. A coluna "Processo novo" traz mediana, p90 e máximo de 30 processos.

| Fase | Processo novo, mediana | p90 | máximo |
| --- | --- | --- | --- |
| `parseManifestRows` (19 arquivos) | 6,5 | 7,9 | 9,8 |
| `shardRows` (13 tipos) | 3,3 | 4,3 | 6,5 |
| `renderTable` (19 shards) | 11,6 | 14,0 | 18,9 |
| Total, CPU do processo | 21,6 | 24,6 | 35,3 |
| Total, relógio da thread principal | 15,2 | 17,4 | 25,2 |
| Total com o JIT aquecido (200 passadas) | 9,7 (mínimo 8,3, máximo 27,7) | | |

Fases de transporte, fora do `manifest.ts` mas dentro do código atual:

| Fase | Valor |
| --- | --- |
| `b64ToText` de `src/github.ts` nos 19 arquivos (370 KB) | 28 a 30 ms |
| Dessa soma: `Uint8Array.from(bin, callback)` | 27 a 30 ms |
| Dessa soma: `JSON.parse`, `atob` e `TextDecoder` juntos | 2 a 3 ms |
| `planManifestUpdate` com uma nota nova no tipo `trap` (3 shards, 150 KB, sem decodificação) | 5,0 a 7,8 ms (mediana 6,1) |

Leitura:

- O `renderTable` pesa mais que o parse. Ele monta 988 linhas com `escapeCell` em 8 colunas.
- A decodificação do `getFile` pesa mais que o parse e o render juntos. O culpado é o `Uint8Array.from(bin, callback)`, que chama uma função por caractere. O `getRaw` (`res.text()`) não paga esse custo, mas esta pesquisa não mediu o `res.text()`.
- Estimativa para o caso incremental do tipo `trap`: 150 KB são 41% dos 370 KB. A decodificação proporcional gasta cerca de 11 ms, e o `planManifestUpdate` gasta 6 ms. O total é de cerca de 17 ms.
- O `create_note` usa o mesmo `getFile`, o mesmo `planManifestUpdate` e o mesmo tipo `trap`. O caso de 17 ms vale então também para uma nota nova do tipo `trap`. O caso de 17 ms vem de uma estimativa por proporção e não foi medido ponta a ponta.

### Comparação com o limite

| Caso | CPU estimado em Node | Contra os 10 ms |
| --- | --- | --- |
| Parse, shard e render, 19 arquivos, isolate frio | 15 a 22 ms | 1,5 a 2,2 vezes o limite |
| O mesmo, JIT aquecido | cerca de 10 ms | no limite |
| Os 19 arquivos com o `b64ToText` atual | 45 a 52 ms | 4,5 a 5,2 vezes o limite |
| Uma nota no tipo `trap`, com o `b64ToText` atual | cerca de 17 ms (estimado) | 1,7 vez o limite |

O Workers pode ser mais rápido ou mais lento que o Node. A conclusão só mudaria com um ganho acima de 2,2 vezes em parse, shard e render, ou acima de 5,2 vezes com o `b64ToText` atual.

## 3. As chamadas ao GitHub cabem nos 30 s?

### O que a pesquisa mediu

- Não existe medida das chamadas autenticadas do Worker ao GitHub. O token do Worker (`VAULT_GITHUB_TOKEN`) não foi lido, e o teste exigiria um deploy.
- Uma amostra do WSL (Brasil, `gh api`, leitura do shard `trap_2026H2.md` no repo do vault, 6 chamadas): 513 a 1.045 ms por processo. O `gh` sozinho gasta 248 ms para iniciar. Isso dá de 265 a 800 ms por chamada, incluindo nova conexão TLS a cada vez. O Worker reaproveita conexão e roda no edge da Cloudflare. A amostra mostra só uma ordem de grandeza e não vale como medida do Workers.
- Uma amostra do WSL sem autenticação (`curl https://api.github.com/zen`, 20 chamadas, conexão nova): 73 a 282 ms no total, mediana de cerca de 85 ms.
- Escritas (`POST git/trees`, `POST git/commits`, `PATCH git/refs`) não foram medidas. Elas costumam ser mais lentas que leituras, mas esta pesquisa não achou fonte oficial com números.

### A conta

O prazo de 30 s começa quando a resposta sai. A regeneração é serial no código atual (`await` um por um). Um `fetch` a mais não gasta CPU enquanto espera.

```
tempo = chamadas em série × latência média por chamada
```

| Latência média por chamada | 25 chamadas | 40 chamadas | 50 chamadas |
| --- | --- | --- | --- |
| 100 ms | 2,5 s | 4 s | 5 s |
| 300 ms | 7,5 s | 12 s | 15 s |
| 500 ms | 12,5 s | 20 s | 25 s |
| 600 ms | 15 s | 24 s | 30 s |
| 750 ms | 18,8 s | 30 s | 37,5 s |

Pontos de equilíbrio:

- 50 chamadas esgotam os 30 s a 600 ms por chamada.
- 40 chamadas esgotam os 30 s a 750 ms por chamada.
- Ao fim do prazo, o Workers cancela as promessas pendentes. O commit de regeneração pode parar no meio da sequência, com a tree criada e o ref sem mover. O código mostra que o ref só muda no último passo, então o branch não recebe commit parcial.
- O limite de 6 conexões simultâneas (página de limites) permite ler os shards em paralelo. A pesquisa `02-subrequests-por-push.md` conta as chamadas, não o paralelismo. Esta pesquisa não mediu o ganho.

### Efeito do CPU sobre o prazo

O CPU de 15 a 52 ms (seção 2) soma ao tempo de espera, mas é pequeno perto dos 30 s. O prazo depende quase só da latência das chamadas.

## 4. Riscos não medidos

- O CPU do `waitUntil` no Workers real. Falta um deploy de teste que logue o CPU de uma regeneração, com o `observability` já ligado no `wrangler.jsonc`. A página de limites diz que o CPU e o tempo de parede aparecem no log de invocação (Workers Logs).
- O CPU das chamadas em si: 40 a 50 `fetch` com TLS, cabeçalhos, `JSON.parse` das respostas e o `JSON.stringify` do corpo da tree (o `commitFiles` envia o texto inline, até 370 KB). A medição cobre só `manifest.ts` e a decodificação.
- O CPU do HMAC e do `JSON.parse` do payload do webhook na resposta `202`.
- A latência autenticada das escritas ao GitHub, vista do edge da Cloudflare.
- O `getRaw` no lugar do `getFile` para os shards. A amostra de decodificação mostra só o custo do `getFile` atual.
- A memória: 370 KB de texto e 988 objetos cabem folgados nos 128 MB do plano gratuito (limite da página de limites, tabela de limites da conta). Esta pesquisa não mediu o pico.
- Se o plano gratuito aceita `limits.cpu_ms` acima de 10 ms. A página do Wrangler não responde, e a de limites cita só o plano Paid.

## 5. Como repetir a medição

Os scripts estão no diretório de scratchpad da sessão e foram copiados para o apêndice. O scratchpad pode sumir. Recrie os arquivos do apêndice em qualquer pasta fora do repo.

Comandos (Node 22.18 ou mais novo, que remove os tipos sozinho):

```sh
# 1 processo novo, 1 passada fria mais 200 passadas aquecidas
node measure.mjs /home/flv/obsidian_vault/00_META/manifests/by_type /home/flv/projetos/agents/brain-mcp --warm 200

# 30 processos novos: mediana, p90 e máximo de cada fase
node cold.mjs 30

# Custo do b64ToText por etapa
node b64.mjs /home/flv/obsidian_vault/00_META/manifests/by_type
```

Resultado de 2026-12-14 (Node v22.23.5, WSL2): ver as tabelas da seção 2.
O vault muda com o tempo. Os números de bytes e linhas valem para 2026-12-14 (19 arquivos, 368.840 bytes, 988 linhas).
Os scripts não gravam nada no vault nem no repo. O `tsx` não existe em `node_modules`, e o Node 22.23 dispensa transpilação.

## Fontes

- Cloudflare, lidas em 2026-12-14:
  - https://developers.cloudflare.com/workers/platform/limits/
  - https://developers.cloudflare.com/workers/runtime-apis/context/
  - https://developers.cloudflare.com/workers/platform/pricing/
  - https://developers.cloudflare.com/workers/wrangler/configuration/ (chave `limits`, primeiros 100.000 caracteres)
  - Markdown de origem, conferido em 2026-12-14: `https://raw.githubusercontent.com/cloudflare/cloudflare-docs/production/src/content/docs/workers/platform/limits.mdx` e `.../workers/runtime-apis/context.mdx`
- Código do repo: `src/manifest.ts`, `src/sync.ts`, `src/catalog.ts`, `src/github.ts`, `src/create-note-env.ts`.
- Pesquisa anterior: [`02-subrequests-por-push.md`](02-subrequests-por-push.md), seção 6 (riscos não medidos).
- Vault em 2026-12-14 (somente leitura): `00_META/manifests/by_type/`.

## Apêndice: scripts

### `measure.mjs`

```js
// Mede o CPU de parseManifestRows, shardRows e renderTable sobre os arquivos reais de by_type/.
// Uso: node measure.mjs [DIR_BY_TYPE] [REPO_BRAIN_MCP] [--warm N]
import { readdirSync, readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { join } from "node:path";

const warmIdx = process.argv.indexOf("--warm");
const args = process.argv.slice(2).filter((a, i, all) => !a.startsWith("--") && all[i - 1] !== "--warm");
const dir = args[0] ?? "/home/flv/obsidian_vault/00_META/manifests/by_type";
const repo = args[1] ?? "/home/flv/projetos/agents/brain-mcp";
const warmRuns = warmIdx > 0 ? Number(process.argv[warmIdx + 1]) : 0;

const m = await import(pathToFileURL(join(repo, "src/manifest.ts")).href);
const files = readdirSync(dir).filter((f) => f.endsWith(".md")).sort();
const texts = Object.fromEntries(files.map((f) => [f, readFileSync(join(dir, f), "utf8")]));
const bytes = Object.values(texts).reduce((n, t) => n + Buffer.byteLength(t), 0);

// Agrupa os arquivos por tipo, como o INDEX.md faz.
const types = new Map();
for (const f of files) {
	const base = f.slice(0, -3).replace(/_(?:\d{4}H[12]|unknown)(?:-\d+)?$/, "");
	types.set(base, [...(types.get(base) ?? []), f]);
}

const cpu = () => process.cpuUsage();
const diffMs = (a, b) => (b.user - a.user + (b.system - a.system)) / 1000;

function timed(fn) {
	const c0 = cpu();
	const t0 = process.hrtime.bigint();
	const out = fn();
	const wall = Number(process.hrtime.bigint() - t0) / 1e6;
	return { out, cpu: diffMs(c0, cpu()), wall };
}

function pass() {
	const r = {};
	// 1. parse dos 19 arquivos
	const p = timed(() => Object.fromEntries(files.map((f) => [f, m.parseManifestRows(texts[f])])));
	r.parse = p.cpu;
	// 2. shardRows por tipo
	const s = timed(() => {
		const out = new Map();
		for (const [type, fs] of types) {
			const rows = fs.flatMap((f) => p.out[f]).sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
			out.set(type, m.shardRows(rows));
		}
		return out;
	});
	r.shard = s.cpu;
	// 3. renderTable de cada shard e comparação com o texto lido
	let diff = 0;
	let rendered = 0;
	const rd = timed(() => {
		for (const [type, shards] of s.out) {
			for (const [suffix, list] of shards) {
				const name = m.shardFileName(type, suffix);
				const text = m.renderTable(list);
				rendered += text.length;
				if (texts[name] !== text) diff++;
			}
		}
	});
	r.render = rd.cpu;
	r.diff = diff;
	r.rows = [...s.out.values()].reduce((n, sh) => n + [...sh.values()].reduce((k, l) => k + l.length, 0), 0);
	r.shards = [...s.out.values()].reduce((n, sh) => n + sh.size, 0);
	r.total = r.parse + r.shard + r.render;
	r.wall = p.wall + s.wall + rd.wall; // relógio de parede da thread principal, sem threads de JIT e GC
	return r;
}

// 4. base64 (o getFile devolve base64) e JSON.parse do corpo da resposta GitHub
function transport() {
	// O corpo JSON é montado fora da medição. Só `JSON.parse`, `atob` e `TextDecoder` entram (o custo do Worker).
	const bodies = files.map((f) => JSON.stringify({ content: Buffer.from(texts[f]).toString("base64"), encoding: "base64", sha: "x" }));
	const t = timed(() => {
		for (const body of bodies) {
			const j = JSON.parse(body);
			const bin = atob(j.content.replace(/\n/g, ""));
			new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
		}
	});
	return t.cpu;
}

// 5. caso incremental: uma nota entra no maior tipo (trap) via planManifestUpdate
function incremental() {
	const existing = Object.fromEntries(types.get("trap").map((f) => [f, texts[f]]));
	const row = { path: "20_Permanent_Notes/zzz.md", title: "t", tags: "a", created: "2026-12-14", provenance: "p", confidence: "high", seen_in: "", summary: "s" };
	const t = timed(() => m.planManifestUpdate({ type: "trap", row, existing, indexText: null }));
	return { cpu: t.cpu, writes: t.out.writes.size };
}

const first = pass();
const out = { arquivos: files.length, bytes, tipos: types.size, node: process.version, primeira_passada_ms: first, transporte_ms: transport(), incremental_trap: incremental() };
if (warmRuns > 0) {
	const runs = Array.from({ length: warmRuns }, () => pass().total).sort((a, b) => a - b);
	out.morna = { n: warmRuns, mediana_ms: runs[Math.floor(warmRuns / 2)], min_ms: runs[0], max_ms: runs[warmRuns - 1] };
}
console.log(JSON.stringify(out));
```

### `cold.mjs`

```js
// Roda measure.mjs em N processos novos (sem JIT aquecido) e resume os números.
import { execFileSync } from "node:child_process";
const n = Number(process.argv[2] ?? 30);
const runs = Array.from({ length: n }, () => JSON.parse(execFileSync("node", [new URL("./measure.mjs", import.meta.url).pathname], { encoding: "utf8" })));
const stat = (get) => {
	const v = runs.map(get).sort((a, b) => a - b);
	const f = (x) => Number(x.toFixed(1));
	return { min: f(v[0]), mediana: f(v[Math.floor(n / 2)]), p90: f(v[Math.floor(n * 0.9)]), max: f(v[n - 1]) };
};
console.log(JSON.stringify({
	processos: n,
	parse: stat((r) => r.primeira_passada_ms.parse),
	shard: stat((r) => r.primeira_passada_ms.shard),
	render: stat((r) => r.primeira_passada_ms.render),
	total: stat((r) => r.primeira_passada_ms.total),
	total_parede: stat((r) => r.primeira_passada_ms.wall),
	transporte: stat((r) => r.transporte_ms),
	incremental_trap: stat((r) => r.incremental_trap.cpu),
	diff: runs[0].primeira_passada_ms.diff,
	linhas: runs[0].primeira_passada_ms.rows,
	shards: runs[0].primeira_passada_ms.shards,
}, null, 1));
```

### `b64.mjs`

```js
// Separa o custo do b64ToText de src/github.ts em JSON.parse, atob, Uint8Array.from e TextDecoder.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
const dir = process.argv[2] ?? "/home/flv/obsidian_vault/00_META/manifests/by_type";
const files = readdirSync(dir).filter((f) => f.endsWith(".md"));
const bodies = files.map((f) => JSON.stringify({ content: readFileSync(join(dir, f)).toString("base64"), encoding: "base64" }));
const t = { json: 0, atob: 0, from: 0, dec: 0 };
const ms = () => Number(process.hrtime.bigint()) / 1e6;
for (const b of bodies) {
	let a = ms(); const j = JSON.parse(b); t.json += ms() - a;
	a = ms(); const bin = atob(j.content.replace(/\n/g, "")); t.atob += ms() - a;
	a = ms(); const u = Uint8Array.from(bin, (c) => c.charCodeAt(0)); t.from += ms() - a;
	a = ms(); new TextDecoder().decode(u); t.dec += ms() - a;
}
console.log(JSON.stringify(Object.fromEntries(Object.entries(t).map(([k, v]) => [k + "_ms", Number(v.toFixed(1))]))));
```
