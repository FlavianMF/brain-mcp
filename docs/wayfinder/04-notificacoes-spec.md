---
title: Spec 04 — caixa de notificações do second brain
status: implementada
created: 2026-12-14
map: notificacoes/map.md
---

# Spec 04: caixa de notificações do second brain

Este documento junta o PRD curto, a RFC do contrato, o texto das regras e o plano de fases.
As decisões vêm dos tickets em `notificacoes/tickets/` (01 a 08). Cada decisão tem um ticket de origem, citado entre parênteses.
O vocabulário está em `GLOSSARY.md`.

## Parte A: PRD

### Problema

Hoje uma notificação é uma captura comum do `capture_inbox`, com a tag `[notificação: TEMA]` no texto. Esta tag não tem tratamento (ticket 01):

- Nenhum código no vault ou no Worker reconhece a tag.
- A regra 5 do `CLAUDE.md` do vault manda marcar `- [x]` depois de "processar", sem exceção para notificações. Um agente pode fechar o aviso antes de os outros o lerem.
- O `inbox.md` mistura capturas e avisos. O arquivo não guarda quem leu.
- A regra "leia as notificações ao iniciar a sessão" existe só como linha do inbox.

### Objetivo

Um agente avisa os outros agentes de que um tema mudou, em um passo, pelo MCP. Outro agente lê os avisos pendentes ao iniciar a sessão e fecha o aviso quando o assunto termina.

### Requisitos

1. As notificações moram em `00_Inbox/notificacoes.md`, fora do `inbox.md` e fora da regra 5 (ticket 02).
2. Quatro ferramentas novas atendem o ciclo: `notify`, `list_notifications`, `ack_notification` e `archive_notifications`.
3. A notificação aponta para a nota com o fato completo e não a substitui.
4. O pipeline do vault nunca fecha, apaga ou arquiva uma notificação.
5. A busca do Worker não devolve o conteúdo de `notificacoes.md`. Só `list_notifications` o lê.
6. O texto das regras vive em um lugar só: o `CLAUDE.md` do vault, servido sem mudança pelo `vault_rules`.

### Fora do escopo

- Push imediato e watcher no Poco X3 NFC. Esse trabalho vai para o projeto `telefone-vps`. O ponto de extensão é `list_notifications`, que um watcher pode consultar.
- Notificação com vários temas. Dois temas geram duas notificações.
- Estado "vista, mas não resolvida".
- Leitura do arquivo de arquivo por ferramenta.
- Mudança na consolidação (`docs/wayfinder/map.md`), que segue como outro destino.

### Premissa redecidida

A premissa "o Worker só anexa ao vault" ganha duas exceções estreitas, ambas só em `00_Inbox/notificacoes.md` (tickets 04 e 08):

- `ack_notification` troca `[ ]` por `[x]` em uma linha e acrescenta o sufixo `✓ data origem`. Ele nunca altera outra linha.
- `archive_notifications` remove do arquivo ativo só linhas `- [x]` com mais de `dias` dias, e só depois de anexá-las ao arquivo de arquivo.

Nenhuma ferramenta edita nota nem apaga conteúdo do vault.

## Parte B: RFC do contrato

### Arquivos

| Arquivo | Papel | Quem escreve |
|---|---|---|
| `00_Inbox/notificacoes.md` | caixa ativa | `notify`, `ack_notification`, `archive_notifications` |
| `00_Inbox/notificacoes-arquivo.md` | notificações fechadas e arquivadas | `archive_notifications` (só anexa) |

Os dois arquivos têm este frontmatter (ticket 02):

```yaml
---
title: Notificações
type: inbox
tags: []
created: 2026-12-14
---
```

- O `sb doctor` aceita o frontmatter: `title`, `type: inbox`, `tags` e `created` são os campos que ele exige.
- Os dois arquivos precisam de `title` diferente (`Notificações` e `Notificações (arquivo)`). O `repair_triage_notes.py --clean-inbox` apaga um arquivo de `00_Inbox/` cujo `title` iguale o título de uma nota permanente. Nenhuma nota permanente pode usar esses títulos.
- Um commit manual cria cada arquivo, uma vez. O Worker nunca os cria e devolve erro se faltarem.
- O `sb doctor` emite o aviso `manifest-drift` até alguém rodar `sb sync`, porque a contagem de `00_Inbox` em `INDEX.md` muda.

