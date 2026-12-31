/** @file Pix zap modal UI. */

import * as share from "../share.js";
import * as brcode from "../brcode.js";
import * as featureFlags from "../feature-flags.js";
import { PIX_PAYER_CHECK_NOTICE_PT } from "../pix-key.js";
import { escapeHtml } from "../render/util.js";
import { modalHost, engageModalHost, closeModalHost } from "../render/modal-host.js";

/**
 * Monta o código Pix inicial do valor; devolve a chave pura se falhar.
 *
 * @param {string} pixKey Chave Pix.
 * @param {string} authorName Nome exibido.
 * @param {number} amount Valor inicial em reais.
 * @returns {string}
 */
function buildInitialPixPayload(pixKey, authorName, amount) {
  try {
    return brcode.buildPixPayload({
      key: pixKey,
      name: authorName,
      amount,
      description: "Apoio Vox",
    });
  } catch {
    return pixKey;
  }
}

/**
 * Cabeçalho do modal de Pix.
 *
 * @param {string} authorName Nome exibido.
 * @param {string} title Trecho do post citado.
 * @returns {string}
 */
function renderZapModalHeaderHtml(authorName, title) {
  const titleHtml = title
    ? `<p class="desc" style="font-size:0.82rem; margin:0 0 0.75rem; color:var(--muted);">${escapeHtml(title.slice(0, 60))}${title.length > 60 ? "…" : ""}</p>`
    : "";
  return `<div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:0.75rem;">
    <h3 id="zap-modal-title" style="margin:0; font-size:1.15rem; display:flex; align-items:center; gap:6px;">
      <span>⚡</span> Pix Zap para ${escapeHtml(authorName)}
    </h3>
    <button class="btn btn-sm btn-outline btn-close-zap" style="border:none; padding:4px 8px; font-size:1.1rem; cursor:pointer;" aria-label="Fechar">✕</button>
  </div>
  ${titleHtml}`;
}

/**
 * Botões de valores do Pix, com o inicial em destaque.
 *
 * @param {number} initialAmount Valor inicial em reais.
 * @returns {string}
 */
function renderZapAmountButtonsHtml(initialAmount) {
  const isCustom = ![2, 5, 10].includes(initialAmount);
  /**
   * Botão de valor do Pix.
   *
   * @param {number} val Valor em reais.
   * @param {string} label Rótulo exibido.
   * @returns {string}
   */
  const btn = (val, label) =>
    `<button class="btn btn-sm btn-zap-val ${initialAmount === val ? "btn-primary" : "btn-outline"}" data-val="${escapeHtml(String(val))}">${label}</button>`;
  const customBtn = `<button class="btn btn-sm btn-zap-val ${isCustom ? "btn-primary" : "btn-outline"}" data-val="custom">Outro</button>`;
  return `<label style="font-size:0.82rem; font-weight:600; display:block; margin-bottom:6px;">Escolha o valor do apoio:</label>
    <div class="zap-amount-buttons" style="display:flex; gap:6px; margin-bottom:0.75rem;">
      ${btn(2, "R$ 2")}${btn(5, "R$ 5")}${btn(10, "R$ 10")}${customBtn}
    </div>
    <div class="zap-custom-container" style="display:${isCustom ? "block" : "none"}; margin-bottom:0.75rem;">
      <input type="text" id="zap-custom-input" aria-label="Valor do Pix em reais" class="form-control" placeholder="Ex: 15 ou R$ 20,00" value="${escapeHtml(isCustom ? String(initialAmount) : "")}" style="font-size:0.9rem;" />
    </div>`;
}

/**
 * Modal de apoio Pix (BR Code gerado offline) para um post ou autor.
 * @param {HTMLElement|null} container Host do overlay.
 * @param {object} [options={}]
 * @param {string} [options.author=""] Rota do autor (metadado; não exposto na UI).
 * @param {string} [options.authorName="Autor"] Nome exibido no título.
 * @param {string} [options.pixKey=""] Chave Pix declarada no perfil.
 * @param {string} [options.title=""] Trecho do post citado no cabeçalho.
 * @param {number} [options.defaultAmount=5] Valor inicial em reais.
 * @returns {void}
 */
