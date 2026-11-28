/** @file Pix zap modal UI. */

import * as render from "../render.js";
import * as share from "../share.js";
import * as brcode from "../brcode.js";
import * as featureFlags from "../feature-flags.js";
import { clearModalHost, openModalHost } from "../render/modal-host.js";

/**
 * Garante o contêiner raiz do modal Pix no `document.body`.
 *
 * @returns {HTMLElement}
 */
export function getOrCreateZapModalContainer() {
  let container = document.getElementById("zap-modal-container");
  if (!container) {
    container = document.createElement("div");
    container.id = "zap-modal-container";
    document.body.appendChild(container);
  }
  return container;
}

/**
 * Abre o modal de zap Pix quando a feature está ligada.
 *
 * @param {object} [options={}]
 * @param {string} options.pixKey Chave Pix do autor.
 * @param {string} [options.authorName="Autor"] Nome exibido.
 * @param {string} [options.title=""] Título do post.
 * @param {number} [options.defaultAmount=5] Valor sugerido em reais.
 * @returns {void}
 */
export function openZapModal({ pixKey, authorName = "Autor", title = "", defaultAmount = 5 } = {}) {
  if (!pixKey) return;
  if (!featureFlags.isFeatureEnabled("pixZaps")) {
    share.showToast(featureFlags.disabledMessage("pixZaps"), "error");
    return;
  }
  const container = getOrCreateZapModalContainer();
  openModalHost(container.id, (host) => render.renderZapModal(host, { authorName, pixKey, title, defaultAmount }), {
    onEscape: (e) => { e.preventDefault?.(); closeZap(container); },
    focusSel: "#zap-modal-title",
  });
  bindZapModalEvents(container, { pixKey, authorName });
}

/**
 * Fecha o modal Pix: desliga o preso de foco (o foco volta ao botão que o abriu) e esvazia o host.
 * Vale para botão Fechar, copiar, clique fora e Esc. Sem texto digitado a proteger: o código sai do post e o valor livre
 * é só uma escolha de valor, nada é salvo nem enviado.
 *
 * @param {HTMLElement} container Raiz do modal.
 * @returns {void}
 */
function closeZap(container) {
  clearModalHost(container.id);
  render.closeZapModal(container);
}

/**
 * Liga os botões de valor do apoio e o campo de valor livre.
 *
 * @param {HTMLElement} container Raiz do modal.
 * @param {HTMLElement} customContainer Contêiner do valor livre.
 * @param {HTMLInputElement} customInput Campo do valor livre.
 * @param {Function} onSelectAmount Chamado com o valor escolhido.
 */
function bindZapValueButtons(container, customContainer, customInput, onSelectAmount) {
  container.querySelectorAll(".btn-zap-val").forEach((btn) => {
    btn.addEventListener("click", () => {
      container.querySelectorAll(".btn-zap-val").forEach((b) => {
        b.classList.remove("btn-primary");
        b.classList.add("btn-outline");
      });
      btn.classList.remove("btn-outline");
      btn.classList.add("btn-primary");

      const val = btn.dataset.val;
      if (val === "custom") {
        if (customContainer) customContainer.style.display = "block";
        const customAmt = customInput ? brcode.parseNumericAmount(customInput.value) : null;
        onSelectAmount(customAmt);
      } else {
        if (customContainer) customContainer.style.display = "none";
        onSelectAmount(parseFloat(val));
      }
    });
  });
}

/**
 * Liga os botões de copiar o código Pix e de fechar.
 *
 * @param {HTMLElement} container Raiz do modal.
 * @param {HTMLTextAreaElement|null} area Campo com o código.
 * @param {string} pixKey Chave Pix.
 */
function bindZapCopyAndClose(container, area, pixKey) {
  const copyBtn = container.querySelector("#btn-copy-zap-payload");
  if (copyBtn) {
    copyBtn.addEventListener("click", async () => {
      const text = area?.value || pixKey;
      try {
        await navigator.clipboard.writeText(text);
        share.showToast("⚡ Pix Copia e Cola copiado! Cole no seu banco.");
      } catch {
        share.showToast(`Pix: ${text}`);
      }
      closeZap(container);
    });
  }

  const closeBtn = container.querySelector(".btn-close-zap");
  if (closeBtn) {
    closeBtn.addEventListener("click", () => closeZap(container));
  }
  const overlay = container.querySelector("#zap-modal-overlay");
  if (overlay) {
    overlay.addEventListener("click", (e) => {
      if (e.target === overlay) closeZap(container);
    });
  }
}

/**
 * Liga botões de valor, copiar e fechar do modal Pix.
 *
 * @param {HTMLElement} container Nó montado por {@link render.renderZapModal}.
 * @param {object} opts
 * @param {string} opts.pixKey Chave Pix.
 * @param {string} opts.authorName Nome do autor.
 * @returns {void}
 */
export function bindZapModalEvents(container, { pixKey, authorName }) {
  const area = container.querySelector("#zap-payload-area");
  const customContainer = container.querySelector(".zap-custom-container");
  const customInput = container.querySelector("#zap-custom-input");

  /**
   * Gera o código Pix para o valor e escreve no campo; erro volta para a chave pura.
   *
   * @param {number} amt Valor em reais.
   */
  const update = (amt) => {
    try {
      area.value = brcode.buildPixPayload({ key: pixKey, name: authorName, amount: amt, description: "Apoio Vox" });
    } catch {
      area.value = pixKey;
    }
  };

  bindZapValueButtons(container, customContainer, customInput, update);
  if (customInput) {
    customInput.addEventListener("input", () => {
      update(brcode.parseNumericAmount(customInput.value));
    });
  }
  bindZapCopyAndClose(container, area, pixKey);
}
