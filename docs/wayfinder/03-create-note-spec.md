---
title: Spec 03 — create_note e Worker como gerador do catálogo
status: aceita
created: 2026-12-10
map: map.md
---

# Spec 03: `create_note` e Worker como gerador do catálogo

Este documento junta o PRD curto, a RFC do contrato e o plano de fases.
As decisões vêm das rodadas de grilling Q1 a Q42 (`tickets/02-consolidacao-indices.md`).

## Parte A: PRD

### Problema

O second brain tem cinco índices sobre o mesmo dado e três geradores:

- `index.md` (`atualizar_index.py`, manual, parado em 2026-12-02).
- `00_META/manifests/*.md` (`generate_manifests.py`, em `DRIFT` em 2026-12-10).
- `00_META/manifests/index.sqlite` (local).
- R2 `brain-vault` e AI Search `brain-vault` (Worker).
- `00_META/projects/manifest.yaml` e a tabela manual de `30_MOCs/Painel de Projetos.md`.

Os agentes remotos não criam nota. O pipeline local cria nota só com o PC na tomada.
Em 2026-12-10, a fila tinha 316 candidatos pendentes, e o pipeline gerou 4 notas duplicadas sobre AdSense e CSP.

### Objetivo

Um agente com o MCP cria uma nota perene correta em um passo, sem humano no caminho.
Cada tipo de dado tem uma fonte única:

| Dado | Fonte única | Visão gerada |
|---|---|---|
| Conteúdo da nota | GitHub (`FlavianMF/obisidian_vault`, `master`) | R2 (cópia) |
| Catálogo | `customMetadata` de cada objeto no R2 | `00_META/manifests/*.md` |
| Busca semântica | AI Search | — |
| Busca local e grafo | `index.sqlite` (local, fora do escopo) | — |
| Estado de projeto | frontmatter de `40_Projects/*.md` | Painel como `.base` |
| Dados operacionais de projeto | `00_META/projects/manifest.yaml` | — |
| Schema de frontmatter | `zod` no Worker, com paridade contra `00_META/Frontmatter-Schema.md` | — |

### Requisitos

1. O MCP expõe a ferramenta `create_note`. O fluxo de autoria (intenção, PRD, RFC, plano, conclusão, playbook) fica no `vault_rules`.
2. `create_note` escreve em `20_Permanent_Notes/`, `10_Literature_Notes/`, `30_MOCs/` e `40_Projects/`. Nunca escreve em `00_Inbox/`.
3. Um commit atômico leva a nota, a linha no MOC, a linha no `log.md` e o shard do manifest.
4. As travas síncronas substituem o portão humano: schema, segredo, MOC, caminho existente e duplicata. A Fase 6 acrescenta link, conexão e alias.
5. O Worker é o único gravador de `00_META/manifests/*.md`.
6. O Worker não chama LLM. A promoção de `confidence` continua no `sb garden` (mapa antigo, ticket 05).

### Fora do escopo

- `create_notes_bulk`, `validate_frontmatter`, filtros de busca, `get_manifest` e `create_base` (fog).
- `index.sqlite` e `note_edges`.
- Automação no Poco X3 NFC (projeto `telefone-vps`).
- Apagar ou sobrescrever nota.

## Parte B: RFC do contrato

### Entrada

```ts
create_note({
  folder: "20_Permanent_Notes" | "10_Literature_Notes" | "30_MOCs" | "40_Projects",
  title: string,                 // vira o nome do arquivo, sanitizado
  frontmatter: object,           // validado pelo schema zod
  body: string,                  // até 20000 caracteres, sem frontmatter
  moc?: string,                  // título de um MOC em 30_MOCs/. Obrigatório, exceto com folder 30_MOCs
  idempotency_key?: string,
  new_because?: string,          // justifica nota nova quando a trava de duplicata dispara
})
```

### Saída

```ts
{ status: "created" | "replayed", path: string, commit: string, moc: string | null }
```

### Erros

O erro é um objeto `{ code, message, details }`. O agente decide o próximo passo pelo `code`.

| `code` | Causa | `details` |
|---|---|---|
| `invalid_frontmatter` | schema | todos os campos inválidos de uma vez |
| `invalid_input` | `folder`, `title` vazio ou `moc` ausente | campo |
| `body_too_long` | corpo acima de 20000 caracteres | tamanho |
| `secret_detected` | varredura de segredo | regra e linha, sem o valor |
| `moc_not_found` | o MOC não existe | caminho testado |
| `exists` | o caminho já existe | caminho |
| `duplicate` | o AI Search achou nota parecida acima do limiar | até 3 `candidates` com caminho, score e (Fase 6) `link: "[[Stem]]"` |
| `idempotency_conflict` | mesma `idempotency_key` com conteúdo diferente | caminho original |
| `conflict` | o ref mudou 3 vezes seguidas | — |
| `invalid_links` (Fase 6) | link do corpo com forma proibida | `details.items`: cada link com o motivo (`literal`, `vazio`, `caractere`, `caminho`, `auto-link`, `muitos_links`) |
| `invalid_connections` (Fase 6) | item de `## Conexões` com formato, contexto ou mínimo errado | `details.items`: o item com o problema |
| `unresolved_links` (Fase 6) | alvo de link sem nota no vault | `details.targets`: por alvo, até 3 sugestões `{ path, link: "[[Stem]]", score }` |
| `invalid_aliases` (Fase 6) | alias com formato errado, igual ao stem da própria nota ou em colisão com um stem | `details.items`: o alias com o motivo |

Os quatro códigos da Fase 6 existem no código desde 2026-12-21 (`feat/validacao-wikilinks`, sem deploy). A seção "Validação de links e aliases" fixa o contrato.

### Regras do frontmatter

- `confidence` deve ser `low`.
- `provenance` é obrigatório no `create_note`.
- `created` usa a data do Worker quando ausente.
- `path` nunca entra no frontmatter.
- `status` deve ser `active` ou ausente.
- Os campos de projeto (`fase`, `prioridade`, `proximo_passo`, `bloqueio`) valem só com `type: project`.
  `prioridade` aceita `P1`, `P2` ou `P3`. `proximo_passo` e `bloqueio` aceitam até 200 caracteres.
- `aliases` (Fase 6) é opcional, em qualquer tipo de nota. Use uma lista em uma linha: `aliases: [Primeiro, Segundo]`.
  Cada item tem de 2 a 80 caracteres, sem vírgula, sem `[ ] | # ^` e sem quebra de linha. A nota aceita até 5 itens.

