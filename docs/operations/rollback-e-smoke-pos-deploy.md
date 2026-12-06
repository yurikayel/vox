# Rollback e fumaça pós-deploy da `main`

> **Status:** canônico (runbook) · **Owner:** mantenedor · **Revisado:** 2026-12-06

Complementa [`ops-pages-rollback.md`](./ops-pages-rollback.md) (como o Pages publica e como o SW invalida cache) e [`corte-de-release.md`](./corte-de-release.md) (o passo a passo do release).

A `main` faz deploy sozinha: o PWA vai para o GitHub Pages (`deploy-pages.yml`) e o relay para o Hugging Face Space (`deploy-relay-hf.yml`). Não existe rollback automático.

## Fumaça (automática)
`.github/workflows/smoke-pos-deploy.yml` roda depois de cada deploy bem-sucedido na `main`. Ele usa `scripts/smoke-pos-deploy.mjs` e confere:
- `index.html` do PWA responde 200 com HTML;
- o `sw.js` publicado tem o mesmo `CACHE_NAME` e a mesma lista `SHELL_ASSETS` do commit implantado (repete por até 3 min, o Pages demora a propagar). A lista entra na conta porque um Pages antigo pode servir o mesmo nome com outra lista;
- o relay responde `/health` com `status: ok` e `app: vox-relay` (só se a variável de repositório `VOX_RELAY_URL` existir; sem ela o relay é pulado com aviso).

O passo da fumaça roda em bash com `pipefail`, para que a falha do script não se perca no `| tee smoke.log`. Falhou: o workflow fica vermelho e abre uma issue "Smoke pós-deploy falhou em <sha>". A fumaça avisa depois que já está no ar, por isso o rollback precisa estar à mão. Para rodar à mão: `node scripts/smoke-pos-deploy.mjs --pages https://yurikayel.github.io/vox/ --relay <url>`.

## Rollback
O ambiente `github-pages` só aceita deploy da branch `main`, então "rodar o deploy de uma tag antiga" é bloqueado. O caminho é reverter na `main`:

1. `node scripts/rollback-main.mjs` mostra o último merge da `main` e o plano (dry-run). Para outro merge: `--merge <sha>`.
2. `node scripts/rollback-main.mjs --aplicar` cria a branch `revert/<sha>` a partir de `origin/main` com o `git revert -m 1`. Nada é empurrado. Se a máquina não tiver `user.name`/`user.email` no git (runner de CI), o script usa a identidade `rollback-main` só nesse commit; quem tem identidade configurada assina com a própria.
3. Empurre a branch e abra o PR para a `main` (comandos impressos pelo script). O PR passa pelos checks e pela aprovação exigida da `main`.
4. Depois do merge o deploy roda sozinho e a fumaça confirma. Para forçar o redeploy do relay sem mudar `relay/`: Actions → Deploy Relay Buddy → Run workflow na `main`.

Limites: o revert desfaz o merge inteiro (não só uma parte). Um commit de corte de release volta junto com o `CACHE_NAME`; o Service Worker antigo volta a ser servido e os aparelhos pegam a versão anterior na próxima atualização. Dados já gravados nos aparelhos não voltam.
