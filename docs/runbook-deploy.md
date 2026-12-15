# Runbook: deploy do brain-mcp na Cloudflare

Este documento registra o deploy real feito em 2026-12-08. Siga os passos na ordem para repetir o resultado.
O `docs/deploy.md` descreve a arquitetura e as regras. Este runbook traz os comandos, os valores e as armadilhas.

## Valores desta instalação

| Item | Valor |
|---|---|
| Conta Cloudflare | `<ID-DA-CONTA>` |
| Subdomínio workers.dev | `flavianmelquiades.workers.dev` |
| URL do Worker | `https://brain-mcp.flavianmelquiades.workers.dev` |
| URL do MCP | `https://brain-mcp.flavianmelquiades.workers.dev/mcp` |
| Bucket R2 | `brain-vault` |
| KV (binding `OAUTH_KV`) | `<ID-DO-KV>` |
| Namespace do AI Search | `brain-vault` |
| Instância do AI Search | `empty-wildflower-5e17` |
| Repo do vault | `FlavianMF/obisidian_vault` (privado) |
| Branch do vault | `master` |

Os ids da conta e do KV ficam só no `wrangler.jsonc` local, que o `.gitignore` exclui. Copie `wrangler.example.jsonc` para `wrangler.jsonc` e preencha os ids. Os cinco secrets ficam só no Worker e nunca entram no git.

## Pré-requisitos

- Node 20 ou mais novo.
- Conta Cloudflare com o R2 ativado (passo 2).
- `gh` autenticado, com o escopo `admin:repo_hook` (passo 9).
- Vault clonado em `~/obsidian_vault`.

Rode todos os comandos `npm` e `npx` dentro de `~/projetos/agents/brain-mcp`.
Se você rodar `npm` em outra pasta, aparece o erro `ENOENT ... package.json`.

## Passo 1: instalar e logar

```bash
cd ~/projetos/agents/brain-mcp
npm install
npx wrangler login
npm run type-check
```

Confira a conta com `npx wrangler whoami`.

## Passo 2: ativar o R2 e criar o bucket

Se o R2 não estiver ativo, o comando abaixo falha com o erro 10042 ("Please enable R2 through the Cloudflare Dashboard").

1. Abra o painel da Cloudflare, vá em **R2 Object Storage** e ative o serviço.
2. Crie o bucket:

```bash
npx wrangler r2 bucket create brain-vault
npx wrangler r2 bucket list
```

O `wrangler` pergunta se deve adicionar o binding ao arquivo. Responda não. O `wrangler.jsonc` já tem o binding `VAULT_R2`.

## Passo 3: criar o KV do OAuth

```bash
npx wrangler kv namespace create OAUTH_KV
```

Copie o `id` impresso para `kv_namespaces` no `wrangler.jsonc`.

## Passo 4: criar o AI Search

Crie a instância no painel: **AI Search → Create**.

1. Escolha a fonte **R2** e o bucket `brain-vault`.
2. Ative a busca híbrida. O `wrangler` não mostra esse campo, então confira no painel.
3. Anote o nome do namespace e o nome da instância que o painel gerou.

**Armadilha:** o painel gera nomes aleatórios. Neste deploy ele criou o namespace `brain-vault` e a instância `empty-wildflower-5e17`. O padrão do `wrangler.jsonc` era namespace `default` e instância `brain-vault`.

Descubra os nomes reais pela linha de comando:

```bash
npx wrangler ai-search namespace list
npx wrangler ai-search list --namespace <namespace>
npx wrangler ai-search get <instancia> --namespace <namespace>
```

Ajuste o `wrangler.jsonc`:

```jsonc
"vars": { "AI_SEARCH_INSTANCE": "empty-wildflower-5e17" },
"ai_search_namespaces": [{ "binding": "AI_SEARCH", "namespace": "brain-vault" }]
```

Rode `npm run type-check` depois da mudança.

## Passo 5: criar o OAuth App no GitHub

1. Abra https://github.com/settings/developers e clique em **OAuth Apps → New OAuth App**.
2. Preencha:
   - **Application name:** `brain-mcp`
   - **Homepage URL:** `https://brain-mcp.flavianmelquiades.workers.dev`
   - **Authorization callback URL:** `https://brain-mcp.flavianmelquiades.workers.dev/callback`
3. Clique em **Register application** e copie o **Client ID**.
4. Clique em **Generate a new client secret** e copie o valor na hora. Ele não aparece de novo.

