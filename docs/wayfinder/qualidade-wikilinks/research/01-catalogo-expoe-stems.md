# Pesquisa: o catálogo expõe stems, títulos e aliases?

Ticket: [`01-research-catalogo-expoe-stems.md`](../tickets/01-research-catalogo-expoe-stems.md).
Data da pesquisa: 2026-12-16.
Esta pesquisa entrega números e opções. Ela não decide o desenho da validação.

## Resumo

- O catálogo expõe o stem, o título, o caminho e o tipo. Ele não expõe `aliases` em nenhuma camada.
- O stem não tem campo próprio. Ele vem do último segmento do `path`, sem `.md`.
- O título serve mal como chave de link. Em 508 das 992 linhas dos shards o título difere do stem.
- O `create_note` hoje lê só os shards do tipo da nota nova. Ele não enxerga os stems dos outros 12 tipos.
- Para resolver `[[alvo]]` sem chamada nova ao GitHub, nenhuma fonte atual basta. Cada opção gasta chamadas de outro tipo.
- Ler os 19 shards custa 15 a 18 chamadas `fetch` a mais por `create_note`, qualquer que seja o número de alvos `L`. O pior caso do plano gratuito (3 tentativas) passa de 50.
- O `R2.head` custa 0 chamada `fetch` e até `L × P` chamadas internas, com `P` entre 4 e 11 pastas candidatas.
- A busca (`deps.search`) sugere alvos por similaridade. Ela não prova que um stem existe. Cada consulta extra conta no uso mensal do AI Search.
- O custo de CPU de ler e analisar todos os shards, medido em Node local, é de 2,5 a 5,2 ms. Esse número não é uma medida do Workers.

## 1. O que o catálogo guarda hoje

Três lugares guardam dados de nota: o `customMetadata` do R2, a linha do shard e o frontmatter da nota.
Fonte: `src/catalog.ts` (`catalogMetadata`, `catalogRow`), `src/manifest.ts` (`COLUMNS`), `src/schema.ts`.

| Campo | `customMetadata` do R2 | Linha do shard | Observação |
| --- | --- | --- | --- |
| `path` | A chave do objeto | Coluna `Path` | Caminho relativo no vault |
| stem | Não existe | Não existe | Deriva de `path`: `(path.split("/").pop()).replace(/\.md$/, "")` |
| `title` | Sim (até 400 caracteres) | Coluna `Title` | O `create_note` exige `title` igual ao argumento `title` |
| `type` | Sim | O nome do arquivo (`by_type/<tipo>.md`) | Não é coluna do shard. `unclassified` é o padrão |
| `tags`, `created`, `provenance`, `confidence`, `seen_in`, `summary` | Sim | Sim | Sem relação com link |
| `status` | Sim | Não | Só no R2 |
| `commit` | Sim | Não | SHA do `after` da cópia |
| `aliases` | Não | Não | Nenhum código lê, grava ou valida o campo |

Fatos que o código mostra:

- O `rowFromMetadata` monta a linha do catálogo com o `path` como chave do objeto. Logo o R2 e o shard dão o mesmo stem.
- O `create_note` aceita o stem `sanitizeTitle(title)`. Essa função remove `\ / : * ? " < > | # ^ [ ]`. Um stem novo nunca tem `#`, `^`, `[` nem `]`.
- O `schema.ts` define `createNoteFrontmatter` com `z.strictObject`. Um campo `aliases` volta como "campo fora do schema". O `noteFrontmatter` (nota existente) usa `looseObject` e aceita o campo.
- O `serializeFrontmatter` só escreve os campos de `FIELD_ORDER`. `aliases` não está na lista.
- O `parseFlatFrontmatter` lê `chave: [a, b]` em uma linha. Uma lista em bloco (`aliases:` seguido de linhas `- a`) vira `aliases: ""`, porque as linhas `- a` não têm `:` e o parser as pula. Um alias com vírgula quebra a lista inline.
- O `unsafeValues` do `create_note` recusa item de lista com vírgula ou colchete. Um alias com vírgula não passaria.
- O regex `WIKILINK` de `catalog.ts` captura `[[alvo#Seção]]` inteiro como `alvo#Seção`. Um validador precisa cortar `#...` e `^...` antes de comparar com o stem.

Medidas do vault local em 2026-12-16 (leitura somente):

