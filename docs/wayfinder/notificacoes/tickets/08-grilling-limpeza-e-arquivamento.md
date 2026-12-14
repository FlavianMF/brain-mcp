---
title: Limpeza e arquivamento de notificações fechadas ou expiradas
type: grilling
mode: HITL
status: resolved
assignee: claude (sessão wayfinder 2026-12-14)
blocked_by: []
---

## Question

O que acontece com as linhas fechadas ou expiradas de `00_Inbox/notificacoes.md` ao longo do tempo?

- O arquivo cresce sem limite? Cada `list_notifications` e cada `ack_notification` lê o arquivo inteiro.
- O ticket "Formato e ciclo de vida da notificação" diz que a linha nunca sai do arquivo, por causa da regra 4. O ticket "Onde as notificações moram" tirou este arquivo da regra 5. A regra 4 ainda vale?
- Se a limpeza existe, quem a roda: uma ferramenta nova, um script do pipeline do vault ou uma pessoa?
- Se a limpeza existe, para onde vão as linhas: um arquivo de arquivo, como `00_Inbox/notificacoes-arquivo.md`, ou nenhum lugar?

## Aceite

A resolução diz se a spec inclui limpeza. Se incluir, traz o mecanismo, o gatilho e o destino das linhas. Se não incluir, traz o limite de tamanho que reabre a questão.

## Resolução

Decidido com Flavian em 2026-12-14. Base: os tickets "Formato e ciclo de vida da notificação", "Contrato de notify, list_notifications e ack_notification" e "Plano de fases e o PR de cada fase".

### Decisão

A spec inclui limpeza. Uma quarta ferramenta, `archive_notifications`, move linhas fechadas para `00_Inbox/notificacoes-arquivo.md`. A ferramenta nunca apaga uma linha.

### Regras

- **Quais linhas:** só linhas `- [x]` cujo `✓ data` tem mais de `dias` dias (padrão 30). Uma pendente expirada fica no arquivo ativo, escondida por padrão. Ninguém a tratou, então ela não sai da vista de quem usa `include_expired`.
- **Gatilho:** só chamada manual. Não existe gatilho automático, Cron Trigger nem arquivamento dentro do `notify`.
- **Destino:** `00_Inbox/notificacoes-arquivo.md`, um arquivo único, só de anexo. Tem o mesmo frontmatter do arquivo ativo (`title`, `type: inbox`, `tags`, `created`). Um commit manual o cria, como o arquivo ativo. O Worker nunca o cria.
- **Conteúdo movido:** a linha segue idêntica, com o sufixo `✓ data origem` e o block id.
- **Leitura:** nenhuma ferramenta lê o arquivo de arquivo. A busca do Worker o exclui, como exclui o arquivo ativo.
- **Regras do vault:** as regras 4 e 5 não valem para os dois arquivos. A regra 10 e a linha 17 do `CLAUDE.md` nomeiam os dois.

### Ordem de gravação

Não existe transação entre dois arquivos. A ferramenta grava assim:

1. Lê o arquivo ativo e escolhe as linhas elegíveis.
2. Lê o arquivo de arquivo e descarta os ids que já estão lá.
3. Anexa as linhas restantes ao arquivo de arquivo.
4. Remove do arquivo ativo todas as linhas elegíveis, com a `sha` lida no passo 1.

Se o passo 4 falhar, a linha existe nos dois arquivos. A chamada seguinte vê o id no arquivo de arquivo, pula o passo 3 e conclui o passo 4. A ferramenta nunca perde uma linha.

### Contrato

```ts
archive_notifications({
  dias?: number,      // padrão 30, mínimo 1
  dry_run?: boolean   // padrão false
})
→ { movidas: number, ja_no_arquivo: number, restantes: number, ids: string[], dry_run: boolean }
```

- `movidas` conta as linhas anexadas ao arquivo de arquivo. `ja_no_arquivo` conta as linhas que só saíram do arquivo ativo. `restantes` conta as notificações que ficaram no arquivo ativo.
- Com `dry_run: true`, a ferramenta devolve os mesmos números e as mesmas `ids`, e não faz commit.
- A ferramenta é idempotente: uma segunda chamada devolve `movidas: 0` e `ids: []`.
- Erros: `inbox_missing` (arquivo ativo ausente), `archive_missing` (arquivo de arquivo ausente) e `conflict` (3 tentativas com `sha` esgotadas, como no `notify`).
- A exceção à premissa "o Worker só anexa" cresce: a ferramenta remove linhas de `notificacoes.md`, mas só linhas `- [x]` com mais de `dias` dias, e nunca edita outra linha.

### Aviso em `list_notifications`

`list_notifications` ganha dois campos na resposta:

- `linhas_ativas`: número de linhas de notificação no arquivo ativo, abertas e fechadas.
- `arquivar_sugerido`: `true` quando `linhas_ativas` chega a 200.

O limite de 200 linhas vale cerca de 50 KB. Ele fica longe do teto de 1 MB da API de contents do GitHub. O agente que vir `arquivar_sugerido: true` avisa Flavian, e Flavian decide quando chamar a ferramenta.

### Efeito nos tickets anteriores

- **Plano de fases:** a fase 1 exclui os dois arquivos da busca (`src/vault.ts` e `scripts/bulk-sync.mjs`). A fase 2 entrega quatro ferramentas, e a lista passa de seis para dez. A fase 3 cria os dois arquivos no mesmo commit do vault.
- **Casos de aceite novos:** o caso 7 roda `archive_notifications` com `dry_run: true` depois da fase 3 e confirma que a chamada não faz commit. O caso 8 roda `archive_notifications` com o arquivo de arquivo ausente e devolve `archive_missing`. O caso 8 roda antes de o commit criar o arquivo. O caso de idade e a ordem de gravação ficam nos testes unitários da fase 2, com um `dias` pequeno.
- **Ticket "Formato e ciclo de vida":** a frase "a linha nunca sai do arquivo" vale agora para o ciclo de leitura. A linha sai do arquivo ativo só por `archive_notifications`, e nunca sai do vault.
- **Texto da regra 10:** a spec acrescenta `archive_notifications` à lista de ferramentas e `notificacoes-arquivo.md` à linha 17. Os agentes só chamam `archive_notifications` quando Flavian pede.

### Glossário

`GLOSSARY.md` ganhou: Arquivar, Arquivo de notificações.
