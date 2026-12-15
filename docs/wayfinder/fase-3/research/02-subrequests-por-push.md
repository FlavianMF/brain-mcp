# Pesquisa: subrequests por push na regeneração

Ticket: [`02-research-subrequests-por-push.md`](../tickets/02-research-subrequests-por-push.md).
Data da pesquisa: 2026-12-14.
Esta pesquisa entrega números e opções. Ela não fixa o limite final.

## Resumo

- O R2 conta como subrequest, mas no plano gratuito ele usa o teto de 1.000 de serviços internos. O `fetch` externo usa o teto de 50.
- A premissa do ticket 01 (R2 conta nos 50) é conservadora. Esta pesquisa calcula os dois casos.
- A regeneração incremental, com os helpers atuais do `src/github.ts`, gasta `1 + P + k × (S + T + 6)` chamadas ao GitHub.
- No pior caso, com o R2 contando nos 50 e uma só tentativa, o limite é de 7 arquivos por push.
- Com 3 tentativas, o pior caso só cabe com 1 arquivo. Um orçamento dinâmico de chamadas resolve isso.
- O `create_note` cabe: o pior caso dele gasta 42 chamadas ao GitHub, mais 1 ao AI Search.
- A Git Data API em REST não lê vários arquivos por chamada. A API GraphQL lê, e reduz a regeneração a 2 chamadas por tentativa.

## 1. O R2 conta nos 50 subrequests?

Resposta curta: conta como subrequest, mas não no teto de 50 do plano gratuito.

Fontes e data de leitura (todas lidas em 2026-12-14):

| Fonte | O que ela diz |
| --- | --- |
| https://developers.cloudflare.com/workers/platform/limits/ (seção "Subrequests") | "A subrequest is any request a Worker makes using the Fetch API or to Cloudflare services like R2, KV, or D1." |
| A mesma página, tabela de subrequests | "Subrequests per invocation": 50 no Free, 10.000 (até 10M) no Paid. "Subrequests to internal services": 1.000 no Free, o limite configurado no Paid (padrão 10.000). |
| https://developers.cloudflare.com/changelog/post/2026-02-11-subrequests-limit/ (post de 2026-02-11) | "Workers on the free plan remain limited to 50 external subrequests and 1000 subrequests to Cloudflare services per invocation." |
| https://raw.githubusercontent.com/cloudflare/cloudflare-docs/production/src/content/docs/workers/platform/limits.mdx | Fonte Markdown da página de limites. Ela traz as mesmas duas linhas da tabela. |
| https://developers.cloudflare.com/workers/wrangler/configuration/ (chave `limits.subrequests`) | O padrão é 50 no Free e 10.000 no Paid. O máximo do Free é 50. |
| https://developers.cloudflare.com/r2/api/workers/workers-api-reference/ | A página não fala de subrequests. Ela não muda a conclusão. |

Leitura dos fatos:

- A página de limites nomeia o R2 como "Cloudflare service". Logo a chamada de binding é um subrequest.
- A mesma página separa o teto de 50 (externo) do teto de 1.000 ("internal services"). O post de 2026-02-11 chama o segundo grupo de "Cloudflare services".
- A página não lista quais serviços são "internal". O R2 cai nesse grupo pela definição do post e pela medição abaixo.
- O teste do ticket `../../tickets/04-research-limites-cloudflare.md` (2026-12-10) mediu o mesmo resultado: 100 `fetch` externos pararam em 50, e 1000 `R2.head` passaram sem erro.
- O `fetch` ao GitHub conta no teto de 50. O binding do AI Search também é um serviço da Cloudflare. O ticket 04 o contou como externo, por prudência.
- Cada salto de redirecionamento conta como um subrequest (mesma página).

Efeito no projeto:

- No caso real (R2 nos 1.000), só as chamadas ao GitHub entram nos 50.
- No caso conservador do ticket 01 (R2 nos 50), as chamadas de R2 somam às do GitHub.
- Este arquivo mostra as duas contas.

## 2. Chamadas por etapa

Notação:

