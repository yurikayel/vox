# Code hardening — Vox (Perfil Canônico v3.2)

> **Status:** canônico (fonte única dos limites de código) · **Owner:** mantenedor / revisor · **Revisado:** 2026-11-12

**Fonte única** dos limites de complexidade e integridade do Vox ([AGENTS.md](../AGENTS.md), [CLAUDE.md](../CLAUDE.md), CONTRIBUTING e DEV apontam para cá). Evidência de testes e auditoria: [process/qualidade-e-evidencia.md](./process/qualidade-e-evidencia.md). Auditoria de complexidade: `npm run audit:complexity` ([ADR-007](./adr/007-zero-complexity-monolith-decomposition.md)).

> **Princípio Supremo:** Métricas são instrumentos de proteção da arquitetura, não objetivos a serem manipulados para satisfazer linters. Nenhum agente pode melhorar artificialmente uma métrica, um teste ou um relatório à custa da integridade do software.

## Thresholds e enforcement real (medido em 09/11/2026; dívidas de ESLint e Ruff remedidas em 12/11)

A coluna **Enforcement hoje** diz o que a ferramenta faz de fato; a coluna **Alvo** é o perfil v3.2. Uma linha só pode dizer `ERROR` se o CI quebra.

| Dimensão | Ideal | Máximo | Ferramenta (AST) | Enforcement hoje | Dívida medida | Alvo |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| Linhas por função de produção (sem comentários e brancas) | ≤ 20 | **30** | ESLint `max-lines-per-function` (`client/`) | **ERROR** no CI | 0 | ERROR |
| Linhas por caso de teste | ≤ 25 | **45** | ESLint `max-lines-per-function` (`tests/`, via `npm run lint:all`) | WARN, fora do CI | 23 testes em 17 arquivos (12/11; eram 25 em 09/11) | ERROR novo |
| Aninhamento | ≤ 2 | **4** | ESLint `max-depth` | **ERROR** no CI (`client/`) | 0 | ERROR |
| Complexidade ciclomática | ≤ 10 | **15** | ESLint `complexity` (JS) · Ruff `C901` (Python) | **ERROR** no CI (JS e Python) | 0 | ERROR |
| Complexidade cognitiva | ≤ 10 | **15** | **não medida** (pediria `eslint-plugin-sonarjs`, dependência nova no LAN-20) | — | desconhecida | ERROR |
| Parâmetros por função | ≤ 3 | **5** | ESLint `max-params` · Ruff `PLR0913` (configurado, fora do gate) | **ERROR** no CI (`client/`) | 0 (17 funções viraram objeto de opções e 1 parâmetro morto saiu, em 09/11) | ERROR |
| Linhas por arquivo | ≤ 250 | **350** | ESLint `max-lines` | WARN | 25 arquivos (12/11; eram 27 em 09/11) | ERROR novo |
| Comandos por função Python | — | **30** | Ruff `PLR0915` | só informa no CI (`--exit-zero`) | 7 funções (12/11) | ERROR |
| Erros de pyflakes (nome indefinido, import/variável sem uso) | 0 | **0** | Ruff `F` | **ERROR** no CI | 0 | ERROR |
| Imports que sobem de camada (ADR-035) | 0 | **0 novos** | `npm run audit:layers` (árvore sintática, espree) | **ERROR** no CI para import novo | 0 imports (18/11): `scripts/layers-debt.json` está com `violations: []` | catraca |
| Ciclos de import no cliente (ADR-035) | 0 | **0 novos, nenhum crescendo** | `npm run audit:layers` (`scripts/cycles-audit.mjs`, componentes fortemente conexos por árvore sintática; só import estático) | **ERROR** no CI para ciclo novo ou componente maior | 1 componente de 3 módulos (18/11; eram 2 componentes de 3 módulos estáticos, ou 24 + 20 módulos contando `import()`), em `scripts/cycles-debt.json` | catraca (baseline só desce, `--prune`) |
| Acoplamento CBO / coesão LCOM | por camada | por camada | **não medidos** | — | — | Ratchet |
| Herança DIT | composição | exceção justificada | revisão | arquitetural | — | — |

