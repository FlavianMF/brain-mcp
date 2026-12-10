# Bases piloto — Migração Notion → Obsidian (FIT - Flex)

**O que é:** o esqueleto das três bases do piloto, pronto para copiar para o vault e testar por uma semana, com o Notion só como leitura.

**Requisito:** Obsidian 1.9+ para tabela/cartões, **1.14+ para o Kanban** nativo. Ative o plugin core **Bases** em Settings → Core plugins.

## Arquivos

| Arquivo | O que mostra |
|---|---|
| `Projetos.base` | Todos os projetos da pasta `Projetos/` — tabela agrupada por status, Kanban por status, cartões |
| `Tarefas-FIT-Flex.base` | Só as tarefas do FIT - Flex — tabela geral, Kanban da semana, Kanban do mês, tabela de atrasadas |
| `CRM.base` | Todas as pessoas da pasta `Pessoas/` — tabela agrupada por relação, cartões |

## Como instalar (5 minutos)

1. No vault, crie as pastas `Projetos/`, `Tarefas/` e `Pessoas/` na raiz (se já existirem, use as existentes).
2. Copie os três arquivos `.base` para a raiz do vault (ou para uma pasta `Bases/` — o filtro é por pasta das notas, não pela localização do `.base`).
3. Copie as notas de `exemplos/` para as pastas correspondentes:
   - `exemplos/Projetos/` → `Projetos/` (FIT - Flex, Mestrado)
   - `exemplos/Tarefas/` → `Tarefas/` (2 tarefas do FIT - Flex + 1 do Mestrado, de exemplo)
   - `exemplos/Pessoas/` → `Pessoas/` (Belissa, Elenilda)
4. Abra cada `.base` no Obsidian. Se aparecer vazio, confira se as pastas têm exatamente esses nomes e se o Bases está ativado.

## O que testar na semana

- [ ] A tabela de Projetos mostra FIT - Flex e Mestrado, agrupados por Active.
- [ ] A base Tarefas-FIT-Flex mostra **só** as 2 tarefas do FIT - Flex — a resenha MB249 (projeto Mestrado) não deve aparecer nela.
- [ ] Arrastar um cartão no Kanban da semana muda o `status` no frontmatter da nota.
- [ ] Editar uma célula na tabela (ex.: mudar `due`) escreve de volta na nota.
- [ ] No iPhone, abrir o Kanban e mover um cartão segurando-o.

## Campos-padrão (não invente outros no piloto)

Projeto: `status` (Active / Paused / Ideia / Archived), `area`.
Tarefa: `status` (A Fazer / Iniciado / Finalizado / Backlog), `due` (AAAA-MM-DD), `tipo`, `projeto: "[[Nome do Projeto]]"`.
Pessoa: `relacao` (Família / Amigos / Work), `aniversario` (AAAA-MM-DD).

## Atenção: dois filtros de data para conferir

As views **Kanban da semana** e **Kanban do mês** usam filtros de data (`due >= today()` e `due < today() + "7 days"` / `"1 month"`). A sintaxe de duração (`now() - "1 week"`, `due < today()`) é documentada, mas a soma de duração numa data pode variar por versão. Se o Obsidian reclamar dessas duas views, apague só o bloco `filters:` delas e use a tabela geral ordenada por vencimento — o resto continua funcionando. A view **Atrasadas** usa só `due < today()`, que é o padrão documentado.

## O que NÃO fazer no piloto

- Não migre os outros 60+ projetos ainda.
- Não apague nada do Notion.
- Não crie pastas `Projetos/` dentro de `40_Projects/` — as bases filtram pela pasta raiz `Projetos/`, separada dos projetos de software do vault (`40_Projects/`).
- Depois de testar, regenere o índice do vault na sua máquina (`python3 /home/flv/projetos_router/atualizar_index.py`).

## Próximo passo se o piloto passar

Migrar projeto a projeto a partir do export do Notion, reconstruindo `projeto: "[[...]]"` em cada tarefa (o export perde as relações). CRM por último.