- `N`: arquivos indexáveis do push. No pior caso, todos são `put` (nota nova ou editada).
- `P`: notas lidas no GitHub (`put`). `D`: caminhos removidos ou renomeados (só R2).
- `T`: tipos afetados. `S`: shards lidos desses tipos (até 4 por tipo).
- `k`: tentativas de commit (1 a 3). Só o commit e a leitura dos shards se repetem.

Legenda das colunas: `F` é um `fetch` ao GitHub. `R2` é uma chamada de binding.

| Etapa | Código | F | R2 | Repete no retry? |
| --- | --- | --- | --- | --- |
| `compare` | `compareCommits` (1 página de até 100 arquivos) | 1 | 0 | não |
| Ler cada nota alterada | `getRaw` em `after` | P | 0 | não |
| Gravar cada nota | `VAULT_R2.put` | 0 | P | não |
| Remover cada nota | `VAULT_R2.delete` | 0 | D | não |
| Achar o tipo antigo de nota editada ou removida | `VAULT_R2.head` (opcional, ver abaixo) | 0 | H | não |
| `head` da branch | `getHeadCommit` | 1 | 0 | sim |
| Listar os shards de cada tipo | `listDir`, uma por tipo | T | 0 | sim |
| Ler os shards | `getFile`, um por shard | S | 0 | sim |
| Ler o `INDEX.md` | `getFile` | 1 | 0 | sim |
| Ler o commit-pai | `GET git/commits/{sha}` | 1 | 0 | sim |
| Criar a tree | `POST git/trees` | 1 | 0 | sim |
| Criar o commit | `POST git/commits` | 1 | 0 | sim |
| Mover o ref | `PATCH git/refs/heads/{branch}` | 1 | 0 | sim |

Pontos que o código mostra:

- O `commitFiles` envia o texto na própria tree (`content` inline). Logo não existe chamada de blob. O ticket lista "os blobs", e o custo real é zero.
- O `getFile` devolve o texto em base64 para arquivos de até 1 MB. Os shards têm cerca de 60 KB. Uma resposta 404 também conta como uma chamada.
- O retry relê o `head`, os shards e o `INDEX.md` no novo commit, e refaz as 4 chamadas do commit. Ele não repete o `compare` nem a leitura das notas.
- Se o plano não tiver mudança (`plan.writes` vazio), a regeneração não cria commit. Ela poupa as 4 chamadas do commit.
- `H` não existe no código atual. A regeneração precisa dele para tirar a linha antiga do shard certo quando a nota muda de tipo ou sai do vault. Sem `H`, a linha antiga fica no shard do tipo antigo (deriva). O ticket 03 cuida da deriva.

### Fórmulas

Chamadas ao GitHub, com `k` tentativas:

```
F(N, k) = 1 + P + k × (S + T + 6)        com P = N no pior caso
```

O `6` é o `head` (1), o `INDEX.md` (1) e as 4 chamadas do commit.

Chamadas de R2:

```
R2 = P + D + H        no pior caso de N puts: R2 = N (sem H) ou 2N (com H em toda nota)
```

Total se o R2 contar nos 50 (premissa do ticket 01):

```
C(N, k) = F(N, k) + R2
```

### Cenários de `S` e `T`

O vault real tem hoje 13 tipos e 19 shards. Os tipos com mais shards são `trap` (4), `pattern` (3) e `concept` (2).

| Cenário | T | S | Quando ocorre |
| --- | --- | --- | --- |
| W1: um só tipo grande | 1 | 4 | Todas as notas são `trap` |
| W2: um tipo por nota | N | 4, 7, 9, 10, 11, 12, 13... (soma dos maiores tipos) | Cada nota tem tipo diferente, e os tipos grandes entram primeiro |

W2 é o pior caso. W1 é o caso comum de um lote de notas do mesmo assunto.

### Tabela de chamadas por `N`

Todos os valores supõem `N` puts. A coluna "R2 conta" soma `2N` de R2 (put mais `head`).

