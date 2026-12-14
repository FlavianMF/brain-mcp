---
title: Como o pipeline do vault trata o inbox hoje
type: research
ticket: 01-research-pipeline-e-inbox
date_read: 2026-12-12
---

# Como o pipeline do vault trata o inbox hoje

Data da leitura: 2026-12-12.
Todos os caminhos de script ficam em `~/obsidian_vault/00_META/skills/second-brain-sync/scripts/`. A coluna "Fonte" abaixo usa só o nome do arquivo.
O vault foi lido sem alteração. O `sb doctor --json` foi o único comando executado.

## Escopo lido

- `consolidate.py`, `generate_manifests.py`, `vault_sync.py`, `sb.py` (o CLI `sb` em `~/.local/bin/sb` é um wrapper que chama `sb.py`, ver `~/dotfiles/bin/sb`).
- Também `garden.py`, `vault_index.py`, `repair_triage_notes.py` e `backfill_frontmatter.py`, porque a busca por `inbox` os achou.
- No repo brain-mcp: `src/tools.ts`, `src/vault.ts` e `src/github.ts`.
- Regras do vault: `~/obsidian_vault/CLAUDE.md` e `00_META/Frontmatter-Schema.md`.

## Formato real do `inbox.md`

- O arquivo tem 18 linhas, todas no formato `- [ ] [dd/mm HH:MM] texto` ou `- [x] [dd/mm HH:MM] texto`. Não tem frontmatter. Fonte: `~/obsidian_vault/00_Inbox/inbox.md`.
- O Worker escreve a linha em `capture_inbox`. Ele troca quebras de linha por espaço e anexa ao fim do arquivo. Fonte: `brain-mcp/src/tools.ts`, `capture_inbox`, linhas 98-114.
- A função `appendToFile` lê o arquivo, acrescenta a linha e grava com a `sha` anterior. Ela tenta de novo até 3 vezes se o GitHub devolver 409 ou 422. Fonte: `brain-mcp/src/github.ts`, `appendToFile`, linhas 83-102.
- Se o arquivo não existir, `capture_inbox` o cria vazio e anexa a linha, sem frontmatter (`createIfMissing: ""`). Fonte: `tools.ts:110-112`.
- O Worker não lê o estado `- [ ]` ou `- [x]`. Ele só anexa. Fonte: `tools.ts:108-113`.
- As linhas `[notificação: MB249]`, `[notificação: brain-mcp]` e `[notificação: archify]` existem hoje no arquivo como capturas comuns, todas com `- [ ]`. Fonte: `00_Inbox/inbox.md`, linhas 16 a 18.

## Pergunta 1: algum script marca `- [ ]` como `- [x]` ou remove linhas do inbox?

Resposta: não. Nenhum script do pipeline abre `inbox.md`.