### Nome do arquivo

O Worker remove os caracteres `\ / : * ? " < > | # ^ [ ]` do título, como o `SAFE_FILENAME_RE` de `consolidate.py`.
O nome do arquivo é `<folder>/<título sanitizado>.md`.

### Sequência

1. Valide a entrada e o frontmatter.
2. Rode a varredura de segredo no título, no frontmatter e no corpo.
3. Se existir `idempotency_key`, leia `idem:<key>` no KV. Se o hash do conteúdo for igual, devolva `replayed` sem commit.
4. Confira que o caminho não existe e que o MOC existe.
5. Consulte o AI Search com o título e o resumo. Se o score passar do limiar e `new_because` faltar, devolva `duplicate`.
6. Monte quatro blobs: a nota, o MOC com a linha `- [[Título]]` no fim, o `log.md` e o shard do manifest.
7. Crie a tree e o commit pela Git Data API. Atualize o ref sem `force`.
8. Se o ref mudou, refaça os passos 4 a 7, até 3 vezes. Depois disso, devolva `conflict`.
9. Grave `idem:<key>` no KV com o caminho e o hash.

A linha do `log.md` segue a regra 8 do vault:
`## [AAAA-MM-DD HH:MM] organizacao | Criação via MCP em <caminho>`.

### Validação de links e aliases (Fase 6)

Status: contrato decidido em 2026-12-16 e implementado em 2026-12-21 no PR `feat/validacao-wikilinks` (sem deploy). O raciocínio está em `qualidade-wikilinks/tickets/03-grilling-validacao-no-create-note.md` e `04-grilling-aliases.md`.
O `create_note` valida os links do corpo, `## Conexões` e os `aliases`. O `append_to_note` valida só os links do `fact`.

#### Resolução do alvo

- O Worker deduplica os alvos. O limite é 40 por chamada. Acima disso, `invalid_links` devolve o motivo `muitos_links`.
- Para cada alvo, o Worker roda `R2.head` em `<pasta>/<stem>.md` nas pastas do vault. Ele roda no máximo 4 `R2.head` ao mesmo tempo.
- Cada miss confirma com `deps.read` no `head` do GitHub, para cobrir o atraso do espelho R2. O limite é 5 confirmações por chamada.
- O alvo resolve só pelo stem do arquivo. `[[Alias]]` continua pendente, como no Obsidian.
- A busca (`deps.search`) só sugere alvos. Ela não prova que o alvo existe.
- Não existe `allow_unresolved`. O agente cria o alvo antes ou troca o link por texto. O `sb garden` põe o link de volta depois.

#### Regras de link em nota nova

O Worker rejeita estas formas, exceto dentro de código (bloco ou inline):

- `[[...]]` e `[[]]`.
- Alvo com `^ : %% [ ]` no nome, fora das formas `#` e `^id`.
- Link com caminho, como `[[pasta/Nota]]`.
- Auto-link: o link da nota para ela mesma.

O Worker aceita `[[Nota#Seção]]`, `[[Nota#^id]]` e `[[Nota|texto]]`. Ele valida só o stem. A validação da âncora fica adiada.

#### Conexões

- Cada item de `## Conexões` segue `- [[Alvo]]: por que se relaciona`. Não existe o campo `connections`.
- A nota em `20_Permanent_Notes`, `10_Literature_Notes` ou `40_Projects` precisa de pelo menos 1 alvo distinto e existente em `## Conexões`.
- O MOC fica isento do mínimo, mas o Worker confere cada link dele. Um link para o MOC é aceito e não conta para o mínimo.
- O contexto tem pelo menos 3 palavras e traz palavras além do título do alvo. A checagem é determinista, sem LLM.
- O `sb doctor` e o backfill medem a qualidade do contexto. O Worker não a mede.

#### Aliases

- O `create_note` checa o formato no `checkInput`. Ele recusa o alias igual ao stem da própria nota.
- A colisão com stem roda no passo dos links, por `R2.head` em `<pasta>/<alias>.md`.
- O Worker não checa colisão com título ou alias de outra nota, porque o catálogo não os carrega. O `sb doctor` faz essa checagem.
- O título da própria nota é um alias válido quando difere do stem.
- Nenhum alias vai para o catálogo do R2, para os shards ou para a busca. Reabra a decisão se um leitor de alias aparecer.

#### Ordem das checagens no `createNote`

1. `checkInput`, sem rede: `invalid_input`, `invalid_frontmatter`, `invalid_links`, `invalid_connections` e o formato de `invalid_aliases`.
2. Segredo, idempotência, `exists` e `moc_not_found`, como hoje. O replay de idempotência volta neste passo e não roda os passos 3 e 4.
3. Na primeira tentativa do laço, uma vez: `unresolved_links` e a colisão de `invalid_aliases`.
4. Por último, a trava `duplicate`.

No passo 3, o Worker chama `deps.search` uma vez por alvo quebrado, no máximo 3 alvos por chamada.

#### Escolhas da implementação

O ponto de atenção 7 ficou assim no código (`src/links.ts`):

- O sexto miss e os seguintes valem como pendentes, sem confirmação no GitHub. A busca sugere só para os 3 primeiros alvos quebrados, e `details.targets` lista todos.
- A colisão de `invalid_aliases` volta antes de `unresolved_links`, porque não gasta busca.
- A confirmação no GitHub lê o alvo só nas 4 pastas de `create_note`. O `R2.head` testa 7 pastas (as 4 mais `00_META`, `00_Inbox` e a raiz), logo `P = 7`.
- O mínimo de conexões exclui a própria nota e o `moc` informado. Um link para outro MOC conta, porque o `checkInput` não usa rede.
- Anexo (`![[foto.png]]`, `.pdf`, `.canvas`) não passa pela resolução, porque `90_Assets/` fica fora do R2.
- O alvo resolve com a caixa exata do nome. O `sb doctor` compara sem caixa e sem acento.

#### `append_to_note`

O `fact` passa por `invalid_links` e `unresolved_links`, com as mesmas regras de link. Ele não passa pelo mínimo nem por `invalid_connections`.

### Catálogo no R2

