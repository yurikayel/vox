/**
 * @file Atalho da barra de ações chamado pelo cartão: a barra é uma só (`renderPostToolbar`, em `feed-post-toolbar.js`).
 * O arquivo sai no próximo corte de release: até lá ele está em `SHELL_ASSETS`, e módulo do precache sem importador reprova
 * em `tests/shell-reachability.test.js`. No corte: o cartão importa `renderPostToolbar` direto, e saem este arquivo e a linha do `sw.js`.
 *
 * @module render/ig-toolbar
 */

export { renderPostToolbar as renderIgToolbar } from "./feed-post-toolbar.js";