| Medida | Valor |
| --- | --- |
| Linhas nos shards (`INDEX.md`) | 992 |
| Tipos e shards | 13 tipos, 19 arquivos em `by_type/` |
| Tamanho dos 19 shards | 370.083 bytes (maior: 60.113 bytes) |
| Stems repetidos entre as notas indexáveis | 0 (e 992 stems únicos mesmo em minúsculas) |
| Linhas com título diferente do stem | 508 de 992 |
| Notas fora das 4 pastas de `CREATE_FOLDERS` com linha no shard | `00_META` (4), raiz (5), `90_Assets` (14), `copilot` (1) |
| Subpastas em `10_Literature_Notes/` e `40_Projects/` | 5 (`References`, `claude_code`, `Mestrado_ITA`, `opencode`, `second_brain_memory`) |
| Alvos `[[...]]` distintos no vault (sem `#`) | 383. Destes, 6 usam caminho (`pasta/Nota`) e 18 não resolvem para nenhum stem |
| Destino dos alvos que resolvem, por pasta | `20_Permanent_Notes` 258, `10_Literature_Notes` 50, `40_Projects` 40, `30_MOCs` 10, raiz 2, `00_META` 1 |
| Alvos distintos por nota (`L`), em 968 notas das 4 pastas | mediana 1, p90 5, p95 7, máximo 35, média 2,18 |
| Bytes de `customMetadata` por nota (chaves mais valores codificados) | mediana 484, p95 579, máximo 666. O teto interno é 6.000 |

Leitura:

- Um alvo pode apontar para fora das 4 pastas de criação (raiz e `00_META` aparecem). Um validador que só olha essas pastas recusaria links que o vault usa.
- O stem é único hoje. A unicidade não é garantida pelo código: o `create_note` só checa `exists` no caminho completo da pasta.

## 2. Como cada fonte resolve um alvo

Notação:

- `L`: alvos distintos `[[...]]` no corpo, depois de cortar `#`, `^` e `|`.
- `k`: tentativas de commit (1 a 3). `S`: shards do tipo da nota (1 a 4).
- `A`: total de shards do vault (19 hoje). `P`: pastas candidatas para um stem.
- `F`: chamadas `fetch` ao GitHub. `I`: chamadas a serviços internos (R2).

Base do `create_note` hoje (código de `src/create-note.ts` e `src/create-note-env.ts`):

```
F_base(k, S) = k × (10 + S)
```

Cada tentativa gasta: `head`, ler a nota, ler o MOC, `listShards`, `S` shards, `INDEX.md`, `log.md` e 4 chamadas de commit. A busca de duplicata roda uma vez, antes do primeiro commit. O caso feliz gasta 11 chamadas (`k = 1`, `S = 1`). O pior caso gasta 42 (`k = 3`, `S = 4`).

### Opção A: ler todos os shards (fonte: shards no GitHub)

O `INDEX.md` lista os arquivos de cada tipo (`indexShardFiles`). A leitura dos outros tipos é uma chamada `getFile` por shard. Os shards do tipo da nota já foram lidos.

```
F_A(k, S) = k × (10 + S) + (A − S)         lê os outros tipos uma vez, no head da 1ª tentativa
F_A'(k)   = k × (10 + A)                    relê todos os shards em cada tentativa
```

| k | S | Sem validação | Opção A, uma leitura | Opção A, relê em cada tentativa |
| --- | --- | --- | --- | --- |
| 1 | 1 | 11 | 29 | 29 |
| 1 | 4 | 14 | 29 | 29 |
| 2 | 1 | 22 | 40 | 58 |
| 2 | 4 | 28 | 43 | 58 |
| 3 | 1 | 33 | 51 | 87 |
| 3 | 4 | 42 | 57 | 87 |

- O custo não depende de `L`. Ele depende só de `A` e `S`.
- O teto de `fetch` do plano gratuito é 50. Na leitura única, só `k = 3` passa dele (51 e 57). Se a busca contar nos 50, some 1 a cada valor.
- No plano pago o teto é 10.000, e nenhum caso chega perto.
- Os shards de outros tipos lidos na 1ª tentativa podem ficar defasados no retry. A defasagem só atinge um stem criado entre as tentativas.
- Os shards no GitHub são a fonte mais fresca. O `create_note` grava o shard no mesmo commit da nota. O R2 e a busca só mudam depois do webhook.
- Cobertura: os shards trazem as 992 linhas, inclusive raiz, `00_META` e `90_Assets`. Não trazem `aliases`.
- O `listShards` pode sair se os nomes vierem do `INDEX.md` (`indexShardFiles`, já usado pela regeneração). Isso poupa `k` chamadas.