O webhook grava cada nota no R2 com estes campos em `customMetadata`:
`commit`, `title`, `type`, `tags`, `created`, `confidence`, `status` e `summary`.
O Worker trunca o `summary` para caber no limite do `customMetadata` (ticket `04-research-limites-cloudflare.md`).
A reconstrução completa usa o `npm run bulk-sync`, que grava os mesmos campos.

### Geração dos manifests

- O `create_note` grava o shard afetado no próprio commit. Ele não depende do webhook.
- O webhook regenera os shards só em push externo. Ele calcula as linhas novas e compara com o shard atual.
  Se nada mudou, ele não faz commit. Esse diff impede o loop.
- O webhook ignora um push que só muda `00_META/manifests/`.
- A regra de shard (tipo e semestre) reproduz `shard_rows` e `semester_key` de `generate_manifests.py`.
- O `vault_sync.py` e o `generate_manifests.py` passam a checar sem gravar (modo `--check`).

### Índice do AI Search

O `isIndexable` passa a excluir `00_META/manifests/` e os rascunhos `00_Inbox/<8 hex>-*.md`.
O `00_Inbox/inbox.md` continua no índice. Mantenha `src/vault.ts` e `scripts/bulk-sync.mjs` iguais.

### Alternativas rejeitadas

- `_catalog.json` no R2: duplica o `customMetadata`, que o `list` já devolve.
- Manter o `index.md`: repete os manifests e cobre só `20_Permanent_Notes/`.
- Debounce com Durable Object: o commit do `create_note` já leva o shard, e o diff do webhook evita o loop.
- Escrita em `00_Inbox/`: o `00_Inbox/` mistura capturas e candidatos, e a regra 7 exige MOC.
- LLM no Worker: o Worker faz só o trabalho determinístico.

## Parte C: plano de fases

Cada fase é um PR mesclável. Uma regra de governança muda só na fase que a torna verdadeira.

### Fase 0: limpeza sem código

- Deduplicação do inbox e das notas de projeto, conforme `tickets/02-consolidacao-indices.md`.
- Arquivo dos órfãos em `00_Inbox/Archive/`: `directives.json`, `Untitled.base` e os 16 rascunhos `<uuid>-*.md`.
- Nova regra 1 do `CLAUDE.md` do vault: o corpo é imutável, e o pipeline só edita `status`, `supersedes`, `confidence` e `verified`, com linha no `log.md`.
  A Fase 6 revisa esta regra: ela acrescenta `aliases` e a Edição de manutenção. O texto da Fase 6 vence.
- `META.md` com `status: superseded`. A seção de schema do `SKILL.md` vira ponteiro para `Frontmatter-Schema.md`.
- Docs do brain-mcp: "Limites e cuidados" do `deploy.md` vai para "Armadilhas" do `runbook-deploy.md`.
  `escopo.md` e `plano.md` cedem lugar a esta spec. A remoção dos três arquivos exige confirmação explícita do usuário.
- `isIndexable` sem `00_META/manifests/` e sem rascunhos do `sb`.
- Rodada do `sb consolidate --apply` com o PC na tomada para os 316 candidatos.

### Fase 1: validador e paridade

- Schema `zod` em `src/schema.ts`.
- Teste de paridade: o teste lê `Frontmatter-Schema.md` e compara campos e enums.
- Primeiros testes automáticos do repo: `vault.ts`, `sync.ts` (HMAC) e o schema.

### Fase 2: `create_note` com MOC atômico

Status: código feito em 2026-12-14 (`feat/create-note`). Falta o deploy e o teste real da fase 4.

- Ferramenta `create_note`, Git Data API, KV de idempotência e trava de duplicata.
- Gerador de shard em TypeScript, com teste de paridade contra a saída do Python no vault real.
- `customMetadata` no webhook e no `bulk-sync`.

Decisões da implementação:

- O `customMetadata` guarda cada valor com `encodeURIComponent`. O cabeçalho `x-amz-meta-*` do S3 só aceita ASCII, e os dois gravadores usam o mesmo código.
  O leitor da fase 3 usa `decodeCatalogMetadata`.
- O `create_note` também reescreve `00_META/manifests/INDEX.md` (contagens e lista de shards), senão o `--check` acusa drift.
  Se o tipo passa de 150 linhas, o commit apaga o shard antigo e cria os novos.
- A KV de idempotência é o `OAUTH_KV`, com a chave `idem:<key>` e TTL de 30 dias.
- A busca do AI Search fora do ar deixa a trava `duplicate` sem efeito naquela chamada. A escrita segue.
- O limiar padrão da trava é 0.8. O `DUPLICATE_SCORE_THRESHOLD` (var opcional) o substitui. A fase 4 calibra.
- `frontmatter.title` ausente recebe o argumento `title`. Se existir e for diferente, o erro é `invalid_frontmatter`.
- O frontmatter é plano e lido à mão no vault. Valor com quebra de linha, item de lista com vírgula ou colchete, e escalar que começa com `[` dão `invalid_frontmatter`.

### Fase 3: Worker como gerador dos manifests

Esta fase entrega em três PRs, um por repo, nesta ordem. Cada passo só entra depois que o anterior é verdade em produção.
Os tickets em `fase-3/tickets/` guardam o raciocínio de cada decisão.

#### PR 1: `brain-mcp` (webhook e reparo)

- A regeneração roda em `ctx.waitUntil`, depois de `syncPush`. Ela é incremental: lê só as notas alteradas, atualiza as linhas com `planManifestUpdate` e compara com os shards atuais.
- O commit de regeneração usa a mensagem `chore(manifests): regenerate <n> shards after <sha7>` e o autor do PAT. Ele não escreve no `log.md`. Diff vazio não gera commit.
- O escopo do manifest é o de `isIndexable`, menos `00_Inbox/` e menos arquivo vazio. O `INDEX.md` ajusta as contagens com ±1 em remoção e renomeação.
- O webhook usa `before`, `after` e `commits[].added/modified/removed` do payload. Se o payload vier truncado ou sem campos, ele cai para o `compare`.
- O tipo antigo de nota editada ou removida vem de `R2.head`, antes do `put` ou do `delete`.
- A regeneração lê os nomes dos shards pelo `INDEX.md`, usa `getRaw` e lê só os shards afetados. Só o `fetch` ao GitHub conta nos 50 subrequests. O R2 usa o teto de 1.000.
- A regeneração roda só com até 8 arquivos indexáveis no push. Acima disso, o webhook não regenera e registra `console.warn`. O `MAX_FILES_PER_PUSH` de 20 continua valendo só para copiar notas ao R2.
- O retry de ref tem orçamento dinâmico. O webhook conta as chamadas ao GitHub e só tenta de novo se a tentativa seguinte couber nos 50.
- A rota `POST /repair/manifests` fica fora do OAuth. Ela exige `Authorization: Bearer <REPAIR_TOKEN>`, comparado em tempo constante. O `?type=` limita o reparo a um tipo. A rota lista o `customMetadata` do R2, gera os shards e o `INDEX.md` e comita só se o resultado difere do `master`.
- O `bulk-sync --repair-manifests` sobe o R2 e chama a rota, tipo por tipo, com `REPAIR_URL` e `REPAIR_TOKEN`. Sem a flag, nada muda.
- Depois do aceite da Fase 4, um commit atualiza o `escopo` deste repo.

