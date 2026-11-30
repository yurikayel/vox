/**
 * @file Fronteiras de largura que o JS consulta com `matchMedia`, em `em` (acompanham a fonte padrão do navegador),
 * as mesmas das folhas de `client/css/`. Em px, o JS e o CSS discordam quando a fonte padrão passa de 16 px: a 20 px o
 * CSS muda de layout aos 960 px e o JS aos 768 px, e a tela mostra o layout de um e se comporta como o do outro.
 * `tests/breakpoints-js-em.test.js` confere que cada constante existe nas folhas e que nenhum `matchMedia` volta para px.
 *
 * @module breakpoints
 */

/** Shell com barra lateral (desktop): `(min-width: 48em)`, o par de `(max-width: 47.99em)` em `style.css` e `agora.css`. */
export const SHELL_DESKTOP_QUERY = "(min-width: 48em)";

/** Lista de conversas ao lado da conversa aberta (DM desktop largo): `(min-width: 68.75em)`, par de `(max-width: 68.74em)`. */
export const DM_SPLIT_QUERY = "(min-width: 68.75em)";