CPU, medido em Node v22.23.5 no WSL2 com o `parseManifestRows` do repo sobre os 19 shards reais (992 linhas, 370.083 bytes), incluindo a montagem de um mapa de stems:

| Medida | Resultado |
| --- | --- |
| Execução fria, uma vez por processo, 3 repetições | 5,20 a 5,22 ms |
| Execução quente, 200 repetições, mediana | 2,49 ms |
| Execução quente, p95 | 3,14 ms |

- Esta medida não vale como CPU do Workers. Ela dá a ordem de grandeza.
- A produção mede 24 a 26 ms por regeneração REST (contexto recebido). O limite do plano gratuito é 10 ms por requisição.
- Pela página de limites, a espera de rede e de `fetch` não conta como CPU. Só o código do Worker conta.

### Opção B: `R2.head` por candidato (fonte: R2)

O `R2.head(key)` devolve o `customMetadata` do objeto, ou `null`. A chave é o caminho completo, então o stem sozinho não basta. É preciso tentar cada pasta candidata.

```
I_B = L × P          pior caso, todos os alvos sem resolução
F_B = 0
```

| `L` (alvos distintos) | `P = 4` (só `CREATE_FOLDERS`) | `P = 11` (4 pastas, 5 subpastas, `00_META` e raiz) |
| --- | --- | --- |
| 1 (mediana) | 4 | 11 |
| 5 (p90) | 20 | 55 |
| 7 (p95) | 28 | 77 |
| 35 (máximo do vault) | 140 | 385 |

- As chamadas são serviços internos. O teto do plano gratuito é 1.000 por invocação, então até `L = 90` cabe com `P = 11`.
- O R2 trata `head` como operação Class B. O plano gratuito do R2 inclui 10 milhões por mês.
- As chamadas rodam em paralelo (`Promise.all`). O ganho de latência não foi medido.
- A fonte reflete o R2, que o webhook atualiza depois do push. Uma nota criada por `create_note` há pouco pode ainda não existir no R2. O atraso não foi medido.
- Um alvo com caminho (`pasta/Nota`) pede uma só chamada. Um alvo que só difere por maiúsculas não resolve, porque a chave do R2 distingue maiúsculas. O comportamento do Obsidian com maiúsculas não foi verificado.
- O `head` não resolve `aliases`: ele precisa da chave para responder.

### Opção C: `R2.list` do catálogo (fonte: R2)

O `repair.ts` já lista o catálogo inteiro com `include: ["customMetadata"]` e segue o cursor.

| Variante | Chamadas | Traz |
| --- | --- | --- |
| C1: `list()` sem `include` | `ceil(chaves / 1000)`: 2 chamadas para cerca de 1.000 chaves | Só chaves. Cerca de 40 KB (estimativa: caminhos de cerca de 32 bytes, vezes 1.000 chaves) |
| C2: `list({ include: ["customMetadata"] })` | Número de páginas desconhecido | Chaves, título, tipo e os demais campos. O `customMetadata` das 979 notas medidas soma 466.855 bytes |
| C3: `list({ prefix: "<pasta>/<stem>" })` por alvo | `L × P` | Só chaves. Pior que a Opção B |

- A documentação diz que, com `include`, a lista "may return fewer" que `limit`, e que há um teto de dados por chamada. A página não dá o teto. Por isso o número de páginas de C2 não sai da documentação. A produção não foi medida.
- O `list` é operação Class A. O plano gratuito do R2 inclui 1 milhão por mês.
- O custo de C1 e C2 não depende de `L`. O stem sai do `key`.
- O `customMetadata` carregaria `aliases` com um campo a mais. Hoje a mediana é 484 bytes contra o teto de 6.000 (8.192 no R2).

### Opção D: árvore recursiva do GitHub (fonte: GitHub)

`GET /repos/{repo}/git/trees/{sha}?recursive=1` lista todos os caminhos do commit numa só chamada.

```
F_D = 1             independe de L
```

- Fonte: a documentação do GitHub diz que a lista da árvore recursiva tem no máximo 100.000 entradas e 7 MB.
- O resultado traz só caminho, modo, tipo e SHA. Não traz título, tipo de nota nem `aliases`.
- A resposta inclui todos os arquivos do repo, não só notas. O tamanho real não foi medido. O repo do vault no GitHub não foi lido nesta pesquisa.
- O helper `commitFiles` no `src/github.ts` não faz essa chamada hoje. Seria um helper novo.
- É a fonte mais fresca depois dos shards: ela vem do `head`.