Status do PR 1: código feito em 2026-12-15 (`feat/manifest-regeneration`). Falta o deploy e o aceite da fase 4. O commit do `escopo` fica para depois do aceite.

Decisões da implementação:

- O `customMetadata` ganha `provenance` e `seen_in`. As linhas do manifest têm essas duas colunas, e o reparo só as recompõe a partir do R2. O `bulk-sync` regrava os objetos antigos.
- O limite de 8 arquivos conta só os caminhos no escopo do manifest. Um push com `00_Inbox/inbox.md` e 8 notas ainda regenera.
- O payload cai para o `compare` com `commits` ausente ou vazio, commit sem as listas `added/modified/removed` ou 20 commits ou mais. O último commit que toca um caminho decide.
- A primeira tentativa lê e comita sobre o `after` do payload e não gasta chamada de `head`. O retry lê o head.
- Tipo fora do `INDEX.md` lê `by_type/<tipo>.md` antes de gravar, para não sobrescrever um shard solto.
- Sem `INDEX.md`, o webhook não regenera. O reparo também exige o arquivo.
- A rota de reparo devolve 503 com `status: skipped` se o orçamento ou o retry falhar. O `bulk-sync` continua nos outros tipos e sai com código 1.
- O `bulk-sync --repair-manifests` repara a união dos tipos das notas locais com os tipos do `INDEX.md` local, para o tipo que perdeu todas as notas perder o shard.

#### PR 2: vault (governança e scripts)

- O `vault_sync.py` para de gravar manifests e chama o `rebuild_search_index` direto, depois do `git pull` e do próprio commit. O `--check` só avisa e nunca falha o sync.
- A CLI do `generate_manifests.py` perde o modo de escrita, e a CLI sem flag roda `--check`. O `write_manifests` fica só para o `dev_sandbox.py` e os testes. A função `in_manifest_scope` aplica o escopo novo ao `build_manifest_files` e ao `--check`.
- O `sb garden` reporta a deriva que persiste por mais de uma rodada, com o comando de reparo. O `sb status` mostra o mesmo comando. Nenhum dos dois repara sozinho.
- O `index.md` ganha `status: superseded` e um ponteiro no topo para `00_META/manifests/INDEX.md`. O corpo fica congelado, com a data da troca.
- A regra 9 do `CLAUDE.md` passa a dizer: "**Manifests:** o Worker regenera `00_META/manifests/` depois de cada push. Não rode script para regenerar. Se o `sb garden` ou o `sb status` reportar deriva, rode `npm run bulk-sync -- --repair-manifests`."
- O `SKILL.md` do `second-brain-sync` ganha uma linha no Behavior 1: o Worker gera os manifests e o agente só os lê.

#### PR 3: `~/projetos/llm/router`

- O `atualizar_index.py` troca o corpo por uma mensagem de aposentadoria que aponta para o Worker e sai com código 1. A remoção do arquivo exige confirmação explícita.

#### Coexistência

Entre o PR 1 e o PR 2, o `vault_sync.py` e o Worker gravam manifests. Isso é seguro, porque a regeneração não faz commit quando o resultado é igual ao arquivo atual.

### Fase 4: deploy e teste real

AVISO: `npx wrangler deploy` publica em produção. Peça confirmação antes.

Casos de aceite, primeiro pelo conector do Claude e depois pelo Meta Muse:

1. Crie `40_Projects/notion-obsidian-migration.md` com o MOC `Painel de Projetos`.
2. Crie `40_Projects/telefone-vps.md`.
3. Tente criar uma quinta nota sobre AdSense e CSP. O Worker deve devolver `duplicate`.
4. Repita a chamada 1 com a mesma `idempotency_key`. O Worker deve devolver `replayed` sem commit.
5. Confira que o shard de `project` mudou no mesmo commit e que o webhook não fez commit extra.
6. Faça um push externo de uma nota. Confira um commit de regeneração, com o shard e o `INDEX.md` corretos. Confira os campos do payload real.
7. Faça um push com 9 ou mais arquivos indexáveis. Confira que o Worker não regenera e registra o aviso. Confira que o `--check` mostra a deriva e que `bulk-sync --repair-manifests` a corrige.
8. Remova e renomeie notas, incluindo uma troca de tipo. Confira que o tipo antigo perde a linha.
9. Repita o reparo. Confira que o segundo reparo não gera commit.
10. Compare a saída do TypeScript com o `--check` no vault real, com o escopo novo.
11. Logue o CPU de uma regeneração no Workers real. Se passar de 10 ms, a spec cai para o plano pago ou para `limits.cpu_ms`.

#### Resultado do caso 11 (2026-12-15)

O caso 11 reprovou o limite de 10 ms. O `wrangler tail --format json` mediu o `cpuTime` por evento `POST /webhook/github` na versão `99f35a1f`:

- Push com nota nova: `cpuTime` 26 ms, `wallTime` 3653 ms.
- Push com remoção: `cpuTime` 24 ms, `wallTime` 3927 ms.
- Eco do commit de regeneração: `cpuTime` 1 ms, sem gravação e sem commit extra.

Decisão: sem plano pago. O `limits.cpu_ms` também sai, porque só existe no plano pago. A regeneração precisa caber em 10 ms.

O `syncPush` já lê o payload e só cai para o `compare` quando o payload não serve. Nenhum log marca esse ramo.