export function renderZapModal(container, { author: _author = "", authorName = "Autor", pixKey = "", title = "", defaultAmount = 5 } = {}) {
  if (!container) return;
  const initialAmount = defaultAmount || 5;
  const initialPayload = buildInitialPixPayload(pixKey, authorName, initialAmount);

  container.innerHTML = `
    <div class="modal-overlay modal-sheet" id="zap-modal-overlay" role="dialog" aria-modal="true" aria-labelledby="zap-modal-title">
      <div class="modal-dialog modal-card zap-modal-dialog">
        ${renderZapModalHeaderHtml(authorName, title)}
        ${renderZapAmountButtonsHtml(initialAmount)}
        <div class="form-group" style="margin-bottom:0.75rem;">
          <label style="font-size:0.82rem; font-weight:600; display:block; margin-bottom:4px;">Pix Copia e Cola (BR Code EMV):</label>
          <textarea id="zap-payload-area" aria-label="Pix Copia e Cola" class="form-control" rows="3" readonly style="font-family:monospace; font-size:0.75rem; resize:none; word-break:break-all; background:var(--surface-soft);">${escapeHtml(initialPayload)}</textarea>
        </div>
        <button id="btn-copy-zap-payload" class="btn btn-primary" style="width:100%; margin-bottom:0.75rem; font-weight:600;">
          ⚡ Copiar Pix Copia e Cola
        </button>
        <p class="zap-payer-check" role="note" style="font-size:0.78rem; line-height:1.4; margin:0 0 0.5rem;">🔎 ${escapeHtml(PIX_PAYER_CHECK_NOTICE_PT)}</p>
        <div class="zap-disclaimer banner-info" style="font-size:0.74rem; line-height:1.4; margin:0; padding:0.5rem 0.75rem;">
          🛡️ <strong>A Vox não é PSP:</strong> Código gerado 100% offline no seu navegador. A Vox não custodia valores nem cobra taxas. A liquidação é feita diretamente no seu banco pelo Banco Central.
        </div>
      </div>
    </div>`;
}

/**
 * Fecha o modal Zap limpando o host.
 * @param {HTMLElement|null} container Host do overlay Zap.
 * @returns {void}
 */
export function closeZapModal(container) {
  closeModalHost(container);
}

/**
 * Garante o contêiner raiz do modal Pix no `document.body`.
 *
 * @returns {HTMLElement}
 */
export function getOrCreateZapModalContainer() {
  return modalHost("zap-modal-container");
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
  renderZapModal(container, { authorName, pixKey, title, defaultAmount });
  bindZapModalEvents(container, { pixKey, authorName });
  engageModalHost(container, { onEscape: (e) => closeZapOnEscape(e, container) });
}

/**
 * Esc no modal Pix: fecha e o foco volta ao botão que o abriu, inclusive com o foco no campo de valor livre. Não há texto
 * a proteger: o código sai do post e o valor livre é só uma escolha de valor, nada é salvo nem enviado.
 *
 * @param {KeyboardEvent} e Evento de teclado.
 * @param {HTMLElement} container Raiz do modal.
 * @returns {void}
 */
function closeZapOnEscape(e, container) {
  e.preventDefault?.();
  closeZapModal(container);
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
      closeZapModal(container);
    });
  }

  const closeBtn = container.querySelector(".btn-close-zap");
  if (closeBtn) {
    closeBtn.addEventListener("click", () => closeZapModal(container));
  }
  const overlay = container.querySelector("#zap-modal-overlay");
  if (overlay) {
    overlay.addEventListener("click", (e) => {
      if (e.target === overlay) closeZapModal(container);
    });
  }
}

/**
 * Liga botões de valor, copiar e fechar do modal Pix.
 *
 * @param {HTMLElement} container Nó montado por {@link renderZapModal}.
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