### Resumo das opções

| Opção | `fetch` extra | Chamadas internas | Depende de `L`? | Traz título e tipo? | Traz `aliases`? | Frescor |
| --- | --- | --- | --- | --- | --- | --- |
| A: todos os shards | 15 a 18 | 0 | não | sim | não (hoje) | o `head` do GitHub |
| B: `R2.head` | 0 | até `L × P` | sim | sim (do `head`) | não | o R2, depois do webhook |
| C1: `R2.list` sem `include` | 0 | 2 | não | não | não | o R2, depois do webhook |
| C2: `R2.list` com `include` | 0 | páginas desconhecidas | não | sim | só com campo novo | o R2, depois do webhook |
| D: árvore recursiva | 1 | 0 | não | não | não | o `head` do GitHub |

## 3. A busca (`deps.search`) serve para sugerir alvos?

Código: `createNoteDeps` em `src/create-note-env.ts` e `findDuplicates` em `src/create-note.ts`.

| Aspecto | Fato |
| --- | --- |
| Chamada atual | 1 consulta híbrida por `create_note`, com `max_num_results: 10`, uma vez antes do primeiro commit |
| Consulta | `title` mais o primeiro parágrafo (`extractSummary`) |
| Resposta usada | `{ key, score }`. O `key` é o caminho do objeto no bucket. O stem sai dele |
| Filtro atual | `score >= 0.8`, fora a própria nota, dentro de `CREATE_FOLDERS`, até 3 candidatas |
| Falha | O `catch` devolve `[]` e a escrita segue |
| Limites da API | `max_num_results` de 1 a 50 (padrão 10). `match_threshold` de 0 a 1 (padrão 0,4) |
| Custo por consulta | Sem `fetch` próprio no código. Se o binding conta nos 50 do plano gratuito, a pesquisa de fase 3 o contou como externo, por prudência. Esta pesquisa não mediu isso |
| Uso mensal | O plano gratuito e o pago incluem 1.000 consultas semânticas por mês. A cobrança do AI Search começa em 2026-12-01. Acima do incluído, a consulta híbrida custa US$ 0,75 por 1.000 |

Duas formas de usar a busca (sem escolher):

| Forma | Consultas extras | Efeito |
| --- | --- | --- |
| Reusar a consulta da duplicata, e olhar os 10 `key` sem o corte de 0,8 | 0 | Sugere até 10 caminhos parecidos com o assunto da nota. Não parte do alvo digitado |
| Uma consulta por alvo que não resolveu (`B` alvos) | `B` | Sugere o stem mais próximo do alvo digitado. Cada consulta gasta do 1.000 mensal |

Limites da busca para este fim:

- A busca devolve similaridade, não existência. Um alvo digitado errado pode voltar com score alto para outra nota.
- O índice vem do R2, e o `sync.ts` diz que o AI Search reindexa o bucket a partir do R2. Uma nota nova só aparece depois do webhook e da reindexação. O atraso não foi medido.
- O código atual restringe o resultado às 4 pastas de `CREATE_FOLDERS`. Um alvo em `00_META` ou na raiz sairia do filtro.
- A busca não lê `aliases`, a menos que o texto do alias esteja no conteúdo indexado.
- A ferramenta `search_notes` liga `query_rewrite`. O `create_note` não liga.
- Uma falha da busca hoje não trava a escrita. A mesma regra valeria para a sugestão, ou a validação ficaria sem efeito quando a busca cai.

## 4. Custo de passar `aliases` pelo catálogo

Isto só importa se o ticket 04 escolher alias. A lista abaixo mostra o que o código muda para cada camada.

| Camada | Mudança | Risco medido ou lido |
| --- | --- | --- |
| `schema.ts` (`fieldShape`) | Um campo novo. O teste `test/schema-parity.test.ts` compara com `00_META/Frontmatter-Schema.md` do vault | O `create_note` recusa o campo hoje |
| `create-note.ts` (`FIELD_ORDER`) | Incluir `aliases` na ordem de escrita | Sem isso o campo some na gravação |
| `create-note.ts` (`unsafeValues`) | Já recusa vírgula e colchete em item de lista | Um alias com vírgula fica proibido |
| `catalog.ts` (`catalogMetadata`) | Um campo `aliases` no `customMetadata` | Cabe: máximo de 666 bytes contra 6.000 |
| `manifest.ts` (`COLUMNS`) | Uma coluna nova | O `parseManifestRows` exige `cells.length === COLUMNS.length`. Um shard antigo com 8 colunas viraria zero linhas até o reparo. O `generate_manifests.py` do vault precisa da mesma coluna (teste de paridade) |
| Frontmatter da nota | Lista em uma linha (`aliases: [a, b]`) | A lista em bloco do YAML perde os itens |