| N | F, W1, k=1 | F, W1, k=3 | F, W2, k=1 | F, W2, k=2 | F, W2, k=3 | C, W1, k=1 | C, W2, k=1 | C, W2, k=3 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 13 | 35 | 13 | 24 | 35 | 15 | 15 | 37 |
| 2 | 14 | 36 | 18 | 33 | 48 | 18 | 22 | 52 |
| 3 | 15 | 37 | 22 | 40 | 58 | 21 | 28 | 64 |
| 4 | 16 | 38 | 25 | 45 | 65 | 24 | 33 | 73 |
| 5 | 17 | 39 | 28 | 50 | 72 | 27 | 38 | 82 |
| 6 | 18 | 40 | 31 | 55 | 79 | 30 | 43 | 91 |
| 7 | 19 | 41 | 34 | 60 | 86 | 33 | 48 | 100 |
| 8 | 20 | 42 | 37 | 65 | 93 | 36 | 53 | 109 |
| 9 | 21 | 43 | 40 | 70 | 100 | 39 | 58 | 118 |
| 10 | 22 | 44 | 43 | 75 | 107 | 42 | 63 | 127 |
| 12 | 24 | 46 | 49 | 85 | 121 | 48 | 73 | 145 |
| 16 | 28 | 50 | 58 | 99 | 140 | 60 | 90 | 172 |
| 20 | 32 | 54 | 66 | 111 | 156 | 72 | 106 | 196 |

Compare com o ticket 01: ele estimou "cerca de 57 chamadas" para 10 notas. A conta dele não está escrita. Esta conta dá de 42 a 63 chamadas para `N = 10` com uma tentativa, conforme o cenário.

## 3. Aceite: o maior `N` que cabe nos 50

Maior `N` com `total ≤ 50`. O teste do ticket 04 mostrou que 50 chamadas passam e a 51ª falha.

| Cenário | R2 fora dos 50 (caso real) | R2 nos 50, sem `H` (`R2 = N`) | R2 nos 50, com `H` (`R2 = 2N`) |
| --- | --- | --- | --- |
| W2, k=1 (sem retry) | 12 | 9 | 7 |
| W2, k=2 | 5 | 4 | 3 |
| W2, k=3 (retry máximo) | 2 | 2 | 1 |
| W1, k=1 | 38 | 19 | 12 |
| W1, k=2 | 27 | 13 | 9 |
| W1, k=3 | 16 | 8 | 5 |

Leitura:

- Sem retry, no pior caso e com a premissa do ticket 01, o limite é `N = 7`. Isso confirma a estimativa de 6 a 8 arquivos do ticket 01.
- Com 3 tentativas no pior caso, nenhum `N` útil cabe. O motivo é que cada tentativa relê todos os shards.
- O limite fixo precisa de uma regra para o retry. As opções estão na seção 5.
- O compare pega só a primeira página de 100 arquivos (`per_page=100`). O limite de `N` deve contar só os arquivos indexáveis, depois do filtro `isIndexable`.

## 4. Pior caso de um push do `create_note`

### 4.1 O `create_note` em si

Código: `src/create-note.ts` e `src/create-note-env.ts`. Cada tentativa gasta:

| Chamada | F |
| --- | --- |
| `head` | 1 |
| Ler a nota (checa `exists`) | 1 |
| Ler o MOC | 1 |
| `listShards` | 1 |
| Ler os shards do tipo | S (1 a 4) |
| Ler o `INDEX.md` | 1 |
| Ler o `log.md` | 1 |
| Commit (commit-pai, tree, commit, ref) | 4 |
| Total por tentativa | 10 + S |

Mais: 1 busca no AI Search (uma só vez, antes do primeiro commit), 1 `kvGet` e 1 `kvPut` (serviços internos).

| Caso | Chamadas ao GitHub | Com AI Search | Com KV (se contar nos 50) |
| --- | --- | --- | --- |
| Feliz: 1 tentativa, S=1 | 11 | 12 | 14 |
| 1 tentativa, S=4 (`trap`) | 14 | 15 | 17 |
| Pior: 3 tentativas, S=4 | 42 | 43 | 45 |

O `create_note` cabe nos 50 em todos os casos, mesmo com o KV contado. O ticket 04 dizia "cerca de 9 chamadas ao GitHub". O código atual gasta 11 no caso feliz.

### 4.2 O push que o `create_note` gera

O commit do `create_note` leva 3 arquivos indexáveis: a nota, o MOC e o `log.md`. O `INDEX.md` e os shards ficam em `00_META/manifests/`, que o `isIndexable` exclui.
O webhook recebe esse push. A regeneração tem `P = 3` e `T = 3` (o tipo da nota, `moc` e `meta`).
No pior caso, `S = 4 + 1 + 1 = 6`.

