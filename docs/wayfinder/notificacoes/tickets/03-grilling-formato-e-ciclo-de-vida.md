---
title: Formato e ciclo de vida da notificação
type: grilling
mode: HITL
status: resolved
assignee: claude (sessão wayfinder 2026-12-12)
blocked_by: []
---

## Question

Qual é o formato exato de uma notificação e quais estados ela tem?

- Campos: data, tema, origem (qual agente escreveu), link para a nota do tema e resumo.
- Estados: `- [ ]` pendente e `- [x]` processada bastam? Falta um estado "vista, mas não resolvida"?
- Várias sessões podem acompanhar o mesmo tema. Quem marca como feita? Uma marca de agente apaga o aviso para os outros?
- A notificação pode ter expiração?

## Aceite

A resolução traz um exemplo de linha para cada estado e os termos canônicos no `GLOSSARY.md`.

## Resolução

Decidido com Flavian em 2026-12-12. Base: `GLOSSARY.md` e o ticket "Onde as notificações moram".

### Formato da linha

```
- [ ] [2026-12-12 09:12] [tema: archify] [origem: claude/home] Resumo curto. → [[Capella MBSE]] ^n-3f9a
```

- **Data:** `YYYY-MM-DD HH:MM`, no fuso `TIMEZONE` do Worker. Leva o ano porque a expiração a usa. Difere do `[dd/mm HH:MM]` das capturas.
- **Tema:** um por notificação, slug `[A-Za-z0-9._-]+`, comparado sem diferença de maiúscula. Dois temas geram duas notificações.
- **Origem:** obrigatória, no molde `agente/projeto`.
- **Resumo:** uma linha, no máximo 300 caracteres.
- **Link:** `[[nota]]` obrigatório. Aponta para a nota com o fato completo. O erro de nota inexistente fica no contrato do `notify` (ticket "Contrato de notify, list_notifications e ack_notification").
- **Id:** block id do Obsidian (`^n-xxxx`), gerado pelo Worker ao gravar. O `ack` o usa para achar a linha.

### Estados

Existem só dois estados. Cada um tem um exemplo:

```
- [ ] [2026-12-12 09:12] [tema: archify] [origem: claude/home] Resumo curto. → [[Capella MBSE]] ^n-3f9a
- [x] [2026-12-12 09:12] [tema: archify] [origem: claude/home] Resumo curto. → [[Capella MBSE]] ✓ 2026-12-13 08:40 claude/home ^n-3f9a
```

- Uma sessão que viu o aviso e não agiu deixa a linha pendente. O próximo `list_notifications` a mostra de novo.
- Não existe estado "vista". Se a notificação exigir outros passos, o agente fecha a antiga e cria uma notificação nova, com `notify`, que descreve o passo seguinte.
- **Expirada** não é estado gravado. É um filtro de leitura.

### Quem fecha

O `ack` fecha a notificação para todas as sessões. O sufixo `✓ data origem` registra quem fechou e quando. A regra 5 do vault não se aplica a este arquivo (ticket "Onde as notificações moram"). O mecanismo da edição fica no ticket 04.

### Expiração

- Vale para todas as notificações e não é campo da linha.
- Uma notificação pendente com mais de 30 dias fica escondida por padrão em `list_notifications`. Um parâmetro `include_expired` a mostra. O ticket 04 define o parâmetro.
- A linha nunca sai do arquivo, porque a regra 4 do vault proíbe remover. Limpeza e arquivamento continuam na névoa do mapa.

### Glossário

`GLOSSARY.md` ganhou: Origem, Fechar (ack), Expirada.