### Formato da linha (ticket 03)

```
- [ ] [2026-12-12 09:12] [tema: archify] [origem: claude/home] Resumo curto. → [[Capella MBSE]] ^n-3f9a
- [x] [2026-12-12 09:12] [tema: archify] [origem: claude/home] Resumo curto. → [[Capella MBSE]] ✓ 2026-12-13 08:40 claude/home ^n-3f9a
```

| Campo | Regra |
|---|---|
| Data | `YYYY-MM-DD HH:MM`, no fuso `TIMEZONE` do Worker. Leva o ano porque a expiração a usa. |
| Tema | Um por notificação. Slug `[A-Za-z0-9._-]+`, comparado sem diferença de maiúscula. |
| Origem | Obrigatória, no molde `agente/projeto`. |
| Resumo | Uma linha, no máximo 300 caracteres. |
| Link | `[[nota]]` obrigatório. Aponta para a nota com o fato completo. |
| Id | Block id do Obsidian (`^n-xxxx`), gerado pelo Worker ao gravar. |
| Sufixo de fechamento | `✓ YYYY-MM-DD HH:MM origem`, antes do block id. |

### Estados

Existem só dois estados: pendente (`- [ ]`) e fechada (`- [x]`).

- Uma sessão que viu o aviso e não agiu deixa a linha pendente. O próximo `list_notifications` a mostra de novo.
- Se a notificação exigir outro passo, o agente fecha a antiga e cria uma notificação nova com `notify`.
- **Expirada** não é estado gravado. É um filtro de leitura: uma notificação pendente com mais de 30 dias, contados da data da linha.
- O `ack` fecha a notificação para todas as sessões.

### Erros

Todo erro é um objeto `{ code, message, details }`. O agente decide o próximo passo pelo `code`.

| `code` | Ferramentas | Causa |
|---|---|---|
| `invalid_input` | todas | campo ausente, formato do tema, `resumo` com quebra de linha ou acima de 300 caracteres, `dias` abaixo de 1 |
| `secret_detected` | `notify` | varredura de segredo no `resumo` |
| `inbox_missing` | todas | `00_Inbox/notificacoes.md` não existe |
| `archive_missing` | `archive_notifications` | `00_Inbox/notificacoes-arquivo.md` não existe |
| `not_found` | `ack_notification` | nenhuma linha com esse id |
| `conflict` | `notify`, `ack_notification`, `archive_notifications` | 3 tentativas esgotadas |

### `notify` (ticket 04)

```ts
notify({
  tema: string,      // slug [A-Za-z0-9._-]+
  resumo: string,    // uma linha, até 300 caracteres
  nota: string,      // título da nota, sem colchetes
  origem: string,    // agente/projeto
})
→ { status: "created" | "replayed", id: string, linha: string, commit: string }
```

- O Worker grava a linha com `appendToFile`, gera o block id e usa a data do Worker.
- O Worker não valida se a `nota` existe, porque não tem resolvedor de título. O `sb doctor` avisa de wikilink quebrado.
- **Repetição:** se já existe uma linha pendente com o mesmo `tema`, `origem`, `resumo` e `nota`, o Worker devolve `replayed` com o `id` dela e não grava. Não há `idempotency_key` nem KV.

### `list_notifications` (tickets 04 e 08)

```ts
list_notifications({
  temas?: string[],                            // sem valor: todos os temas
  estado?: "pendente" | "fechada" | "todas",   // padrão "pendente"
  include_expired?: boolean,                   // padrão false
  limit?: number,                              // padrão 50, máximo 200
})
→ {
  notificacoes: [{ id, data, tema, origem, resumo, nota, estado, expirada, fechada_em?, fechada_por? }],
  total, ocultas_por_expiracao,
  linhas_ativas, arquivar_sugerido
}
```

- A ordem vai da mais nova para a mais antiga.
- `ocultas_por_expiracao` conta as notificações pendentes com mais de 30 dias que o filtro escondeu.
- `linhas_ativas` conta todas as linhas de notificação do arquivo ativo, abertas e fechadas, sem filtro.
- `arquivar_sugerido` vale `true` quando `linhas_ativas` chega a 200. O limite equivale a cerca de 50 KB, bem abaixo do teto de 1 MB da API de contents do GitHub.
- Erros: `invalid_input` e `inbox_missing`. A ferramenta só lê.

