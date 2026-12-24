# scripts/

Scripts de **manutenção do repositório** (desenvolvimento, CI e release). Nada aqui é distribuído para quem usa o Vox.

| Script | Para quê | Como rodar |
|---|---|---|
| `release_line.py` | Gera `docs/release-metadata.json` (SHA, testes, `CACHE_NAME`) e atualiza a tabela do README | `npm run release-line` · `npm run release-metadata` |
| `sync-shell-assets.mjs` (+ `shell-closure-lib.mjs`) | Fecha o `SHELL_ASSETS` do `client/sw.js` sobre o que o boot offline exige (o que o `index.html` pede e o fechamento estático de `app.js`); só acrescenta, em ordem alfabética, e roda no corte pelo `release_line.py` | `node scripts/sync-shell-assets.mjs --check` · `--write` |
| `shell-budget-check.mjs` | Gate do boot crítico Slow 3G e integridade do `SHELL_ASSETS`; mede o precache sem teto de bytes e o grafo estático de módulos de `app.js`, com catraca de módulos "não piora" (medido <= teto) e bytes informativos (`LAN-23`, `PM-02`, `PM-01`) | `node scripts/shell-budget-check.mjs` · `--json` |
| `modulos-medida.mjs` | Régua de módulos do cliente: telas que o boot carrega (catraca em `boot-telas-debt.json`, só desce; conferida em `tests/modulos-medida.test.js`), fechamento por tela, `import()` que não poupa nada e ciclos contando `import()` | `node scripts/modulos-medida.mjs` · `--check` · `--prune` |
| `complexity-audit.mjs` | Mede LLOC, aninhamento e complexidade cognitiva; grava `docs/metrics/baseline-AAAA-MM-DD.*` | `npm run audit:complexity` |
| `layers-audit.mjs` (+ `layers-lib.mjs`) | Confere as camadas do cliente pela árvore sintática: `base` não importa `render`/`app`/`labs`, `render` não importa `app`/`labs`, só `app` carrega o laboratório; dívida antiga em `layers-debt.json` (catraca). Decisão: `docs/adr/035-camadas-e-contextos.md` | `npm run audit:layers` · `npm run audit:layers -- --prune` |
| `docs-audit.mjs` | Confere a documentação: cabeçalho e JSDoc nos exports, `@param`/`@returns`, links relativos e docs órfãos; dívida antiga em `docs-debt.json` (catraca). Norma: `docs/process/documentacao.md` | `npm run audit:docs` · `npm run audit:docs -- --prune` |
| `red-on-base.mjs` (+ `red-on-base-reporter.mjs`) | Vermelho na base (PM-111): roda os testes novos ou alterados do PR contra o código da base; em PR `fix:` exige falha por asserção. Regra: `docs/TESTES.md` §3.4 | `PR_TITLE="fix: …" node scripts/red-on-base.mjs origin/develop` · job `red-on-base` em `ci.yml` |
| `gen-project-map.mjs` | Mapa do projeto em Markdown (~27 mil tokens, < 2 s) para o SHA atual: grafo de `import`/`export` por pasta, rotas `#/...`, flags `vox.lab.*` e fronteiras críticas (IndexedDB, `sw.js`, `assertTableWrite`, `dispatchCampaignOp`, canais de relay e fio). A saída nunca é versionada | `npm run map` · `npm run map -- --out mapa.md` |
| `lint_relay.py` | Lint do relay Python | `npm run lint:relay` |
| `nostr-smoke.mjs` | Teste de fumaça dos relays Nostr e da sinalização (REV-19/REV-09) | `node scripts/nostr-smoke.mjs --signaling` · workflow `nostr-smoke.yml` |
| `mesh-e2e.mjs` | Dois Chromium trocam post assinado por WebSocket e Nostr (PM-99) | `node scripts/mesh-e2e.mjs` · job `e2e-mesh` em `ci.yml` |
| `nostr-ephemeral-relay.mjs` | Relay Nostr efêmero local (`kind 25050`) sem deps para o `mesh-e2e.mjs` | importado por `mesh-e2e.mjs` e `tests/nostr-ephemeral-relay.test.js` |
| `write-oauth-deploy-config.mjs` | Gera `client/config/oauth.json` no deploy a partir de secrets | workflows `deploy-pages.yml` e `deploy-shell-b.yml` |
| `generate_brand_icons.py` | Deriva ícones PWA a partir dos logos em `docs/branding/` | `python scripts/generate_brand_icons.py` |
| `package_permaweb.py` | Valida e empacota o app shell para publicar no Arweave | `python scripts/package_permaweb.py` |
| `test.bat` | Atalho Windows para `npm test` (JS + Python) | `scripts\test.bat` |
| `test-changed.mjs` | Executa apenas os testes JS e Python afetados pelos arquivos alterados (reutiliza `mutate-tier-a-resolve.mjs`) | `npm run test:changed` · `node scripts/test-changed.mjs --dry-run` |
| `legal-compliance-audit.mjs` | Auditoria jurídica/técnica LEG-01..05 (SPDX/LICENSE, mídia, flags BR/CSP/páginas legais, PII em logs, CDN fora do inventário) | `node scripts/legal-compliance-audit.mjs` · `--json` · workflow `nightly-audit.yml` (cron 03h BRT) |

A revisão semântica semanal (diff de 7 dias) usa [`.agents/agents/vox-auditor.md`](../.agents/agents/vox-auditor.md) e o checklist das 5 perguntas hostis — não há arquivo de processo novo. Em PowerShell (manual, fora do cron):

```powershell
git log --since="7 days ago" --name-only --pretty=format: | Sort-Object -Unique
```

Limites de complexidade valem também aqui: [docs/HARDENING.md](../docs/HARDENING.md).