- Nenhum `.py` ou `.sh` do skill, do `~/dotfiles/bin` ou do `~/dotfiles/agents` cita `inbox.md`. O grep por `inbox\.md|00_Inbox|Inbox` só devolve os usos listados abaixo, e nenhum deles lê ou grava `inbox.md`. Verificado em 2026-12-12.
- `consolidate.py`, `_read_inbox_draft` (linhas 37-47): lê só `00_Inbox/{cid}-*.md`, com `cid` de 8 caracteres hexadecimais. O nome `inbox.md` não casa com o padrão.
- `consolidate.py`, `_cleanup_candidate_drafts` (linhas 50-54): apaga só `00_Inbox/{cid}-*.md`. É chamada nas linhas 728, 761, 796 e 839, depois de decidir um candidato.
- `repair_triage_notes.py`, `find_promoted_inbox` (linhas 194-212) e `run` (linhas 215-244): lista `00_Inbox/*.md`, lê o `title` do frontmatter e compara com o título de uma nota em `20_Permanent_Notes/`. Só apaga com `--apply --clean-inbox` (linha 242, `inbox_path.unlink()`). O arquivo `inbox.md` não tem `title`, então nunca casa.
- `generate_manifests.py`, `vault_index.py` e `garden.py` pulam o diretório `00_Inbox` inteiro. Ver a seção "Arquivo novo em `00_Inbox/`".
- `vault_sync.py`, `sync` (linha 427): faz `git add` só dos caminhos passados em `--note` e dos manifests alterados (linhas 495-501). Não toca em `inbox.md`.
- `sb.py`, `doctor`, `status` e `search`: só leem (docstring de `sb.py`, linhas 4-8). `inbox.md` entra só no `doctor`, como erro de frontmatter.
- Quem fecha a linha é o agente, por regra de texto, não por código. Fonte: `~/obsidian_vault/CLAUDE.md`, regra 5: "nunca apague nem edite o texto de uma captura. Depois de processar, troque só `- [ ]` por `- [x]` na linha."
- A regra 4 do mesmo arquivo proíbe `rm`, truncar arquivo e remover registro fora de `outputs/`.
- Histórico do git: as 7 linhas `[x]` de 09/12 e 10/12 vieram de um commit manual, `7941e0c` (FlavianMF, 2026-12-10, "7 capturas do inbox marcadas [x]"). Fonte: `git log -S'- [x] [09/12 17:20]' -- 00_Inbox/inbox.md`.
- Nenhum commit apagou `inbox.md` ou linhas dele. Fonte: `git log --diff-filter=D -- 00_Inbox/inbox.md` sem saída.

## Pergunta 2: `[notificação: TEMA]` recebe tratamento diferente de uma captura comum?

Resposta: não. Nenhum código no vault ou no Worker reconhece a tag.

- O grep case-insensitive por `notifica` em `scripts/`, `SKILL.md` e `brain-mcp/src` não devolve nenhuma linha (2026-12-12). O texto da captura passa sem análise. Fonte: `tools.ts:108-109` (só substitui quebras de linha) e a ausência de leitura do arquivo no pipeline (Pergunta 1).
- A tag é só texto. A regra que manda ler as notificações pendentes ao iniciar a sessão existe apenas como linha do inbox (`inbox.md`, linha 17) e como decisão em `40_Projects/brain-mcp.md`. A aplicação no `CLAUDE.md` está pendente, como a própria linha diz.
- `capture_inbox` tem limite de 2000 caracteres por captura (`z.string().min(1).max(2000)`). Fonte: `tools.ts:103-105`.

## Pergunta 3: o erro de frontmatter do `inbox.md` muda se o arquivo mudar de lugar?

Resposta: não. O erro vem do conteúdo, não do caminho.

- `sb doctor --json`, executado em 2026-12-12, devolve 1 erro no total: `{"check": "frontmatter", "severity": "error", "path": "00_Inbox/inbox.md", "detail": "no frontmatter block"}`. O resumo é `doctor: 1 error(s), 31 warning(s)`.
- `sb.py`, `check_note` (linhas 145-190): se `split_frontmatter` devolve `None`, emite o erro `no frontmatter block` (linha 156). A função `split_frontmatter` devolve `None` se o texto não começa com `---\n`. Fonte: `lib/frontmatter.py`, `split_frontmatter`, linhas 13-24.
- `sb.py`, `run_doctor` (linha 215): percorre `gm.iter_notes(vault)`. Essa função lista todo `*.md` em qualquer pasta, exceto `.obsidian`, `.git`, `00_META/manifests` e `00_META/skills`, e exceto arquivos ignorados pelo git. Fonte: `generate_manifests.py`, `iter_notes`, linhas 147-159.
- Não existe exceção por pasta nem por nome no `doctor`. Um `00_Inbox/notificacoes.md` sem frontmatter gera o mesmo erro. A única exceção é o prefixo `90_Assets/`, que pula os checks de frontmatter e roda só o scan de segredos (`sb.py`, linhas 151-153).
- O que o `doctor` exige de um arquivo com frontmatter (`sb.py`, `check_note`, linhas 154-190):
  - Campos obrigatórios: `title`, `type`, `tags`, `created` (`REQUIRED_FIELDS`, `sb.py:53`). O campo `tags` pode ser lista vazia.
  - `type` deve estar em `NOTE_TYPES` (`sb.py:54-57`). O valor `inbox` é válido.
  - `created` deve seguir `YYYY-MM-DD` (`sb.py:165-166`).
  - Se existirem, `confidence`, `scope` e `status` devem ter valores permitidos (`sb.py`, linhas 167-169).
  - O `doctor` roda o scan de segredos em todo arquivo (`sb.py:188`).
  - O `doctor` emite aviso (WARN) para wikilink que não resolve e para título duplicado (`sb.py:187` e `sb.py:232-235`).
  - O campo `provenance` não é exigido pelo `doctor`. O `backfill_frontmatter.py` o lista como obrigatório (`REQUIRED_FIELDS`, linha 30), mas ele roda só como migração manual (`SKILL.md`, linha 428).
