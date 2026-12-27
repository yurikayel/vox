# Testes — como rodar, escrever e o que o CI checa

> **Status:** canônico · **Owner:** mantenedor / qualidade · **Revisado:** 2026-11-17 (§4 com os 10 workflows; §3.3 Tier A pelo CODEOWNERS; §4 conferida com o `ci.yml`; §3.4 vermelho na base, PM-111)
> Contagem atual de testes: **só** em [release-metadata.json](./release-metadata.json) (`test_js`, `test_python`).
> **Como relatar e o que é proibido** (PASS / FAIL / NOT RUN / BLOCKED, falso verde, determinismo, auditoria): [process/qualidade-e-evidencia.md](./process/qualidade-e-evidencia.md). Verificação completa antes do merge: `npm run validate`.

## 1. Rodar

```bash
npm test                 # tudo: cliente + relay
npm run test:client      # node --test tests/*.test.js
npm run test:relay       # python -m unittest discover -s relay -p "test_*.py"
node --test tests/civic-post.test.js                   # um arquivo
node --test --test-name-pattern="dm badge" tests/       # por nome
python -m unittest relay.test_server                   # um módulo do relay (na raiz)
npm run test:e2e         # Chromium real, rede de fora bloqueada (fora do CI; ver §3.1)
```

Requisitos: Node 22+ (o CI roda 22 e 24) e Python 3.11+ (o CI roda 3.11 e 3.12). Não há dependência de runtime para testar; `npm install` só traz o ESLint.

`npm run test:changed` roda só os testes afetados pelo que mudou em relação a `origin/develop`: os que têm o nome do módulo, os que o importam, os que importam uma fachada que o reexporta e os que leem a pasta inteira ou seguem os imports do app. Estes últimos não importam o módulo, por isso ficam numa lista (`SWEEPS`, em `scripts/test-changed.mjs`); um teste novo que lista `client/js` ou `tests/` entra nela, e `tests/test-changed.test.js` cobra. Serve para retorno rápido e não substitui `npm run validate`.

## 2. Cliente (`tests/*.test.js`, `node:test`)

- **Um arquivo por módulo ou fluxo**, com o nome do módulo: `tests/<modulo>.test.js`.
- **Ambiente de navegador simulado:** comece com `import "../tests/setup.js";`. Ele define mocks globais (`window`, `localStorage`, `BroadcastChannel`, `navigator`, `location`) para que os ES modules de `client/js/` carreguem em Node. IndexedDB é exercitado pelos próprios módulos (`cache-node.test.js`).
- **Importe o módulo real** com `await import("../client/js/…")`. Prefira testar funções puras exportadas (ex.: `sumUnreadDms` em `render/shell.js`, o classificador em `civic-post.js`).
- **Testes de integridade** leem arquivos do repo com `fs`: `entrypoint-integrity.test.js` (imports do entrypoint resolvem) e testes que conferem `SHELL_ASSETS` do `sw.js` (ex.: `voxels.test.js`). Módulo novo no shell = registrar em `SHELL_ASSETS` + bump de `CACHE_NAME`. `release-metadata-drift.test.js` falha se o `cache_name` de `docs/release-metadata.json` não bater com o `CACHE_NAME` do `sw.js` (REV-03): ao subir a versão do SW, rode `npm run release-line`.
- **Pedir teste (SUB-24):** `subversus-pedir-teste-modelo.test.js` (redutor), `…-jogador.test.js` (botão Rolar) e `…-mestre.test.js` (formulário do Mestre de ponta a ponta: o pedido com CD oculta não grava `dc`, o jogador alvo vê Rolar, a rolagem cai na Crônica e a revelação mostra a CD; entrada inválida não grava; campanha nova com ficha sem dono monta o formulário com a rota do Mestre como alvo, sem expor a CD). `cov-t7-dungeon-controller-actions.test.js` fixa a lista de formulários da Mesa (`SUBMIT_FORMS`).
- **Esqueleto:**

```js
import "../tests/setup.js";
import test from "node:test";
import assert from "node:assert/strict";

const { minhaFuncao } = await import("../client/js/meu-modulo.js");

test("meu-modulo — caso feliz", () => {
  assert.equal(minhaFuncao("x"), "y");
});
```

## 3. Relay (`relay/test_*.py`, `unittest`)

Stdlib pura. `test_server.py` sobe o handler HTTP em memória e exercita as rotas descritas em [relay-api.md](./specs/relay-api.md). Os testes usam diretórios temporários via `VOX_RELAY_*_DIR`, nunca o `.cache/` real. `test_relay_limites_e_rotas.py` (limites de tamanho, entradas ruins, quadros WebSocket) troca as quatro pastas do relay por um diretório temporário em `setUpModule` e devolve as originais no fim; todo teste novo que mexa em pasta do relay faz o mesmo.

### 3.1 E2E no navegador (`e2e/test_*.py`)

`npm run test:e2e` abre Chromium real (Playwright para Python: `pip install playwright` e `python -m playwright install chromium`), com o cliente servido localmente e **toda rede de fora bloqueada**. Cobre entrada e recarga com IndexedDB, as rotas principais, os assistentes em etapas e dois navegadores na malha. **Mesa / VTT:** `e2e/test_vox_e2e.py` (fluxo demo campanha→mesa→ficha→mestre) e `e2e/test_mesa_ttrpg_e2e.py` (modo jogador E5, canvas, rolagem por fórmula, acampamento/calendário, mobile). Só mesa: `python -m unittest e2e.test_mesa_ttrpg_e2e -v`. Não roda no CI; a malha de dois navegadores do CI é `scripts/mesh-e2e.mjs`.

`python e2e/auditoria_a11y_rotas.py --out saida.json` (fora do `test:e2e` e do CI) mede a acessibilidade nas rotas principais (13) num Chromium real: nome dos controles na árvore de acessibilidade, rótulo dos campos, ordem de Tab, foco visível, contraste, alvo de 24 px e reflow a 320 px e a 200% de zoom. Resultado e limites em [a11y/auditoria-lan22-rotas.md](./a11y/auditoria-lan22-rotas.md).

`python e2e/relatorio_alvos_de_toque.py --out saida/` (fora do `test:e2e` e do CI, **modo relatório**: sempre sai com 0) mede alvos de toque abaixo de 44 px (`boundingBox()`) e texto com `font-size` abaixo de 12 px no Acampamento, na Mesa, na Ficha e na tela do Mestre, como Mestre e como jogador, a 390×844 e a 1280×800, e grava `alvos-de-toque.json` e `alvos-de-toque.md`. `VOX_TOUCH_STRICT=1` faz o script sair com 1 se houver algum alvo abaixo do mínimo (uso futuro; nada o liga hoje). A medição é do helper `e2e/touch_targets.py`, coberto por `e2e/test_touch_targets_helper.py`. Mede só o estado inicial de cada tela: painéis que abrem por toque não entram.