**Ratchet por símbolo:** `npm run audit:symbols` (`scripts/symbol-ratchet.mjs`, árvore sintática com espree) compara cada arquivo `.js`/`.mjs` alterado com a sua versão na base (`origin/develop`, via `git show`; não há arquivo de baseline). Mede por função de produção (linhas, parâmetros, aninhamento, complexidade), por caso de teste (`test`/`it`, só linhas) e por módulo (só linhas), e só julga o que passa do **Máximo**: símbolo novo, ou que cruza o Máximo, reprova; símbolo legado que já estava acima não pode piorar. Um arquivo movido ou renomeado conta como novo (saída: justificar no PR ou dividir o arquivo). Limite conhecido: função anônima é identificada pela ordem (`<anon>`, `<anon>#2`…); acima de 30 linhas, tirar ou incluir uma antes dela pode dar falso alarme ou deixar passar, e o autor justifica no PR. As métricas são uma aproximação das regras do ESLint (não contam `?.` nem valor padrão de parâmetro): vale a mesma medição na base e no código atual. **No `npm run validate`** (PM-116; `tests/validate-symbol-ratchet.test.js` confere que o passo está lá, antes do `npm test`): o comando sai com 1 se houver violação, então um símbolo que piora contra a base reprova antes do merge, e o `validate` precisa de `origin/develop` buscado (`git fetch origin`). **No `ci.yml`** (job `lint-client`, só em PR para `develop`, só no Node 24; o script busca a base sozinho): o passo "Catraca por símbolo contra a base (PM-116)" reprova o PR que piora símbolo. O job não é required por nome, mas o agregador `Cliente PWA (Node 24)` depende dele. A regra de revisão (o PR não piora métrica de símbolo tocado) continua valendo para o que fica abaixo do Máximo.

### Semântica e Regras Complementares
1. **Ideal vs. Máximo:** `Ideal` é meta de design (não bloqueia CI); `Máximo` é o limite de violação.
2. **`WARN` legado / `ERROR` novo e Ratchet por Símbolo:**
   - Símbolos ou módulos **novos** que ultrapassem o `Máximo` geram `ERROR` imediato.
   - Símbolos **legados** emitem `WARN` e são governados por **Ratchet por Símbolo** ($\text{Métrica}_{\text{atual}}(s) \le \text{Métrica}_{\text{baseline}}(s)$) somado ao controle agregado por arquivo: uma função não pode piorar mesmo que outra função no mesmo arquivo melhore.
   - **Promoção (`WARN → ERROR`):** Quando o baseline da regra atingir `0` na `main`, a regra passa definitivamente para `ERROR` global.
3. **Independência CK:** CBO e LCOM nunca são comparados entre si por desigualdade; variantes e ferramentas devem ser explicitadas quando coletadas.
4. **Coleta Sintática (AST):** Medição só via AST (ESLint 9 em JS; Ruff em Python), descontando linhas em branco e comentários. Contador por regex não vale como evidência. Observação: o ESLint conta **linhas físicas** sem comentários e brancas, não LLOC no sentido estrito; o Ruff conta **comandos** (`PLR0915`). Na catraca por símbolo (`scripts/symbol-metrics-lib.mjs`), os **elementos literais de uma linha de um array literal** (string, número com sinal, template sem expressão) e a vírgula que os segue não contam como linha: o array conta só as linhas em que abre e fecha, e todo elemento que é código (função, chamada, identificador, objeto, spread, regex, `!x`, `-f()`) ou que ocupa mais de uma linha (template ou string com continuação de linha, que poderia esconder código) conta como sempre. Para que o dado não vire código escondido, o ESLint reprova `eval`, `new Function` e `setTimeout`/`setInterval` com texto (`no-eval`, `no-new-func`, `no-implied-eval`) em `client/` (`client/js`, `client/aviso`, `client/embed` e `client/boot-frame-guard.js` com todas as regras do lint; `client/vendor`, código de terceiros, só com essas três), `workers/`, `scripts/` e `tools/`; `npm run lint` e `npm run lint:all` passam por todas essas pastas (e por `workers/`), e `tests/eslint-cobertura.test.js` e `tests/eslint-cobertura-scripts.test.js` cravam a cobertura. Um update legítimo do `client/vendor` que precise de `eval` ou `new Function` (por exemplo `Function("return this")` num bundle) desliga só aquela regra com `/* eslint-disable no-new-func */` no topo do arquivo, e a revisão do PR confere o motivo. Motivo: a lista de caminhos do precache (`SHELL_ASSETS`) é dado, e cada caminho novo não deve bater na catraca de módulo legado; acrescentar uma instrução ou uma função continua piorando a medição.