- Dois outros arquivos de `00_Inbox/` já passam no `doctor` porque têm frontmatter com `type: inbox`: `pesquisa_google_keep.md` e `Uso em outros code assists.md`. Fonte: leitura dos primeiros 8 linhas de cada um e ausência deles na saída `--json` do `doctor`.
- A tabela de tipos por pasta confirma `00_Inbox/` como `inbox`. Fonte: `00_META/Frontmatter-Schema.md`, linha 62, e `backfill_frontmatter.py`, `FOLDER_TYPE_MAP`, linha 39.

Consequência: para zerar o erro, o arquivo precisa começar com um bloco `---` com `title`, `type: inbox`, `tags` e `created`. Mover o arquivo não basta.

## Arquivo novo em `00_Inbox/`: ignorado, indexado ou arquivado?

Resposta resumida: o pipeline ignora na indexação local, o `doctor` o valida, e nenhum script o arquiva. O Worker o indexa na busca.

| Consumidor | Trata `00_Inbox/*.md` assim | Fonte |
| --- | --- | --- |
| Manifests por tipo (`by_type/`) | Ignora | `generate_manifests.py`, `collect_rows`, linhas 165-166 |
| `INDEX.md`, contagem por pasta | Conta o arquivo (`| 00_Inbox | 21 |` hoje) | `generate_manifests.py`, linhas 305-311, e `00_META/manifests/INDEX.md`, linha 28 |
| Índice FTS local (`sb search`) | Ignora | `vault_index.py`, `build_index`, linhas 222-223 |
| `garden.py`, promoção de confiança | Ignora | `garden.py`, linhas 408-409 |
| `sb doctor` | Valida frontmatter, segredos, links e duplicatas | `sb.py`, `run_doctor`, linha 215 |
| `vault_sync.py`, trava de arquivo sujo | Aceita qualquer arquivo sujo sob `00_Inbox/` | `vault_sync.py`, linha 444 |
| `consolidate.py` | Lê só `{cid}-*.md` (8 hex + hífen) | `consolidate.py`, linhas 37-47 |
| `repair_triage_notes.py --clean-inbox` | Apaga se o `title` do frontmatter igualar o título de uma nota em `20_Permanent_Notes/` | `repair_triage_notes.py`, linhas 194-212 e 242 |
| Worker, `search_notes` e `read_note` | Indexa, exceto rascunhos `00_Inbox/[0-9a-f]{8}-*.md` | `brain-mcp/src/vault.ts`, `isIndexable`, linhas 18-23 |
| Arquivamento | Nenhum script move arquivos para `00_Inbox/Archive/` | Ver abaixo |

- A pasta `00_Inbox/Archive/` existe, mas só um commit manual a populou (`7941e0c`: "14 rascunhos órfãos em 00_Inbox/Archive/"). Nenhum script do pipeline escreve nela. Fonte: busca por `Archive` nos scripts e `git show 7941e0c`.
- O `manifest-drift` do `doctor` compara os manifests com uma regeneração (`sb.py:240`, `gm.check_manifests` em `generate_manifests.py:381`). Inferência: como a contagem por pasta em `INDEX.md` inclui o novo arquivo, o `doctor` emite o aviso `manifest-drift` até alguém regenerar os manifests. O `sb sync` regenera os manifests (`vault_sync.py`, linhas 495-501).
- O Worker anexa em `00_Inbox/inbox.md` por `INBOX_PATH` (`vault.ts:33`). Um arquivo novo precisa de uma constante nova ou de um parâmetro, e o `appendToFile` precisa dele em `createIfMissing` com frontmatter, porque o valor atual é `""`.
- O `CLAUDE.md` do vault diz que outros arquivos em `00_Inbox/` "são candidatos do `sb`: **não os toque**" (linha 17). O texto trata `00_Inbox/` fora de `inbox.md` como área do `sb`.

