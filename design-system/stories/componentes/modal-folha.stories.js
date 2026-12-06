/**
 * @file Modal e folha: `.modal-overlay.modal-sheet` + `.modal-dialog.modal-card` (marcação de `client/js/app/feedback-flow.js`).
 */
import { anexarRelatorioAlvos, focarPorTeclado, ladoALado } from "../_lib.js";

export default { title: "Componentes/Modal e folha" };

/**
 * Marcação do diálogo, contida num quadro (o overlay real é `position: fixed`).
 * @param {string} [corpo] HTML extra no corpo do modal.
 * @returns {string} HTML do quadro.
 */
function dialogo(corpo = "") {
  return `<div class="ds-quadro"><div class="modal-overlay modal-sheet" role="dialog" aria-modal="true" aria-labelledby="mt">
    <div class="modal-dialog modal-card">
      <h2 id="mt" class="modal-card-title">Algo errado aqui?</h2>
      <p class="modal-card-lead">Conte o que aconteceu. Fica só neste aparelho.</p>
      ${corpo}
      <div class="modal-actions"><button type="button" class="btn btn-primary">Salvar apontamento</button><button type="button" class="btn btn-outline">Cancelar</button></div>
    </div></div></div>`;
}

/** Diálogo padrão. */
export const Padrao = { render: () => dialogo(), play: ({ canvasElement }) => anexarRelatorioAlvos(canvasElement) };

/** Com campo e foco por teclado no primeiro controle. */
export const ComCampoEFoco = {
  render: () => dialogo(`<div class="form-group"><label for="mn">Quer contar mais?</label><textarea id="mn" class="form-control" rows="3"></textarea></div>`),
  play: ({ canvasElement }) => focarPorTeclado(canvasElement, "textarea"),
};

/** Ações empilhadas (`.modal-actions--stack`), como no celular. */
export const AcoesEmpilhadas = { render: () => dialogo().replace('class="modal-actions"', 'class="modal-actions modal-actions--stack"') };

/** Viewport 375×667: o diálogo deve caber sem rolar. */
export const Mobile375 = { render: () => dialogo(), globals: { viewport: { value: "mobile375" } } };

/** Viewport 390×844. */
export const Mobile390 = { render: () => dialogo(), globals: { viewport: { value: "mobile390" } } };

/** Claro e escuro lado a lado. */
export const ClaroEEscuro = { render: () => ladoALado("componentes-modal-e-folha--padrao") };