O campo "Redirect URI" do OAuth se chama **Authorization callback URL** no GitHub. O valor deve bater exatamente com a rota `/callback` do Worker.

## Passo 6: criar o PAT fine-grained

1. Abra https://github.com/settings/personal-access-tokens/new.
2. Preencha:
   - **Token name:** `brain-mcp-vault`
   - **Repository access:** **Only select repositories**, somente `obisidian_vault`.
   - **Permissions → Contents:** **Read and write**.
3. Escolha uma data de expiração e anote-a para renovar.
4. Clique em **Generate token** e copie o valor.

## Passo 7: gravar os secrets

Rode no seu terminal. O `wrangler` pede o valor e não o mostra. Nunca cole um secret no chat nem num arquivo versionado.

```bash
npx wrangler secret put GITHUB_CLIENT_ID
npx wrangler secret put GITHUB_CLIENT_SECRET
npx wrangler secret put VAULT_GITHUB_TOKEN
openssl rand -hex 32 | npx wrangler secret put COOKIE_ENCRYPTION_KEY
S=$(openssl rand -hex 32)
printf '%s' "$S" | npx wrangler secret put GITHUB_WEBHOOK_SECRET
echo "$S"
R=$(openssl rand -hex 32)
printf '%s' "$R" | npx wrangler secret put REPAIR_TOKEN
echo "$R"
```

O `REPAIR_TOKEN` protege a rota `POST /repair/manifests` (ver "Reparar os manifests"). Guarde o valor no ambiente em que você roda o `bulk-sync`.
Copie o valor impresso pelo primeiro `echo`. Você o cola no webhook (passo 10) e depois limpa o terminal.
O `wrangler` não mostra valores salvos. Se você perder o secret do webhook, gere outro e grave nos dois lugares.

Confira os nomes gravados:

```bash
npx wrangler secret list
```

A lista deve ter seis nomes: `COOKIE_ENCRYPTION_KEY`, `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `GITHUB_WEBHOOK_SECRET`, `REPAIR_TOKEN` e `VAULT_GITHUB_TOKEN`.

## Passo 8: configurar `MCP_RESOURCE` e fazer o deploy

**Armadilha:** o `wrangler.jsonc` do repositório traz `MCP_RESOURCE` com o placeholder `<seu-subdominio>`. O deploy falha com o erro 10021:

```
resourceMetadata.resource is required and must be an absolute HTTPS URI without a fragment
```

Defina a URL real antes do primeiro deploy. Não use um valor provisório.

```jsonc
"MCP_RESOURCE": "https://brain-mcp.flavianmelquiades.workers.dev/mcp"
```

Faça o deploy:

```bash
npm run deploy
```

Para descobrir o subdomínio workers.dev, abra **Workers & Pages** no painel. O `wrangler deploy` também imprime a URL.

Teste o Worker:

```bash
curl -s -o /dev/null -w "%{http_code}\n" \
  https://brain-mcp.flavianmelquiades.workers.dev/.well-known/oauth-authorization-server
```

A resposta deve ser `200`.

## Passo 9: carga inicial no R2

O Worker só copia até 20 arquivos por push. A carga inicial usa o script `bulk-sync`.

1. Crie a chave de API do R2: **R2 → Manage API tokens → Create API token**, com **Object Read & Write** limitado ao bucket `brain-vault`. Copie o **Access Key ID** e o **Secret Access Key**. Não use o "Token value".
2. Crie o arquivo de ambiente fora do repo:

```bash
mkdir -p ~/.config/brain-mcp
cat > ~/.config/brain-mcp/r2.env <<'EOF'
R2_ACCOUNT_ID=<ID-DA-CONTA>
R2_ACCESS_KEY_ID=
R2_SECRET_ACCESS_KEY=
R2_BUCKET=brain-vault
EOF
chmod 600 ~/.config/brain-mcp/r2.env
```

3. Preencha as duas chaves no seu editor, por exemplo `nano ~/.config/brain-mcp/r2.env`.
4. Rode primeiro o dry-run. Ele não envia nada.

```bash
cd ~/projetos/agents/brain-mcp
set -a; source ~/.config/brain-mcp/r2.env; set +a
npm run bulk-sync -- ~/obsidian_vault --dry-run
```

Neste deploy o dry-run contou 952 notas elegíveis.

5. Rode a carga real:

```bash
npm run bulk-sync -- ~/obsidian_vault
```

6. Confira o bucket:

```bash
npx wrangler r2 object get brain-vault/log.md --remote --pipe | head
```

### Indexar no AI Search

O AI Search criou o índice com o bucket vazio. Ele não indexa a carga sozinho na hora. Dispare um job:

```bash
npx wrangler ai-search jobs create empty-wildflower-5e17 --namespace brain-vault
npx wrangler ai-search stats empty-wildflower-5e17 --namespace brain-vault
```

A indexação leva alguns minutos. A coluna `Queued` cai até zero. A busca já responde antes disso, com resultados parciais.

Medição de 2026-12-08, no meio do job: 516 indexadas, 74 em processamento, 351 na fila e 11 com erro, de 952 notas. Neste deploy apareceram 11 erros na coluna `Errors` durante a indexação. O log do job (`jobs logs`) não mostra a causa. Se os erros persistirem, abra a instância no painel e veja os arquivos com falha.

## Passo 10: criar o webhook no GitHub

1. Abra https://github.com/FlavianMF/obisidian_vault/settings/hooks e clique em **Add webhook**.
2. Preencha:
   - **Payload URL:** `https://brain-mcp.flavianmelquiades.workers.dev/webhook/github`
   - **Content type:** `application/json`
   - **Secret:** o valor do `GITHUB_WEBHOOK_SECRET`
   - **Events:** **Just the push event**
