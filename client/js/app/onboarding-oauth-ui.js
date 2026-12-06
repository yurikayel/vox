/**
 * @module app/onboarding-oauth-ui
 * Feedback de UI compartilhado entre entrada OAuth e importação (quebra ciclo com `onboarding.js`).
 */

import * as share from "../share.js";
import * as localAccount from "../identity/index.js";

/** Campo hoje marcado como inválido pelo erro da etapa (no máximo um por vez). */
let markedField = null;

/**
 * Tira a marca de inválido do campo, se houver.
 *
 * @returns {void}
 */
function clearMarkedField() {
  if (!markedField) return;
  markedField.removeAttribute("aria-invalid");
  markedField.removeAttribute("aria-describedby");
  markedField = null;
}

/**
 * Liga o erro ao campo (aria-invalid e aria-describedby) até a pessoa voltar a digitar.
 *
 * @param {HTMLElement} field Campo com o problema.
 * @returns {void}
 */
function markFieldInvalid(field) {
  clearMarkedField();
  field.setAttribute("aria-invalid", "true");
  field.setAttribute("aria-describedby", "oauth-enrich-error");
  markedField = field;
  field.addEventListener("input", clearMarkedField, { once: true });
}

/**
 * Mostra ou limpa mensagem de erro na etapa de enriquecimento OAuth.
 *
 * @param {string} message Texto de erro; vazio esconde o bloco.
 * @param {string} [focusId] Id do campo a focar e a marcar como inválido quando há mensagem.
 * @returns {void}
 */
export function setOAuthEnrichError(message, focusId) {
  const el = document.getElementById("oauth-enrich-error");
  if (!el) return;
  el.textContent = message || "";
  el.hidden = !message;
  if (!message) return clearMarkedField();
  const field = focusId ? document.getElementById(focusId) : null;
  if (!field) return;
  markFieldInvalid(field);
  field.focus();
}

/** Aviso no passo de criação quando a conta ficou só na memória (armazenamento cheio ou bloqueado). */
export const ACCOUNT_NOT_PERSISTED_WARN =
  "Não deu para salvar a conta neste aparelho (armazenamento cheio ou bloqueado). Ela some se você fechar o app: libere espaço ou salve o arquivo de acesso antes de sair.";

/** Aviso quando o aparelho não guarda a chave: nada de segredo é gravado, então a conta some ao fechar o app. */
export const ACCOUNT_KEYSTORE_WARN =
  "Este navegador não guarda as chaves com segurança (armazenamento bloqueado ou aba privada). Por isso não gravamos a conta: ela some se você fechar o app. Use uma aba normal do navegador e recarregue antes de continuar.";

/**
 * Mostra em `#oauth-enrich-error` se a conta ativa não foi gravada no aparelho; não bloqueia o fluxo.
 * @returns {void}
 */
export function warnIfAccountNotPersisted() {
  const issue = localAccount.getAccountStorageIssue();
  if (issue) setOAuthEnrichError(issue.reason === "KeystoreUnavailableError" ? ACCOUNT_KEYSTORE_WARN : ACCOUNT_NOT_PERSISTED_WARN);
}

/**
 * Marca botão OAuth como ocupado para evitar duplo clique.
 *
 * @param {HTMLButtonElement|null} btn Botão alvo.
 * @param {boolean} busy Estado de carregamento.
 * @returns {void}
 */
export function setOAuthButtonBusy(btn, busy) {
  if (!btn) return;
  const lostFocus = !busy && btn.dataset.hadFocus === "1" && document.activeElement === document.body;
  if (busy) btn.dataset.hadFocus = document.activeElement === btn ? "1" : "";
  btn.disabled = busy;
  if (busy) btn.setAttribute("aria-busy", "true");
  else btn.removeAttribute("aria-busy");
  if (lostFocus) btn.focus();
}

/**
 * Propaga falha de OAuth para o bloco de erro e toast.
 *
 * @param {string} message Motivo retornado pelo provedor.
 * @param {string} fallbackLabel Texto padrão quando `message` está vazio.
 * @returns {void}
 */
export function reportOAuthEnrichFailure(message, fallbackLabel) {
  const text = message || fallbackLabel;
  setOAuthEnrichError(text);
  share.showToast(text, "error");
}

/**
 * Executa login OAuth com feedback de UI (busy, erro, toast).
 *
 * @param {HTMLButtonElement|null} btn Botão clicado.
 * @param {() => Promise<object>} signInFn Provedor (Google/Meta/GitHub).
 * @param {object} opts
 * @param {string} opts.fallbackError Mensagem padrão de falha.
 * @returns {Promise<object>} Resultado do provedor.
 */
export async function runOAuthEnrichSignIn(btn, signInFn, { fallbackError }) {
  setOAuthEnrichError("");
  setOAuthButtonBusy(btn, true);
  try {
    const res = await signInFn();
    if (res.ok) return res;
    reportOAuthEnrichFailure(res.reason, fallbackError);
    return res;
  } catch (err) {
    reportOAuthEnrichFailure(err?.message, fallbackError);
    return { ok: false, reason: err?.message };
  } finally {
    setOAuthButtonBusy(btn, false);
  }
}