# Escopo

## Objetivo

Dar a qualquer agente acesso ao second brain como servidor MCP, sem depender do WSL local.

## Dentro

- Busca híbrida, leitura e listagem de notas.
- Captura no inbox e anexo em nota existente, só por acréscimo, com entrada em `log.md`.
- Leitura das regras do vault (`vault_rules`) antes de escrever.

## Fora (de propósito)

- Criar nota nova. O frontmatter exige campos que o `sb` preenche. Use `capture_inbox`.
- Apagar ou sobrescrever nota.
- Rodar `atualizar_index.py`, `sb consolidate` ou `sb garden`. O WSL continua dono disso.

## Privacidade

O texto das notas passa por Cloudflare (R2, AI Search) e pelo cliente de IA conectado.
Use `EXCLUDE_PREFIXES` para deixar uma pasta de fora.
