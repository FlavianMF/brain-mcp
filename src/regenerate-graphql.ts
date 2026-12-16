// PROTÓTIPO DESCARTÁVEL (caso 11): regeneração por GraphQL. Não entra em `main`.
// Hipótese: 1 consulta para o INDEX, 1 para os shards e 1 mutação `createCommitOnBranch` cortam o CPU de ~25 ms para < 10 ms.
import { RefMovedError, type TreeChange, getHeadCommit, textToB64 } from "./github";
import { type Budget, type RegenDeps } from "./regenerate";

async function gql<T>(env: Env, query: string, variables: Record<string, unknown>): Promise<T> {
	const res = await fetch("https://api.github.com/graphql", {
		method: "POST",
		headers: { Authorization: `Bearer ${env.VAULT_GITHUB_TOKEN}`, "User-Agent": "brain-mcp", "Content-Type": "application/json" },
		body: JSON.stringify({ query, variables }),
	});
	if (!res.ok) throw new Error(`GitHub GraphQL: ${res.status} ${await res.text()}`);
	const json = (await res.json()) as { data?: T; errors?: { type?: string; message: string }[] };
	if (json.errors?.length) {
		const e = json.errors[0];
		if (e.type === "STALE_DATA" || /expected branch to point to/i.test(e.message)) throw new RefMovedError();
		throw new Error(`GitHub GraphQL: ${e.message}`);
	}
	return json.data as T;
}

async function readMany(env: Env, paths: string[], ref: string): Promise<(string | null)[]> {
	const [owner, name] = env.VAULT_REPO.split("/");
	const fields = paths.map((_, i) => `f${i}: object(expression: $e${i}) { ... on Blob { text } }`).join("\n");
	const decl = paths.map((_, i) => `$e${i}: String!`).join(", ");
	const vars: Record<string, unknown> = { owner, name };
	paths.forEach((p, i) => (vars[`e${i}`] = `${ref}:${p}`));
	const data = await gql<{ repository: Record<string, { text: string | null } | null> }>(
		env,
		`query($owner: String!, $name: String!, ${decl}) { repository(owner: $owner, name: $name) { ${fields} } }`,
		vars,
	);
	return paths.map((_, i) => data.repository[`f${i}`]?.text ?? null);
}

export function graphqlDeps(env: Env, budget: Budget): RegenDeps {
	return {
		budget,
		head: () => getHeadCommit(env),
		read: async (path, ref) => (await readMany(env, [path], ref))[0],
		readMany: (paths, ref) => readMany(env, paths, ref),
		commit: async (parent, changes: TreeChange[], message) => {
			const data = await gql<{ createCommitOnBranch: { commit: { oid: string } } }>(
				env,
				`mutation($input: CreateCommitOnBranchInput!) { createCommitOnBranch(input: $input) { commit { oid } } }`,
				{
					input: {
						branch: { repositoryNameWithOwner: env.VAULT_REPO, branchName: env.VAULT_BRANCH },
						message: { headline: message },
						expectedHeadOid: parent,
						fileChanges: {
							additions: changes.filter((c) => c.text !== null).map((c) => ({ path: c.path, contents: textToB64(c.text as string) })),
							deletions: changes.filter((c) => c.text === null).map((c) => ({ path: c.path })),
						},
					},
				},
			);
			return data.createCommitOnBranch.commit.oid;
		},
	};
}