### 3.1.0 Nenhum roteiro fala com servidor real

O app liga a sinalização sozinho ao abrir, mesmo sem conta. Um roteiro que o abre com o `client/config/signaling.json` publicado anuncia a conta de teste no servidor de verdade e em relays Nostr, e o post de teste pode ficar no aparelho de outra pessoa. Por isso, em `e2e/`, `scripts/` e `tests/`:

- **Abra o navegador só pelo ajudante:** `abrir_navegador` (`e2e/navegador.py`) ou `launchIsolatedBrowser` (`scripts/e2e-lib.mjs`). Ele só resolve 127.0.0.1. Isso segura HTTP, WebSocket, STUN por nome e service worker. `ctx.route` sozinho não basta: não pega WebSocket e, com o service worker ligado, não vê os pedidos dele.
- **Sirva o app pelo servidor comum:** `_start_static_server` ou `_QuietHandler` (`e2e/test_vox_e2e.py`), ou `startStaticClientServer` (`scripts/e2e-lib.mjs`). Ele responde `/config/signaling.json` com a sinalização vazia. Com `--base-url` de outro servidor, use `_new_isolated_page`, que entrega a mesma resposta.
- **`nostrSignaling.enabled: false` é obrigatório.** Listas vazias não desligam o Nostr: com `nostrRelays: []` o app completa com os relays embutidos no código. `signaling_cfg` e `signalingConfig` só trocam o que citam; o resto continua vazio.
- **Portas 3920 e 3921:** aberto em 127.0.0.1, o app procura ali um nó da Vox e manda a ele o que publica. O ajudante barra as duas. Um servidor do seu teste usa porta livre.

A regra de nomes e a sinalização vazia ficam em `e2e/isolamento.json`, lido pelos dois ajudantes. `e2e/test_isolamento_e2e.py` prova o bloqueio no Chromium. Para provar um vazamento, use servidores seus em 127.0.0.1, nunca o serviço real.

`tests/e2e-isolamento.test.js` (no `npm test`) lê o texto dos arquivos `.py`, `.js`, `.ts` (e variantes), `.sh`, `.ps1`, `.bat` e `.cmd` de `e2e/`, `scripts/` e `tests/`, e o dos arquivos de fora que eles importam ou citam pelo nome. Reprova:

- quem importa ou chama o Playwright (ou Puppeteer, Selenium). A lista `IMPORTAM`, no teste, traz os oito que entregam `pw` ao ajudante ou conferem a instalação; `expect` é livre;
- quem cita o motor `chromium`, `firefox` ou `webkit`, ou chama `launch`, fora dos dois ajudantes;
- subprocesso ou arquivo de linha de comando que cite um navegador, e quem abra o navegador padrão do sistema;
- quem passe `--host-resolver-rules` ou `--proxy-server` ao ajudante;
- quem use o ajudante com servidor próprio, ou crie contexto sem o servidor comum.

A guarda não executa nada. Ela não vê nome montado em pedaços (`"chro" + "mium"`), caminho de executável vindo de variável sem nome de navegador, pacote de `node_modules` que abra navegador por dentro, comandos do `package.json` nem dos workflows. Nesses casos, quem revisa confere.

### 3.1.1 Login no navegador (`scripts/login-e2e.mjs`, LT-08)

Chromium real contra um servidor estático em loopback, com HTTP e WebSocket de fora recusados e toda tentativa anotada. Cada aparelho é um navegador próprio, com perfil vazio.

- **Prepara:** cria uma conta só com nome e apaga; cria outra com e-mail e senha, lê as 12 palavras em `#/frase`, baixa o kit e o `.voxid` e apaga o aparelho.
- **Volta** por link, código `VOX1:`, `.txt`, `.voxid` e 12 palavras. Em todas, o endereço público é o mesmo (também depois de recarregar), a idade é perguntada e um post novo sai assinado pela conta. Pelas palavras, a conta só abre depois de "É esta mesmo".
- **Palavras trocadas que formam outra conta:** a tela avisa que pode ser outra, vazia, e nada é gravado antes do sim. "Voltar e corrigir" deixa digitar as certas.
- **Recusa** senha errada, texto sem kit, `.voxid` cortado, palavra inexistente, palavra faltando e e-mail e senha sem cofre. Num aparelho que já tem outra conta, a recusa do `.voxid` no Perfil não mexe na conta nem nas chaves dela.
- **Vazamento:** senha e palavras não podem aparecer em pedido, console, endereço da página, `localStorage`, `sessionStorage` nem no terminal (`scripts/e2e-secrets.mjs`). O IndexedDB não é examinado.

Manual, fora do CI. Precisa do `playwright-core` para Node: na raiz (`npm install --no-save playwright-core`) ou em `PLAYWRIGHT_CORE_PATH`. Quem já tem o Playwright do Python não instala nada: aponte para `<site-packages>/playwright/driver/package/index.mjs`. `CHROMIUM_EXECUTABLE_PATH` escolhe um Chrome já instalado. Guardiões, QR, cópia num servidor e malha com dois aparelhos não entram aqui; ver [plano-testes-login.md](./process/plano-testes-login.md) §5.

### 3.2 Cobertura: métrica com catraca

Desde 22/11/2026 (decisão do mantenedor) a cobertura é medida e tem piso que só sobe; a meta é **90%** no cliente e no relay.

- `npm run coverage:js` (`scripts/coverage.mjs`): roda `node:test` com `--experimental-test-coverage` e conta só **linhas de código** de `client/js` e `client/aviso` (linhas em branco e de comentário ficam fora, medidas pelos tokens do espree; JSDoc novo não infla o número). Arquivo de produção que nenhum teste carrega entra com 0%. `--lcov <arquivo>` reaproveita um lcov pronto.
- `npm run coverage:py` (`scripts/py_coverage.py`, Python 3.12+, só biblioteca padrão): roda a descoberta do `test:relay` com `sys.monitoring` e conta instruções do AST (docstrings fora) em `relay/*.py`.
- Pisos em `scripts/coverage-floor.json`; `--raise` sobe o piso para o valor medido e nunca desce. Linha de base em 22/11: cliente 78,8%, relay 91,9%. Em 23/11, depois dos lotes T1–T7: cliente 95,3%, relay 91,9% (pisos atuais; meta 90%).

A métrica não muda a regra do teste: todo teste confere algo observável (retorno, DOM, chamada, estado). Proibido teste vazio, excluir arquivo da medição ou comentário `c8 ignore`/`istanbul ignore` para subir o número. A varredura de 2026-11-16 (99 arquivos `coverage-*`) foi triada: os defeitos reais viraram correções com teste próprio (`tests/achados-cobertura.test.js`).