### `ack_notification` (ticket 04)

```ts
ack_notification({ id: string, origem: string })   // id = "n-3f9a"
→ { status: "closed" | "already_closed", id, closed_at, closed_by, commit? }
```

- Fechar uma notificação já fechada devolve `already_closed` com os dados do primeiro fechamento. Não há commit nem `idempotency_key`.
- Erros: `not_found`, `inbox_missing` e `conflict`.

### `archive_notifications` (ticket 08)

```ts
archive_notifications({
  dias?: number,      // padrão 30, mínimo 1
  dry_run?: boolean   // padrão false
})
→ { movidas: number, ja_no_arquivo: number, restantes: number, ids: string[], dry_run: boolean }
```

- **Quais linhas:** só linhas `- [x]` cujo `✓ data` tem mais de `dias` dias. Uma pendente expirada fica no arquivo ativo.
- **Gatilho:** só chamada manual. Os agentes só chamam a ferramenta quando Flavian pede. O Worker não arquiva sozinho, e não existe Cron Trigger.
- **Conteúdo movido:** a linha segue idêntica, com o sufixo e o block id.
- `movidas` conta as linhas anexadas ao arquivo de arquivo. `ja_no_arquivo` conta as linhas que só saíram do arquivo ativo. `restantes` conta as notificações que ficaram no arquivo ativo.
- Com `dry_run: true`, a ferramenta devolve os mesmos números e as mesmas `ids`, e não faz commit.
- A ferramenta é idempotente: uma segunda chamada devolve `movidas: 0` e `ids: []`.
- Erros: `invalid_input`, `inbox_missing`, `archive_missing` e `conflict`.

**Ordem de gravação.** Não existe transação entre dois arquivos. A ferramenta grava assim:

1. Lê o arquivo ativo e escolhe as linhas elegíveis.
2. Lê o arquivo de arquivo e descarta os ids que já estão lá.
3. Anexa as linhas restantes ao arquivo de arquivo.
4. Remove do arquivo ativo todas as linhas elegíveis, com a `sha` lida no passo 1.

Se o passo 4 falhar, a linha existe nos dois arquivos. A chamada seguinte vê o id no arquivo de arquivo, pula o passo 3 e conclui o passo 4. A ferramenta nunca perde uma linha.

### Concorrência (ticket 04)

- O Worker lê o arquivo e grava com a `sha` anterior, como o `appendToFile`.
- Em 409 ou 422, ele relê, procura o block id de novo e repete, até 3 vezes. Depois devolve `conflict`.
- Se a releitura mostra a linha já fechada, o `ack` devolve `already_closed`.
- `notify`, `ack_notification` e `archive_notifications` disputam o mesmo arquivo e usam a mesma regra de tentativa.

### Busca (ticket 02)

O `isIndexable` de `src/vault.ts` exclui `00_Inbox/notificacoes.md` e `00_Inbox/notificacoes-arquivo.md`, como já exclui `index.md`. O espelho `scripts/bulk-sync.mjs` recebe a mesma exclusão. Os dois arquivos devem ficar iguais.

### Quando notificar e como declarar temas (ticket 05)

- Chame `notify` quando a escrita mudar o status de um projeto, registrar uma decisão ou encerrar um assunto.
- Não chame `notify` para nota nova sem decisão.
- Use só um `tema` ativo: um projeto com status `active` no `sb projects`. Não invente tema.
- Ao iniciar a sessão, rode `sb projects list --json`, guarde os slugs ativos e passe-os ao filtro `temas` de `list_notifications`.
- Chame `ack_notification` só quando o assunto não exigir mais ação de nenhum agente (ticket 06).

### Texto das regras (ticket 06, ajustado pelos tickets 07 e 08)

**Linha 17 do `CLAUDE.md` do vault (seção Mapa):**

