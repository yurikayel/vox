# Galeria do design system do Vox

Storybook (`@storybook/html-vite`, sem React) para ver cada componente de UI isolado, nos dois temas e em 375×667 e 390×844.
Fica fora de `client/`: não entra no `SHELL_ASSETS`, no precache nem no deploy das Pages (o deploy copia só `client/`).

## Rodar

Na raiz do repositório:

```powershell
npm --prefix design-system ci
npm run storybook
```

Abre em `http://localhost:6006`. Para gerar o site estático em `design-system/storybook-static/`:

```powershell
npm run storybook:build
```

Dentro de `design-system/`: `npm run drift` reprova classe usada numa story que não existe mais nos CSS do app.
`npm run a11y` (depois de `npm run build`) reprova o build se algum controle de story medir menos de 44×44 px em tela de toque (375×667, nos dois temas) ou se o alto contraste do sistema (`forced-colors`) deixar controle sem borda; também exige o bloco `@media (forced-colors: active)` com `Canvas`, `CanvasText` e `Highlight` nos CSS do app. Passe o caminho do Chrome como argumento se não estiver no lugar padrão.

Navegador para ferramentas de IA (Playwright MCP, fixado em `devDependencies`): em worktree novo rode `npm --prefix design-system ci`; uma vez por máquina, `node design-system/node_modules/@playwright/mcp/node_modules/playwright-core/cli.js install chromium`. O `.mcp.json` local chama `node design-system/node_modules/@playwright/mcp/cli.js --headless --isolated`, sem `npx`.

## Validar UI local, sem deploy e sem Service Worker

O Service Worker do app cacheia a versão antiga (é a causa de "não vejo a última versão"). Estes comandos servem `client/` direto do disco, sem tocar em `client/`:

```powershell
npm --prefix design-system ci      # worktree novo, uma vez
npm run ui:local                   # http://127.0.0.1:4173/?fresh=1
npm run ui:check                   # régua em minutos: PASS/FAIL por tela
```

- `ui:local` responde `/sw.js` com um Service Worker que se desregistra e apaga os caches, injeta um script que faz o mesmo e recarrega a aba ao salvar qualquer arquivo de `client/`, e manda `Cache-Control: no-store`. `?fresh=1` também limpa o cache HTTP. Opções: `-- --abrir` (duas janelas do Chrome com perfil descartável, 375×812 e 1280×800), `-- --galeria` (sobe o Storybook em 6006), `-- --porta 4200`. Dentro de `design-system/` use `npm run ui:local -- --abrir`.
- `ui:check` sobe o mesmo servidor numa porta livre e, em cada rota, confere overflow a 320 e 375 px, alvo de toque ≥44 px (emulação de toque), axe-core (WCAG A/AA), borda ou contorno em `forced-colors` e erro de JS. Sai com código 1 se algo reprovar. Opções: `-- --rotas "#/,#/dm"`, `-- --capturas <pasta>` (PNG 375 px por rota), `-- --chrome <caminho>`, `-- --galeria` (roda também `scripts/a11y-base.mjs` sobre `storybook-static/`, se existir). Sem Chromium global: usa o Chrome instalado via `playwright-core`.
- A régua usa o Chrome em `C:\Program Files\Google\Chrome`; em outro caminho, `CHROME_PATH` ou `--chrome`. O axe vem do `addon-a11y` (já no lock).
- O que o `ui:check` acha numa tela com a janela de entrada aberta (sem conta) é o que a pessoa vê no primeiro acesso; a lista de rotas fica em `scripts/ui-check.mjs`.

## Como as stories ficam iguais ao app

- `.storybook/preview.js` importa os CSS reais de `client/css/` na ordem de `client/index.html`. Não há cópia: alterou o CSS, a galeria muda junto.
- O tema (escuro, claro, auto) vem da barra de ferramentas e usa `data-color-mode` no `<html>`, o mesmo atributo de `client/js/color-mode.js`.
- A moldura das stories usa `.agora-ui`, a classe do layout do app.
- A marcação copia a dos renderizadores do app (cada story cita o arquivo de origem). Para o que está em função não exportada, o `drift` pega classe renomeada ou removida.

## Estrutura

```
.storybook/   main.js, preview.js, galeria.css (só rótulos e grades da galeria)
stories/fundamentos/   tokens (token → alias, contraste), crítica (achados medidos nos CSS)
stories/componentes/   botão, campo, modal e folha, aviso e toast, barra de segurança da mesa
stories/_lib.js        vitrine de estados, relatório de alvo ≥44px, foco por teclado, par claro/escuro
scripts/drift.mjs      classes das stories x CSS
scripts/capturas.mjs   capturas por SHA: node scripts/capturas.mjs <pasta> [chrome]
scripts/ui-local.mjs, ui-servidor.mjs, ui-check.mjs   ciclo local de UI (servidor sem SW e régua por tela)
```

## Adicionar uma story

1. Crie `stories/componentes/<nome>.stories.js` com cabeçalho `@file` e JSDoc nos exports.
2. Uma story por estado: `Padrao`, `Foco`, `Desativado`, `Erro` (quando existir), `Mobile375`, `Mobile390`, `ClaroEEscuro`.
3. Use `anexarRelatorioAlvos` onde houver controle de toque: o relatório mostra o que fica abaixo de 44px sem esconder o achado.
4. Cite o arquivo e a linha do CSS de origem no cabeçalho. Rode `npm run drift`.

## CI

`.github/workflows/design-system.yml` roda `npm ci`, auditoria, `drift` e build só quando a galeria ou `client/css/` mudam. É opcional e não faz parte de `npm run validate`.
