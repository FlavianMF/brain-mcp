#!/usr/bin/env node
// Carga inicial (e reparos): envia todas as notas .md do vault local para o bucket R2.
//
// Uso:
//   R2_ACCOUNT_ID=... R2_ACCESS_KEY_ID=... R2_SECRET_ACCESS_KEY=... R2_BUCKET=brain-vault \
//   node scripts/bulk-sync.mjs /caminho/do/vault [--prune] [--dry-run] [--repair-manifests]
//
// --prune             remove do bucket as notas que não existem mais no vault local
// --dry-run           só mostra o que faria
// --repair-manifests  depois de subir o R2, pede ao Worker que regenere os manifests, um tipo por chamada.
//                     Exige REPAIR_URL (https://<worker>/repair/manifests) e REPAIR_TOKEN.
//
// Variável opcional VAULT_COMMIT: o commit do vault que a carga reflete (vai no customMetadata).
//
// As credenciais R2 vêm de: painel Cloudflare > R2 > Manage API tokens (permissão Object Read & Write).
import { readdir, readFile } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import { catalogMetadata, catalogRow } from "../src/catalog.ts"; // Node 22 apaga os tipos. O arquivo não tem imports.
import { repairAll, typesFromIndex } from "./repair-client.mjs";
import {
	DeleteObjectsCommand,
	ListObjectsV2Command,
	PutObjectCommand,
	S3Client,
} from "@aws-sdk/client-s3";

// MANTENHA IGUAL a src/vault.ts (isIndexable).
const EXCLUDE_PREFIXES = [".git/", ".obsidian/", "copilot/", "evaluator-bin/", "90_Assets/", "00_META/skills/", "outputs/", "node_modules/", "00_META/manifests/"];
const EXCLUDE_FILES = new Set(["index.md", "00_Inbox/notificacoes.md", "00_Inbox/notificacoes-arquivo.md"]);
const SB_DRAFT = /^00_Inbox\/[0-9a-f]{8}-[^/]*\.md$/;
const isIndexable = (p) =>
	p.endsWith(".md") && !EXCLUDE_FILES.has(p) && !SB_DRAFT.test(p) && !EXCLUDE_PREFIXES.some((x) => p.startsWith(x));

const args = process.argv.slice(2);
const root = args.find((a) => !a.startsWith("--"));
const prune = args.includes("--prune");
const dry = args.includes("--dry-run");
const repair = args.includes("--repair-manifests");
if (!root) {
	console.error("Uso: node scripts/bulk-sync.mjs /caminho/do/vault [--prune] [--dry-run] [--repair-manifests]");
	process.exit(1);
}
const required = ["R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_BUCKET", ...(repair && !dry ? ["REPAIR_URL", "REPAIR_TOKEN"] : [])];
for (const v of required) {
	if (!process.env[v]) {
		console.error(`Faltando variável de ambiente: ${v}`);
		process.exit(1);
	}
}

const s3 = new S3Client({
	region: "auto",
	endpoint: `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
	credentials: {
		accessKeyId: process.env.R2_ACCESS_KEY_ID,
		secretAccessKey: process.env.R2_SECRET_ACCESS_KEY,
	},
});
const Bucket = process.env.R2_BUCKET;

async function* walk(dir) {
	for (const e of await readdir(dir, { withFileTypes: true })) {
		if (e.name === ".git" || e.name === "node_modules") continue;
		const full = join(dir, e.name);
		if (e.isDirectory()) yield* walk(full);
		else if (e.isFile()) yield full;
	}
}

// MANTENHA IGUAL a src/vault.ts (inManifestScope): o manifest não cobre 00_Inbox/.
const inManifestScope = (p) => !p.startsWith("00_Inbox/");
const types = new Set(); // tipos das notas locais no escopo do manifest, para o reparo
const commit = process.env.VAULT_COMMIT ?? ""; // opcional: o commit do vault que a carga reflete
const local = new Set();
const files = [];
for await (const f of walk(root)) {
	const rel = relative(root, f).split(sep).join("/");
	if (isIndexable(rel)) {
		local.add(rel);
		files.push([rel, f]);
	}
}
console.log(`${files.length} notas elegíveis em ${root}`);

let done = 0;
const queue = [...files];
async function worker() {
	while (queue.length) {
		const [key, path] = queue.shift();
		if (!dry) {
			const body = await readFile(path);
			await s3.send(
				new PutObjectCommand({
					Bucket,
					Key: key,
					Body: body,
					ContentType: "text/markdown; charset=utf-8",
					Metadata: catalogMetadata(key, body.toString("utf8"), commit),
				}),
			);
		}
		if (++done % 100 === 0) console.log(`  ${done}/${files.length}`);
	}
}
await Promise.all(Array.from({ length: 12 }, worker));
console.log(`${dry ? "(dry-run) " : ""}enviadas: ${done}`);

if (prune) {
	let token;
	const stale = [];
	do {
		const res = await s3.send(new ListObjectsV2Command({ Bucket, ContinuationToken: token }));
		for (const o of res.Contents ?? []) if (!local.has(o.Key)) stale.push(o.Key);
		token = res.IsTruncated ? res.NextContinuationToken : undefined;
	} while (token);
	console.log(`${stale.length} objetos no bucket sem nota local`);
	if (dry) {
		for (const key of stale) console.log(`  (dry-run) remove ${key}`);
	} else {
		for (let i = 0; i < stale.length; i += 1000) {
			await s3.send(
				new DeleteObjectsCommand({
					Bucket,
					Delete: { Objects: stale.slice(i, i + 1000).map((Key) => ({ Key })) },
				}),
			);
		}
	}
}

if (repair) {
	if (dry) {
		console.log("(dry-run) --repair-manifests não chama a rota.");
	} else {
		// Tipos que só o INDEX local conhece (todas as notas saíram) também precisam do reparo para perder o shard.
		const indexPath = join(root, "00_META/manifests/INDEX.md");
		const indexText = await readFile(indexPath, "utf8").catch(() => "");
		const all = [...new Set([...types, ...typesFromIndex(indexText)])].sort();
		console.log(`reparando manifests: ${all.length} tipos`);
		const { failed } = await repairAll({ url: process.env.REPAIR_URL, token: process.env.REPAIR_TOKEN, types: all });
		if (failed.length) {
			console.error(`reparo falhou em: ${failed.join(", ")}`);
			process.exit(1);
		}
	}
}
