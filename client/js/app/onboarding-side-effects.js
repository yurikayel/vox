/** @file Welcome onboarding after pact (no UI modals) and the "is someone typing?" guard that late redraws respect. */

import * as welcomeProfile from "../vox-welcome-profile.js";
import * as inviteArrival from "../invite-arrival.js";
import * as share from "../share.js";
import { CONTACT_NOT_SAVED, addContactAndNotify } from "./contact-notify-flow.js";
import { lazyModule } from "./lazy-module.js";

/** Carrega o fluxo de e-mail e cofre da entrada sob demanda (PM-01); segue no `SHELL_ASSETS` (precache offline). */
export const onboardingEmail = lazyModule(() => import("./onboarding-email.js"));

const GENESIS_RESUME_KEY = "vox-genesis-resume-v1";

/** Texto exibido quando `onboarding-email.js` falha ao carregar sob demanda. */
export const EMAIL_FLOW_LOAD_ERROR = "Não foi possível carregar o fluxo de e-mail e cofre agora. Confira a internet e tente de novo.";

/**
 * Apaga o rascunho da entrada em `sessionStorage` de forma síncrona.
 * @returns {void}
 */
export function clearGenesisResume() {
  try {
    globalThis.sessionStorage?.removeItem(GENESIS_RESUME_KEY);
  } catch {
    /* sessionStorage indisponível */
  }
}

/**
 * Indica se há rascunho da entrada ou espera da malha a retomar após recarga.
 * @returns {boolean} `true` quando há chave salva na sessão.
 */
export function hasGenesisResume() {
  try {
    return Boolean(globalThis.sessionStorage?.getItem(GENESIS_RESUME_KEY));
  } catch {
    return false;
  }
}

/**
 * Carrega `onboarding-email.js` sob demanda e liga o formulário de entrada usando o rascunho salvo (se houver).
 * @param {{ form: HTMLFormElement, finish: Function, finishNameOnly: Function, isCurrent: () => boolean }} opts Opções da ligação.
 * @returns {Promise<{ submit: () => Promise<*> }|null>} Controle do formulário, ou `null` se o modal fechou.
 */
export async function loadEmailEntryController({ form, finish, finishNameOnly, isCurrent }) {
  const mod = await onboardingEmail.load();
  if (!isCurrent()) return null;
  const genesisResume = mod.readGenesisResume();
  const entryResume = genesisResume?.step === "entry" ? genesisResume : null;
  return mod.bindEmailEntryForm(form, { finish, finishNameOnly, entryResume });
}

/**
 * Executa o envio com e-mail ou senha carregando `onboarding-email.js` sob demanda com estado ocupado e aviso em falha.
 * @param {{ btn: HTMLButtonElement|null, loadCtrl: () => Promise<object|null>, isCurrent: () => boolean, setBusy: Function, setError: Function }} opts Dependências da ação.
 * @returns {Promise<void>}
 */
export async function submitEmailEntryLazy({ btn, loadCtrl, isCurrent, setBusy, setError }) {
  setBusy(btn, true);
  try {
    const ctrl = await loadCtrl();
    if (isCurrent()) await ctrl?.submit();
  } catch {
    if (isCurrent()) setError(EMAIL_FLOW_LOAD_ERROR);
  } finally {
    setBusy(btn, false);
  }
}

/**
 * Liga o formulário de nome e e-mail carregando `onboarding-email.js` sob demanda (só nome segue síncrono).
 * @param {{ finish: Function, finishNameOnly: Function, isCurrent: () => boolean, setBusy: Function, setError: Function }} opts Dependências do formulário.
 * @returns {void}
 */
export function bindCustomNameFormLazy({ finish, finishNameOnly, isCurrent, setBusy, setError }) {
  const form = document.getElementById("form-oauth-custom-name");
  if (!form) return;
  let emailCtrl = null;
  let submittingEmail = false;
  const loadCtrl = async () => (emailCtrl ??= await loadEmailEntryController({ form, finish, finishNameOnly, isCurrent }));
  void loadCtrl().catch(() => {});
  form.addEventListener("submit", async (e) => {
    if (emailCtrl) return;
    e.preventDefault();
    const emailVal = document.getElementById("oauth-entry-email-input")?.value.trim() || "";
    const passVal = document.getElementById("oauth-entry-pass-input")?.value.trim() || "";
    if (!emailVal && !passVal) return finishNameOnly(document.getElementById("oauth-custom-name-input")?.value.trim() || "");
    if (submittingEmail) return;
    submittingEmail = true;
    try {
      await submitEmailEntryLazy({ btn: document.getElementById("btn-oauth-save-name"), loadCtrl, isCurrent, setBusy, setError });
    } finally {
      submittingEmail = false;
    }
  });
}

/**
 * Liga o formulário "Já tenho conta" carregando `onboarding-email.js` sob demanda.
 * @param {{ modalContainer: HTMLElement, onRestored: Function, isCurrent: () => boolean, setBusy: Function, setError: Function }} opts Dependências da volta.
 * @returns {void}
 */