## Como medir

```bash
npm run audit:complexity   # JSON + Markdown em docs/metrics/
npm run lint               # ESLint do client (é o que o CI exige)
npm run lint:all           # + scripts, tools e tests (avisos de dívida)
npm run lint:relay         # Ruff em relay, scripts e packaging (ruff.toml)
npm run audit:docs         # JSDoc nos exports, links, docs fora do índice e banner de status (catraca; quebra o CI)
npm run validate           # lint + lint:relay + audit:complexity + audit:docs + npm test
# Versões: Node ≥ 22 (.nvmrc, engines; CI testa 22 e 24) · Python 3.12 (.python-version; CI testa 3.11, 3.12 e 3.15)
npm test                   # Regressão obrigatória (Node:test + Python unittest)
```

## Política de refactor (SLAP & Anti-Ravioli)

- PRs de hardening **não** aumentam CC/LLOC/Nesting/Parâmetros nos símbolos ou módulos tocados.
- **Proibido Fragmentação Artificial:** Nunca fatiar funções em `_part1()`/`_part2()` repassando dezenas de variáveis locais apenas para caber em 30 LLOC; toda subfunção extraída deve ter semântica própria de domínio (*Single Level of Abstraction*).
- Comportamento idêntico: testes 100% verdes antes de merge.
- Comentários: explicar *por quê* (protocolo, LGPD, gossip), não narrar o óbvio.
- JSDoc em **exports públicos** (`@param`, `@returns`).

## Waivers

Exceções temporárias — exigem justificativa técnica, responsável e data de revisão.

| Arquivo | Função | Motivo | Responsável | Revisão |
|---------|--------|--------|-------------|---------|
| `mock.js` | (várias) | Dados demo legado excluídos da coleta produtiva | Core Maintainers | 2026-Q4 |
| `render/topic.js`, `app/screens-*.js` | funções grandes | Split feito; flatten incremental pós-baseline | Core Maintainers | 2026-Q4 |

## CI

