# Corte de release: do `develop` para a `main`

> **Status:** canônico (runbook) · **Owner:** mantenedor · **Revisado:** 2026-12-06

Complementa [`rollback-e-smoke-pos-deploy.md`](./rollback-e-smoke-pos-deploy.md) (fumaça e rollback) e [`ops-pages-rollback.md`](./ops-pages-rollback.md) (como o Pages publica e como o `CACHE_NAME` invalida o cache).

O corte são dois PRs: o **PR de corte** (`chore/release-*` → `develop`), que é o único que altera `client/sw.js`, e o **PR de fechamento** (`develop` → `main`), que publica. A `main` faz deploy sozinha quando o segundo é mesclado.

## Por que o Service Worker só muda no corte
O aparelho decide se refaz o precache pelo `CACHE_NAME`. Se a lista `SHELL_ASSETS` muda e o nome fica, quem já tem aquele cache continua com o shell anterior; se o nome muda a cada PR, todo aparelho baixa o shell inteiro a cada merge. Por isso a lista e o nome mudam juntos, uma vez por release.

## 1. PR de corte (`chore/release-<versão>-<slug>` → `develop`)
A branch precisa se chamar `release/*` ou `chore/release-*`; com outro nome o job `sw-release` (`scripts/check-sw-release.mjs`) reprova a mudança em `client/sw.js`.

1. Parta do `develop` atualizado: `git switch -c chore/release-<versão>-<slug> origin/develop`.
2. Antes de fechar o precache, ponha em `OFFLINE_LAZY_ROOTS` (`scripts/shell-closure-lib.mjs`) os módulos carregados por `import()` que precisam abrir sem rede e ainda não estão lá. O script do passo seguinte só segue imports estáticos, então esses ficariam de fora. Pendente hoje: `./js/vote-locked-rules.js`, a checagem de proposta e convocação que `post-supersede.js` carrega sob demanda. Sem ele, um aparelho sem rede recusa toda proposta e convocação que chega.
3. Feche o precache: `node scripts/sync-shell-assets.mjs --write`. O script só acrescenta o que o boot offline exige e ainda não está no `SHELL_ASSETS`. Confira com `node scripts/sync-shell-assets.mjs --check` (sai com 0).
4. Suba o `CACHE_NAME` em `client/sw.js` (`vox-pwa-v<versão>-<slug>`). Faça isso em todo corte que leve mudança de `client/`, mesmo com a lista igual: arquivo de mesmo caminho e conteúdo novo também só chega ao aparelho com nome novo.
5. Compile o changelog: `python scripts/release_line.py --changelog --summary "<uma linha>"` (junta `changelog.d/*.md` numa entrada datada e apaga os fragmentos; `--dry-run` mostra sem gravar).
6. Gere o metadata por último: `npm run release-line`. Ele roda a suíte, grava `docs/release-metadata.json` (SHA, contagens, `CACHE_NAME`) e atualiza a tabela do README. Nunca edite esse arquivo à mão; `tests/release-metadata-drift.test.js` reprova se o `cache_name` dele não bater com o `sw.js`.
7. `npm run validate` com saída 0, depois abra o PR para `develop`.

## 2. PR de fechamento (`develop` → `main`)
1. Abra o PR depois que o PR de corte estiver no `develop`. Não entra mais nada entre os dois; se entrar mudança de `client/`, refaça o passo 1.
2. Além dos checks de sempre, dois jobs rodam só em PR com base `main`. O `shell-assets-corte` roda `node scripts/sync-shell-assets.mjs --check` e reprova se faltar no `SHELL_ASSETS` algo que o boot offline exige. O `cache-name-corte` (`scripts/check-cache-name-corte.mjs`) compara o `sw.js` do PR com o da ponta da `main` e reprova `SHELL_ASSETS` diferente com o mesmo `CACHE_NAME`. Para rodar à mão: `node scripts/check-cache-name-corte.mjs origin/main`.
3. Confira que o `cache_name` do `docs/release-metadata.json` é o do `sw.js` (o teste `tests/release-metadata-drift.test.js` reprova se não for).
4. O PR precisa de 1 aprovação de quem não o escreveu e de todos os checks verdes.
5. Mescle com **merge commit** (não squash nem rebase): o `develop` e a `main` continuam com o mesmo histórico, e o rollback reverte o release inteiro com um `git revert -m 1`.

## 3. Depois do merge
1. O deploy do PWA (`deploy-pages.yml`) e o do relay (`deploy-relay-hf.yml`) rodam sozinhos.
2. A fumaça (`smoke-pos-deploy.yml`) roda depois de cada deploy bem-sucedido e confere `index.html`, o `CACHE_NAME` e a lista `SHELL_ASSETS` do `sw.js` no ar, e o `/health` do relay. Se falhar, o workflow fica vermelho e abre a issue "Smoke pós-deploy falhou em <sha>".
3. Para conferir à mão, com a `main` do release na árvore de trabalho: `node scripts/smoke-pos-deploy.mjs --pages https://yurikayel.github.io/vox/ --relay <url>`.
4. Abra o PWA num aparelho que já tinha a versão anterior e veja se ele atualiza e abre sem rede.

## 4. Se der errado
Não existe rollback automático. O caminho é reverter o merge na `main` por PR: `node scripts/rollback-main.mjs` (plano) e `--aplicar` (cria a branch `revert/<sha>`), como descrito em [`rollback-e-smoke-pos-deploy.md`](./rollback-e-smoke-pos-deploy.md#rollback). O revert devolve também o `CACHE_NAME` anterior, e os aparelhos voltam para a versão anterior na próxima atualização. Dados já gravados nos aparelhos não voltam.

## O que o CI garante e o que não garante
| Regra | Onde | Bloqueia |
|-------|------|----------|
| `client/sw.js` só muda em branch de corte ou junto do metadata | job `sw-release`, PR para `develop` | sim |
| `SHELL_ASSETS` contém tudo o que o boot offline exige | job `shell-assets-corte`, PR para `main` | sim |
| `SHELL_ASSETS` diferente do da `main` exige `CACHE_NAME` diferente | job `cache-name-corte`, PR para `main` | sim |
| `cache_name` do metadata igual ao do `sw.js` | `tests/release-metadata-drift.test.js` | sim |
| `sw.js` no ar igual ao do commit (nome e lista) | `smoke-pos-deploy.yml`, depois do deploy | avisa por issue; o deploy já aconteceu |
| `CACHE_NAME` novo quando só o conteúdo de um arquivo do shell muda | ninguém | não: é o passo 4 do PR de corte |
