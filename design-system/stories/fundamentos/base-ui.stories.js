/**
 * @file Base de UI: os controles pequenos que a base de alvo de toque cobre (fechar, remover, chave de rede, menu, caixa de
 * idade, Desfazer do toast), o anel de foco por teclado e o modo de alto contraste. Marcação copiada de
 * `render/linked-accounts-ui.js`, `age-gate.js` e `render/dm.js`. O relatório de alvo e o de alto contraste reprovam o build
 * (`npm run a11y`).
 */
import { vitrine, anexarRelatorioAlvos, focarPorTeclado } from "../_lib.js";

export default { title: "Fundamentos/Base de UI" };

const CHAVE = `<label class="link-switch" title="Replicar nesta rede"><input type="checkbox" checked aria-label="Replicar no Bluesky" /><span aria-hidden="true"></span></label>`;
const MENU = `<details class="link-menu"><summary aria-label="Mais opções">⋯</summary><div class="link-menu-pop"><button type="button">Desconectar</button></div></details>`;
const IDADE = `<label class="pact-age-check" for="pact-age-18"><input type="checkbox" id="pact-age-18" required><span>Tenho <strong>18 anos ou mais</strong></span></label>`;
const TOAST = `<div class="vox-toast visible" style="position:static;transform:none">Publicado. <button type="button" class="vox-toast-undo">Desfazer</button></div>`;
const CLARO_SOBRE_ESCURO = `<div style="position:relative;height:3.5rem;width:6rem;background:#222"><button type="button" class="post-lightbox-close" aria-label="Fechar imagem">×</button></div>`;

/**
 * Todos os controles da base, um por célula.
 * @returns {string} HTML da vitrine.
 */
function controles() {
  return vitrine([
    ["Desfazer do toast", TOAST],
    ["fechar a imagem", CLARO_SOBRE_ESCURO],
    ["fechar o painel", `<button type="button" class="explode-close-btn" aria-label="Fechar">×</button>`],
    ["remover opção da enquete", `<button type="button" class="civic-poll-remove" aria-label="Remover opção">×</button>`],
    ["cancelar gravação", `<button type="button" class="btn-rec-cancel" aria-label="Cancelar gravação">✕</button>`],
    ["remover conta importada", `<button type="button" class="btn-remove-bsky-sub" aria-label="Remover">×</button>`],
    ["remover cartão do rascunho", `<button type="button" class="btn-dm-draft-close" aria-label="Remover cartão anexado">×</button>`],
    ["chave de rede (campo invisível)", CHAVE],
    ["menu da conta", MENU],
    ["confirmar idade", IDADE],
  ]);
}

/** Alvos de toque: com mouse o piso é 24 px; em tela de toque (`pointer: coarse`) o relatório exige 44×44. */
export const AlvosDeToque = { render: controles, play: ({ canvasElement }) => anexarRelatorioAlvos(canvasElement) };

/** Foco por teclado: o anel sólido de `--focus-ring-color` aparece no primeiro controle (3:1 nos dois temas). */
export const FocoPorTeclado = { render: controles, play: ({ canvasElement }) => focarPorTeclado(canvasElement) };

/** Viewport 375×667. */
export const Mobile375 = { render: controles, globals: { viewport: { value: "mobile375" } }, play: ({ canvasElement }) => anexarRelatorioAlvos(canvasElement) };