- **Bloqueia** (`ci.yml`): `npm run lint:all`; `node scripts/shell-budget-check.mjs` (`LAN-23`: boot crítico Slow 3G e integridade dos assets, precache sem teto de bytes; e `PM-01`: o grafo estático de módulos de `app.js`, com três tetos "não piora" (o medido tem de ser menor ou igual ao teto; apertar o teto é um passo periódico): módulos (`maxGraphModules`, 371), profundidade da cascata de `import` (`maxGraphDepth`, 8; a entrada é 0, e cada nível é uma ida e volta a mais em Slow 3G) e boot a frio estimado (`maxColdBootMs`, 14.850 ms; modelo Slow 3G de 750 kbps e 400 ms de RTT, com (RTTs do boot crítico + profundidade) x RTT mais a transferência gzip do boot crítico somado ao grafo, sem DNS, TLS nem CPU; medido em 14.661 ms em 14/12/2026; o teto fica cerca de 1,3% acima do medido, ou seja, 189 ms (cerca de 17 KiB gzip), para tolerar a variação do zlib entre versões do Node e o crescimento de um PR de texto ou CSS; com 12 ms de folga o gate quebrou a develop por 1 ms, e com 89 ms dois PRs pequenos de compartilhar e restaurar não cabiam no teste dos 8 KiB). Os bytes do grafo não têm teto próprio: só pesam no boot a frio, e o `maxBootMs` de 3.000 ms continua valendo só para o envelope do `index.html` (HTML, CSS e scripts do `index.html`). **Como baixar os tetos:** tire o módulo do boot por `import()` ou achate a cadeia (hoje a mais funda é `js/aviso.js` até `aviso/aviso-link.js`, profundidade 8), rode `node scripts/shell-budget-check.mjs`, e no mesmo PR aperte `maxGraphDepth`, `maxGraphModules` e `maxColdBootMs` em `DEFAULT_BUDGETS` (`scripts/shell-budget-check.mjs`) para o novo valor medido; nunca suba um teto sem o motivo no PR. A mensagem de falha nomeia o teto e os módulos mais fundos. Módulo novo no boot entra por `import()`, ou o PR sobe o teto com o motivo); `node scripts/secrets-audit.mjs`; `npm run audit:docs` ([process/documentacao.md](./process/documentacao.md)); `npm run audit:layers` ([ADR-035](./adr/035-camadas-e-contextos.md)); ESLint do `client/` (linhas por função, aninhamento, complexidade, parâmetros, `===`, variável sem uso) e Ruff `F` + `C901` em `relay/`, `scripts/` e `packaging/` (versão fixa 0.17.4); suíte JS (`node --test`) e relay Python; mutação Tier A no diff (`PM-112`); vermelho-na-base (`PM-111`); `node scripts/check-sw-release.mjs` (job `sw-release`): PR para `develop` que altera `client/sw.js` (`CACHE_NAME`, `SHELL_ASSETS`, `UNPLUGGED_MODULES`) reprova, salvo branch `release/*` ou `chore/release-*` ou mudança no mesmo PR de `docs/release-metadata.json`; `node scripts/check-cache-name-corte.mjs` (job `cache-name-corte`, só em PR para `main`): `SHELL_ASSETS` diferente do da `main` com o mesmo `CACHE_NAME` reprova ([operations/corte-de-release.md](./operations/corte-de-release.md)); `node scripts/check-changelog.mjs` (job `changelog`): fragmento `changelog.d/<slug>.md` fora do formato `- área: texto`, e fragmento apagado ou renomeado fora do corte, reprovam (a edição direta do `CHANGELOG.md` e o PR de `client/` ou `relay/` sem fragmento só avisam por enquanto).
- **Boot offline (F95):** `tests/shell-offline-closure.test.js` exige que o `SHELL_ASSETS` contenha tudo o que o `index.html` pede e o fechamento dos imports estáticos de `app.js` (um módulo estático ausente deixa o `#app-root` vazio offline). Em PR comum ele só informa o que falta, porque o `client/sw.js` fica congelado fora do corte; vira ERRO em branch `chore/release-*` / `release/*`, em PR para `main` e com `VOX_STRICT_OFFLINE_CLOSURE=1`. O PR de corte fecha a lista com `node scripts/sync-shell-assets.mjs --write` (o `release_line.py` já o chama). Entram no fechamento, além do boot, as 5 telas que abrem offline na 1ª vez (`OFFLINE_LAZY_ROOTS` em `scripts/shell-closure-lib.mjs`: backup, guardiões, voltar, frase e status; os módulos `*-view` que as fachadas importam). Elas seguem sob demanda (`import()`, fora do boot) e só ficam guardadas no precache; Voxpédia e ajuda/teste ficam fora (PM-01) e mostram o aviso com "Tentar de novo" sem rede. A mesa subVersus (`#/dungeon`) também fecha offline: `OFFLINE_MESA_ROOTS` (a fachada `screens-labs.js` e os módulos locais de uso comum que a mesa carrega por `import()`: HUD, mapa, dado 3D) mais as folhas `css/*.css` que os módulos injetam em tempo de execução (varridas por `runtimeStyles`); ficam fora o diorama 3D, o assistente de ficha e o `.voxchar` (dieta PM-01, travada em testes próprios) e, por exigirem rede, o transporte WebRTC e a sinalização. `tests/mesa-offline-precache.test.js` reprova sempre (não só no corte) módulo ou folha da mesa fora do `SHELL_ASSETS`, e `e2e/test_offline_boot_e2e.py` (testes 73 e 74) reabre a mesa sem servidor. Os testes PM-01 de "tela sob demanda fora do `SHELL_ASSETS`" abrem exceção só para esse fechamento (`tests/helpers/offline-closure.mjs`).
- **`npm run validate` local** espelha o núcleo dos gates acima: `lint:all` + `shell-budget-check` + `secrets-audit` + `lint:relay` + `audit:complexity` + `audit:docs` + `audit:layers` + `npm test`.
- **Só informa / fora do CI:** `max-lines` no `client/`; avisos de `scripts/`, `tools/` e `tests/` já cobertos por `lint:all` no job; Ruff `E`, `I` e `PLR0915` (`--exit-zero`); **E2E Python** (`npm run test:e2e` / `e2e/`) — o conjunto todo só roda no nightly; no `ci.yml` o job `e2e-seletivo` roda apenas `e2e/test_fairplay_e2e.py`, `e2e/test_mesa_rede_e2e.py` e `e2e/test_offline_boot_e2e.py` (um job paralelo por arquivo), e só quando o PR toca os caminhos deles (`scripts/e2e-seletivo.mjs`); o resto segue como dívida explícita.
- **Mutação Tier A (PM-112) — testes de cada módulo e orçamento de tempo:** `scripts/mutate-tier-a-resolve.mjs` resolve, para cada módulo, a união dos testes pelo nome (`<módulo>.test.js`, `<módulo>-*`) com os que importam o módulo (`import` que resolve para ele; citar o caminho em texto ou comentário e os testes do próprio mutador não contam). Só o nome subestimava o escore: em `sig-format.js`, com `--max 20`, de 55% para 100% (sem o limite de mutantes, 37,9% para 93,1%). Teto de 12 testes por módulo: os do nome ficam sempre e, dos demais, entram os menores primeiro, porque cada mutante roda a lista inteira. O custo por arquivo cresce (`sig-format.js` de 6 s para 94 s, `identity/local-account.js` de 156 s para 171 s, com `--max 20`), e o `--max` vale por arquivo, então o modo `--base` tem um **orçamento de tempo global** (`--budget <ms>`, padrão 150 s, `0` desliga): passado o prazo não começa mutante nem arquivo novo, e o que faltou sai no relatório como "não medido" (arquivos e mutantes), sem reprovar o gate. O job tem 5 min e o setup leva cerca de 40 s.
- **E2E de boot offline (`e2e/test_offline_boot_e2e.py`, F95):** dois cuidados para não dar falso verde. (1) O servidor de teste manda `Cache-Control: no-store`; sem isso o Chromium serve módulos do cache HTTP por frescor heurístico e o buraco do precache some. (2) O Service Worker guarda em cache o que serve, então o teste apaga do cache tudo o que não está no `SHELL_ASSETS` antes de derrubar o servidor: vale o precache, não o que a visita online deixou.
- `audit:complexity` gera o artefato de baseline em `docs/metrics/` e não quebra o build.
- **Promoção `WARN → ERROR`:** quando a dívida de uma regra chega a 0 no `main`, a regra muda para `error` no mesmo PR que a zerou.
- Não afrouxe limite nem teste para ficar verde: quebre a função com semântica própria (extract method) ou registre waiver acima com motivo, responsável e data.

