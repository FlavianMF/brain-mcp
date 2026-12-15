---
title: Desenho da regeneração dos manifests
type: grilling
mode: HITL
status: closed
assignee: flv
blocked_by: []
---

## Question

Como o webhook regenera os shards em um push externo, sem loop e sem estourar os limites do plano gratuito?
Qual é o escopo do manifest e qual é o papel dos scripts Python depois da fase 3?

## Resolution (2026-12-14)

Duas rodadas de grilling na sessão que abriu este mapa. Flavian respondeu "sim" a todas as perguntas.

### Fatos que motivaram as perguntas

- O catálogo do R2 vem de `isIndexable`, que exclui `90_Assets/`, `copilot/` e `00_META/skills/`.
- Os manifests atuais têm 20 linhas nesses caminhos: 14 em `90_Assets`, 5 na raiz, 4 em `00_META` e 1 em `copilot`.
- O `generate_manifests.py` já tem `--check`. O `vault_sync.py` ainda chama `write_manifests`.
- O `MAX_FILES_PER_PUSH` de 20 não serve à regeneração. No pior caso, o R2 conta nos 50 subrequests (ticket `../../tickets/04-research-limites-cloudflare.md`).
  Um push de 10 notas gastaria cerca de 57 chamadas.

### Decisões

- Q1: mapa novo e separado, em `docs/wayfinder/fase-3/`. O mapa de consolidação recebe só um ponteiro.
- Q2 (corrigida pelo ticket 03, Q4: sem `00_Inbox/` e sem arquivo vazio): o escopo do manifest é o do R2. As 20 linhas fora de `isIndexable` saem dos manifests.
  A tabela "Notes by folder" do `INDEX.md` segue o mesmo escopo. O `generate_manifests.py --check` adota a mesma lista de exclusão.
- Q3: regeneração incremental. O webhook lê só as notas alteradas, atualiza as linhas com `planManifestUpdate` e compara com os shards atuais.
  A reconstrução completa fica para o `npm run bulk-sync`.
- Q4: se o push passa do limite, o webhook não regenera e registra aviso. Nunca grava manifest parcial.
- Q5: o projeto assume o pior caso, com o R2 contando nos 50. Um ticket de pesquisa conta as chamadas e fixa o limite de arquivos da regeneração.
  A estimativa é de 6 a 8 arquivos. Acima do limite, o webhook ainda copia as notas para o R2 (até 20) e o `bulk-sync` repara os manifests.
- Q6: o webhook sempre compara com o shard atual. Os commits do `create_note` não levam marca ou trailer.
- Q7: o `INDEX.md` ajusta as contagens com ±1 em remoção e renomeação. O Worker não relê todos os shards. O `--check` e o `bulk-sync` corrigem a deriva.
- Q8: o `vault_sync.py` para de gravar manifests. O `--check` vira só aviso e nunca falha o sync, porque o Worker regenera depois do push.
  O `sb garden` reporta a deriva que persiste por mais de uma rodada. O `vault_sync` puxa o `master` antes de começar.
- Q9: o commit de regeneração usa a mensagem `chore(manifests): regenerate <n> shards after <sha7>` e o autor do PAT. Ele não escreve linha no `log.md`.

### Tickets que saíram desta rodada

- `02-research-subrequests-por-push.md`
- `03-grilling-reparo-de-deriva.md`
- `04-grilling-ordem-de-entrega-e-aceite.md`