export function bindRestoreFormLazy({ modalContainer, onRestored, isCurrent, setBusy, setError }) {
  const form = document.getElementById("form-oauth-restore-passphrase");
  if (!form) return;
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = document.getElementById("btn-oauth-restore-passphrase");
    setBusy(btn, true);
    setError("");
    try {
      const mod = await onboardingEmail.load();
      if (isCurrent()) await mod.restoreFromForm(modalContainer, onRestored);
    } catch (err) {
      if (isCurrent()) setError(err?.message || "Erro ao decifrar cofre soberano.");
    } finally {
      setBusy(btn, false);
    }
  });
}

/**
 * Retoma o passo salvo em `sessionStorage` após carregar `onboarding-email.js` sob demanda.
 * @param {{ modalContainer: HTMLElement, hooks: object, isCurrent: () => boolean, onError: (msg: string) => void }} opts Dependências da retomada.
 * @returns {void}
 */
export function resumeGenesisEmailLazy({ modalContainer, hooks, isCurrent, onError }) {
  if (!hasGenesisResume()) return;
  void onboardingEmail.load().then(
    (mod) => {
      if (isCurrent()) mod.resumeGenesisAfterRender(modalContainer, hooks);
    },
    () => {
      if (isCurrent()) onError(EMAIL_FLOW_LOAD_ERROR);
    },
  );
}

/**
 * Efeitos colaterais pós-pacto (perfil de boas-vindas e seed de DM), sem modais extras.
 *
 * @param {string} userRouteId Rota da conta local.
 * @returns {Promise<{dmJustSeeded: boolean}>} Resultado de `runWelcomeOnboarding` ou fallback seguro.
 */
export async function ensureOnboardingSideEffects(userRouteId) {
  if (!userRouteId || localStorage.getItem("vox-pact-accepted") !== "true") {
    return { dmJustSeeded: false };
  }
  try {
    return await welcomeProfile.runWelcomeOnboarding(userRouteId);
  } catch {
    return { dmJustSeeded: false };
  }
}

const TEXT_FIELDS = 'textarea, [contenteditable="true"], input:not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"])';

/**
 * Há um campo de texto com foco ou com algo escrito na tela atual?
 * @returns {boolean}
 */
export function isTypingSomewhere() {
  const active = document.activeElement;
  if (active && active !== document.body && typeof active.matches === "function" && active.matches(TEXT_FIELDS)) return true;
  return Array.from(document.querySelectorAll(TEXT_FIELDS)).some((el) => String(el.value ?? "") !== "");
}

/**
 * Entrada já aberta na Praça: com um convite de mesa aberto na mesma aba nome e idade são pedidos, então o "Pular" some;
 * fora do convite ele volta.
 * @param {boolean} [hidden=true] `true` na rota de convite.
 * @returns {void}
 */
export function hideSkipForInvite(hidden = true) {
  const skipLinks = document.getElementById("btn-oauth-skip")?.closest(".genesis-links");
  const skipNote = document.getElementById("oauth-skip-note");
  const emailKitSlot = document.getElementById("oauth-email-kit-slot");
  const emailKitOpen = Boolean(emailKitSlot && !emailKitSlot.hidden);
  for (const el of [skipLinks, skipNote]) {
    if (hidden) el?.setAttribute("hidden", "");
    else if (el !== skipLinks || !emailKitOpen) el?.removeAttribute("hidden");
  }
}

/**
 * Diz se um id de cliente OAuth do `config/oauth.json` está preenchido de verdade.
 * @param {unknown} id Valor lido do arquivo (pode faltar ou ser o texto de exemplo `YOUR_…`).
 * @returns {boolean} `true` quando há um id real.
 */
export function isOAuthClientConfigured(id) {
  const value = String(id || "").trim();
  return Boolean(value) && !value.includes("YOUR_");
}

/**
 * Aviso ao concluir a recuperação: só chama a pessoa pelo nome quando ele é conhecido neste aparelho.
 * @param {string} [displayName] Nome recuperado, se houver.
 * @returns {string}
 */
export function restoredToast(displayName) {
  return displayName ? `Identidade restaurada com sucesso! Boas-vindas, ${displayName}!` : "Identidade restaurada com sucesso!";
}

/** O convite guardado vira contato e some do aparelho; a promessa da entrada ("já fica nos seus contatos") vale em qualquer saída do pacto. */
/**
 * @param {string} user Rota da conta local.
 * @returns {object|null} O convite que virou contato, ou `null` se não havia (ou era o da própria conta).
 */
export function saveInviterContact(user) {
  const arrival = inviteArrival.peekInviteArrival();
  if (!arrival || !user || arrival.inviter === user) return null;
  inviteArrival.clearInviteArrival();
  if (!addContactAndNotify(arrival.inviter, arrival.name)) share.showToast(CONTACT_NOT_SAVED, "error");
  return arrival;
}
