# Migração Notion → Obsidian — projeto no vault

**Data:** 2026-12-10
**Decisão:** base mestre única = Second Brain vault (Obsidian). Notion vira leitura durante o piloto, depois arquivo.
**Piloto:** FIT - Flex, 1 semana. Critério de sucesso: uma tarefa muda de status num lugar só e aparece atualizada no outro sem copiar-e-colar. Se não acontecer, a migração para.

## Contexto no Notion hoje

- **My Projects:** 60+ projetos. Cada um tem só nome, status (Active / Paused / Ideia / Archived) e as tarefas ligadas. Projetos ativos em 09/12/2026: Casal B&F, Especialização em Ensino [BEL], Estudar Inglês, FIT - Flex, Ford Fiesta 2006, Library, Mestrado, Mini Duplex, New Physical, OutletPROMO, Palestras, Plataforma Financeira.
- **Full Tasks:** tarefas com data, status (A Fazer / Iniciado / Finalizado / Backlog), tipo (ex.: 🛠 Trabalho) e relação com o projeto. Ex.: "Avisar gestão FIT sobre datas do encerramento da residência PNAT", 10/12/2026, A Fazer, ligada ao FIT - Flex.
- **FIT - Flex:** projeto Active, 60+ tarefas ligadas. Seções na página: Week Kaban, Active Fronts, Month Kaban, Projetos, Projetos FIT, Links (SharePoint PNAAT Design Thinking, Tickets FIT).
- **CRM:** 7 pessoas no Notion principal (nome, aniversário, relação Família/Amigos/Work). Belissa e João Pedro estão no CRM do vault, mas em nenhum CRM do Notion ainda. Decisão pendente: unificar os dois CRMs do Notion ou manter ambos, e como dividir CRM entre Notion e vault.
- **Jira do FIT:** fora do escopo da migração. Jira continua sendo a fonte da verdade do trabalho FIT; o Notion/Obsidian é a visão pessoal do Flavian, espelhando/ligando issues, não copiando.

## Arquitetura no Obsidian

Princípio: pasta é banco, nota é linha, frontmatter é coluna, arquivo `.base` é view. Não há segundo banco — a view lê e escreve o próprio vault.

| Notion | Obsidian |
|---|---|
| My Projects (banco) | Pasta `Projetos/`, uma nota por projeto |
| Full Tasks (banco) | Pasta `Tarefas/`, uma nota por tarefa |
| CRM (banco) | Pasta `Pessoas/`, uma nota por pessoa |
| Relação projeto ↔ tarefa | Propriedade link `projeto: "[[FIT - Flex]]"` no frontmatter da tarefa |
| Tabela / Kanban / Calendário | Bases nativo (`.base`): tabela, cartões, lista, Kanban |
| Week Kanban / Month Kanban (FIT - Flex) | Duas views da mesma base de tarefas, filtradas por projeto + `due` na semana / no mês, agrupadas por `status` |
| Página do projeto com suas tarefas | Base embutida na nota do projeto, filtrada por `projeto = [[FIT - Flex]]` |
| Bases de notas | Não precisam de base: no Obsidian, nota já é nota (pasta + tag + link) |

### Frontmatter padrão

Projeto (`Projetos/FIT - Flex.md`):
```yaml
---
title: FIT - Flex
type: project
status: Active
area: FIT
---
```

Tarefa (`Tarefas/Avisar gestão FIT sobre datas do encerramento da residência PNAT.md`):
```yaml
---
title: Avisar gestão FIT sobre datas do encerramento da residência PNAT
type: task
status: A Fazer
due: 2026-12-10
tipo: Trabalho
projeto: "[[FIT - Flex]]"
---
```

Pessoa (`Pessoas/Belissa.md`):
```yaml
---
title: Belissa
type: person
aniversario: 2026-01-01
relacao: Família
---
```

### Bases nativo (a partir do Obsidian 1.9; Kanban na 1.14)

- Core plugin, gratuito, funciona em desktop e mobile.
- Uma base é uma consulta salva sobre o vault: filtra por tag, pasta, propriedade, link ou data; mostra o resultado em uma ou mais views.
- Fórmulas adicionam colunas calculadas, como dias até o vencimento.
- Editar uma célula na view escreve o valor de volta nas propriedades da nota.
- Exporta qualquer view como CSV.

### Visualização no telefone

