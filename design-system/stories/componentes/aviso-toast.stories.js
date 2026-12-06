/**
 * @file Avisos: `.vox-toast` (info e erro), `.dungeon-notice-erro/-float` (mesa) e `.sv-state` (carregando/erro).
 */
import { vitrine, anexarRelatorioAlvos, ladoALado } from "../_lib.js";

export default { title: "Componentes/Aviso e toast" };

/**
 * Toast dentro de um quadro (o real é `position: fixed` e entra com `.visible`).
 * @param {string} tipo `info` ou `error`.
 * @param {string} texto Mensagem.
 * @returns {string} HTML do quadro.
 */
function toast(tipo, texto) {
  return `<div class="ds-quadro" style="min-height:120px"><div class="vox-toast visible ${tipo}" style="left:50%">${texto}</div></div>`;
}

/** Toast informativo e de erro (região viva fica fora da vista no app: `aria-hidden` no toast, texto na região). */
export const Toast = { render: () => toast("info", "Rascunho salvo neste aparelho.") + toast("error", "Não foi possível publicar. Tente de novo.") };

/** Toast com ação de desfazer (`.vox-toast-undo`): o alvo de toque aparece no relatório. */
export const ToastComDesfazer = {
  render: () => `<div class="ds-quadro" style="min-height:120px"><div class="vox-toast visible" style="left:50%">Publicado. <button type="button" class="vox-toast-undo">Desfazer</button></div></div>`,
  play: ({ canvasElement }) => anexarRelatorioAlvos(canvasElement),
};

/** Avisos da mesa: erro flutuante com botão de fechar. */
export const AvisoDaMesa = {
  render: () => `<p class="dungeon-inline-status dungeon-notice-float dungeon-notice-erro" role="alert">Item não cabe na mochila. <button type="button" class="dungeon-notice-close" aria-label="Fechar aviso">×</button></p>`,
  play: ({ canvasElement }) => anexarRelatorioAlvos(canvasElement),
};

/** Estados de tela: carregando (esqueleto) e erro com ação. */
export const EstadosDeTela = {
  render: () => vitrine([
    ["carregando", `<div class="sv-state sv-state--loading" role="status"><p class="sv-state-text">Carregando…</p><div class="sv-skeleton-row"></div><div class="sv-skeleton-row"></div></div>`],
    ["erro", `<div class="sv-state sv-state--error" role="alert"><p class="sv-state-text">Não deu para carregar.</p><button type="button" class="sv-state-action btn btn-outline">Tentar de novo</button></div>`],
  ]),
  play: ({ canvasElement }) => anexarRelatorioAlvos(canvasElement),
};

/** Viewport 375×667. */
export const Mobile375 = { render: () => toast("error", "Não foi possível publicar. Tente de novo."), globals: { viewport: { value: "mobile375" } } };

/** Claro e escuro lado a lado. */
export const ClaroEEscuro = { render: () => ladoALado("componentes-aviso-e-toast--toast") };
