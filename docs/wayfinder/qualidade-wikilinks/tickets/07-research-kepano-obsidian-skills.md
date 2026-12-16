---
title: Texto original do kepano/obsidian-skills
type: research
mode: AFK
status: resolved
assignee: flv
blocked_by: []
---

## Question

O que as skills `obsidian-markdown`, `obsidian-cli` e `obsidian-bases` do `kepano/obsidian-skills` dizem sobre wikilinks?

- A leitura anterior falhou: as URLs `raw.githubusercontent` e `github.com/blob` deram 404, então só há resumo de busca. Use `gh api` ou clone o repo para ler o texto original.
- Extraia as regras de link, alias, embed e propriedades. Liste os comandos do `obsidian-cli` para backlinks, órfãos e links não resolvidos.
- Registre a data da leitura e o commit lido. Não decida.

## Resolução

Pesquisa feita em 2026-12-16, no commit `43d0e1faa2c671b07264cfd5e2406d6f5745eba5` do `kepano/obsidian-skills`. Detalhes em [`../research/07-kepano-obsidian-skills.md`](../research/07-kepano-obsidian-skills.md).

- As três skills existem com os nomes do ticket, em `plugins/obsidian/skills/`. A leitura usou `gh api` e `git clone`, e não as URLs raw.
- Link: a skill manda usar `[[wikilink]]` para nota do vault e `[texto](url)` só para URL externa. Se o vault usar `useMarkdownLinks: true`, o link interno vira Markdown.
- Alias: "Links resolve by file name, not by the `aliases` property. A bare `[[Alias]]` stays unresolved". Para mostrar um alias, escreva `[[Nota|Alias]]`. O `aliases` só alimenta a sugestão de link no editor.
- Embed: "Prefix any wikilink with `!`". A skill cobre nota, seção, bloco, imagem, PDF, base e busca. Ela não define validação.
- Propriedades: aspe o wikilink no YAML (`related: "[[Other Note]]"`). Sem aspas, o YAML lê uma lista aninhada.
- Comandos do `obsidian-cli`: a skill lista só `obsidian backlinks file="My Note"`. A documentação oficial (`obsidianmd/obsidian-help`, commit `50c20c5`) traz `backlinks`, `links`, `unresolved`, `orphans` e `deadends`. Todos exigem o app aberto.
- A skill não cobre wikilink literal em texto, lista `- [[X]]` sem contexto nem validação de âncora. A skill `obsidian-bases` só expõe `file.links`, `file.backlinks` e `file.embeds`.
- Esta pesquisa não decide nada. Nenhum comando do CLI rodou.
