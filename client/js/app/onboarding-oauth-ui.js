/**
 * @module app/onboarding-oauth-ui
 * Partes da entrada usadas por mais de um caminho (quebra ciclo com `onboarding.js`): erro e botão ocupado, e a tela
 * que confirma de quem é a conta das palavras e resolve o nome de quem voltou sem nome.
 */

import * as render from "../render.js";
import * as share from "../share.js";
import * as localAccount from "../identity/index.js";
import { findAccountTraces } from "../central-memory.js";
import { holdRestoredCard } from "../peers-gossip-profile.js";
import { getChosenCardName } from "../profile-directory.js";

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

/** Vez da tela de confirmação: resposta da rede ou toque de uma vez anterior não vale. */
let confirmTurn = 0;

/** Lembrete da confirmação: as palavras têm conferência fraca, uma troca pode passar e abrir outra conta. */
const CHECK_WORDS = "Confira as palavras: uma trocada pode abrir outra conta, vazia.";

/**
 * Preenche a tela de confirmação.
 * @param {{ text: string, title?: string, yes?: string, askName?: boolean, canGoBack?: boolean }} view
 * @returns {void}
 */
function paintConfirm({ text, title = "Esta é a sua conta?", yes = "É esta mesmo", askName = false, canGoBack = true }) {
  document.getElementById("genesis-confirm-title").textContent = title;
  document.getElementById("genesis-confirm-text").textContent = text;
  document.getElementById("btn-genesis-confirm-yes").textContent = yes;
  document.getElementById("btn-genesis-confirm-back").hidden = !canGoBack;
  document.getElementById("genesis-confirm-name").hidden = !askName;
}

/**
 * Abre a tela de confirmação e liga os botões desta vez.
 * @param {ParentNode} container Contêiner do modal.
 * @param {object} view Ver `paintConfirm`.
 * @param {(typedName: string) => void} onYes Chamado uma vez, com o nome digitado (ou "").
 * @returns {() => boolean} Diz se a tela ainda é a desta vez.
 */
function openConfirmStep(container, view, onYes) {
  const turn = (confirmTurn += 1);
  const field = document.getElementById("genesis-confirm-name");
  field.value = "";
  paintConfirm(view);
  document.getElementById("btn-genesis-confirm-yes").onclick = () => {
    if (turn !== confirmTurn) return;
    confirmTurn += 1;
    onYes(field.hidden ? "" : field.value.trim());
  };
  document.getElementById("btn-genesis-confirm-back").onclick = () => {
    confirmTurn += 1;
    render.showGenesisStep(container, "have");
    document.getElementById("oauth-restore-phrase")?.focus();
  };
  field.onkeydown = (e) => {
    if (e.key !== "Enter" || e.isComposing) return;
    e.preventDefault();
    document.getElementById("btn-genesis-confirm-yes").click();
  };
  render.showGenesisStep(container, "confirm");
  document.getElementById("genesis-confirm-title").focus(); // no título, não no botão: o Enter que abriu a tela não a confirma
  return () => turn === confirmTurn;
}

/**
 * Diz de quem é a conta das palavras, sem afirmar o que não deu para conferir.
 * @param {{ name: string, found: boolean, checked: boolean }} traces
 * @returns {string}
 */
function describeTraces({ name, found, checked }) {
  if (name) return `Esta conta é de ${name}.`;
  if (found) return "Achamos publicações desta conta, mas nenhum nome.";
  if (checked) return `Ainda não achamos nada desta conta. ${CHECK_WORDS}`;
  const why = globalThis.navigator?.onLine === false ? "Sem internet" : "Ninguém respondeu";
  return `${why}: não dá para conferir agora de quem é esta conta. ${CHECK_WORDS}`;
}

/**
 * Nome e publicações da conta: primeiro as contas deste aparelho, depois a rede.
 * @param {string} routeId
 * @returns {Promise<{ name: string, found: boolean, checked: boolean }>}
 */
async function identifyAccount(routeId) {
  const name = localAccount.listVaultAccountsSync().find((a) => a.routeId === routeId)?.displayName;
  if (name) return { name, found: true, checked: true };
  return findAccountTraces(routeId).catch(() => ({ name: "", found: false, checked: false }));
}

/**
 * Mostra de quem é a conta das palavras antes de mexer em qualquer chave do aparelho.
 * @param {ParentNode} container Contêiner do modal.
 * @param {string} phraseText Palavras digitadas.
 * @param {(name: string) => void} proceed Chamado com o nome conhecido ou digitado depois de "É esta mesmo".
 * @returns {Promise<void>} Termina com a tela aberta; a resposta da rede chega depois.
 * @throws {Error} Palavras que não formam uma conta.
 */
export async function confirmPhraseAccount(container, phraseText, proceed) {
  const { signing } = await localAccount.identityFromPhrase(phraseText);
  const routeId = await localAccount.computeRouteId(signing.publicJwk);
  let known = "";
  const checking = { text: "Conferindo de quem é esta conta…", yes: "Continuar sem conferir" };
  const isOpen = openConfirmStep(container, checking, (typed) => proceed(known || typed));
  void identifyAccount(routeId).then((traces) => {
    if (!isOpen()) return;
    known = traces.name;
    paintConfirm({ text: describeTraces(traces), askName: !known });
  });
}

/**
 * Conta que voltou: grava o nome, se ela veio sem, e adota o resto do cartão público assinado por ela (o arquivo da
 * conta só traz o nome). Sem esse cartão, nada é publicado até um servidor responder se ele existe.
 * @param {{ routeId: string, displayName?: string }} ok Conta restaurada, já ativa.
 * @param {string} name Nome conhecido ou digitado (ou "").
 * @returns {Promise<{ routeId: string, displayName?: string }>}
 */
export async function withName(ok, name) {
  if (!ok.displayName && name) localAccount.setDisplayName(name);
  await holdRestoredCard(ok.routeId);
  return { ...ok, displayName: localAccount.getDisplayName() || ok.displayName };
}

/**
 * Conta que voltou sem nome: usa o do cartão público dela ou pergunta, e só então conclui.
 * @param {ParentNode} container Contêiner do modal.
 * @param {{ routeId: string, displayName?: string }} ok Conta restaurada.
 * @param {(ok: object) => void} onRestored Conclui a entrada.
 * @returns {Promise<void>}
 */
export async function finishWithName(container, ok, onRestored) {
  if (ok.displayName || !document.getElementById("genesis-confirm-text")) return onRestored(await withName(ok, ""));
  const view = { title: "Sua conta voltou", text: "Procurando seu nome…", yes: "Continuar", canGoBack: false };
  const isOpen = openConfirmStep(container, view, async (typed) => onRestored(await withName(ok, typed)));
  const { name } = await identifyAccount(ok.routeId);
  if (!isOpen()) return;
  if (!name) return paintConfirm({ ...view, text: "Não achamos seu nome. Como você quer aparecer?", askName: true });
  confirmTurn += 1;
  onRestored(await withName(ok, name));
}

/**
 * Dá à conta ativa sem nome o nome do cartão público dela, quando a rede o entrega depois da entrada.
 * @returns {boolean} `true` se o nome foi gravado agora.
 */
export function adoptOwnCardName() {
  const name = localAccount.getDisplayName() ? "" : getChosenCardName(localAccount.getCachedRouteIdSync());
  return Boolean(name && localAccount.setDisplayName(name));
}
