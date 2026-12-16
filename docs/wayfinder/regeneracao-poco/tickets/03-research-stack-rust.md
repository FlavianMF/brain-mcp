---
title: Stack Rust para um daemon pequeno e eficiente em memória
type: research
mode: AFK
status: open
assignee:
blocked_by: []
---

## Question

Que crates e que perfil de build mantêm o daemon pequeno e com pouca memória?

- Servidor HTTP mínimo para receber o webhook: compare `tiny_http`, `axum` e `hyper` em tamanho do binário e RSS ocioso.
- Verificação HMAC-SHA256 em tempo constante: `hmac`, `sha2` e `subtle`.
- Git: `gix` (gitoxide) contra chamar o binário `git`. Compare tamanho, memória e suporte a `pull` e `push`.
- Perfil de release (`opt-level = "z"`, `lto`, `panic = "abort"`, `strip`) e o tamanho resultante de um binário de referência.
- Fontes: documentação dos crates e medições reproduzíveis. Não decida.
