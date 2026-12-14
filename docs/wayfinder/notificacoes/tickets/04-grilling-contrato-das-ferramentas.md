---
title: Contrato de notify, list_notifications e ack_notification
type: grilling
mode: HITL
status: resolved
assignee: claude (sessão wayfinder 2026-12-12)
blocked_by: []
---

## Question

Como `notify`, `list_notifications` e `ack_notification` funcionam sem quebrar a regra de que o Worker só anexa ao vault?

- O `notify` grava em `00_Inbox/notificacoes.md` (decidido no ticket "Onde as notificações moram"). Quais campos ele recebe e quais erros devolve?
- Marcar `- [x]` altera uma linha existente. Isso é uma edição, não um anexo. A regra abre uma exceção ou o `ack` anexa uma linha nova de confirmação?
- O `list_notifications` filtra por tema, por estado ou pelos dois?
- O `ack_notification` usa `idempotency_key`, como o `create_note`?
- Duas sessões fazem `ack` ao mesmo tempo. Como o commit evita conflito?

## Aceite

A resolução traz entrada, saída e erros de cada ferramenta, no molde da Parte B da spec 03. A resolução cobre as três ferramentas.

## Resolução

Decidido com Flavian em 2026-12-12. Base: `src/github.ts` (`appendToFile`), Parte B da spec 03 e o ticket "Formato e ciclo de vida da notificação".

### Exceção à premissa "o Worker só anexa"

O `ack` edita uma linha existente. A exceção é estreita:

- Vale só para `00_Inbox/notificacoes.md`.
- O Worker troca `[ ]` por `[x]` e acrescenta o sufixo `✓ data origem` antes do block id. Ele nunca altera outra linha.
- A exceção redecide a premissa do mapa por escolha explícita de Flavian. Ela protege o conteúdo das notas, e a regra 5 já não vale neste arquivo.

### `notify`

```ts
notify({
  tema: string,      // slug [A-Za-z0-9._-]+
  resumo: string,    // uma linha, até 300 caracteres
  nota: string,      // título da nota, sem colchetes
  origem: string,    // agente/projeto
})
→ { status: "created" | "replayed", id: string, linha: string, commit: string }
```

| `code` | Causa |
|---|---|
| `invalid_input` | campo ausente, formato do tema, `resumo` com quebra de linha ou acima de 300 caracteres |
| `secret_detected` | varredura de segredo no `resumo` |
| `inbox_missing` | `00_Inbox/notificacoes.md` não existe |
| `conflict` | 3 tentativas esgotadas |

- O Worker grava a linha com `appendToFile`, gera o block id e usa a data do Worker.
- O Worker não valida se a `nota` existe, porque não tem resolvedor de título. O `sb doctor` avisa de wikilink quebrado.
- **Repetição:** se já existe uma linha pendente com o mesmo `tema`, `origem`, `resumo` e `nota`, o Worker devolve `replayed` com o `id` dela e não grava. Não há `idempotency_key` nem KV.

### `ack_notification`

```ts
ack_notification({ id: string, origem: string })   // id = "n-3f9a"
→ { status: "closed" | "already_closed", id, closed_at, closed_by, commit? }
```

| `code` | Causa |
|---|---|
| `not_found` | nenhuma linha com esse id |
| `inbox_missing` | o arquivo não existe |
| `conflict` | 3 tentativas esgotadas |

- Fechar uma notificação já fechada devolve `already_closed` com os dados do primeiro fechamento. Não há commit nem `idempotency_key`.

### `list_notifications`

```ts
list_notifications({
  temas?: string[],                            // sem valor: todos os temas
  estado?: "pendente" | "fechada" | "todas",   // padrão "pendente"
  include_expired?: boolean,                   // padrão false
  limit?: number,                              // padrão 50, máximo 200
})
→ { notificacoes: [{ id, data, tema, origem, resumo, nota, estado, expirada, fechada_em?, fechada_por? }], total, ocultas_por_expiracao }
```

- A ordem vai da mais nova para a mais antiga.
- `ocultas_por_expiracao` conta as notificações pendentes com mais de 30 dias que o filtro escondeu.
- Erros: `invalid_input` e `inbox_missing`. A ferramenta só lê.

### Concorrência

- O Worker lê o arquivo e grava com a `sha` anterior, como o `appendToFile`.
- Em 409 ou 422, ele relê, procura o block id de novo e repete, até 3 vezes. Depois devolve `conflict`.
- Se a releitura mostra a linha já fechada, o `ack` devolve `already_closed`.
- `notify` e `ack` disputam o mesmo arquivo e usam a mesma regra de tentativa.
