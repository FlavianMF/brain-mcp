# Glossário

## Notificação

Aviso curto de que um tema mudou. Aponta para a nota que guarda o fato completo e não a substitui.

## Tema

Assunto que um agente acompanha, como `MB249` ou `brain-mcp`. A notificação leva o tema numa tag.

## Captura

Linha comum do inbox, escrita por `capture_inbox`. Uma captura espera o pipeline do vault. Uma notificação espera um agente.

## Caixa de notificações

Arquivo `00_Inbox/notificacoes.md`. Guarda só notificações e fica separado das capturas do `inbox.md`. Um agente fecha uma notificação, e o pipeline do vault não a processa.

## Origem

Agente e projeto que escreveram a notificação, no molde `agente/projeto`.

## Fechar (ack)

Marcar a notificação como tratada. O fechamento vale para todas as sessões e registra quem fechou e quando.

## Expirada

Notificação pendente com mais de 30 dias. Fica escondida da leitura padrão e continua no arquivo.

## Id da notificação

Identificador curto de uma notificação, como `n-3f9a`. Serve para fechar a notificação certa.


## Arquivar

Mover uma notificação fechada há mais de 30 dias do arquivo ativo para o arquivo de notificações, com `archive_notifications`. A linha segue idêntica e nunca sai do vault.

## Arquivo de notificações

Arquivo `00_Inbox/notificacoes-arquivo.md`. Recebe só as notificações arquivadas e só aceita anexo. Nenhuma ferramenta o lê, e a busca do Worker o exclui.

## Catálogo

Lista das notas indexáveis do vault, com título, tipo, tags, data, confiança e resumo. A fonte é o `customMetadata` de cada objeto no R2.

## Manifest

Visão do catálogo em Markdown, em `00_META/manifests/`. O agente lê o manifest para achar nota. Só o Worker grava o manifest.

## Shard

Arquivo do manifest que guarda as linhas de um tipo de nota, em `by_type/`. Um tipo grande se divide por semestre.

## Regeneração

Recálculo dos shards e do `INDEX.md` a partir das notas que mudaram. A regeneração não faz commit quando o resultado é igual ao arquivo atual.

## Push externo

Push no vault que o `create_note` não fez, como um commit manual ou do pipeline local. Só o push externo dispara a regeneração com efeito.

## Reparo

Regeneração completa de um tipo (ou de todos) a partir do catálogo do R2, pela rota `POST /repair/manifests`. O reparo corrige a deriva que a regeneração incremental deixa. Um segundo reparo seguido não faz commit.

## Edição de manutenção

Mudança no corpo ou no frontmatter de uma nota `active` que não altera nenhum fato. Cobre link, `## Conexões`, `aliases` e erro de digitação. Ela difere de uma Atualização.

## Atualização

Seção `### [AAAA-MM-DD] Atualização` no fim de uma nota perene. Traz um fato novo e a fonte dele. Um fato novo nunca entra por Edição de manutenção.

## Link pendente

Link `[[Alvo]]` cujo alvo não tem nota no vault. O `create_note` rejeita o link pendente em nota nova. O `sb doctor` marca o link pendente como ERROR em nota criada há até 7 dias. Em nota mais velha, só o avisa.

## Conexão

Item de `## Conexões` no molde `- [[Alvo]]: por que se relaciona`. O texto depois de `:` é o contexto da relação.

## Alias

Nome alternativo de uma nota, no campo `aliases` do frontmatter. O alias não resolve um link: `[[Alias]]` continua pendente. Ele serve ao autocompletar e à reescrita para `[[Stem|Alias]]`.

## Backfill de conexões

Passo que escreve o contexto dos itens de `## Conexões` sem texto, em lotes e com revisão humana. O item sem contexto achado fica pendente. O link nunca sai.

## Conexão pendente

Item de `## Conexões` que o backfill não conseguiu preencher com contexto. O item continua `- [[Alvo]]` e o link nunca sai. O `bare-connection` lista só as conexões pendentes depois do backfill. Não confunda com Link pendente, que não tem nota alvo.

## Lote

Grupo de até 25 notas que uma execução do backfill edita. Cada lote revisado vira 1 commit `chore(vault):`, com a contagem de `bare-connection` antes e depois.

## Teste de orçamento

Teste do `create_note` que conta as chamadas da validação de links no caso comum. O limite é 0 `fetch` extra e no máximo `L × P` chamadas `R2.head`. O teste bloqueia o CI do `brain-mcp`.