## Risco: uma notificação pendente pode fechar antes de um agente ler?

Resposta: sim, por ação de agente ou de pessoa. O pipeline automático não fecha nem apaga linhas.

Quem pode fechar ou apagar a linha, e quando:

1. Qualquer agente que processe o inbox seguindo a regra 5 do `CLAUDE.md` (`~/obsidian_vault/CLAUDE.md`, linha 29). A regra diz "depois de processar, troque só `- [ ]` por `- [x]`". Ela não separa capturas comuns de notificações. Um agente que "processe o inbox" pode marcar uma notificação como `[x]` sem que os outros agentes a tenham lido.
2. Uma pessoa, em commit manual ou no Obsidian. Precedente: `7941e0c` marcou 7 linhas de uma vez.
3. `repair_triage_notes.py --apply --clean-inbox`, só em arquivo com `title` de frontmatter igual ao de uma nota permanente. Ele não atinge `inbox.md`, que não tem `title`. Atingiria um arquivo novo de notificações se o `title` coincidisse. A execução é manual (nenhum script ou hook o chama; busca em `scripts/`, `lib/` e `SKILL.md`).
4. `consolidate.py`, `_cleanup_candidate_drafts`, só para `{cid}-*.md`. Não atinge `inbox.md` nem um arquivo com nome livre.

Sem risco, por código:

- Nenhum script automático (`vault_sync.py`, `consolidate.py`, `garden.py`, `generate_manifests.py`) muda o estado de uma linha. Uma linha `- [ ]` fica pendente até alguém editá-la.
- O Worker só anexa (`appendToFile`, `github.ts:83-102`). Ele não reescreve linhas antigas.

Pontos de atrito para o desenho (fatos, sem recomendação):

- O `inbox.md` mistura capturas comuns e notificações. A regra 5 trata as duas como a mesma coisa.
- O estado `- [x]` existe só na linha. O arquivo não guarda qual agente leu a linha.
- O fechamento local precisa de commit e push. O `vault_sync.py` faz `git pull --ff-only origin master` (linha 449) e falha se o histórico divergir. O Worker grava direto no GitHub, então um `[x]` local não enviado pode divergir de uma captura nova.

## Resolução

- Nenhum script do pipeline (`consolidate.py`, `generate_manifests.py`, `vault_sync.py`, `sb.py`) lê, marca `[x]` ou remove linhas de `00_Inbox/inbox.md`. Quem fecha é o agente, pela regra 5 de `~/obsidian_vault/CLAUDE.md:29`, ou uma pessoa (precedente `7941e0c`).
- A tag `[notificação: TEMA]` não recebe tratamento diferente. Nenhum código a reconhece, e as 3 notificações atuais são capturas comuns (`inbox.md`, linhas 16-18). Fonte: `tools.ts`, `capture_inbox`.
- O erro `no frontmatter block` vem de `sb.py:156` (`check_note`) e não depende do caminho. Um arquivo novo em `00_Inbox/` precisa de `title`, `type: inbox`, `tags` e `created` (`sb.py:53-57`).
- Um arquivo novo em `00_Inbox/` fica fora dos manifests por tipo, do FTS local e do `garden`, e entra no `doctor`, na contagem de `INDEX.md` e na busca do Worker. Nenhum script o arquiva.
- Risco de fechar antes da leitura: existe. A regra 5 manda marcar `[x]` após "processar", sem exceção para notificações, e o arquivo não guarda quem leu. Código automático não fecha a linha. Leitura em 2026-12-12.