## Contraste e estado: seguimentos conhecidos

Contraste AA (texto ≥ 4,5:1, contorno ≥ 3:1) e estado desativado/foco são medidos na cascata real por [`tests/ui-foco-desativado-aa.test.js`](../tests/ui-foco-desativado-aa.test.js) (motor em `tests/helpers/css-cascata.js`: ancestral, classes de variante, estados, `@media (prefers-color-scheme)` com o bloco do atributo aninhado, e ordem das folhas; `themeTokens` resolve as variáveis de cada ambiente pela mesma cascata). O `resolveTheme` de `css-tema.js` é o leitor legado e não lê esse bloco aninhado: os testes novos usam `themeTokens`. Dois pontos ficaram de fora e seguem abertos:

- **`.btn-zap-post.disabled`** (`style.css`): desativa por classe, não por `:disabled`/`[disabled]`, com opacidade de 0,35 (texto em 1,68:1 no escuro e 1,19:1 no claro). Conserto: levar o seletor à regra de desativado de `sv-tokens.css` e listar o botão inteiro no teste.
- **`.btn-post-more-menu:focus-visible` e o resto do cabeçalho da mídia** (avatar, Seguir): fechado. Sobre a foto, o anel é teal claro com um halo escuro de 6 px atrás (`--sv-halo-midia` em `sv-tokens.css`), porque a foto embaixo do degradê pode ser branca; no layout foto, é o anel do tema sobre `--bg`. Medido na cascata real em [`tests/ui-base-foco-toque-contraste-forcado.test.js`](../tests/ui-base-foco-toque-contraste-forcado.test.js). Resta conferir no navegador a altura real do cabeçalho (o cálculo supõe o anel dentro do halo).
- Anel de foco sobre faixa de container forte (`--sa-primary-container`, `--sa-error-container`: o anel global fica em 1,4–1,6:1): os pares `--sv-on-*-container` existem, mas a classe da faixa só entra junto do primeiro consumidor real, e deve medir o anel pela cascata dentro de `.dungeon-sanctum` (a regra `.dungeon-sanctum :is(a, button, input, summary):focus-visible` tem 0,2,1).