| Caso | F | R2 (put mais `head`) | Total se o R2 contar |
| --- | --- | --- | --- |
| Os shards já estão certos (caso comum, sem commit, 1 passagem) | 1 + 3 + (1 + 3 + 6 + 1) = 15 | 3 a 6 | 18 a 21 |
| Regeneração grava e comita, 1 tentativa | 19 | 3 a 6 | 22 a 25 |
| Regeneração grava e comita, 3 tentativas | 49 | 3 a 6 | 52 a 55 |

- O caso comum não grava nada. O próprio `create_note` já gravou o shard no commit dele (decisão Q6: o webhook compara com o shard atual).
- O caso de 3 tentativas cabe nos 50 de `fetch`, com folga de 1 chamada. Ele estoura se o R2 contar.
- O commit de regeneração gera um novo push. Nele, todos os arquivos ficam em `00_META/manifests/`. O webhook gasta 1 chamada (`compare`) e termina. Não há loop.

## 5. Formas de cortar chamadas

Esta seção lista as opções. Ela não escolhe uma. Os ganhos usam a fórmula `F = 1 + P + k × (S + T + 6)`.

| # | Opção | Ganho | Observação e risco |
| --- | --- | --- | --- |
| O1 | Tirar os nomes dos shards do `INDEX.md`, que a regeneração já lê, e não chamar `listDir` | Corta `T` por tentativa. W2, k=1: o limite sem R2 sobe de 12 para 24 (o vault tem só 13 tipos). Com R2 nos 50 e `H`: de 7 para 9 | Pequena mudança: a coluna "Files" do `INDEX.md` já lista os shards. Um `INDEX.md` fora de sincronia esconde um shard |
| O2 | Ler os shards e o `INDEX.md` numa só chamada pela API GraphQL | Troca `S + T + 2` leituras por 1 | Ver a nota abaixo |
| O3 | Criar o commit pela mutação GraphQL `createCommitOnBranch` | Troca as 4 chamadas do commit e o `head` por 1, com `expectedHeadOid` no lugar da checagem do ref | Ver a nota abaixo |
| O4 | Ler os shards só do semestre da nota (`trap_2026H2`, `-2`, `-3`) e não os 4 | Corta até 1 shard por tipo. Em `trap`, de 4 para 3 | Muda o contrato do `planManifestUpdate`, que hoje relê todos os shards do tipo. Uma nota com `created` diferente pede o shard dos dois semestres |
| O5 | Ler a lista de arquivos do push no payload do webhook (`commits[].added/modified/removed`) e não chamar `compare` | Corta 1 chamada | A página de eventos da GitHub confirma `commits` com no máximo 2.048 commits. Ela não lista `added`, `modified` e `removed`. Confirme os campos no payload real |
| O6 | Usar `head_commit.tree_id` do payload como árvore-base, sem `GET git/commits/{sha}` | Corta 1 chamada, só quando o `head` ainda é `after` | A página de eventos não lista `tree_id`. Confirme no payload real. Vale só se nenhum commit chegou depois do push |
| O7 | Orçamento dinâmico: contar as chamadas, medir o custo da próxima tentativa e abortar o retry se passar de 50 | Troca o limite fixo de `N` por uma regra. Evita o estouro de `fetch` no meio do commit | O webhook para sem manifest parcial (decisão Q4). O `bulk-sync` repara depois |
| O8 | Espelhar os shards no R2 (cópia) e ler a cópia | Leituras de shard saem dos 50 | Cria uma segunda fonte de verdade que pode divergir do git. Contraria o destino do mapa de consolidação (uma fonte única por tipo de dado) |

### Nota sobre o GraphQL (O2 e O3)

Fontes:

- O esquema GraphQL do GitHub, no pacote `octokit/graphql-schema` (`schema.graphql`, lido em 2026-12-14). Ele é gerado do esquema público.
  - `CreateCommitOnBranchInput`: `branch`, `expectedHeadOid` ("The git commit oid expected at the head of the branch prior to the commit"), `fileChanges` e `message`.
  - `FileChanges`: `additions` (cada uma com `path` e `contents` em base64) e `deletions` (cada uma com `path`).
  - `Repository.object(expression:)` aceita uma expressão do `git rev-parse`. `Blob` traz `isTruncated`.