### 3.3 Tier A: o que exige mais prova

O Tier A dos testes são as linhas de `client/js/` do [`.github/CODEOWNERS`](../.github/CODEOWNERS): identidade (`identity/`), cofre (`vault/`), formato de assinatura (`sig-format.js`), DM cifrada (`crypto-dm.js`) e caixa de entrada (`inbox.js`). Não há outro mapa de risco. `tests/codeowners-paths.test.js` reprova linha que aponta para caminho que não existe mais, para a marca de sensível não sumir quando um arquivo muda de pasta. A identidade está congelada desde 17/11/2026: nessas pastas, só correção de bug ou mudança de lugar sem mudança de comportamento.

Rodada semanal: `.github/workflows/mutation-weekly.yml` (domingo 04:30 UTC, ou `workflow_dispatch`) roda `npm run audit:mutate:tier-a -- --base <árvore vazia do git>`, isto é, o Tier A inteiro e não só o diff do PR. O score e os sobreviventes saem no resumo do job; é informativo, sem piso e fora dos checks obrigatórios.

### 3.4 Vermelho na base: o teste prova o defeito? (PM-111)

O job `red-on-base` do CI (só em PR) roda `scripts/red-on-base.mjs`: monta o código da base do PR num diretório temporário, põe por cima a pasta `tests/` do PR e os `relay/test_*.py` alterados, e roda só os testes novos ou alterados (`tests/*.test.js` e `relay/test_*.py`).

- **PR `fix:`** (título em Conventional Commits): ao menos um desses testes precisa falhar **por asserção** na base (`AssertionError` no Node, `failures` no `unittest`). Se nenhum falha assim, o teste não prova o defeito que o PR diz corrigir, e o job reprova. PR `fix:` sem teste novo ou alterado também reprova.
- **Falha por import, sintaxe, tipo ou função que não existe na base é inconclusiva** e não conta: o teste pode estar só chamando código novo, sem conferir o defeito.
- **Qualquer outro PR** (`feat:`, `docs:`, `refactor:`…): o resultado só aparece no resumo do job.
- **Rótulo `red-on-base:skip`:** para PR `fix:` sem defeito de código para provar (CI, documentação, configuração). O resumo registra que foi pulado.

Rodar localmente: `node scripts/red-on-base.mjs origin/develop` com `PR_TITLE="fix: …"`. Os testes do próprio script (`tests/red-on-base.test.js`) usam um repositório git de mentira com um PR que prova o defeito e outro que só chama função nova.

## 4. O que o CI checa (`.github/workflows/ci.yml`)

| Job | O que faz | Bloqueia merge? |
|---|---|---|
| `lint-client` + `test-client-shard` (4 fatias) agregados em `test-client` (Node 22, 24) | `npm audit --audit-level=high` (LAN-20) · `node --check` em todo `client/js` e no `sw.js` · `npm run audit:complexity` (grava `docs/metrics/baseline-*.json` como artefato) · `npm run audit:docs` e `npm run audit:layers` (catracas) · `npm run lint` (ESLint em `client/js`, `sw.js` e `workers/`; **não** cobre `tests/`) · `npm run test:client` (Node 22) ou `npm run coverage:js` (Node 24, com catraca de cobertura, §3.2) | Sim |
| `test-relay` (Python 3.11, 3.12, 3.15) | `py_compile` · `npm run test:relay` (3.11 e 3.15) ou `npm run coverage:py` (3.12, com catraca, §3.2) · `lint:relay` (ruff: pyflakes e complexidade acima de 15) · ruff de estilo e tamanho de função | Sim, exceto o ruff de estilo (só informa) |
| `e2e-mesh` (PM-99) | Dois Chromium sem tela (`playwright-core` instalado sem `package.json`) trocam um post assinado por WebSocket e por Nostr (`scripts/mesh-e2e.mjs`); a rodada Nostr usa relay local, sala única e recusa os relays públicos (`scripts/e2e-ws-guard.mjs`); limite de 10 min | Sim |
| `red-on-base` (só PR, PM-111) | Roda os testes novos ou alterados contra o código da base (§3.4); resultado no resumo do job | Sim em PR `fix:` (salvo rótulo `red-on-base:skip`); nos outros só informa |
| `security-audit` | Grep por chaves privadas (`BEGIN … PRIVATE KEY`) | Sim |
| `pilot-freeze` (só PR) | Com `PILOT_FREEZE=1` ou `.github/pilot-freeze.flag`, falha PRs que tocam `client/js/**`, salvo label `pilot-hotfix` | Sim, quando ativo |
| `interno-publico-edicao.yml` (PR, só ao editar título ou corpo) | Roda só a catraca `Interno × público` (`scripts/internal-audit.mjs`) com o texto novo do PR; o `ci.yml` não recomeça na edição | Não (informativo) |
| `codeql.yml` (PR e push em `main`/`develop`, e semanal) | Análise estática do GitHub CodeQL | Conforme o ruleset do repositório |
| `vox-populi-windows-smoke.yml` | PyInstaller + smoke do Vox Populi no Windows | Sim |
| `nostr-smoke.yml` (semanal) | Publica e lê um evento efêmero em cada relay Nostr do pool (REV-19) | Não (agenda) |
| `deps-mensal.yml` (dia 1 de cada mês, 09:00 UTC; também manual) | `npm audit` · teste de inventário · hash de CDN contra [DEPENDENCIAS.md](./DEPENDENCIAS.md) (`scripts/deps-check-cdn.mjs`) · `npm outdated` no resumo (LAN-20); falha agendada abre issue `alerta-automatico` (PM-61). **Ainda sem execução registrada:** `gh run list --workflow deps-mensal.yml` não devolve nenhuma em 17/11, então o fluxo não foi observado de ponta a ponta | Não (agenda) |
| `sentinel-keepalive.yml` (a cada 14 min; também manual) | `curl` em `/health` de cada nó sentinela (segredos `SENTINEL_NODE_1…3`; sem segredo, usa `vox-sentinel.onrender.com`); falha gera alerta | Não (agenda) |
| `deploy-pages.yml` (push em `main` que toque `client/**`, `docs/**` ou o script de OAuth; também manual) | Monta `_site` com `client/*` e publica no GitHub Pages | Não (deploy) |
| `deploy-shell-b.yml` (mesmo gatilho do Pages; manual exige digitar `DEPLOY`) | Publica `client/` no Cloudflare Pages (shell B); sem os segredos `CLOUDFLARE_*` só avisa e não publica | Não (deploy) |
| `deploy-relay-hf.yml` (push em `main` que toque `relay/**`; também manual) | Sincroniza `relay/` no Space do Hugging Face; sem `HF_TOKEN`/`HF_SPACE` só avisa e não publica | Não (deploy) |
| `release-binarios.yml` (PR que toque `android/**` ou `packaging/*-windows*/**`; tag `v*`; manual) | No Windows: PyInstaller (`VoxPopuli.exe`), `Vox.exe` (csc + WebView2) e APKs, com `SHA256SUMS` e atestado (atestado e Release num job `publicar` separado, com `contents: write`, que não roda em PR); roda nos PRs como build de prova | Não listado no `ci.yml`; **a confirmar** se o ruleset o exige |