3. Clique em **Add webhook**. O GitHub envia um `ping` e o Worker responde 200.

### Testar o webhook

O `wrangler tail` só captura requisições que chegam depois que ele abre. Abra o tail antes de disparar o evento.

```bash
npx wrangler tail brain-mcp --format pretty
```

Dispare um evento de uma de duas formas:

- Faça um push pequeno no vault.
- Reenvie uma entrega antiga. Isso exige o escopo `admin:repo_hook` no `gh`:

```bash
gh auth refresh -h github.com -s admin:repo_hook
H=$(gh api repos/FlavianMF/obisidian_vault/hooks --jq '.[0].id')
gh api repos/FlavianMF/obisidian_vault/hooks/$H/deliveries
```

**Armadilha:** o `--jq` arredonda ids grandes e o reenvio retorna 404. Extraia o id do JSON bruto, sem `--jq`, e rode:

```bash
gh api -X POST repos/FlavianMF/obisidian_vault/hooks/$H/deliveries/<id-exato>/attempts
```

O log esperado é:

```
POST https://brain-mcp.flavianmelquiades.workers.dev/webhook/github - Ok
  (log) sync ok: 1 gravados, 0 removidos (commit c69f53c)
```

Em **Recent Deliveries**, o código de resposta de um push deve ser 202.

## Passo 11: conectar o Claude Code e testar

```bash
claude mcp add --transport http brain https://brain-mcp.flavianmelquiades.workers.dev/mcp
```

Abra `/mcp` no Claude Code, escolha `brain` e faça o login com o GitHub. A tela deve mostrar "Signed in and connected to brain" e dez ferramentas: `vault_rules`, `search_notes`, `read_note`, `list_notes`, `capture_inbox`, `append_to_note`, `notify`, `list_notifications`, `ack_notification` e `archive_notifications`.

**Armadilha:** digitar só um termo, como `AdSense CSP nonce`, não chama a ferramenta. O Claude trata o termo como uma tarefa. Peça a ferramenta pelo nome.

Rode os três testes, um por vez:

1. **Busca:** `Use a ferramenta search_notes do brain para buscar "AdSense CSP nonce" e liste os títulos e caminhos.`
   Neste deploy voltaram 6 notas, com as três primeiras sobre o tema.
2. **Leitura:** `Use read_note do brain para ler a primeira nota encontrada e resuma em 3 linhas.`
3. **Escrita:** `Use capture_inbox do brain para registrar: "teste do brain-mcp".`
   Confira o commit `docs(vault): captura via MCP (...)` em https://github.com/FlavianMF/obisidian_vault/commits e a linha em `00_Inbox/inbox.md`.

Para testar `append_to_note`, use uma nota descartável de `20_Permanent_Notes/`:

```
Use append_to_note do brain na nota "20_Permanent_Notes/<nota>.md" com o texto "Teste do brain-mcp: pode ignorar." e a fonte "teste manual".
```

A nota ganha a seção `### [AAAA-MM-DD] Atualização` e o `log.md` ganha uma linha.

**Limpeza:** o MCP não apaga nada. Remova a linha de teste do `inbox.md` e a seção de teste da nota no vault local. Faça `git pull` antes, porque o MCP criou commits no remoto.

## Reparar os manifests