- https://docs.github.com/en/graphql/overview/rate-limits-and-query-limits-for-the-graphql-api (lida em 2026-12-14): 5.000 pontos por hora por usuário, custo mínimo de 1 ponto, até 500.000 nós por chamada, corte em 10 s.

Não verificado:

- O `WebFetch` não carregou a página de referência de `createCommitOnBranch` em `docs.github.com`. A descrição acima vem do esquema.
- Não foi testado se o PAT atual (`VAULT_GITHUB_TOKEN`, escopo mínimo) aceita a API GraphQL e a mutação.
- Não foi medido o tamanho da resposta ao ler as 19 tabelas de `by_type/` de uma vez (cerca de 370 KB hoje).

Conta com GraphQL (uma chamada de leitura e uma mutação por tentativa):

```
F_graphql(k) = 1 + 2k        (1 do compare, ou 0 com a opção O5)
```

| k | F | R2 nos 50, com `H` | Maior N com R2 nos 50 e `H` | Maior N com R2 nos 50, sem `H` |
| --- | --- | --- | --- | --- |
| 1 | 3 | 3 + 2N | 23 | 47 |
| 3 | 7 | 7 + 2N | 21 | 43 |

Com GraphQL, o gargalo deixa de ser o `fetch`. O teto passa a ser o R2 (se contasse nos 50), o corte de 10 s da GraphQL e o `compare` de 100 arquivos.

## 6. Outros limites que a conta não cobre

- A página de limites diz que `waitUntil()` estende a execução por até 30 s depois da resposta (https://developers.cloudflare.com/workers/platform/limits/, lida em 2026-12-14). A regeneração roda dentro do `ctx.waitUntil`. 49 chamadas em série não foram medidas contra esses 30 s.
- A mesma página limita o plano gratuito a 10 ms de CPU por requisição. Ler e reescrever as 19 tabelas pesa em CPU (parse de 370 KB). Esta pesquisa não mediu isso.
- O código atual tem `MAX_FILES_PER_PUSH = 20` só para a cópia ao R2. A cópia gasta `1 + P` chamadas ao GitHub, então ela cabe até `P = 49`. O teto de 20 vem de uma estimativa antiga.

## 7. Limite de N sugerido

Esta é uma sugestão, não uma decisão.

| Escolha | N | Base |
| --- | --- | --- |
| Sem mudar o desenho (REST, helpers atuais), com a premissa do ticket 01 e 1 tentativa | 6 | O pior caso de 7 deixa 2 chamadas de folga em `C(7, 1) = 48`. `N = 6` dá `C = 43`, com 7 de folga |
| Com a opção O1 (sem `listDir`) | 9 | W2, R2 nos 50 e `H` |
| Com a opção O7 (orçamento dinâmico) | 6 a 7 na 1ª tentativa, retry só se couber | O retry no pior caso não cabe com N maior que 1 |
| Com GraphQL (O2 e O3) | 20 | `1 + 2×3 + 2×20 = 47` |

Com a premissa real (R2 fora dos 50), o limite do desenho atual sobe para 12 sem retry. Um retry único no pior caso reduz esse valor para 5.
A decisão pertence ao ticket 04 desta fase (ordem de entrega e aceite) ou a uma nova rodada de grilling.

## Fontes

- Código do repo: `src/sync.ts`, `src/github.ts`, `src/manifest.ts`, `src/create-note.ts`, `src/create-note-env.ts`, `src/catalog.ts`, `src/vault.ts`.
- Vault em 2026-12-14: `00_META/manifests/INDEX.md` e `by_type/` (13 tipos, 19 shards, maior shard de 60 KB).
- Cloudflare, lidas em 2026-12-14: página de limites do Workers, post de 2026-02-11, `limits` do Wrangler, API de Workers do R2.
- GitHub: esquema GraphQL (`octokit/graphql-schema`), limites da GraphQL, eventos de webhook (lidos em 2026-12-14).
- Ticket 04 do mapa 1, teste empírico de 2026-12-10.
