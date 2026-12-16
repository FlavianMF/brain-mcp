---
title: Desenho do daemon Rust de regeneração
type: grilling
mode: HITL
status: open
assignee:
blocked_by: []
---

## Question

Qual é o desenho do daemon Rust que substitui `src/regenerate.ts`?

Pontos a decidir:

- A fonte de verdade das notas. O daemon mantém um clone local do vault (`git pull` e leitura do disco) ou chama a API do GitHub como o Worker? O clone elimina o `R2.head` e o limite de 50 subrequests, mas custa disco e exige sincronizar.
- De onde vem o tipo antigo de uma nota editada ou removida, já que o R2 não existe no celular.
- Como o commit sai: `git commit` e `git push` do clone, ou a API do GitHub.
- Quem faz a paridade: o daemon porta `planManifestChanges` e `indexShardFiles` do TypeScript. Como provar que a saída é igual ao `--check` do vault real.
- O limite de 8 arquivos por push continua? Sem o teto de 50 subrequests, ele perde a razão.
- Como o daemon evita o laço com o eco do próprio commit de regeneração.