### 4.1 Quais E2E rodam onde (PM-117)

Hoje `scripts/mesh-e2e.mjs` roda em todo PR e, dos E2E Python, só `test_fairplay_e2e.py` e `test_mesa_rede_e2e.py` rodam em PR, no job `e2e-seletivo` do `ci.yml` (três jobs em paralelo, um por arquivo de teste) e só quando o PR toca os caminhos deles ([#707](https://github.com/yurikayel/vox/pull/707), `scripts/e2e-seletivo.mjs`); a tabela gerada abaixo ainda mostra esses dois como nightly, porque o inventário só lê o gatilho do workflow. Os outros E2E Python (`npm run test:e2e`) rodam na agenda diária (`nightly-audit.yml`), então um defeito achado por eles só aparece no dia seguinte. Os de apoio e os manuais não rodam em workflow nenhum. A tabela sai de `npm run audit:e2e` e um teste a confere com os workflows: se um E2E mudar de lugar ou aparecer, a tabela precisa mudar junto. O gatilho é o do workflow que chama o E2E; `if:` de job não é lido.

| Arquivo | Onde roda |
|---|---|
| `e2e/auditoria_a11y_rotas.py` | manual (nenhum workflow) |
| `e2e/capture_dungeon_ui.py` | manual (nenhum workflow) |
| `e2e/navegador.py` | manual (nenhum workflow) |
| `e2e/relatorio_alvos_de_toque.py` | manual (nenhum workflow) |
| `e2e/sinais.py` | manual (nenhum workflow) |
| `e2e/test_alvos_24px_e2e.py` | nightly (nightly-audit.yml) |
| `e2e/test_conta_foco_erros_e2e.py` | nightly (nightly-audit.yml) |
| `e2e/test_conta_local_banner_e2e.py` | nightly (nightly-audit.yml) |
| `e2e/test_conversa_enviar_livre_e2e.py` | nightly (nightly-audit.yml) |
| `e2e/test_convite_depois_da_entrada_e2e.py` | nightly (nightly-audit.yml) |
| `e2e/test_diorama_e2e.py` | nightly (nightly-audit.yml) |
| `e2e/test_fairplay_e2e.py` | nightly (nightly-audit.yml) |
| `e2e/test_ficha_assistente_e2e.py` | nightly (nightly-audit.yml) |
| `e2e/test_hud_painel_e2e.py` | nightly (nightly-audit.yml) |
| `e2e/test_isolamento_e2e.py` | nightly (nightly-audit.yml) |
| `e2e/test_mesa_alvos_e2e.py` | nightly (nightly-audit.yml) |
| `e2e/test_mesa_dados_e2e.py` | nightly (nightly-audit.yml) |
| `e2e/test_mesa_denunciar_e2e.py` | nightly (nightly-audit.yml) |
| `e2e/test_mesa_expulsao_admissao_e2e.py` | nightly (nightly-audit.yml) |
| `e2e/test_mesa_f5_mestre_e2e.py` | nightly (nightly-audit.yml) |
| `e2e/test_mesa_lote2_e2e.py` | nightly (nightly-audit.yml) |
| `e2e/test_mesa_mapa_e2e.py` | nightly (nightly-audit.yml) |
| `e2e/test_mesa_mvp_atos_1_3_e2e.py` | nightly (nightly-audit.yml) |
| `e2e/test_mesa_rede_e2e.py` | nightly (nightly-audit.yml) |
| `e2e/test_mesa_sync_e2e.py` | nightly (nightly-audit.yml) |
| `e2e/test_mesa_ttrpg_e2e.py` | nightly (nightly-audit.yml) |
| `e2e/test_mesa_visao_a11y_e2e.py` | nightly (nightly-audit.yml) |
| `e2e/test_offline_boot_e2e.py` | nightly (nightly-audit.yml) |
| `e2e/test_offline_honesto_e2e.py` | nightly (nightly-audit.yml) |
| `e2e/test_peca_de_quem_joga_e2e.py` | nightly (nightly-audit.yml) |
| `e2e/test_perfil_abas_e2e.py` | nightly (nightly-audit.yml) |
| `e2e/test_rascunho_post_e2e.py` | nightly (nightly-audit.yml) |
| `e2e/test_rede_alvos_e2e.py` | nightly (nightly-audit.yml) |
| `e2e/test_sinais_helper.py` | nightly (nightly-audit.yml) |
| `e2e/test_subversus_entrada_e2e.py` | nightly (nightly-audit.yml) |
| `e2e/test_titulos_h1_e2e.py` | nightly (nightly-audit.yml) |
| `e2e/test_topico_reflow_e2e.py` | nightly (nightly-audit.yml) |
| `e2e/test_touch_targets_helper.py` | nightly (nightly-audit.yml) |
| `e2e/test_trocar_de_ficha_e2e.py` | nightly (nightly-audit.yml) |
| `e2e/test_ui_alvos_44_e2e.py` | nightly (nightly-audit.yml) |
| `e2e/test_ui_feed_aviso_e2e.py` | nightly (nightly-audit.yml) |
| `e2e/test_ui_inicio_praca_e2e.py` | nightly (nightly-audit.yml) |
| `e2e/test_ui_toast_faixa_e2e.py` | nightly (nightly-audit.yml) |
| `e2e/test_vinculo_parental_e2e.py` | nightly (nightly-audit.yml) |
| `e2e/test_vitrine_entrada_e2e.py` | nightly (nightly-audit.yml) |
| `e2e/test_vox_e2e.py` | nightly (nightly-audit.yml) |
| `e2e/touch_targets.py` | manual (nenhum workflow) |
| `e2e/verify_mesa_guide_refs.py` | manual (nenhum workflow) |
| `scripts/login-e2e.mjs` | manual (nenhum workflow) |
| `scripts/mesh-e2e.mjs` | PR (ci.yml) |
| `scripts/offline-e2e.mjs` | manual (nenhum workflow) |

**Estado em 28/11 (texto à mão, fora da tabela gerada; envelhece):** os três vermelhos de 27/11 estão consertados em `develop`: `test_fairplay_e2e.py` e `test_mesa_rede_e2e.py` (auxiliar do E2E sem os campos que o selo compara, [#698](https://github.com/yurikayel/vox/pull/698)) e `test_vox_e2e.py` `test_03` (E2E sem a flag `vox.lab.mesa-rede`, [#725](https://github.com/yurikayel/vox/pull/725)); os três ficaram verdes em 3 de 3 execuções. O que aparece agora é `test_hud_painel_e2e.py` `test_31_painel_alto_em_390x844`: intermitente em `0e479c91`: 6 de 6 vermelhos na medição (3 da §4.2 e 3 de reteste) e 5 de 6 verdes num reteste posterior. Erro observado: falha de asserção "o painel não cobre a barra de painéis" (`panel["bottom"] <= bar["top"]` ou `panel["top"] >= bar["bottom"]` deu falso). Não é determinístico na história: em `c6643bb4` o reteste deu 3 verdes e 1 vermelho em 4, e em `f6e3bdc2` 1 verde e 1 vermelho em 2. Causa provável (não confirmada): o teste mede o retângulo do painel e o da barra logo após o layout, sob a carga da máquina; falta confirmar com uma execução em máquina ociosa. Cada falha vermelha pode levar até 90 s (`VOX_E2E_WAIT_MS=90000`), o que pesa no limite de 20 min da agenda.

**Próximos passos do PM-117:** (1) investigar o `test_31` do HUD (vermelho intermitente) e tratá-lo com um `node:test` que falhe na base, se o defeito for do app; (2) um job de PR com os E2E Python estáveis (hoje o `e2e-seletivo` cobre só fairplay e mesa em rede, e só quando o PR toca os caminhos deles); (3) só depois ampliar esse job. Até lá, a nightly é o único gate dos demais E2E Python.

### 4.2 O que cada E2E cobre, quanto leva e em que estado está (PM-117)

Medido em 28/11/2026, na máquina do mantenedor (Windows, Python 3.12.10 com Playwright), no commit `0e479c91` (que já inclui o #694 e o #725). Tempo = mediana de 3 execuções em série (3 rodadas, os 8 módulos em cada uma), em segundos de parede, com o comando da coluna; entre parênteses, o menor e o maior tempo. Cada módulo Python roda com `python -m unittest e2e.<módulo> -v`. **A máquina não estava ociosa:** a CPU estava entre 5% e 100% (média de 70%, amostrada logo antes de cada execução) por causa de outros processos, e ainda marcava 71% depois da medição. Por isso os tempos valem como ordem de grandeza (limite superior), não como linha de base limpa; a soma das medianas é 424,7 s (7,1 min). Tabela escrita à mão; `tests/e2e-inventory.test.js` confere que ela lista os mesmos arquivos da §4.1. Os números envelhecem: remeça ao mudar o teste.

| Arquivo | Cobre | Tempo (mediana de 3) | Estado |
| --- | --- | --- | --- |
| `e2e/auditoria_a11y_rotas.py` | auditoria de acessibilidade nas rotas principais (LAN-22) | NOT RUN: não é teste, mede e escreve um JSON | n/a |
| `e2e/capture_dungeon_ui.py` | captura de telas da Dungeon | NOT RUN: não é teste, só gera imagens | n/a |
| `e2e/navegador.py` | ajudante que abre o Chromium dos E2E sem saída para a rede (§3.1.0) | NOT RUN: não é teste, é biblioteca | n/a |
| `e2e/relatorio_alvos_de_toque.py` | relatório de alvos de toque abaixo de 44 px e texto abaixo de 12 px no Acampamento, Mesa, Ficha e tela do Mestre, nos papéis Mestre e jogador, a 390×844 e 1280×800 | NOT RUN: não é teste, mede e escreve um JSON e uma tabela Markdown | n/a |
| `e2e/sinais.py` | helper de sinais de estado dos E2E: mede o elemento depois das animações e transições finitas que o afetam, e espera o registro do `localStorage` ou o texto da tela chegar ao estado pedido, ou o nó parar de ser trocado, no lugar de espera fixa | NOT RUN: não é teste, é biblioteca | n/a |
| `e2e/test_alvos_24px_e2e.py` | Editar e Apagar do post, "Algo errado aqui?" do rodapé e Desfazer do toast com 24 px de altura e de largura no mínimo, a 390 e a 1280 px (2 testes) | 6,1 s (`python -m unittest e2e.test_alvos_24px_e2e -v`) | estável (3 de 3 verdes) |
| `e2e/test_conta_foco_erros_e2e.py` | entrada de conta a 390 px: "Entrar" vazio não perde o foco, erro de nome marca o campo (aria-invalid e aria-describedby), "Mostrar senha" mantém o nome do botão, campo de nome com autocomplete (4 testes) | 9,1 s (`python -m unittest e2e.test_conta_foco_erros_e2e -v`) | estável (3 de 3 verdes) |
| `e2e/test_conta_local_banner_e2e.py` | faixa de conta local a 390×844: nada do conteúdo fica atrás dela no fim de Acampamento, Mesa e Ficha, o campo focado rola para acima dela, "Agora não" devolve o espaço (5 testes) | 17,1 s (`python -m unittest e2e.test_conta_local_banner_e2e -v`) | estável (3 de 3 verdes) |
| `e2e/test_conversa_enviar_livre_e2e.py` | conversa de DM no celular (320×640 e 375×820): depois de digitar, o centro de Enviar e do campo não cai na faixa de conta local (2 testes) | 14,6 s (`python -m unittest e2e.test_conversa_enviar_livre_e2e -v`) | estável (5 de 5 verdes) |
| `e2e/test_convite_depois_da_entrada_e2e.py` | convite da mesa em dois navegadores com o relay local: com a entrada aberta (e ao recarregar, voltar ou cancelar) nada conecta, o Mestre conta zero e a tela não mostra a mesa; concluída a entrada, conecta sozinha e uma rolagem verificada chega; "Ajustar rede depois" guarda o convite e Voltar conecta; sem "Pular", sem envio do nome antes da idade, contato antigo vira contato sem desviar e quem entrou sem nome só vê o pedido do nome (5 testes) | 127,6 s (`python -m unittest e2e.test_convite_depois_da_entrada_e2e -v`) | estável (1 de 1 verde com os 5 testes; 5 de 5 nos 4 primeiros) |
| `e2e/test_diorama_e2e.py` | diorama: o mestre vê e clica tudo, o jogador não clica fora da área revelada, gestos, o estado não carrega nada dentro da névoa (5 testes) | 93,7 s (`python -m unittest e2e.test_diorama_e2e -v`; 83,1 a 201,0 s) | estável (3 de 3 verdes, 5 testes OK); o tempo varia muito com a carga |
| `e2e/test_fairplay_e2e.py` | selo verificado em três abas, valor errado não verifica, flag desligada não cria ops, mestre aprova e recusa entrada, aba fechada antes do commit (6 testes) | 69,7 s (`python -m unittest e2e.test_fairplay_e2e -v`; 68,9 a 114,0 s) | estável (3 de 3 verdes, 6 testes OK) desde o [#698](https://github.com/yurikayel/vox/pull/698) |
| `e2e/test_ficha_assistente_e2e.py` | F5 no meio do modo guiado descarta o rascunho; modo rápido cria ficha só com o nome; o nome do item tem largura mínima a 1280, 1024 e 390 px, com e sem o envoltório do erro (4 testes) | 28,7 s (`python -m unittest e2e.test_ficha_assistente_e2e -v`; execuções de 25,9 a 69,2 s, com outra rodada pesada ocupando a máquina) | estável (3 de 3 verdes), tempo varia |
| `e2e/test_hud_painel_e2e.py` | painel alto em 1280×840 e em 390×844 (2 testes) | 17,7 s (`python -m unittest e2e.test_hud_painel_e2e -v`; 13,1 a 20,5 s) | intermitente: 6 de 6 vermelhos na medição e 5 de 6 verdes num reteste posterior; `test_31_painel_alto_em_390x844` é o teste que oscila (1 de 2 testes); também intermitente em commits anteriores, causa não confirmada (detalhe na §4.1) |
| `e2e/test_isolamento_e2e.py` | o navegador dos E2E não alcança nome de fora por HTTP, WebSocket nem STUN, não alcança um nó da Vox nas portas 3920 e 3921 da máquina, e o servidor do teste entrega a sinalização vazia; os "servidores de fora" são sockets do próprio teste (4 testes) | 6,2 s (`python -m unittest e2e.test_isolamento_e2e`) | sem histórico longo |
| `e2e/test_mesa_alvos_e2e.py` | Mesa em 375 px: barra de painéis do HUD sem botão cortado, chips com 44 px, campo de nome do tray legível e dock acima da faixa de conta (1 teste) | 4,0 s (`python -m unittest e2e.test_mesa_alvos_e2e -v`; uma medição em 05/12) | estável na medição de 05/12, sem histórico longo |
| `e2e/test_mesa_dados_e2e.py` | Mesa, lote 5 (dados e crônica): bandeja compacta com modo de rolagem segmentado e crônica com avatar no autor, sem rolagem lateral em 390 px (2 testes) | 6,4 s (`python -m unittest e2e.test_mesa_dados_e2e -v`; uma medição em 04/12) | estável na medição de 04/12 (OK em 1 execução), sem histórico longo |
| `e2e/test_mesa_denunciar_e2e.py` | Mesa em 375 e 390 px: atalhos fixos Carta X e Denunciar com 44 px, sem rolar, sem cobrir dock (fechado ou aberto), faixa de conta nem Carta X, denúncia guardada em 3 toques sem escrever, e o percurso do jogador a 320 px pelo teclado com o que sai pela rede anotado (7 testes) | 19,9 s (`python -m unittest e2e.test_mesa_denunciar_e2e -v`; uma medição em 05/12) | estável na medição de 05/12, sem histórico longo |
| `e2e/test_mesa_expulsao_admissao_e2e.py` | Mesa, expulsão com três papéis (Mestre, jogadora que fica, expulso): depois de expulsar, quem fica segue recebendo, o expulso que recarrega a mesma aba mantém a identidade e segue recusado, o que abre o convite em aba nova fica esperando sem a mesa e aparece na fila do Mestre, e só "Deixar entrar" devolve a mesa (1 teste) | 14,4 s (`python -m unittest e2e.test_mesa_expulsao_admissao_e2e -v`; média de 3 medições em 06/12) | estável na medição de 06/12 (OK em 3 execuções), sem histórico longo |
| `e2e/test_mesa_f5_mestre_e2e.py` | Mesa, F5 do Mestre com dois papéis: depois de recarregar, o Mestre segue na Visão Mestre com a mesma chave e o mesmo convite, a chave privada está no cofre de chaves da conta (fora da linha da campanha) e não é extraível, pausar e retomar chegam ao jogador sem ele recarregar, expulsar grava no documento, e a aba do jogador segue jogador quando a rota do Mestre é espelhada; rota de mesa que não existe mostra "Mesa não encontrada" com o título em foco, sem abrir outra campanha (2 testes) | 13,1 s (`python -m unittest e2e.test_mesa_f5_mestre_e2e -v`; uma medição em 06/12) | estável na medição de 06/12 (OK em 3 execuções), sem histórico longo |
| `e2e/test_mesa_lote2_e2e.py` | Mesa, lote 2 de polimento: dock de ferramentas recolhível, menu de ações do token, iniciativa recolhível com PV na linha e dock como bottom sheet recolhido em 390 px (4 testes) | 10,4 s (`python -m unittest e2e.test_mesa_lote2_e2e -v`; uma medição em 04/12) | estável na medição de 04/12 (OK em 3 execuções), sem histórico longo |
| `e2e/test_mesa_mapa_e2e.py` | Mesa, lote 3 (mapa primeiro): canvas com mais da metade da janela, dock em grupos com ferramenta ativa e alvos de 44 px no celular, roster com avatar e iniciativa com selo de turno, e primeira tela do celular (320×568 e 360×640) com vez, mapa, campo de fala e Rolar sem rolar (4 testes) | 31,3 s (`python -m unittest e2e.test_mesa_mapa_e2e -v`; uma medição em 25/12) | OK em 13 de 14 execuções em 25/12; a outra teve 1 erro, sem log guardado e não reproduzido |
| `e2e/test_mesa_mvp_atos_1_3_e2e.py` | MVP da mesa presencial, Atos 1 a 3 do roteiro de playtest, sem flag `vox.lab.*`: roteiro "Primeira mesa", convite e entrada do jogador, NPC da camada do Mestre fora da visão do jogador, mapa (névoa, porta, andares), iniciativa e condição sem vazar, chip "Só para o Mestre" nas rolagens, 390 px sem estouro (9 testes; o passo 1.3 injeta a op forjada do jogador, o 3.3 usa a tela "Pedir teste" do Mestre) | 68,4 s (`python -m unittest e2e.test_mesa_mvp_atos_1_3_e2e -v`; 59,4 a 80,4 s) | estável (5 de 5 verdes, `OK`, 9 de 9 rodam; os skips do passo 1.3 e do pedido de teste 3.3 saíram porque #895, #896 e #897 foram mesclados) |
| `e2e/test_mesa_rede_e2e.py` | dois contextos conectam e o token chega ao jogador por RTC; rolagem verificada pela rede; o jogador lê a nota inteira e o segredo do Mestre não sai do aparelho dele (3 testes; tempo e estabilidade medidos com 2) | 25,6 s (`python -m unittest e2e.test_mesa_rede_e2e -v`; 17,2 a 43,7 s) | estável (3 de 3 verdes, 2 testes OK) desde o [#698](https://github.com/yurikayel/vox/pull/698) |
| `e2e/test_mesa_sync_e2e.py` | criar campanha, entrar com snapshot, não mover o token do mestre (mover o próprio está em `test_peca_de_quem_joga_e2e.py`), camada do mestre nunca chega ao jogador, rolagem pública nas duas crônicas (5 testes) | 58,7 s (`python -m unittest e2e.test_mesa_sync_e2e -v`; 32,2 a 83,0 s) | estável (3 de 3 verdes, 5 testes OK) |
| `e2e/test_mesa_ttrpg_e2e.py` | fluxos da Mesa TTRPG, testes 07 a 15 (10 testes) | 56,5 s (`python -m unittest e2e.test_mesa_ttrpg_e2e -v`; 55,6 a 91,4 s) | em observação: verde em 3 de 3 (10 testes OK), tempo varia bastante com a carga |
| `e2e/test_mesa_visao_a11y_e2e.py` | botão "Visão: Jogador/Mestre" da Mesa sem `aria-pressed` e com o nome acessível dizendo a troca (1 teste) | 4,5 s (`python -m unittest e2e.test_mesa_visao_a11y_e2e -v`) | estável (3 de 3 verdes) |
| `e2e/test_offline_boot_e2e.py` | boot offline de verdade (F95): instala o SW, deixa no cache só o `SHELL_ASSETS`, derruba o servidor e recarrega; o app desenha sem erro e sem arquivo do shell falhando, `#/backup`, `#/guardioes`, `#/voltar`, `#/frase` e `#/status` (lista offline) abrem com o mesmo título de antes, e as telas sob demanda (`#/voxpedia`, `#/ajuda/teste`) mostram o aviso com "Tentar de novo" em vez de página vazia (3 testes) | 26,9 s (`python -m unittest e2e.test_offline_boot_e2e -v`; verde com o precache fechado; na `develop` atual fica vermelho, 3 falhas, 71,5 s) | vermelho com o precache da `develop` (SW v7.175): é a prova do F95; com o `SHELL_ASSETS` gerado por `scripts/sync-shell-assets.mjs`, as cinco telas offline como raízes e o F98 (telas sob demanda pelo `lazyModule`), os três passam |
| `e2e/test_offline_honesto_e2e.py` | o que o app diz e mostra sem internet, a 320 px, claro e escuro: publicar avisa que o post está guardado no aparelho; Sobre, avisos e novo aviso mostram o cartão com "Tentar de novo" e abrem ao recarregar com a internet de volta; "Nova ficha" avisa em português; a comunidade abre em até 3 s com o servidor mudo; o selo da rede nos Ajustes passa a "Offline" quando a internet cai; a resposta do servidor não apaga a convocação em escrita (12 testes) | 26,4 s (`python -m unittest e2e.test_offline_honesto_e2e`, 25/12) | 8 falhas nos 8 primeiros testes com o código anterior, 12 OK depois; sem histórico longo |
| `e2e/test_peca_de_quem_joga_e2e.py` | Mestre e jogadora em dois perfis pela rede local: a jogadora cria a ficha, a Mestre a põe no mapa e a jogadora move a peça arrastando e com a seta; a peça da Mestre é recusada, também com a operação enviada à mão; a peça antiga passa a ela pela bandeja, a mesma peça; a peça não entra na névoa e segue andando (3 testes) | 30,3 s (`python -m unittest e2e.test_peca_de_quem_joga_e2e -v`; uma medição em 25/12) | sem histórico longo |
| `e2e/test_perfil_abas_e2e.py` | as 5 abas do Perfil cabem em 320 px com a fonte padrão em 20 px e em 16 px, sem a página rolar de lado (2 testes) | 3,8 s (`python -m unittest e2e.test_perfil_abas_e2e -v`) | estável (3 de 3 verdes) |
| `e2e/test_rascunho_post_e2e.py` | rascunho do post: a 320 e 375 px, claro e escuro, só com teclado, o texto volta ao recarregar, Esc guarda e devolve o foco à faixa, Descartar apaga; aba morta sem `pagehide`; publicar apaga e Desfazer devolve; outra conta não vê; armazenamento cheio não promete; sair da tela avisa; a 320 px, claro e escuro, um post que chega não mexe na convocação nem no motivo do voto (texto, foco e cursor), nem em quem começa a escrever durante a carga; votar, marcar presença e mudar o andamento não apagam o outro voto em escrita; trocar de aba segue funcionando; com a conta ou o nome mudados em outra aba do navegador, texto, foco e rolagem ficam, e o texto de uma conta não aparece na outra, também com carteira guardada, e o voto da conta que entrou sai; o aviso de dado pessoal aparece, publicar assim mesmo não traz o rascunho de volta e descartar leva o aviso junto (18 testes) | 263,9 s (`python -m unittest e2e.test_rascunho_post_e2e`; uma medição em 25/12) | estável na medição de 25/12, sem histórico longo |
| `e2e/test_rede_alvos_e2e.py` | os links de participação e o rótulo do checkbox da Rede têm 24 px de lado clicável a 320, 390 e 1280 px, o rótulo mantém o alinhamento e a margem do desenho e o clique nele liga e desliga o campo (3 testes) | 13,5 s (`python -m unittest e2e.test_rede_alvos_e2e -v`) | instável (10 de 12 verdes; as 2 falhas foram erros únicos sob carga concorrente, sem causa reproduzida) |
| `e2e/test_sinais_helper.py` | o helper de sinais de estado mede o botão só depois da animação de entrada (a leitura imediata dá menos de 43,5 px), espera transição, não trava em animação infinita e aguarda a gravação atrasada no `localStorage` e o texto na tela, e recomeça a conta quando a tela troca ou tira o nó observado, numa página estática (4 testes) | 6,3 s (`python -m unittest e2e.test_sinais_helper`; uma medição em 24/12) | estável na medição de 24/12, sem histórico longo |
| `e2e/test_subversus_entrada_e2e.py` | entrada do subVersus na navegação: em 375 px a barra de baixo mostra "subVersus", todos os itens têm alvo de 44 px e rótulo numa linha só, e o toque leva a `#/dungeon` sem faixa de laboratório; em 1280 px o menu lateral mostra a dica "jogar RPG" (2 testes) | 5,9 s (`python -m unittest e2e.test_subversus_entrada_e2e -v`; uma medição em 15/12) | sem histórico longo |
| `e2e/test_titulos_h1_e2e.py` | Ágora e guia de backup: um h1 por tela e o foco vai para ele ao trocar de rota (2 testes) | 6,2 s (`python -m unittest e2e.test_titulos_h1_e2e -v`) | estável (3 de 3 verdes) |
| `e2e/test_topico_reflow_e2e.py` | Tópico a 320 px sem rolagem lateral e com as 6 ações da barra visíveis; a 390 px a barra segue em uma linha (2 testes) | 5,7 s (`python -m unittest e2e.test_topico_reflow_e2e -v`) | estável (3 de 3 verdes) |
| `e2e/test_touch_targets_helper.py` | o helper de alvos de toque aponta só o botão de 30 px (não o de 48 px), mede largura e altura, ignora oculto, desabilitado, `hidden`, canvas, `sr-only` e atalho fora da tela, vê texto de 10 px e não deixa marca na página, numa página estática (6 testes) | 1,2 s (`python -m unittest e2e.test_touch_targets_helper -v`; 1,1 a 1,3 s) | estável (3 de 3 verdes, 6 testes OK); também roda no `npm test` por `tests/e2e-touch-targets-helper.test.js` |
| `e2e/test_trocar_de_ficha_e2e.py` | a 320 px, claro e escuro: três fichas, "-1 Vida" em cada uma, recarregar no endereço de cada uma e conferir os três históricos, e o Grupo abre a ficha; pela rede local, o jogador muda só as fichas dele e vê a do Mestre como resumo, sem botões (3 testes) | 129,6 s (`python -m unittest e2e.test_trocar_de_ficha_e2e -v`; uma medição em 25/12, com a máquina ocupada) | 3 testes OK em 25/12, sem histórico longo |
| `e2e/test_ui_alvos_44_e2e.py` | UI geral, lote 2: em 390 px nenhum botão, campo de texto, resumo ou link do rodapé de Início, Mensagens, Rede, Backup e Perfil fica abaixo de 44 px de altura (1 teste) | 6,4 s (`python -m unittest e2e.test_ui_alvos_44_e2e -v`; uma medição em 04/12) | estável na medição de 04/12, sem histórico longo |
| `e2e/test_ui_feed_aviso_e2e.py` | UI geral, lote 3: a falha da carga do feed é um aviso em linha (altura até 80 px em 390 px e 64 px em 1280 px) com "Tentar de novo" de 44 px (2 testes) | 5,3 s (`python -m unittest e2e.test_ui_feed_aviso_e2e -v`; uma medição em 04/12) | estável na medição de 04/12 (OK em 3 execuções), sem histórico longo |
| `e2e/test_ui_inicio_praca_e2e.py` | Início na direção praça calma: abas sublinhadas na linha do Filtro, compositor e publicação sem moldura nem sombra, em 390 px e 1280 px (2 testes) | 4,4 s (`python -m unittest e2e.test_ui_inicio_praca_e2e -v`; uma medição em 05/12) | estável na medição de 05/12 (OK em 4 execuções), sem histórico longo |
| `e2e/test_ui_toast_faixa_e2e.py` | UI geral, lote 1: o aviso não cobre a faixa de conta local (390 px e 1280 px) e a faixa tem alvos de 44 px (2 testes) | 11,8 s (`python -m unittest e2e.test_ui_toast_faixa_e2e -v`; uma medição em 04/12) | estável na medição de 04/12, sem histórico longo |
| `e2e/test_vinculo_parental_e2e.py` | vínculo parental 13+ só em build de teste: pedido, aprovação presencial, aceite, vencimento e revogação bloqueiam a mesa, saída sem aviso ao responsável, página de ajuda, e vínculo vencido recusa a escrita mas aceita Carta X e denúncia (4 testes) | 21,8 s (`python -m unittest e2e.test_vinculo_parental_e2e -v`) | 4 testes OK na última execução (1 execução; sem reteste) |
| `e2e/test_vitrine_entrada_e2e.py` | vitrine de boas-vindas: o cartão da Praça aparece para visitante, "Continuar sem conta" dispensa e persiste, "Criar conta" e "Já tenho conta" abrem a entrada na porta certa, some com conta, não aparece em link direto e cabe na 1ª dobra do celular; o modal de entrada traz as 3 portas e sai sem criar nada (botão e Esc); sóis parados com movimento reduzido (8 testes) | 31,2 s (`python -m unittest e2e.test_vitrine_entrada_e2e -v`; uma medição em 08/12) | 8 testes OK em 3 execuções seguidas em 08/12, sem histórico longo |
| `e2e/test_vox_e2e.py` | onboarding e recarga do IndexedDB, rotas cívicas e tema, telas de demonstração honestas, viewport móvel, malha WebRTC entre dois pares, assistentes e quadros abertos (6 testes) | 87,5 s (`python -m unittest e2e.test_vox_e2e -v`; 42,6 a 98,9 s) | estável (3 de 3 verdes, 6 testes OK). O `test_03` estava vermelho em 27/11 porque o [#679](https://github.com/yurikayel/vox/pull/679) pôs o botão `failover` atrás da flag `vox.lab.mesa-rede` e o E2E clicava sem ligá-la; o [#725](https://github.com/yurikayel/vox/pull/725) liga a flag antes do teste |
| `e2e/touch_targets.py` | helper de medição de alvos de toque (usado pelo relatório e pelo teste acima) | NOT RUN: não é teste, é biblioteca | n/a |
| `e2e/verify_mesa_guide_refs.py` | confere referências do guia da Mesa | NOT RUN: não é teste, é verificação de referências | n/a |
| `scripts/login-e2e.mjs` | LT-08: login de ponta a ponta | 112,1 s (`node scripts/login-e2e.mjs`; quatro medições em 25/12: 77, 77, 78 e 112,1 s), com o `playwright-core` que vem no Playwright do Python | 4 de 4 verdes em 25/12, sem histórico longo |
| `scripts/mesh-e2e.mjs` | PM-113: smokes da malha, mais rodadas P2P por WebSocket e Nostr | BLOCKED: `playwright` não está instalado para o Node nesta máquina (`node scripts/mesh-e2e.mjs`); a §4.1 diz que roda no PR (`ci.yml`) | não medido aqui |
| `scripts/offline-e2e.mjs` | S30: smoke do PWA offline | BLOCKED: `playwright` não está instalado para o Node nesta máquina (`node scripts/offline-e2e.mjs`) | não medido |

## 5. Complexidade

`npm run audit:complexity` (ESLint, `scripts/complexity-audit.mjs`) aplica os limites de [HARDENING.md](./HARDENING.md) e escreve um baseline datado em `docs/metrics/`. Meta: **zero violações** ([ADR-007](./adr/007-zero-complexity-monolith-decomposition.md)). `mock.js` fica de fora.

## 6. Release line

`npm run release-line` roda a suíte inteira, conta os testes e grava `docs/release-metadata.json` (SHA, contagens, `CACHE_NAME`), além da tabela e do badge no README. Rode ao fechar um lote, nunca à mão.