O webhook regenera `00_META/manifests/` depois de cada push externo, mas só com até 8 notas no escopo do manifest. Acima disso, o webhook avisa no log e a deriva fica.
Para corrigir a deriva, rode o reparo. O reparo sobe o R2 e depois chama `POST /repair/manifests`, um tipo por chamada.

```bash
export REPAIR_URL=https://brain-mcp.flavianmelquiades.workers.dev/repair/manifests
export REPAIR_TOKEN=<o valor do secret REPAIR_TOKEN>
npm run bulk-sync -- ~/obsidian_vault --prune --repair-manifests
```

- A rota exige `Authorization: Bearer <REPAIR_TOKEN>`. Sem o secret configurado, a rota recusa tudo.
- `?type=<tipo>` limita o reparo a um tipo. Sem o parâmetro, a rota repara todos os tipos numa chamada só e pode estourar o CPU do plano gratuito.
- O reparo comita só se o resultado difere do `master`. Um segundo reparo seguido não gera commit.
- O reparo lê o `customMetadata` do R2. Notas gravadas antes da fase 3 não têm `provenance` nem `seen_in` no R2. O `bulk-sync` regrava esses campos antes da chamada.

## Privacidade

O texto das 952 notas passa pelo R2, pelo AI Search e pelo cliente de IA conectado.
O repo `obisidian_vault` era público no início do deploy e foi tornado privado em 2026-12-08.
O PAT, o webhook e o MCP continuam funcionando em repo privado.
Para excluir uma pasta sensível, adicione o prefixo em `EXCLUDE_PREFIXES` em `src/vault.ts` e em `scripts/bulk-sync.mjs`. Mantenha as duas listas iguais.

## Checklist de verificação

Rode estes comandos para confirmar o estado:

```bash
npx wrangler r2 bucket list                                              # bucket brain-vault
npx wrangler secret list                                                 # cinco secrets
npx wrangler ai-search stats empty-wildflower-5e17 --namespace brain-vault   # Queued em 0
gh repo view FlavianMF/obisidian_vault --json visibility --jq .visibility    # PRIVATE
```

## Armadilhas: resumo

| Sintoma | Causa | Correção |
|---|---|---|
| Erro 10042 no `r2 bucket create` | R2 não ativado | Ative no painel |
| `ENOENT package.json` | `npm` fora de `brain-mcp` | Rode `cd ~/projetos/agents/brain-mcp` |
| Erro 10021 no deploy | `MCP_RESOURCE` com placeholder | Use a URL real do workers.dev |
| `namespace_not_found` (7063) | Confundiu a instância com o namespace | Rode `ai-search namespace list` |
| Busca vazia após a carga | Índice criado com o bucket vazio | Rode `ai-search jobs create` |
| `tail` sem eventos | Evento chegou antes do tail abrir | Abra o tail e dispare de novo |
| 404 ao reenviar a entrega | `--jq` arredonda o id | Leia o id do JSON bruto |
| 404 mesmo com id certo | Falta o escopo `admin:repo_hook` | Rode `gh auth refresh` |
| O Claude não chama a ferramenta | Prompt só com o termo | Peça a ferramenta pelo nome |

### Limites e cuidados

- **Sincronização:** cada push copia até 20 arquivos ao R2, por causa do teto de subrequests do plano gratuito. Um push maior avisa no log. Nesse caso, rode o `bulk-sync`. Faça o mesmo para uma branch nova.
- **Regeneração dos manifests:** o webhook regenera só com até 8 notas no escopo do manifest e gasta no máximo 50 chamadas ao GitHub, com retry dentro desse orçamento. Acima disso, rode o reparo.
- **Atraso de índice:** o AI Search reindexa o bucket sozinho. Se precisar do índice na hora, use **Sync** no painel. O `read_note` lê o R2 ou o GitHub e não depende do índice.
- **Excluídos do índice:** `index.md`, `copilot/`, `evaluator-bin/`, `90_Assets/`, `00_META/skills/`, `00_META/manifests/`, `.obsidian/` e os rascunhos `00_Inbox/<8 hex>-*.md` do `sb`.
- **Exclusão nova:** o webhook não apaga do R2 um arquivo que já estava lá. Depois do deploy, rode `bulk-sync --prune --dry-run`, confira a lista e rode de novo sem `--dry-run`.
- **Conflitos de escrita:** o Worker refaz até 3 vezes um commit que conflita com o pipeline noturno no mesmo arquivo.
- **Segurança:** o PAT só enxerga um repo. O login OAuth pede apenas `read:user`. O webhook valida o HMAC.
