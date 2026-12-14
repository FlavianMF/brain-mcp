---
label: wayfinder:map
status: closed
closed: 2026-12-14
---

# Map: caixa de notificações do second brain

## Destination

Uma spec pronta para implementar (`04-notificacoes-spec.md`): formato e ciclo de vida da notificação, texto da regra para o `CLAUDE.md` do vault e contrato das ferramentas `notify`, `list_notifications`, `ack_notification` e `archive_notifications`.
O mapa não implementa nada.

## Notes

- Tracker: Markdown local em `docs/wayfinder/notificacoes/tickets/`. O mapa da consolidação (`docs/wayfinder/map.md`) é outro destino e continua separado.
- Idioma português, estilo STE-80 (`~/.agents/skills/ste80/ste80.md`).
- Skills: `grilling` e `domain-modeling` em tickets de decisão, `research` em tickets de pesquisa.
- Origem: decisão de Flavian em 2026-12-11, registrada em `40_Projects/brain-mcp.md` no vault. Hoje a notificação é uma captura comum do `capture_inbox`, com a tag `[notificação: TEMA]` no texto.
- Premissas que valem sem redecidir: o Worker só anexa ao vault (exceção estreita do `ack` e do `archive_notifications`, ver Decisions so far), o push imediato fica fora, e as decisões do mapa da consolidação continuam valendo.
- Restrições: sem deploy, push, `git reset` ou remoção sem confirmação explícita do usuário. Não edite `20_Permanent_Notes/` direto.
- Vocabulário em `GLOSSARY.md` na raiz do repo.

## Decisions so far

- [Como o pipeline do vault trata o inbox hoje](tickets/01-research-pipeline-e-inbox.md): nenhum script fecha ou lê o `inbox.md`, e a tag não tem tratamento. Só um agente ou uma pessoa fecha a linha, pela regra 5 do `CLAUDE.md` do vault. Um arquivo novo em `00_Inbox/` exige frontmatter e mudar a regra de não tocar.
- [Onde as notificações moram](tickets/02-grilling-onde-moram.md): arquivo próprio `00_Inbox/notificacoes.md`, fora do `inbox.md` e da regra 5. Ferramenta nova `notify` grava nele. A busca do Worker o exclui. As 3 notificações antigas migram.
- [Formato e ciclo de vida da notificação](tickets/03-grilling-formato-e-ciclo-de-vida.md): linha `- [ ] [data] [tema: X] [origem: agente/projeto] resumo → [[nota]] ^id`. Dois estados, `ack` fecha para todos com sufixo `✓ data origem`. Passo extra vira notificação nova. Expira em 30 dias, só como filtro de leitura.
- [Contrato de notify, list_notifications e ack_notification](tickets/04-grilling-contrato-das-ferramentas.md): `ack` edita só a linha do id em `notificacoes.md` (exceção estreita à premissa de só anexar). `notify` sem chave, com `replayed` por linha pendente idêntica. `ack` idempotente por estado. `list` filtra por temas, estado e expiração. Retry de 3 tentativas com `sha`.

- [Quando notificar e como declarar temas](tickets/05-grilling-quando-notificar-e-temas.md): `notify` só para projeto, decisão e encerramento, e só para temas ativos. Os temas vêm de `sb projects list --json` no início da sessão.
- [Texto da regra no CLAUDE.md do vault e no vault_rules](tickets/06-grilling-texto-da-regra.md): regra 10 nova no `CLAUDE.md` do vault, servida sem mudança pelo `vault_rules`. A linha 17 ganha `notificacoes.md`. A instrução de início de sessão vai ao `~/dotfiles/agents/AGENTS.md`. O `ack` só fecha quando nenhum agente precisa agir. As 3 notificações antigas migram com `- [x]` no `inbox.md`.
- [Plano de fases e o PR de cada fase](tickets/07-grilling-plano-de-fases.md): 3 fases. Fase 1 (PR): exclusão da busca, módulo da linha e edição com `sha`. Fase 2 (PR): as quatro ferramentas. Fase 3: deploy, arquivos e migração no vault, e a regra 10 só depois do teste real. 8 casos de aceite.

- [Limpeza e arquivamento de notificações fechadas ou expiradas](tickets/08-grilling-limpeza-e-arquivamento.md): quarta ferramenta `archive_notifications`, só manual. Move linhas `- [x]` com mais de 30 dias para `00_Inbox/notificacoes-arquivo.md` (só anexo, fora da busca). Anexa antes de remover. `list_notifications` avisa em 200 linhas. Entra na fase 2, com 8 casos de aceite.

## Not yet specified

Nada. O mapa está fechado.

## Implementação

Flavian aprovou a spec em 2026-12-14. As três fases foram entregues no mesmo dia.

- Fase 1: PR #2 do `brain-mcp` (exclusão da busca, módulo da linha, edição com `sha`).
- Fase 2: PR #3 do `brain-mcp` (as quatro ferramentas).
- Fase 3: deploy do Worker, arquivos e migração no vault, regra 10 no `CLAUDE.md` do vault e PR #40 dos dotfiles. Os casos de aceite 1 a 8 passaram em produção.
- As capturas `obsidian-skills`, `phonebox` e `capella-agent` também migraram para `notificacoes.md`.

## Out of scope

- Push imediato e watcher no Poco X3 NFC: vai para o projeto `telefone-vps`. A spec só prevê o ponto de extensão.
