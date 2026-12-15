# Agentes — Vox (local) · Perfil Canônico v3.2

Escopo **somente** o sub-repo [`vox/`](.). Não escrever roteiro Matrix/vídeo aqui nem promover conteúdo de `politica/` para `~/.gemini/config/AGENTS.md`.
- **Hardening v3.2:** [docs/HARDENING.md](docs/HARDENING.md) (limites e o que o CI bloqueia) · **Evidência de testes e auditoria:** [docs/process/qualidade-e-evidencia.md](docs/process/qualidade-e-evidencia.md). Este repositório é autossuficiente: não dependa de arquivos de `politica/`.

## Ler é livre, escrever pede vez (fluxo puxado)

Regra completa (fonte única): [metodo-agentes-mutex-e-revisor.md § Orçamento de orquestração](docs/process/metodo-agentes-mutex-e-revisor.md#orçamento-de-orquestração-fonte-única).

- **Leitura, análise, revisão e planejamento** rodam em paralelo, sem teto.
- **Escrever no repositório** (editar arquivo versionado, inclusive no próprio worktree, commit, push, PR, comentário em PR ou issue) exige uma **vez de escrita**. Há **3 vezes**; quem não tem espera na fila.
- **Teto global de WIP e pilha:** no máximo **6 PRs abertos** ao mesmo tempo no repositório. Ao atingir 6, nenhuma nova frente de feature ou UI abre PR — o esforço volta para revisão, ajustes e dreno da fila. **Profundidade padrão de pilha = 1** (todo PR abre de `origin/develop`; profundidade 2 só como exceção explícita em `Draft` até o pai mesclar; profundidade ≥ 3 é proibida).
- **Vez e lock:** a vez vem com um conjunto fechado de arquivos (até 8 caminhos em correções pontuais; até 15–20 em adoção de primitiva arquitetural sob spec); dois portadores nunca têm arquivo em comum (ou §N em markdown com **>200 linhas**). O **lock dos arquivos** de um PR só sai no merge em `develop` ou no fechamento do PR. Retorno de revisão tem prioridade sobre item novo.
- **Arquivos quentes e release:** `CHANGELOG.md` (fragmentos em `changelog.d/` são um plano futuro: a pasta ainda não existe), `docs/ROADMAP.md`, `docs/README.md`, `docs/release-metadata.json` e `package.json` aceitam um portador por vez. `client/sw.js` e `CACHE_NAME` só mudam no corte de release (mudar `SHELL_ASSETS` exige mudar `CACHE_NAME`); em PR para `develop` os testes da mesa só informam folha de estilo ou ícone fora do precache (módulo JS fora dele reprova sempre), e o corte roda `node scripts/sync-shell-assets.mjs --write` (o PR para `main` roda `--check`). Cadência de corte `develop → main`: no máximo **30 commits first-parent ou 7 dias**.
- **Worktree isolado sem junção:** usar worktree próprio a partir de `origin/develop` (preferir pool fixo reutilizável com `node_modules` isolado, sem junção NTFS). Nunca trocar a branch do checkout principal nem rodar `git` numa pasta desregistrada; antes de qualquer comando `git`, conferir que existe o **arquivo** `.git` na pasta e que `git rev-parse --show-toplevel` é a própria pasta.
- **Merge** é fila serial à parte; caminhos em `.github/CODEOWNERS` (incluindo `/relay/`, `/rust/`, `identity/`, `vault/`, `crypto-dm.js`, `vtt-*.js`, `sw.js`, `.github/`) exigem revisão de segurança dedicada e confirmação humana explícita, nunca auto-merge. **Recursos físicos:** no máximo 2 execuções pesadas ao mesmo tempo (`npm run validate`, e2e, mutação) e 1 execução por vez no navegador.

## Ownership e handoff

Encerrar todo turno com `SHA`, `Branch`, `Arquivos`, `Testes` (`PASS`, `FAIL` separando *Erro observado / Causa confirmada / Causa provável*, `NOT RUN`, `BLOCKED`), `Ownership`, `Restrições` e `Pendências`, em no máximo 10 linhas; detalhe longo vai em arquivo à parte. Revisor e auditor são só leitura ([qualidade-e-evidencia.md §4](docs/process/qualidade-e-evidencia.md)).

## Testes e Qualidade

PRs de feature vão para `develop`; `develop` vai para `main` por PR quando o lote está pronto. Antes de pedir merge: `npm run validate` na raiz de `vox/` (lint, lint do Python, auditoria de complexidade, auditoria de documentação e testes). `develop` e `main` são protegidos: merge só por PR com o CI verde.
