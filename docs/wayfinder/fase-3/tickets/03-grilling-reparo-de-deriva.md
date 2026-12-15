---
title: Como o bulk-sync e o --check reparam a deriva dos manifests
type: grilling
mode: HITL
status: closed
assignee: flv
blocked_by: []
---

## Question

O webhook não regenera quando o push passa do limite, e a deriva pode surgir por outros caminhos.
Quem reconstrói os manifests nesse caso, e como?

Pontos a decidir:

- O `scripts/bulk-sync.mjs` grava o R2 hoje. Ele passa a gerar os manifests também? Quem faz o commit: o próprio script, com o PAT, ou um endpoint do Worker?
- O `generate_manifests.py` (sem `--check`) continua como ferramenta manual de reparo, ou sai de cena? A regra "o Worker é o único gravador" admite exceção?
- O que o `sb garden` faz ao achar deriva persistente: só reporta, ou dispara o reparo?
- Que sinal avisa o agente de que o push passou do limite? Hoje só há `console.warn` no Worker.
- Como a regeneração acha o tipo antigo de uma nota editada ou removida? O `planManifestUpdate` só tira a linha antiga do shard do tipo novo.
  Sem o tipo antigo, a linha velha fica em outro shard e vira deriva (achado da pesquisa `../research/02-subrequests-por-push.md`).
  A opção citada é um `R2.head` por nota antes do `put`. A alternativa é aceitar a deriva e deixar o reparo para a regra deste ticket.

## Contexto

- `../../tickets/02-consolidacao-indices.md`: Q22 (reconstrução pelo `bulk-sync`) e Q23 (o Worker é o único gravador).
- Ticket `01-grilling-desenho-da-regeneracao.md`: Q4 e Q8.

## Resolução (2026-12-14)

Duas rodadas de grilling. Flavian respondeu "sim" a todas as perguntas. A numeração segue a das rodadas (não existe Q2).

### Fatos que motivaram as perguntas

- O `bulk-sync.mjs` só fala com o R2, pela API S3. Ele não tem token do GitHub e não escreve no vault.
- O R2 não conta nos 50 subrequests (ticket 02). Um reparo completo a partir do catálogo gasta poucas chamadas ao GitHub: `listDir`, tree, commit e ref.
- O CPU de 10 ms continua sendo o risco do reparo completo (ticket 06).
- O `collect_rows` do Python pula `00_Inbox/` e arquivo vazio. O `catalogRow` do TypeScript não pula.
- O `build_index` do `index.sqlite` lê as notas, não os manifests, e usa o `gm.iter_notes`. Hoje o `write_manifests` chama o `rebuild_search_index`.

### Decisões

- Q1: o Worker repara a deriva, a partir do catálogo do R2. Uma rota lista o `customMetadata`, gera todos os shards e o `INDEX.md` e faz um commit só se o resultado difere do `master`.
  O fluxo tem dois passos: o `bulk-sync` corrige o catálogo e depois a rota regenera os manifests. Nenhum script local grava manifest (preserva Q23).
- Q3: a regeneração lê o tipo antigo de cada nota alterada ou removida com um `R2.head`, antes do `put` ou do `delete`.
  Se o R2 estiver defasado, a deriva sobra e a rota de reparo a corrige.
- Q4: corrige Q2 do ticket 01. O escopo do manifest é o de `isIndexable`, menos `00_Inbox/` e menos arquivo vazio.
  O Worker e o `--check` aplicam a mesma regra. O catálogo do R2 continua guardando `00_Inbox/inbox.md`.
- Q5: a rota é `POST /repair/manifests`, fora do OAuth. Ela exige `Authorization: Bearer <REPAIR_TOKEN>`, um secret novo, comparado em tempo constante.
  Não vira ferramenta MCP. O parâmetro opcional `?type=` limita o reparo a um tipo. A resposta é JSON com os arquivos mudados e o commit. Diff vazio não gera commit.
- Q6: o `bulk-sync` ganha a flag `--repair-manifests`. Depois de subir o R2, ele chama a rota com `REPAIR_URL` e `REPAIR_TOKEN`. Sem a flag, nada muda.
  O `sb garden` roda o `--check` e reporta a deriva que persiste por mais de uma rodada, com o comando de reparo. Ele não repara sozinho.
  O `sb status` troca a mensagem `run generate_manifests.py` por esse comando.
- Q7: a CLI do `generate_manifests.py` perde o modo de escrita, e a CLI sem flag roda `--check`. A função `write_manifests` fica só para o `dev_sandbox.py` e os testes.
  O filtro de escopo é uma função nova (`in_manifest_scope`), usada só por `build_manifest_files` e pelo `--check`. O `iter_notes` e o `index.sqlite` mantêm o escopo atual.
- Q8: o `vault_sync.py` chama o `rebuild_search_index` direto, depois do `git pull` e do próprio commit. O `index.sqlite` segue fora do escopo. Só o ponto de chamada muda.

### Efeitos em outros tickets

- Ticket 05: o CPU do reparo completo entra na escolha. O `?type=` é o corte previsto se o reparo estourar 10 ms.
- Ticket 04: o aceite inclui o reparo (`bulk-sync --repair-manifests`) e a prova de paridade do TypeScript contra o `--check` no vault real.
