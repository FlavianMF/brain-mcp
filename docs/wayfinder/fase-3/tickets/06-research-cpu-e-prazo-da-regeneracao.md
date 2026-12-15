---
title: Medir o CPU e o prazo da regeneração no plano gratuito
type: research
mode: AFK
status: resolved
assignee: flv
blocked_by: []
---

## Question

A regeneração roda em `ctx.waitUntil` e lê, no pior caso, os 19 arquivos de `by_type/` (cerca de 370 KB de tabelas Markdown).
Ela cabe nos limites de CPU e de tempo do plano gratuito do Workers?

Pontos a levantar:

- O limite de CPU por invocação do plano gratuito, e se o `waitUntil` o soma ao da resposta.
- O prazo do `waitUntil` depois da resposta (a pesquisa anterior cita 30 s).
- O custo de CPU do `parseManifestRows`, do `shardRows` e do `renderTable` para 370 KB. Meça em Node com o código real (`src/manifest.ts`) e diga que a medição é só uma estimativa para o Workers.
- Se 40 a 50 chamadas em série ao GitHub cabem no prazo, com a latência típica de cada chamada.

## Aceite

- Cada limite citado com a página oficial da Cloudflare e a data da leitura.
- Uma medição local do parse e da renderização, com o comando para repeti-la.
- Uma conclusão em uma linha: cabe, não cabe ou depende, e do quê.
- Não decida a estratégia. O ticket `05-grilling-estrategia-de-chamadas.md` decide.

## Resolução

Resolvido em 2026-12-14. Pesquisa completa: [`../research/06-cpu-e-prazo-da-regeneracao.md`](../research/06-cpu-e-prazo-da-regeneracao.md).

- Conclusão: depende. O prazo cabe e o CPU provavelmente não cabe.
- CPU: o plano gratuito dá 10 ms por requisição HTTP. A documentação não diz se o `waitUntil` soma a esse limite.
- Prazo: o `waitUntil` dá 30 s depois da resposta, dividido entre todas as chamadas. O Workers cancela o que sobra.
- Medição em Node (estimativa, não é Workers): parse, shard e render dos 19 arquivos (370 KB) gastam 15 a 22 ms com isolate frio e 10 ms aquecido.
- O `b64ToText` atual do `getFile` soma cerca de 30 ms para os 19 arquivos. O culpado é o `Uint8Array.from(bin, callback)`.
- Uma nota no tipo `trap` (150 KB) gasta cerca de 17 ms estimados. O `create_note` já paga esse custo.
- Prazo: 50 chamadas em série cabem nos 30 s se cada chamada gastar menos de 600 ms. A latência autenticada do Workers não foi medida.
- Falta um teste no Workers real que logue o CPU de uma regeneração. O comando para repetir a medição local está na seção 5 da pesquisa.