Medição local (Node, com dados reais do vault, shard de 80 linhas): `catalogRow` 0,03 ms, `catalogMetadata` 0,05 ms e `planManifestChanges` 0,9 ms. A lógica pura custa cerca de 1 ms dos 24 a 26 ms. O resto vem das chamadas de I/O: cerca de 7 chamadas ao GitHub e 2 ao R2 por regeneração. O eco do commit, sem I/O, custa 1 ms.

Hipótese a provar no Workers real: trocar as 4 chamadas do `commitFiles` pela mutação GraphQL `createCommitOnBranch` (1 chamada, `expectedHeadOid` igual ao `after`). Ler o `INDEX.md` e o shard numa consulta GraphQL só. O corte iria de 7 para 2 chamadas ao GitHub.

Resultado da hipótese (2026-12-16, versão `2977b883`, protótipo na branch `proto/graphql-regen`): a hipótese falhou. O GraphQL gastou 4 chamadas ao GitHub, não 2, porque o `INDEX.md` precisa vir antes dos shards.

- Push com nota nova: `cpuTime` 23 ms (era 26 ms).
- Push com remoção: `cpuTime` 17 ms (era 24 ms).
- Eco do commit de regeneração: `cpuTime` 0 ms.

O custo fixo domina (HMAC, parse do payload, base64 e R2). Nenhuma troca de transporte chega a 10 ms.

Decisão: a regeneração sai do Worker e roda num daemon Rust no Poco X3. O mapa fica em `docs/wayfinder/regeneracao-poco/map.md`.

### Fase 6: qualidade dos wikilinks

Esta fase entrega em cinco PRs, um no `brain-mcp` e quatro no vault, nesta ordem. Cada passo só entra quando o anterior é verdade.
O mapa `qualidade-wikilinks/map.md` e os oito tickets em `qualidade-wikilinks/tickets/` guardam o raciocínio de cada decisão. Se esta seção divergir de um ticket, o ticket vence.
A Fase 5 (regeneração no Poco X3) tem mapa próprio e não bloqueia esta fase.

