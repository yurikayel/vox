/**
 * @file Confirmação antes de trocar a carteira que já existe neste aparelho. Gerar outra carteira apaga a chave atual daqui:
 * o saldo e as publicações dela só voltam com o backup. O diálogo diz isso, com o foco em "Cancelar" por padrão (Enter e Esc
 * não trocam nada); só o botão "Trocar a carteira" confirma.
 * @module app/wallet-replace-confirm
 */

import * as wallet from "../wallet.js";
import * as share from "../share.js";
import { modalHost, clearModalHost, engageModalHost } from "../render/modal-host.js";

const MODAL_ID = "wallet-replace-modal-container";

/** Pergunta aberta (a segunda chamada espera a mesma resposta em vez de empilhar outro diálogo). */
let pending = null;

/**
 * HTML do diálogo de troca de carteira. "Cancelar" vem primeiro e tem `autofocus`: é onde o foco cai ao abrir.
 *
 * @param {"gerar"|"importar"} [acao] O que a pessoa pediu; muda só o verbo do texto.
 * @returns {string} HTML do diálogo.
 */
export function renderWalletReplaceHtml(acao = "gerar") {
  const verbo = acao === "importar" ? "Importar" : "Gerar";
  return `
    <div class="modal-overlay modal-sheet" id="wallet-replace-overlay" role="alertdialog" aria-modal="true" aria-labelledby="wallet-replace-title" aria-describedby="wallet-replace-desc">
      <div class="modal-dialog modal-card">
        <h2 id="wallet-replace-title" style="margin-top:0;">Trocar a carteira deste aparelho?</h2>
        <p id="wallet-replace-desc" class="desc">Já existe uma carteira aqui. ${verbo} outra <strong>apaga a chave atual deste aparelho</strong>: a carteira atual e o saldo só voltam com o backup da chave. Sem backup, não há como recuperá-los.</p>
        <div style="display:flex; gap:0.5rem; margin-top:0.75rem;">
          <button type="button" class="btn btn-primary" id="btn-wallet-replace-cancel" autofocus>Cancelar</button>
          <button type="button" class="btn btn-outline btn-danger" id="btn-wallet-replace-confirm">Trocar a carteira</button>
        </div>
      </div>
    </div>`;
}

/**
 * Abre o diálogo e espera a resposta. Esc e Cancelar respondem "não"; só "Trocar a carteira" responde "sim".
 *
 * @param {"gerar"|"importar"} [acao] O que a pessoa pediu.
 * @returns {Promise<boolean>} `true` só se a pessoa confirmou a troca.
 */
export function confirmWalletReplace(acao = "gerar") {
  if (pending) return pending;
  pending = new Promise((resolve) => {
    const host = modalHost(MODAL_ID);
    const answer = (ok) => {
      document.removeEventListener?.("keydown", onKey);
      clearModalHost(MODAL_ID);
      pending = null;
      resolve(ok);
    };
    const onKey = (e) => { if (e.key === "Escape") answer(false); };
    host.innerHTML = renderWalletReplaceHtml(acao);
    document.addEventListener("keydown", onKey);
    engageModalHost(host, { returnFocus: globalThis.document?.activeElement ?? null });
    document.getElementById("btn-wallet-replace-cancel")?.addEventListener("click", () => answer(false));
    document.getElementById("btn-wallet-replace-confirm")?.addEventListener("click", () => answer(true));
  });
  return pending;
}

/**
 * Gera uma carteira nova pedindo confirmação se já houver uma. `onGenerating` roda quando a geração de fato começa (sem
 * carteira antes, já; com ela, só depois do "sim"), para o botão de quem chamou só mudar então.
 *
 * @param {() => void} [onGenerating] Avisa que a geração começou.
 * @returns {Promise<boolean>} `true` se a carteira foi gerada; `false` se a pessoa recusou trocar a que já existe.
 */
export async function generateWalletAsking(onGenerating) {
  if (!wallet.hasStoredWallet()) onGenerating?.();
  try {
    await wallet.generateNewWallet({
      confirmReplace: async () => {
        const ok = await confirmWalletReplace();
        if (ok) onGenerating?.();
        return ok;
      },
    });
    return true;
  } catch (err) {
    if (err?.code !== wallet.WALLET_REPLACE_REFUSED) throw err;
    share.showToast("Nada mudou: a carteira atual continua neste aparelho.");
    return false;
  }
}

/**
 * Importa uma chave como a carteira do aparelho pedindo confirmação se já houver uma (a mesma pergunta de gerar).
 *
 * @param {object} jwk Chave da carteira.
 * @returns {Promise<boolean>} `true` se a chave foi importada; `false` se a pessoa recusou trocar a que já existe.
 */
export async function importWalletAsking(jwk) {
  try {
    await wallet.importJwk(jwk, { confirmReplace: () => confirmWalletReplace("importar") });
    return true;
  } catch (err) {
    if (err?.code !== wallet.WALLET_REPLACE_REFUSED) throw err;
    share.showToast("Nada mudou: a carteira atual continua neste aparelho.");
    return false;
  }
}