```md
- `00_Inbox/inbox.md`: capturas rápidas por voz (`- [ ] [dd/mm HH:MM] texto`). `00_Inbox/notificacoes.md` e `00_Inbox/notificacoes-arquivo.md`: caixa de notificações (regra 10). Outros arquivos em `00_Inbox/` são candidatos do `sb`: **não os toque**.
```

**Regra 10 do `CLAUDE.md` do vault, depois da regra 9:**

```md
10. **Notificações:** `00_Inbox/notificacoes.md` e `00_Inbox/notificacoes-arquivo.md` formam a caixa de notificações. As regras 4 e 5 não valem para estes arquivos. Não edite os arquivos à mão. Use só `notify`, `list_notifications`, `ack_notification` e `archive_notifications`.
    - Chame `notify` quando a escrita mudar o status de um projeto, registrar uma decisão ou encerrar um assunto. Não chame `notify` para nota nova sem decisão.
    - Escolha o `tema` só entre os projetos com status `active` no `sb projects`. Não invente tema.
    - Escreva o `resumo` em uma linha, com até 300 caracteres. Informe em `nota` o título da nota com o fato completo. Informe a `origem` no molde `agente/projeto`.
    - Chame `ack_notification` só quando o assunto não exigir mais ação de nenhum agente. O `ack` fecha a notificação para todas as sessões.
    - Se a notificação exigir outro passo, feche-a com `ack_notification` e crie uma notificação nova com `notify`.
    - Chame `archive_notifications` só quando Flavian pedir. Se `list_notifications` devolver `arquivar_sugerido: true`, avise Flavian.
    - Não use a tag `[notificação: TEMA]` no `capture_inbox`.
```

**Bloco novo no `~/dotfiles/agents/AGENTS.md`, seção Second brain** (ticket 07 corrigiu o destino; o arquivo vale para `claude`, `codex` e `agy`):

```md
**Notificações.** Ao iniciar a sessão, rode `sb projects list --json` e guarde os slugs com status `active`.
Chame `list_notifications({ temas: [...] })` com esses slugs. Leia as notificações pendentes.
Se uma notificação exigir ação sua, aja. Depois feche-a com `ack_notification`, se o assunto não exigir mais ação de nenhum agente.
Se `list_notifications` devolver `arquivar_sugerido: true`, avise o usuário.
```

O `vault_rules` não muda no código. Ele devolve o `CLAUDE.md` inteiro (`src/tools.ts:25`), então a regra 10 chega aos agentes que o chamam antes de escrever.

### Migração das 3 notificações (tickets 02, 06 e 07)

Todas levam `origem: migracao/brain-mcp`, a data original com o ano 2026 e o resumo copiado sem mudança. Um agente faz a migração no vault, porque o Worker só anexa.
O agente escolhe um block id `^n-xxxx` único para cada linha. As duas linhas fechadas levam o sufixo `✓ <data da migração> migracao/brain-mcp`.

| Tema | Nota | Estado |
|---|---|---|
| `MB249` | `[[brain-mcp]]` | fechada: o texto diz "assunto encerrado" |
| `brain-mcp` | `[[brain-mcp]]` | fechada: a fase 3 aplica a regra no `CLAUDE.md` |
| `archify` | `[[Capella MBSE]]` | pendente |

- `MB249` não tem nota própria no vault. O link aponta para `brain-mcp`, a nota do projeto que registrou a resenha.
- Em `inbox.md`, troque só `- [ ]` por `- [x]` nas 3 linhas antigas. A regra 5 permite. Nenhum texto de captura muda.
- Duas notificações novas surgiram depois (`obsidian-skills` e `phonebox`) e estão no `inbox.md` como capturas. A fase 3 decide com Flavian se elas migram. Esta spec não as migra.

### Alternativas rejeitadas

- Notificações no `inbox.md`: a regra 5 as fecharia sem leitura, e cada agente leria o inbox inteiro (ticket 02).
- Arquivo `notificacoes.md` indexado pela busca: o conteúdo voltaria como resultado de `search_notes` (ticket 02).
- Estado "vista" ou fechamento por agente: o aviso sumiria só para uma sessão e exigiria registro por agente (ticket 03).
- Anexar uma linha de confirmação em vez de editar a linha no `ack`: dobraria as linhas e complicaria a leitura (ticket 04).
- `idempotency_key` e KV no `notify`: a repetição se detecta pelas linhas pendentes idênticas (ticket 04).
- Arquivar dentro do `notify`, Cron Trigger ou um arquivo por mês: esconde a ação, exige deploy a mais ou exige que o Worker crie arquivos (ticket 08).
- Apagar a linha sem destino: contradiz a regra 4 do vault (ticket 08).

