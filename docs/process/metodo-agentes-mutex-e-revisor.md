# Método — frentes paralelas, mutex de arquivos e revisão

> **Status:** canônico (fonte única do mutex e do fluxo de entrega) · **Owner:** mantenedor · **Revisado:** 2026-11-29

Operacional (repo `vox`). A tese longa da transição mantenedor → revisor está em `docs/strategy/` (ver o índice em [docs/README.md](../README.md)).

## Mutex (markdown canônico)

- **Um portador por arquivo**, ou **por §N** em arquivos com **>200 linhas**.
- **Handoff** ao encerrar o turno: listar os caminhos tocados e o que **não** mexer neste lote.
- **Proibido:** duas frentes editando o **mesmo** markdown canônico em paralelo (PRs concorrentes no mesmo doc = rebase + dono único).

## Orçamento de orquestração (fonte única)

**Ler é livre; escrever segue fluxo puxado com teto de estoque.** Conflito nasce na escrita concorrente e no acúmulo de PRs abertos acima da vazão da revisão serial.

1. **Leitura, análise, revisão e planejamento** rodam em paralelo, sem teto. Cada entrega traz resumo curto (≤10 linhas) e deixa o detalhe em arquivo à parte.
2. **Até 3 frentes escrevendo ao mesmo tempo, cada uma em worktree isolado.** Escrever = editar arquivo versionado, commit, push, PR, comentário em PR ou issue. A quarta frente espera na fila.
3. **Teto global de WIP (`≤ 6` PRs abertos) e pilha rasa.** Ao atingir **6 PRs abertos** no repositório, nenhuma frente abre PR novo de feature ou UI — toda capacidade volta para revisão, correção de retornos e dreno da fila. **Profundidade padrão de pilha = 1** (base `origin/develop`); profundidade **2** só em exceção explícita como `Draft` até o pai mesclar; profundidade `≥ 3` é proibida.
4. **Escopo coeso e lock até o merge.** Cada frente tem um conjunto fechado de arquivos sem sobreposição com outros PRs abertos: até **8 caminhos** em correções pontuais (`fix:`) e até **15–20 caminhos** quando introduz ou adota uma primitiva arquitetural única sob especificação (evitando fragmentar a mesma causa raiz em dezenas de micro-PRs). O lock dos arquivos só sai no merge em `develop` ou no fechamento do PR. **Retorno de revisão tem prioridade absoluta** sobre item novo.
5. **Plano antes da escrita, sobre arquivos livres.** Antes de escrever, `git fetch origin develop` e conferir que o alvo não mudou.
6. **Arquivos quentes e notas de lançamento:** `CHANGELOG.md` (plano futuro: fragmentos `changelog.d/<slug>.md` consolidados no corte de release; a pasta ainda não existe), `docs/ROADMAP.md`, `docs/README.md`, `docs/release-metadata.json` e `package.json` aceitam um portador por vez.
7. **`client/sw.js` e `CACHE_NAME` só mudam no corte de release**, nunca em PR de feature, correção ou teste (`scripts/check-sw-release.mjs`). Mudar `SHELL_ASSETS` exige mudar `CACHE_NAME`. Em PR para `develop` os testes de fechamento offline (boot e mesa) só informam o que falta, menos os módulos JS do fechamento, que reprovam sempre (código novo entra num módulo já no precache até o corte); são estritos em branch de corte, PR para `main` ou `VOX_STRICT_OFFLINE_CLOSURE=1`, e o corte gera a lista com `node scripts/sync-shell-assets.mjs --write`.
8. **Cadência de release e merge serial:** o merge em `develop` é fila serial (um PR por vez, CI verde no SHA exato). O corte `develop → main` ocorre a cada **≤ 30 commits first-parent ou ≤ 7 dias** (o que vier primeiro), precedido de `nightly-audit` verde na branch `develop`.
9. **Recursos físicos:** no máximo 2 execuções pesadas ao mesmo tempo (`npm run validate`, e2e, mutação), mesmo em leitura; 1 execução por vez no navegador.
10. **Worktrees reutilizáveis sem junção NTFS.** Quem escreve usa um worktree próprio a partir de `origin/develop` com `node_modules` isolado (preferir pool fixo reutilizável, trocando a branch com `git switch -C <branch> origin/develop`, sem junções em `node_modules`). Nunca trocar a branch do checkout principal nem rodar `git` em pasta desregistrada; antes de qualquer `git`, conferir que existe o **arquivo** `.git` na pasta e que `git rev-parse --show-toplevel` é a própria pasta. Nunca `git stash` em pasta compartilhada.
11. **Brief curto e leitura mínima:** critério de aceite, caminhos e comando de teste; proibido colar ADR inteiro ou árvore de pastas.
12. **Spec com âncoras conferidas.** Toda âncora `arquivo:linha` e símbolo citado no brief são confirmados na base (`origin/develop`) antes do despacho.
13. **Contexto limpo:** uma tarefa por contexto; ao encher o contexto, entregar handoff e recomeçar limpo.
14. **Sem ondas automáticas** e **sem polling de CI**: o próximo lote abre com decisão explícita após o dreno do estoque.

