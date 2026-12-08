# Escopo

## Objetivo

Dar a qualquer agente acesso ao second brain como servidor MCP, sem depender do WSL local.

## Hoje

- O vault vive em `~/obsidian_vault` (repo git, notas em Markdown).
- O CLI `sb` busca (`sb search`, BM25 em SQLite FTS5) e enfileira candidatos.
- Só agentes locais usam o `sb`.

## Ferramentas MCP previstas

| Ferramenta | Equivale a | Acesso |
|---|---|---|
| `search` | `sb search` | leitura |
| `read_note` | Read de uma nota | leitura |
| `list_notes` | manifests por tipo | leitura |
| `add_candidate` | `sb candidate add` | escrita (fila) |

## Fora do escopo

- Editar notas perenes de forma remota.
- Rodar `sb consolidate` ou `sb garden` no Cloudflare.

## Decisões abertas

Veja `docs/plano.md`, seção "Decisões abertas".