- App Obsidian no iOS é gratuito e roda plugins da comunidade.
- Plugins mais amigáveis no celular: **Marvis** (Kanban, Timeline, Calendário, Tabela; declara funcionar em iOS/Android) e **Kanban for Professionals** (quadro/tabela/lista; no celular, segurar o cartão permite arrastar).
- O plugin **Projects** também funciona, mas a interface é mais pensada para desktop.
- Pré-requisito: o vault precisa chegar ao telefone por **um** método de sync só — nunca dois no mesmo vault.
  - iCloud Drive (grátis, se computador for Mac): vault em `iCloud Drive/Obsidian/[nome]`, no iPhone criar com "Store in iCloud".
  - Obsidian Sync (pago, US$ 4–8/mês): oficial, criptografado, multiplataforma, sincroniza configurações e histórico.
  - Git via Working Copy: grátis, mas commit/push manuais.
  - Syncthing: sem suporte oficial no iOS.

## O que reproduz bem e o que não reproduz 1:1

**Reproduz bem (~80–90% do uso diário):** projetos, tarefas, status, datas, tipos, filtros, tabela, Kanban, navegação projeto → suas tarefas.

**Lacuna do Bases nativo:** não tem relação, lookup e rollup como o Notion (ex.: somar na nota do projeto quantas tarefas estão finalizadas). Opção: plugin da comunidade **Notion Bases**, que promete relação, lookup e rollup sobre frontmatter, em desktop e mobile, pedindo Obsidian 1.8.7+.

**Não reproduz:** colaboração em tempo real, permissões por pessoa, automações nativas do Notion, fórmulas muito complexas. Para uso individual do Flavian, pesa pouco.

## Risco da migração

Exportar do Notion perde as relações: projetos ligados a tarefas exportam como duas tabelas separadas e a conexão se perde. É preciso reconstruir o `projeto: [[...]]` em cada tarefa — por isso o piloto é com um projeto só, antes de migrar o resto projeto a projeto (Mestrado, OutletPROMO, Palestras), com o CRM por último, quando o modelo de pessoa única estiver definido.

## Plano

1. Semana 1 — piloto dentro do Obsidian, sem migrar nada: instalar Marvis ou Kanban for Professionals; criar bases de Projetos e Tarefas; espelhar só o FIT - Flex; Notion só como leitura.
2. Decisão ao fim da semana 1: se bastar, Notion vira arquivo (exportar My Projects e Full Tasks para o vault). Se faltar algo, avaliar Vikunja no Poco X3 como quadro de tarefas (com script de sincronização, senão vira terceira base).
3. Semana 2 em diante: migrar projeto a projeto, nunca tudo de uma vez.

## Como deixar isso mais rápido e otimizado no Brain MCP

### Estado atual do Brain MCP (2026-12-10, verificado)

Servidor: https://flavianmf-brain-mcp.vercel.app/mcp, v0.1.0. Seis ferramentas: `vault_rules`, `search_notes`, `read_note`, `list_notes`, `capture_inbox`, `append_to_note`. **Não há `create_note`** — é o objetivo já registrado em 09/12/2026 no projeto `brain-mcp` (planejar no fluxo do vault: intenção → PRD → RFC → plano de fases → nota de conclusão → playbook, com validação do schema de frontmatter, sem sobrescrever notas existentes, e regeneração do `index.md`).

Limites que tornam a migração lenta pelo MCP hoje:
- Uma nota por vez, uma chamada por vez: `read_note` lê uma nota, `append_to_note` anexa a uma nota, `capture_inbox` aceita 1 linha de até 2000 caracteres, `append_to_note` aceita fato de até 6000 caracteres.
- Sem escrita em lote, sem criação de arquivo, sem edição de frontmatter, sem criação de `.base`.
- `list_notes` só lista por prefixo de pasta, sem filtro por `type`, `status` ou `projeto`.
- `search_notes` devolve no máximo 20 resultados, sem filtro estruturado.
- Cada invocação do cliente abre uma sessão nova e não retenta — falha no meio deixa estado incerto e exige releitura antes de tentar de novo.
- O índice (`index.md`) é regenerado por script na máquina do Flavian (`python3 /home/flv/projetos_router/atualizar_index.py`), não pelo MCP.

Consequência prática: migrar 60+ projetos + 60+ tarefas do FIT - Flex + CRM nota a nota pelo MCP seriam centenas de chamadas HTTP, com muito token e muito risco de erro parcial. Não é o caminho rápido.