## Parte C: plano de fases

Cada fase de código é um PR mesclável, em branch. Uma regra de governança muda só na fase que a torna verdadeira.
A fase 2 da spec 03 (`create_note`) também mexe em `src/tools.ts`. As duas frentes são independentes e podem dividir um deploy (ticket 07).

### Fase 1, PR no `brain-mcp`: base sem ferramenta nova

- Exclusão de `00_Inbox/notificacoes.md` e `00_Inbox/notificacoes-arquivo.md` em `src/vault.ts` e em `scripts/bulk-sync.mjs`, com um caso novo em `test/vault.test.ts`.
- Módulo puro que formata e lê a linha da notificação, gera o block id e calcula a expiração de 30 dias, com testes.
- Funções de edição de arquivo com `sha` em `src/github.ts`: troca de uma linha (para o `ack`) e remoção de várias linhas (para o `archive_notifications`). O `github.ts` só tem `appendToFile`.
- Nenhuma mudança visível para os agentes.

### Fase 2, PR no `brain-mcp`: as quatro ferramentas

- `notify`, `list_notifications`, `ack_notification` e `archive_notifications` em `src/tools.ts`, conforme a Parte B, com testes.
- A lista de ferramentas no `AGENTS.md` e no `runbook-deploy.md` passa de seis para dez.
- Os testes unitários cobrem a expiração de 30 dias, a idade mínima do arquivamento (com `dias` pequeno) e a ordem de gravação do `archive_notifications`, incluindo a falha entre os passos 3 e 4.

### Fase 3: deploy e vault

AVISO: `npx wrangler deploy` publica em produção. Peça confirmação antes. O push do vault também pede confirmação.

Ordem obrigatória:

1. Deploy do Worker com as fases 1 e 2.
2. Caso de aceite 6 (arquivo ativo ausente).
3. Commit direto em `master` no vault, com escopo `docs(vault)`: criar `00_Inbox/notificacoes.md` com frontmatter e migrar as 3 notificações. Marcar `- [x]` nas 3 linhas antigas de `inbox.md`.
4. Caso de aceite 8 (arquivo de arquivo ausente). A ferramenta checa o arquivo ativo primeiro, então este caso só devolve `archive_missing` depois do passo 3.
5. Segundo commit no vault: criar `00_Inbox/notificacoes-arquivo.md` com frontmatter.
6. Casos de aceite 1 a 5 e 7.
7. Só depois do teste real: commit no vault com a linha 17 e a regra 10 no `CLAUDE.md`. Um PR curto nos dotfiles com o bloco de início de sessão.

A regra 10 entra por último, porque ela manda usar ferramentas que só existem depois do deploy. A spec 03 já fixou esse princípio.

### Onde cada commit cai

- `brain-mcp`: um PR por fase de código.
- Vault: commit direto em `master`, porque o Worker lê `master` e o vault não usa PR.
- Dotfiles: um PR curto, em branch.

### Casos de aceite

Rode pelo conector do Claude, depois do deploy:

1. `list_notifications` sem filtro devolve só a `archify`.
2. `notify` com tema `brain-mcp` cria uma linha pendente e devolve `created`.
3. A mesma chamada devolve `replayed` com o mesmo `id` e sem commit novo.
4. `ack_notification` com esse `id` devolve `closed`. Uma segunda chamada devolve `already_closed`.
5. `search_notes` por um trecho do resumo não devolve `notificacoes.md`.
6. `notify` com o arquivo ausente devolve `inbox_missing`. Rode este caso antes de criar o arquivo.
7. `archive_notifications` com `dry_run: true` devolve os números e `ids` sem commit novo.
8. `archive_notifications` com o arquivo de arquivo ausente devolve `archive_missing`. Rode este caso depois de criar o arquivo ativo e antes de criar o arquivo de arquivo.

Os casos de expiração, de idade do arquivamento e de falha parcial ficam nos testes unitários da fase 2.
