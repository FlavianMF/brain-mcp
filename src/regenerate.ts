// Regeneração incremental dos manifests depois de um push externo (spec 03, fase 3).
// O núcleo não conhece o Worker. As dependências entram por `RegenDeps`, e os testes as trocam.
import { RefMovedError, type TreeChange, commitFiles, getHeadCommit, getRaw } from "./github";
import { BY_TYPE_DIR, INDEX_PATH, type ManifestPlan, type NoteChange, indexShardFiles, planManifestChanges, shardFileName } from "./manifest";

/** Teto de subrequests por invocação no plano gratuito. Só o `fetch` ao GitHub conta (o R2 tem outro teto). */
export const GITHUB_CALL_LIMIT = 50;
/** Chamadas que o `commitFiles` faz: getCommit, createTree, createCommit e updateRef. */
export const COMMIT_CALLS = 4;
/** A regeneração só roda com até este número de notas no escopo do manifest. */
export const MAX_REGEN_FILES = 8;
const MAX_ATTEMPTS = 3;

export class BudgetExceededError extends Error {
	constructor() {
		super("O orçamento de chamadas ao GitHub acabou.");
	}
}

/** Conta as chamadas ao GitHub de uma invocação do Worker. */
export class Budget {
	used = 0;
	constructor(private limit = GITHUB_CALL_LIMIT) {}

	fits(calls: number): boolean {
		return this.used + calls <= this.limit;
	}

	spend(calls: number): void {
		if (!this.fits(calls)) throw new BudgetExceededError();
		this.used += calls;
	}
}

export type RegenDeps = {
	budget: Budget;
	/** SHA do commit na ponta da branch. Gasta 1 chamada. */
	head(): Promise<string>;
	/** Lê um arquivo numa ref. Devolve null se não existe. Gasta 1 chamada. */
	read(path: string, ref: string): Promise<string | null>;
	/** PROTÓTIPO: lê vários arquivos numa só chamada. Gasta 1 chamada. */
	readMany?(paths: string[], ref: string): Promise<(string | null)[]>;
	/** Cria o commit e move a branch. Lança `RefMovedError` se o ref andou. Gasta 4 chamadas. */
	commit(parent: string, changes: TreeChange[], message: string): Promise<string>;
};

/** As dependências do GitHub, com as chamadas somadas no `budget`. */
export function githubDeps(env: Env, budget: Budget): RegenDeps {
	return {
		budget,
		head: () => getHeadCommit(env),
		read: (path, ref) => getRaw(env, path, ref),
		commit: (parent, changes, message) => commitFiles(env, parent, changes, message),
	};
}

export type RegenResult = { status: "committed"; commit: string } | { status: "unchanged" } | { status: "skipped"; reason: string };

const skipped = (reason: string): RegenResult => {
	console.warn(`Regeneração dos manifests não rodou: ${reason}. Rode \`npm run bulk-sync -- --repair-manifests\`.`);
	return { status: "skipped", reason };
};

/** Lê só os shards dos tipos pedidos, pelos nomes que o INDEX lista. `reads` guarda as chamadas por tipo. */
async function readShards(deps: RegenDeps, ref: string, indexText: string, types: Set<string>) {
	const shards: Record<string, Record<string, string>> = {};
	const reads: Record<string, number> = {};
	for (const type of types) {
		shards[type] = {};
		reads[type] = 0;
		let names = indexShardFiles(indexText, type);
		// Tipo fora do INDEX: um shard solto pode existir (deriva). Leia-o em vez de sobrescrevê-lo às cegas.
		if (names.length === 0) names = [shardFileName(type, "")];
		if (deps.readMany) {
			// PROTÓTIPO: todos os shards deste tipo numa consulta GraphQL.
			deps.budget.spend(1);
			reads[type]++;
			const texts = await deps.readMany(names.map((n) => `${BY_TYPE_DIR}/${n}`), ref);
			names.forEach((name, i) => {
				if (texts[i] !== null) shards[type][name] = texts[i] as string;
			});
			continue;
		}
		for (const name of names) {
			deps.budget.spend(1);
			reads[type]++;
			const text = await deps.read(`${BY_TYPE_DIR}/${name}`, ref);
			if (text !== null) shards[type][name] = text;
		}
	}
	return { shards, reads };
}

export type PlanAndCommit = {
	/** Commit sobre o qual a primeira tentativa lê e grava. As tentativas seguintes usam o head. */
	parent: string;
	/** Os tipos cujos shards a tentativa lê. Recebe o texto do `INDEX.md`. */
	types(indexText: string): Set<string>;
	plan(state: { indexText: string; existing: Record<string, Record<string, string>> }): ManifestPlan;
	/** Texto da mensagem do commit. Recebe o número de shards que o commit toca. */
	message(shards: number): string;
};

/** Lê o estado atual dos manifests, calcula o plano e comita. Tenta de novo se o ref andar e o orçamento permitir. */
export async function planAndCommit(deps: RegenDeps, opts: PlanAndCommit): Promise<RegenResult> {
	try {
		let parent = opts.parent;
		let lastCost = 0;
		for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
			if (attempt > 0) {
				// head + INDEX + shards + commit, com o custo da tentativa anterior como estimativa.
				if (!deps.budget.fits(1 + lastCost)) return skipped("o ref andou e o orçamento de chamadas ao GitHub não cobre outra tentativa");
				deps.budget.spend(1);
				parent = await deps.head();
			}
			deps.budget.spend(1);
			const indexText = await deps.read(INDEX_PATH, parent);
			if (indexText === null) return skipped("`00_META/manifests/INDEX.md` não existe");
			const existing = await readShards(deps, parent, indexText, opts.types(indexText));
			lastCost = 1 + Object.values(existing.reads).reduce((n, c) => n + c, 0) + COMMIT_CALLS;

			const plan = opts.plan({ indexText, existing: existing.shards });
			if (plan.writes.size === 0 && plan.deletes.length === 0) return { status: "unchanged" };

			const changes: TreeChange[] = [
				...[...plan.writes].map(([path, text]) => ({ path, text })),
				...plan.deletes.map((path) => ({ path, text: null })),
			];
			const shards = changes.filter((c) => c.path.startsWith(`${BY_TYPE_DIR}/`)).length;
			deps.budget.spend(COMMIT_CALLS);
			try {
				return { status: "committed", commit: await deps.commit(parent, changes, opts.message(shards)) };
			} catch (e) {
				if (!(e instanceof RefMovedError)) throw e;
			}
		}
		return skipped(`o ref andou ${MAX_ATTEMPTS} vezes seguidas`);
	} catch (e) {
		if (e instanceof BudgetExceededError) return skipped("o orçamento de chamadas ao GitHub acabou");
		throw e;
	}
}

export async function regenerateManifests(deps: RegenDeps, input: { changes: NoteChange[]; after: string }): Promise<RegenResult> {
	const types = new Set<string>();
	for (const c of input.changes) {
		if (c.oldType !== null) types.add(c.oldType);
		if (c.next) types.add(c.next.type);
	}
	if (types.size === 0) return { status: "unchanged" };
	return planAndCommit(deps, {
		parent: input.after,
		types: () => types,
		plan: ({ indexText, existing }) => planManifestChanges({ changes: input.changes, existing, indexText }),
		message: (n) => `chore(manifests): regenerate ${n} shards after ${input.after.slice(0, 7)}`,
	});
}