- O `NON_PROSE_PREFIXES` e o `extractSummary` não são afetados.
- A coluna nova também mudaria os consumidores externos que leem o shard com `awk -F'|'` (comentário em `manifest.ts`).

## 5. Limites do Workers que a conta usa

| Limite | Free | Paid | Efeito aqui |
| --- | --- | --- | --- |
| Subrequests por invocação | 50 | 10.000 (até 10 milhões) | A Opção A e a busca por alvo gastam deste teto |
| Subrequests a serviços internos | 1.000 | o limite configurado (padrão 10.000) | As Opções B e C gastam deste teto |
| CPU por requisição HTTP | 10 ms | 5 min (padrão 30 s) | A produção mede 24 a 26 ms na regeneração REST |
| Memória por isolate | 128 MB | 128 MB | Os 19 shards ocupam 370 KB. A lista do R2 com `customMetadata` ocupa cerca de 0,5 MB |
| `waitUntil` | até 30 s depois da resposta | igual | O `create_note` não usa `waitUntil` |

A tabela traz os dois planos, porque o plano da conta não consta nos fatos desta pesquisa. Se a conta roda no plano gratuito, os 24 a 26 ms da regeneração já passam do limite de 10 ms.

## Fontes

| Fonte | Data de leitura | O que ela diz |
| --- | --- | --- |
| https://developers.cloudflare.com/workers/platform/limits/ (versão `index.md`), seções "CPU time", "Memory", "Subrequests" | 2026-12-16 | CPU: 10 ms Free, 5 min Paid (padrão 30 s). "Waiting on network requests ... does **not** count toward CPU time". Subrequests por invocação: 50 Free, 10.000 Paid. Serviços internos: 1.000 Free. Memória: 128 MB por isolate. `waitUntil` estende por até 30 s |
| https://developers.cloudflare.com/r2/api/workers/workers-api-reference/ (`list`, `R2ListOptions`) | 2026-12-16 | `list` devolve até 1.000 entradas e pode devolver menos. Com `include`, "you may receive fewer than `limit` results". Use `truncated` e `cursor` |
| https://developers.cloudflare.com/r2/pricing/ | 2026-12-16 | `ListObjects` é Class A. `HeadObject` é Class B. Plano gratuito: 1 milhão de Class A e 10 milhões de Class B por mês |
| https://developers.cloudflare.com/r2/platform/limits/ | 2026-12-16 | Metadado de objeto: 8.192 bytes. Chave: 1.024 bytes |
| https://developers.cloudflare.com/ai-search/platform/limits-pricing/ | 2026-12-16 | Cobrança começa em 2026-12-01. 1.000 consultas semânticas incluídas por mês. US$ 0,75 por 1.000 consultas híbridas acima disso |
| https://developers.cloudflare.com/ai-search/api/search/workers-binding/ | 2026-12-16 | `max_num_results` de 1 a 50. `match_threshold` de 0 a 1, padrão 0,4. `retrieval_type` `hybrid` por padrão |
| https://docs.github.com/en/rest/git/trees | 2026-12-16 | A árvore recursiva tem no máximo 100.000 entradas e 7 MB |
| Código do repo (`brain-mcp-links`, commit `90cf650`) | 2026-12-16 | `src/catalog.ts`, `src/manifest.ts`, `src/create-note.ts`, `src/create-note-env.ts`, `src/schema.ts`, `src/vault.ts`, `src/sync.ts`, `src/regenerate.ts`, `src/repair.ts`, `src/github.ts` |
| Vault local `~/obsidian_vault`, leitura somente | 2026-12-16 | 19 shards, `INDEX.md` e as notas das 4 pastas, para as medidas da seção 1 |
| Medida de CPU: script local em Node v22.23.5 sobre os shards reais | 2026-12-16 | Seção 2, Opção A. Não é medida de `workerd` |

Não verificado:

- O atraso entre o push e a nota aparecer no R2 e no AI Search.
- O número de páginas de um `R2.list` com `customMetadata` para o vault inteiro.
- Se o binding do AI Search conta nos 50 `fetch` do plano gratuito.
- O tamanho da resposta da árvore recursiva do repo do vault no GitHub.
- O CPU do `create_note` em produção com qualquer das opções.