## Qualidade e evidência

1. **`fix:` com teste que falha na base por asserção (`npm run pm111`).** O teste vermelho é provado antes da abertura do PR usando o mesmo algoritmo do CI (`scripts/red-on-base.mjs` contra `origin/develop`); erro de import ou módulo ausente não conta como prova.
2. **`test:` provado por mutação.** Cada caso do teste novo precisa matar mutação real do código; mutantes mortos e equivalentes vão no corpo do PR. Módulos Tier A rodam `scripts/mutate-tier-a.mjs` (timeout adaptativo e isolamento por arquivo).
3. **Sem atalho de métrica.** Não vale juntar linhas, pular teste (`skip`), afrouxar limite ou comprimir código para passar num gate. Conferir `npm run audit:symbols` (`PM-116`) além de `npm run validate`. Limites e catraca: [HARDENING.md](../HARDENING.md) (incluindo precache sem teto de bytes, `PM-02`).
4. **Evidência com contagem e tempo reais**, no vocabulário `PASS` / `FAIL` / `NOT RUN` / `BLOCKED` ([qualidade-e-evidencia.md](./qualidade-e-evidencia.md)): comando exato, número de testes e duração.
5. **Flake:** a 1ª ocorrência é registrada (teste, erro, comando); a 2ª vira diagnóstico, separando *erro observado*, *causa confirmada* e *causa provável*.

## Revisão independente por trilha de risco

- **Trilha A (padrão — UI, docs e testes fora de caminhos protegidos):** revisão independente do código e do corpo público do PR (`audit:internal` + veracidade técnica das afirmações), vinculada ao SHA exato do head (`headRefOid`).
- **Trilha B (caminhos sensíveis em `.github/CODEOWNERS`: `/client/js/identity/`, `/client/js/vault/`, `/client/js/crypto-dm.js`, `/client/js/sig-format.js`, `/client/js/inbox.js`, `/client/js/dungeon/vtt-*.js`, `/client/sw.js`, `/relay/`, `/rust/`, `/.github/`):** **proibido auto-merge**. Exige revisão dedicada de segurança/privacidade, mutação Tier A verde nos módulos aplicáveis e aprovação explícita do mantenedor após conferência do diff.
- **Reconferência a cada head novo:** push depois de pedido de mudança invalida o veredito anterior; o revisor confere o diff novo, não só a resposta.
- O revisor roda os gates, prova a falha na base de `fix:` e reexecuta a mutação de `test:` em worktree próprio, só leitura; devolve achados com arquivo, linha e cenário de falha.

## Mantenedor → revisor (o que muda na prática)

### Mantenedor **faz**

- Revisar PR (RFC quando protocolo/malha mudar).
- Manter **CI verde** na linha de release.
- Contribuir como **cidadão** em **um** quadrado local (uma comunidade / um PR pequeno), sem operar a rede inteira.

### Mantenedor **não faz**

- VPS relay/comunidade, TURN ou inbox global do projeto.
- Suporte **1:1** (app de mensagens: “salva minha comunidade”).
- Ritual de **SHA à mão** em chat — quando existir, usar [`release-metadata.json`](../release-metadata.json) gerado no CI (até lá: tag/release notes no PR).

### Definição: semana em **modo revisor**

Conta como revisor-mode se, na semana civil:

1. **Zero** commits próprios em `main`/`develop` que não sejam **review merge**, **docs** ou **hotfix** mínimo; e  
2. **Zero** registros de suporte 1:1 atribuídos ao mantenedor (issues “ops emergência” viram tarefa comunitária ou ficam abertas).

Fora do modo revisor: ok feature branch + PR normal — desde que não viole freeze de piloto (CODE-01).

**Versão:** 2.1
