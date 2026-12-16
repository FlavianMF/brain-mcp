---
title: Túnel e ambiente de execução do Poco X3
type: research
mode: AFK
status: open
assignee:
blocked_by: []
---

## Question

Que túnel entrega o webhook do GitHub a um daemon Rust num Poco X3 atrás de NAT, e em que ambiente o daemon roda?

- Compare `cloudflared`, Tailscale Funnel e outras opções gratuitas. Para cada uma: build `aarch64`, consumo de RAM e bateria, estabilidade com o celular em segundo plano, URL fixa e limites do plano gratuito.
- Compare os ambientes: Termux, `proot` ou chroot com Linux completo e ROM com Linux nativo. Diga o que cada um permite sobre processo em segundo plano, `wake lock` e restrições do Android.
- Diga qual alvo de compilação o Rust usa em cada ambiente (por exemplo `aarch64-unknown-linux-musl` ou `aarch64-linux-android`).
- Fontes: documentação oficial, com a data da leitura. Não decida. Liste as opções e os custos.