### Caminho rápido recomendado: gerar em lote fora do MCP, usar o MCP para orquestrar e verificar

1. **Ler em lote do Notion** via API/MCP do Notion: consultar My Projects e Full Tasks com paginação, exportando nome, status, data, tipo e relação projeto ↔ tarefa como JSON/CSV — uma leitura, não uma por linha.
2. **Transformar localmente** (script na máquina do Flavian ou no Poco X3): gerar os arquivos `.md` com frontmatter completo conforme `00_META/Frontmatter-Schema.md` (`title`, `type`, `tags`, `created`, `confidence: low`, `provenance`), nome do arquivo igual ao título, um conceito por nota, links `[[...]]` na primeira ocorrência, e cada nota nova entrando em pelo menos um MOC.
3. **Validar antes de escrever:** rodar o validador de schema do vault (`sb doctor` / `vault_sync.py`) em modo dry-run: frontmatter inválido, título duplicado, link quebrado e relação para projeto inexistente travam o lote antes de qualquer escrita.
4. **Escrever em lote + regenerar índice + commit git** no mesmo passo, com relatório de quantas notas foram criadas e quais relações ficaram órfãs.
5. **Usar o Brain MCP só para o que ele faz bem:** `vault_rules` antes de escrever, `search_notes` para conferir se a nota já existe (evitar duplicata), `read_note` para amostras de verificação, `capture_inbox` para registrar a decisão/projeto, `append_to_note` para enriquecer notas de projeto existentes.
6. **Gerar as `.base` por script também:** os arquivos `.base` são YAML pequeno — dá para gerar Projetos, Tarefas FIT - Flex e CRM a partir do mesmo schema, em vez de montar cada view à mão no app.

### Ferramentas novas propostas para o Brain MCP (em ordem de valor)

1. `create_note` (já planejado): criar uma nota com frontmatter validado, sem sobrescrever existente; recusar se o título já existir.
2. `create_notes_bulk` / `import_notes`: receber um lote de notas, validar todas antes de escrever qualquer uma, escrever atomicamente e devolver relatório (criadas / recusadas / motivo). É a ferramenta que realmente destrava a migração.
3. `validate_frontmatter`: validar um frontmatter contra o schema sem escrever nada — permite dry-run.
4. `search_notes` com filtros estruturados: `type`, `status`, `tag`, `project`, `inFolder` — para achar "todas as tarefas do FIT - Flex com status A Fazer" sem ler nota por nota.
5. `create_base`: criar/atualizar um arquivo `.base` a partir de filtros + views declarados.
6. `get_manifest` / leitura do `index.md`: dar ao agente a visão estática do vault sem precisar listar tudo — economia de tokens alinhada ao RFC-001 (orçamento de tokens) e ao PRD-004 do Second Brain.
7. Idempotência: aceitar um `idempotency_key` nas escritas em lote, para retentativa segura depois de timeout sem duplicar notas.

### Economia de tokens (alinhado ao trabalho existente do vault)

- Leitura manifest-first: consultar `00_META/manifests/` / `index.md` antes de `search_notes` ou `read_note`.
- Amostragem na verificação: conferir 5–10 notas por lote, não todas.
- Um lote = um resumo: registrar no `log.md` e na nota do projeto quantas notas foram criadas, não o conteúdo de cada uma.

## Fontes

- Relatório comparativo de alternativas open-source ao Notion (09/12/2026): `workspace/your_files/alternativas-open-source-notion.md`
- Notion My Projects / Full Tasks / FIT - Flex: levantamento de 09/12/2026 via MCP do Notion.
- Obsidian Bases: plugin core, views tabela/cartões/lista/Kanban/mapa, fórmulas, edição na view.
- Brain MCP: `~/workspace/custom-connectors/custom.brain-mcp/CONNECTOR.md`; ferramentas verificadas em 09/12/2026; `create_note` pendente (projeto `brain-mcp`, `40_Projects/brain-mcp.md`).
- Governança do vault: `vault_rules` (CLAUDE.md), lida em 10/12/2026 — Permanent Notes imutáveis, conflitos registrados e não decididos sozinhos, nada apagado fora de `outputs/`, inbox nunca editado exceto marcar como feito, nota nova com frontmatter completo e `confidence: low`, índice regenerado na máquina do Flavian.