Status: em implementação. Os dois primeiros PRs do vault entraram em 2026-12-21 (#2 e #3). Faltam o PR do `brain-mcp` e os PRs 3 e 4 do vault.

#### Problema medido (2026-12-16)

- O `create_note` não valida nenhum `[[...]]` do corpo.
- `20_Permanent_Notes/` tem 783 itens `- [[X]]` sem contexto em 601 notas. Só 8 itens têm contexto. O número 697 do mapa envelheceu.
- Nenhuma nota usa `aliases:`. O vault tem 1041 notas e nenhum link quebrado real.
- O `sb doctor` aponta 1 ERROR (`00_Inbox/inbox.md` sem frontmatter) e 1 `[[...]]` literal em `40_Projects/brain-mcp.md`. O ERROR faz o `sb garden` abortar.

#### Ordem de entrega

| # | Repo e PR | Conteúdo | Por que nesta posição |
|---|---|---|---|
| 1 | vault, PR 1 | Frontmatter em `00_Inbox/inbox.md` e o `[[...]]` literal de `40_Projects/brain-mcp.md`. | Sem isso, o `sb garden` aborta no ERROR do `sb doctor`. |
| 2 | vault, PR 2 | As seis checagens novas do `sb doctor` e a linha `aliases` em `Frontmatter-Schema.md`. | Os ERROR novos só nascem verdes depois do PR 1. |
| 3 | `brain-mcp`, PR | Validação do `create_note` e do `append_to_note`, e o campo `aliases`. | O servidor passa a recusar o link ruim antes da regra mandar. |
| 4 | vault, PR 3 | Regras 1 e 7 do `CLAUDE.md`, `Agent-Instruction.md` e Behavior 2b do `SKILL.md`. | O texto só vale depois que o servidor recusa o link ruim. |
| 5 | vault, PR 4 | O modo `--backfill-connections` do `sb garden`. Depois, os lotes como commits. | O backfill começa só com o `doctor` sem ERROR e a regra nova em vigor. |

Total: 4 PRs no vault e 1 PR no `brain-mcp`. O `~/projetos/llm/router` não muda, porque o `llm-batch` já existe.

#### Vault, PR 1: limpeza

- Adicione frontmatter a `00_Inbox/inbox.md`, com `type: inbox`, o tipo que o `Frontmatter-Schema.md` fixa para `00_Inbox/`.
- Troque o `[[...]]` literal de `40_Projects/brain-mcp.md` por texto em código inline.
- O `capture_inbox` anexa ao fim do arquivo e não lê o topo. O frontmatter não o afeta.
- Aceite: `sb doctor` sai com 0 ERROR.

#### Vault, PR 2: checagens do `sb doctor`

| Checagem | Severidade | Escopo |
|---|---|---|
| `literal-placeholder` | ERROR | Vault inteiro. |
| `unresolved-link` | ERROR em nota criada há até 7 dias. WARN em nota mais velha. | Vault inteiro. A idade vem do campo `created`. |
| `bare-connection` | WARN | Um achado por nota, com a contagem de itens sem contexto. Sem `--strict`. |
| `orphan-note` | WARN | Vault inteiro, sem prazo de carência. |
| `alias-collision` | ERROR | Vault inteiro. |
| `alias-format` | WARN | Vault inteiro. |

- O `unresolved-link` já existe como WARN em `sb.py`. A mudança é só a severidade por idade da nota.
- O `bare-connection` e as checagens `alias-*` seguem as regras da Parte B para `## Conexões` e `aliases`.
- O PR cria um arquivo de casos do parser de `## Conexões`, com linha e veredito. O `brain-mcp` copia o arquivo, e os dois testes o leem.
- O `duplicate-title` continua WARN. O `alias-collision` não conta duas vezes os 3 pares de títulos repetidos.
- O `sb status` não muda e o `status_alerts` não ganha tag nova. O aborto do `sb garden` em ERROR (`aborted-errors`) já serve de alerta.
- Acrescente a linha `aliases` à tabela de `Frontmatter-Schema.md`. O teste de paridade do `brain-mcp` lê essa tabela.
- Aceite: casos 7 a 10.

#### `brain-mcp`, PR: validação e `aliases`

- `src/create-note.ts`: os quatro códigos novos em `ErrorCode`, as checagens da Parte B na ordem fixada e o campo `link` em `duplicate.candidates`.
- `CreateNoteDeps`: uma dependência nova para o `R2.head`. O `src/create-note-env.ts` a liga ao bucket.
- `src/schema.ts`: `aliases` no `createNoteFrontmatter` e no `FIELD_ORDER`. O `noteFrontmatter` de nota existente já aceita o campo.
- `append_to_note`: `invalid_links` e `unresolved_links` no `fact`.
- `src/tools.ts`: as descrições de `create_note` e `append_to_note` listam os erros novos. A dica "Use [[links]] na primeira ocorrência" passa a dizer que o alvo precisa existir.
- `AGENTS.md`: a linha de `create_note` cita a validação de links.
- Testes: casos 1 a 6 e o teste de orçamento. O teste do parser de `## Conexões` lê o arquivo de casos que o vault PR 2 criou.
- O PR não faz deploy.

#### Deploy do Worker

AVISO: `npx wrangler deploy` publica em produção. Peça confirmação antes. Sem confirmação, a produção continua na versão `99f35a1f`.

- O deploy não espera o mapa `regeneracao-poco`. A produção roda a versão `99f35a1f` com 24 a 26 ms de CPU, por causa da regeneração.
- A validação soma menos de 1 ms por chamada do `create_note`. O aceite mede só esse custo extra.
- O deploy precisa estar feito antes de mesclar o PR 3 do vault. O `vault_rules` lê o `CLAUDE.md` do GitHub a cada chamada, então o texto novo vale para os agentes remotos assim que o PR entra.

#### Vault, PR 3: governança

Este PR aplica o texto da seção "Texto de governança" a três arquivos: `CLAUDE.md`, `00_META/Agent-Instruction.md` e `00_META/skills/second-brain-sync/SKILL.md`.
Mescle depois do deploy do Worker.

#### Vault, PR 4: modo de backfill

O `sb garden --backfill-connections` é um modo novo do `sb garden`. Ele reaproveita `snapshot`, `--limit`, o dry run por padrão e o aborto em ERROR.

- Cada execução edita no máximo 25 notas, cerca de 30 itens. A execução seguinte continua nas notas que ainda têm item sem contexto. Cerca de 24 lotes cobrem as 601 notas.
- O `llm-batch` recebe só o corpo da nota de origem e o corpo da nota alvo. Ele usa o perfil `coder7b`, um job por vez.
- A saída é uma frase no molde `- [[Alvo]]: por que se relaciona`, com no máximo 20 palavras, em STE-80. O texto não traz fato fora das duas notas.
- O dry run grava um arquivo de diff por lote, com a linha antiga, a linha nova e o alvo. Ele não escreve nada no vault.
- O `--apply` exige uma lista de notas aprovadas, por `--notes <lista>` ou por arquivo de revisão. Sem a lista, o backfill recusa.
- A prova da Edição de manutenção vale: fora de `## Conexões`, o corpo sem a sintaxe de link fica idêntico ao original. Se a checagem falhar, o modo restaura o `snapshot` e não grava.
- Se o LLM não acha contexto, o item continua sem contexto e entra numa lista de pendentes. O backfill nunca remove o link e nunca escreve contexto genérico.
- O `bare-connection` continua WARN até o usuário tratar o pendente. Remover link é decisão do usuário, item a item.
- O modo grava `aliases` quando o texto de `[[Stem|Texto]]` aparece em 2 ou mais notas, difere do stem e do título e passa na checagem de formato e colisão. Hoje são 7 candidatos.
- Aceite: casos 11 e 12.

#### Lotes do backfill

Cada lote de 25 notas vira um commit na branch de trabalho do backfill, sem PR:

1. Rode o dry run e revise o arquivo de diff do lote.
2. Rode `sb garden --backfill-connections --apply --notes <lista aprovada>`.
3. Confira que o `sb doctor` não tem ERROR novo.
4. Faça 1 commit `chore(vault): backfill de conexões (lote N)`.

O corpo do commit traz a contagem de `bare-connection` antes e depois, e a saída do `sb doctor`.
O `verified` e o `provenance` não mudam. O registro vai no `log.md`: uma entrada `## [AAAA-MM-DD HH:MM] organizacao | Manutenção em <caminho>`, com a linha `- Manutenção: <classe>`.

#### Teste de orçamento

O teste do `create_note` conta as chamadas no caso comum: todos os alvos resolvem pelo `R2.head`. O teste bloqueia o CI do `brain-mcp`.

- O teste roda a mesma nota duas vezes: sem links e com `L` alvos. Ele usa dependências falsas que contam cada chamada.
- Limite de `fetch`: a diferença em chamadas `fetch` e `deps.read` entre as duas execuções é 0.
- Limite de `R2.head`: no máximo `L × P` chamadas, com `P` o número de pastas testadas por alvo (de 4 a 11).
- O vault real tem mediana de 1 alvo por nota e máximo de 35. Use `L = 1` e `L = 35` nos dois casos do teste.

O benchmark do validador não bloqueia o CI. Ele mede o CPU do validador sobre um corpo típico e avisa acima de 1 ms, porque o tempo varia entre máquinas.

#### Casos de aceite

A Fase 6 está pronta quando estes 12 casos passam:

| # | Caso | Passa em |
|---|---|---|
| 1 | O `create_note` recusa link quebrado: `unresolved_links`, com até 3 sugestões por alvo. | `brain-mcp`, PR |
| 2 | O `create_note` recusa `[[...]]` literal: `invalid_links`. | `brain-mcp`, PR |
| 3 | O `create_note` recusa nota sem conexão com contexto: `invalid_connections`. O MOC fica isento. | `brain-mcp`, PR |
| 4 | O `create_note` recusa alias inválido ou em colisão: `invalid_aliases`. | `brain-mcp`, PR |
| 5 | O replay de idempotência volta antes da validação de rede, sem `R2.head` e sem busca. | `brain-mcp`, PR |
| 6 | O `append_to_note` recusa link quebrado no `fact`. | `brain-mcp`, PR |
| 7 | O `sb doctor` marca `[[...]]` literal como ERROR. | vault, PR 2 |
| 8 | O `sb doctor` marca link pendente de nota nova como ERROR e o de nota antiga como WARN. Teste com `created` de 7 e de 8 dias atrás. | vault, PR 2 |
| 9 | O `sb doctor` reporta `bare-connection` por nota. | vault, PR 2 |
| 10 | O `sb doctor` marca `alias-collision` como ERROR. | vault, PR 2 |
| 11 | O dry run do backfill não escreve nada, e o `--apply` sem lista aprovada recusa. | vault, PR 4 |
| 12 | Um lote revisado gera 1 commit com a contagem antes e depois, e o `sb doctor` sem ERROR novo. | primeiro lote |

Aceite final: o `sb doctor` não tem ERROR, e o `bare-connection` lista só os itens pendentes.

#### Fora da Fase 6

- Gravar o título da nota como `aliases` nas cerca de 380 notas aptas. O ganho é só o autocompletar, e o `create_note` não resolve alias. Reabra se um leitor de alias aparecer.
- Validar a âncora de `[[Nota#Seção]]`. Nenhuma nota usa `#` hoje.
- Propagar alias para o catálogo, os shards ou a busca.
- O daemon de regeneração (mapa `regeneracao-poco`), `index.sqlite`, `note_edges` e LLM dentro do Worker.
- Reescrever notas inteiras com LLM sem revisão.

#### Texto de governança

Este texto está pronto para o vault PR 3. Esta spec não o aplica. Ninguém edita o vault nem `20_Permanent_Notes/` a partir daqui.
As regras 1 e 7 vêm do ticket `qualidade-wikilinks/tickets/02-grilling-regra-do-claude-md.md`. Copie sem reescrever.

##### `CLAUDE.md`: regra 1 (substitui a atual)

````markdown
1. **O corpo de uma nota perene é imutável para fatos.** Nunca reescreva um fato. Para um fato novo, anexe ao fim da nota uma seção `### [AAAA-MM-DD] Atualização` com o fato e a fonte.
   - **Exceção, a Edição de manutenção:** muda link, `## Conexões`, `aliases` ou erro de digitação, sem alterar nenhum fato. Vale só em nota com `status: active`.
   - **Quem edita:** o `sb garden` e o backfill editam link, `## Conexões` e `aliases`. O agente de sessão corrige erro de digitação só a pedido do usuário, com o diff mostrado antes. O MCP não edita o corpo.
   - **Prova:** fora de `## Conexões`, o corpo sem a sintaxe de link (`[[X|Y]]` vira `Y`, `[[X]]` vira `X`) fica idêntico ao original. Dentro de `## Conexões`, só entra o contexto da relação. Se a checagem falhar, restaure o `snapshot` e não grave.
   - **Registro:** uma linha no `log.md` (`## [AAAA-MM-DD HH:MM] organizacao | Manutenção em <caminho>`, com `- Manutenção: <classe>`) e um commit `chore(vault):`. O campo `verified` não muda.
   - **Alvo do link:** vem da regra determinista (stem exato, título dobrado, `supersedes`, `aliases`) ou da escolha explícita de um agente de sessão. O link ambíguo vira aviso do `doctor`. A regra não depende de LLM.
   - O pipeline edita no frontmatter só `status`, `supersedes`, `confidence`, `verified` e `aliases`. Cada edição grava uma linha no `log.md`.
````

##### `CLAUDE.md`: regra 7 (substitui a atual)

````markdown
7. **Links:** use `[[Nome da Nota]]` e linke só a primeira ocorrência de cada termo.
   - Use `[[Nota|texto]]` quando o texto da frase difere do título.
   - Linke só nota que existe. Nunca escreva `[[...]]` literal fora de bloco de código.
   - Cada item de `## Conexões` segue `- [[Alvo]]: por que se relaciona`. Em nota nova, o contexto é obrigatório.
   - Toda nota nova entra em pelo menos um MOC de `30_MOCs/`.
   - Nota nova não tem link pendente. Em nota antiga, o link pendente é tolerado e o `sb doctor` o avisa. Ao tocar a nota, crie o alvo com conteúdo real ou troque o link por texto. Não crie nota vazia.
````

##### `CLAUDE.md`: ponteiro do cabeçalho

O cabeçalho do `CLAUDE.md` manda ler as regras de linkagem em `Agent-Instruction.md`. Depois do PR, a regra 7 as fixa. Troque a linha 12 por:

````markdown
Schema de frontmatter: `00_META/Frontmatter-Schema.md`. Regras de link: regra 7 abaixo. Guia para agentes de outros projetos: `00_META/Agent-Instruction.md`.
````

##### `00_META/Agent-Instruction.md`: seção de escrita e conectividade

A regra "Linkagem Densa (Inline)" sai e cede à regra 7 do `CLAUDE.md`. Substitua a seção `## 🖇️ Padrões de Escrita e Conectividade` por:

````markdown
## 🖇️ Padrões de Escrita e Conectividade
A regra 7 do `CLAUDE.md` fixa os links. Para manter o vault útil para estudo, você **deve** seguir estes padrões:
1. **Linke só nota que existe.** `search_notes` sugere candidatos, mas só `read_note` prova que a nota existe. Se o alvo não existe, escreva o termo em texto simples. Nunca escreva `[[...]]` literal fora de bloco de código.
2. **First Mention Rule**: Linke apenas a primeira ocorrência de cada termo por nota. Use `[[Nota|texto]]` quando o texto da frase difere do título.
3. **Conexões com contexto**: Escreva cada item de `## Conexões` como `- [[Alvo]]: por que se relaciona`. Uma nota nova precisa de pelo menos 1 conexão com contexto e entra em um MOC de `30_MOCs/`.
4. **Traceability**: Sempre verifique se o conceito que você está descrevendo já existe no vault e conecte-o.
5. **Aliases**: `aliases` é opcional. Escreva `aliases: [Primeiro, Segundo]` em uma linha, com até 5 itens. `[[Alias]]` não resolve: o link usa o nome do arquivo.

### Erros do `create_note`
O erro volta como `{ code, message, details }`. Decida o próximo passo pelo `code`:

| `code` | O que fazer |
|---|---|
| `invalid_links` | Corrija ou remova cada link de `details.items`. Siga o motivo. |
| `invalid_connections` | Corrija cada item de `details.items`: formato, contexto ou mínimo de 1 conexão. |
| `unresolved_links` | Para cada alvo de `details.targets`, use uma sugestão `link`, crie o alvo com conteúdo real ou troque o link por texto. Não crie nota vazia. |
| `invalid_aliases` | Corrija o alias de `details.items`: formato, igual ao nome da nota ou colisão. |
| `duplicate` | Leia as notas de `candidates`. Se a nota se justifica, repita com `new_because`. Para linkar um candidato, use o campo `link`. |
````

##### `00_META/Agent-Instruction.md`: link quebrado em duas linhas

Fora dos tickets, a síntese achou um defeito. O texto do primeiro item da seção `## 🏛️ Estrutura do Vault para Agentes` quebra um link em duas linhas:

````text
(ver [[Skill - Sincronização de
  Conhecimento Recursiva]]
````

O Obsidian não resolve um link que passa de uma linha, e o `sb doctor` não o vê. Junte o link numa linha só: `[[Skill - Sincronização de Conhecimento Recursiva]]`.

##### `SKILL.md`: Behavior 2b

Substitua a seção `### 2b` do `00_META/skills/second-brain-sync/SKILL.md` por:

`````markdown
### 2b — Ao final da SESSÃO: enfileirar candidatos com `--body-file -`

Agentes de sessão **não editam** `20_Permanent_Notes/` diretamente e **não rodam** `sb sync` nem `vault_sync.py`.
Uma exceção: o erro de digitação, só a pedido do usuário e com o diff mostrado antes (regra 1 do `CLAUDE.md`).
A consolidação (`DROP / ABSORB / SUPERSEDE / CREATE`), a promoção de `confidence`, a Edição de manutenção de links e o backfill de `## Conexões` rodam de forma autônoma em segundo plano via `sb consolidate` + Jev + `llm-batch` + `vault_sync.py` e `sb garden`.
Não corrija link nem `## Conexões` de nota antiga à mão.

1. Se você aprendeu um padrão, decisão ou armadilha reutilizável, **primeiro** rode `sb search --json "<termos>"` para confirmar o que já existe no cofre.
2. Escreva o corpo do candidato pela regra 7 do `CLAUDE.md`:
   - Linke só nota que existe. Confirme cada alvo com `sb search --json`. Se o alvo não existe, escreva texto simples.
   - Nunca escreva `[[...]]` literal fora de bloco de código.
   - Escreva `## Conexões` com itens `- [[Alvo]]: por que se relaciona`. Inclua pelo menos 1 item com contexto.
3. Enfileire o candidato com rascunho em stdin via `sb candidate add --body-file -`:
   ```bash
   sb candidate add \
     --kind <trap|pattern|decision|concept> \
     --title "<título conciso>" \
     --summary "<resumo em uma frase>" \
     --body-file - <<'EOF'
   <corpo da nota; para trap/pattern inclua `## O que NÃO funcionou`>
   EOF
   ```
4. Se a tarefa for de projeto registrado, atualize `sb projects update <slug> --proximo-passo "..."`.

Nada mais é exigido na sessão: `sb consolidate` consome a fila em `queue.jsonl`, decide `drop`/`absorb`/`supersede`/`create`, e chama `vault_sync.py` com as travas determinísticas.
`````

#### Pontos de atenção da síntese

A síntese achou estas contradições e lacunas entre os tickets, a spec e o código. Nenhuma muda uma decisão. A coluna "Adotado aqui" diz o que esta spec escreveu. O usuário aceitou os itens 2 a 5 em 2026-12-16. Os itens 6 a 8 continuam abertos.

| # | Ponto | Adotado aqui |
|---|---|---|
| 1 | A regra 1 da Fase 0 lista `status`, `supersedes`, `confidence` e `verified`. O ticket 02 acrescenta `aliases` e a Edição de manutenção. | O ticket vence. A Fase 0 ganhou um ponteiro para a Fase 6. |
| 2 | O ticket 03 diz que o replay de idempotência "volta antes de tudo". A mesma lista põe o `checkInput` no passo 1. O ticket 08 diz "antes da validação". | O replay volta no passo 2, antes dos passos de rede (`unresolved_links` e `duplicate`). O `checkInput` puro continua primeiro, como no código de hoje. O caso 5 testa 0 `R2.head` e 0 busca. |
| 3 | O ticket 08 não lista `Frontmatter-Schema.md` entre os arquivos do vault. O `AGENTS.md` do `brain-mcp` exige mudar o schema e a tabela juntos. | A linha `aliases` entra no vault PR 2, antes do PR do `brain-mcp`, para o teste de paridade passar. |
| 4 | O ticket 04 manda o `sb garden` gravar alias de `[[Stem|Texto]]` em 2 ou mais notas (7 candidatos). Nenhum PR do ticket 08 o contém. | Aceito em 2026-12-16: o vault PR 4 grava o alias, junto do backfill, com a mesma checagem de formato e colisão. |
| 5 | Os tickets 03 e 05 dizem "o mesmo parser" de `## Conexões` para o `create_note` (TypeScript) e o `sb doctor` (Python). O PR 2 do vault entra antes do PR do `brain-mcp`. | Dois códigos não compartilham um parser. Aceito em 2026-12-16: um arquivo de casos (linha e veredito) que os dois testes leem. O vault PR 2 o cria e o PR do `brain-mcp` o copia. Isso não está nos tickets. |
| 6 | O ticket 08 diz que os lotes entram "na branch, sem PR". Ele não diz qual branch nem como os lotes chegam à `master` do vault. | A spec escreve "branch de trabalho do backfill". O usuário decide o merge, como manda a regra global de Git. |
| 7 | O ticket 03 não diz o que ocorre com o sexto miss (limite de 5 confirmações) nem com o quarto alvo quebrado (limite de 3 buscas). Ele também não ordena `invalid_aliases` e `unresolved_links` quando os dois falham. | Lacunas abertas. Sugestão: tratar o sexto miss como não resolvido, listar todos os alvos quebrados com sugestão só nos 3 primeiros e devolver `invalid_aliases` primeiro, porque ele não gasta busca. |
| 8 | O teste de orçamento cobre só o caso comum. O caminho com miss gasta até 5 `fetch` de confirmação e até 3 buscas. | A spec segue o ticket 08. O limite de 5 e de 3 está no ticket 03 e nenhum teste o prova. |
| 9 | O mapa e o ticket 05 citam 697 itens `- [[X]]` sem contexto. O ticket 06 mediu 783 itens em 601 notas. | O número do ticket 06 vence. |
| 10 | O Behavior 2b diz que o agente de sessão não edita `20_Permanent_Notes/`. A regra 1 nova deixa o agente corrigir erro de digitação a pedido do usuário. | O texto do Behavior 2b ganhou a exceção. |
| 11 | O próximo passo do mapa cita o `escopo` do repo. O arquivo não existe mais em `docs/`. | O PR do `brain-mcp` atualiza o `AGENTS.md` no lugar. |