## Peso do precache (PM-02)

**O precache não tem teto de bytes** (decisão do mantenedor em 2026-11-12, reforçada em 2026-11-29). Tanto [`tests/shell-reachability.test.js`](../tests/shell-reachability.test.js) quanto [`scripts/shell-budget-check.mjs`](../scripts/shell-budget-check.mjs) (`DEFAULT_BUDGETS.maxRawBytes = null`, `maxGzipBytes = null`) somam o shell offline e imprimem o total sem teto: nenhum tamanho de precache reprova o CI, e ninguém precisa "pagar" bytes com cortes para uma mudança entrar. Os guardas em [`tests/shell-budget.test.js`](../tests/shell-budget.test.js) reprovam qualquer tentativa de recolocar teto padrão ou via flags no CI/`validate`. O que segue bloqueando no `shell-budget-check.mjs` é apenas a existência dos assets listados e o tempo de boot crítico de `index.html` em Slow 3G (`maxBootMs`).

O que continua valendo é a disciplina de manter o precache enxuto dentro do razoável, cobrada na revisão do PR:

- nada de imagem sem otimizar, cópia duplicada de asset ou código morto no `SHELL_ASSETS`;
- módulo que nenhuma tela alcança fica fora do precache (o teste PM-04 do mesmo arquivo continua reprovando);
- salto grande de peso (dezenas de KB) é dito no texto do PR, com o motivo;
- não se corta comentário, JSDoc nem código útil para economizar bytes.

O fim do teto vale só para o peso do precache; os limites de função, aninhamento, complexidade, parâmetros e a norma de JSDoc continuam rígidos.
