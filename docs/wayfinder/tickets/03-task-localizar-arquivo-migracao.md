---
title: Localizar o arquivo da migração Notion no workspace
type: task
mode: HITL
status: resolved
assignee: unassigned
blocked_by: []
---

## Question

Onde está `workspace/your_files/migracao-notion-obsidian-2026-12-10.md`?
O arquivo não existe no disco local (busca em 2026-12-10). A hipótese é o workspace do Meta Muse.

## Tarefa

1. Peça ao usuário a origem do arquivo.
2. Compare o conteúdo com `40_Projects/obsidian_vault.md:18-22`.
3. Registre o que só existe no arquivo. Esse conteúdo entra no corpo de `40_Projects/notion-obsidian-migration.md` na fase 4.

## Aceite

A resolução lista o conteúdo exclusivo do arquivo, ou diz que não há conteúdo exclusivo.

## Resolução

**Origem:** o arquivo está em `docs/assets/migracao-notion-obsidian-2026-12-10.md` (149 linhas), fornecido pelo usuário em 2026-12-10.

**Comparação:** `40_Projects/obsidian_vault.md:18-22` resume quase toda a decisão, a arquitetura e a seção do Brain MCP. O arquivo é a versão completa. O trecho do vault diz que a nota completa fica em `workspace/your_files/`.

**Conteúdo exclusivo do arquivo** (entra no corpo de `40_Projects/notion-obsidian-migration.md` na fase 4):

- Projetos ativos em 09/12/2026: Casal B&F, Especialização em Ensino [BEL], Estudar Inglês, FIT - Flex, Ford Fiesta 2006, Library, Mestrado, Mini Duplex, New Physical, OutletPROMO, Palestras, Plataforma Financeira.
- Tarefa de exemplo: "Avisar gestão FIT sobre datas do encerramento da residência PNAT", 10/12/2026, A Fazer, tipo 🛠 Trabalho.
- Seções da página FIT - Flex: Week Kaban, Active Fronts, Month Kaban, Projetos, Projetos FIT, Links (SharePoint PNAAT Design Thinking, Tickets FIT).
- CRM: valores de `relacao` (Família/Amigos/Work) e a decisão pendente de unificar os dois CRMs do Notion ou manter ambos.
- Jira do FIT: o vault espelha e liga issues, sem copiar.
- Tabela de mapeamento completa, com a base embutida na nota do projeto e a regra "bases de notas não precisam de base".
- Os três blocos de frontmatter YAML (projeto, tarefa, pessoa).
- Detalhes do Bases nativo: plugin core gratuito, desktop e mobile, exporta CSV, fórmula de dias até o vencimento.
- Telefone: funções do Marvis (Kanban, Timeline, Calendário, Tabela), arrastar cartão no Kanban for Professionals, e as quatro opções de sync (iCloud, Obsidian Sync, Git via Working Copy, Syncthing sem suporte oficial no iOS).
- Seção "O que reproduz": estimativa de 80–90% do uso diário, Notion Bases exige Obsidian 1.8.7+, e a lista do que não reproduz (automações, fórmulas complexas).
- Ordem de migração depois do piloto: Mestrado, OutletPROMO, Palestras, CRM por último.
- Plano em 3 passos, com o fallback Vikunja no Poco X3.
- Brain MCP: URL do servidor, versão v0.1.0, fluxo planejado de `create_note` (intenção → PRD → RFC → plano de fases → nota de conclusão → playbook), e os limites sem edição de frontmatter e sem criação de `.base`.
- Seção "Economia de tokens": leitura manifest-first, amostra de 5–10 notas por lote, um resumo por lote, com referência ao RFC-001 e ao PRD-004.
- Seção "Fontes", incluindo o resumo das regras de `vault_rules`.
