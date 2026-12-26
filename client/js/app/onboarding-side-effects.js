/** @file Welcome onboarding after pact (no UI modals) and the "is someone typing?" guard that late redraws respect. */

import * as welcomeProfile from "../vox-welcome-profile.js";
import * as inviteArrival from "../invite-arrival.js";
import * as share from "../share.js";
import { CONTACT_NOT_SAVED, addContactAndNotify } from "./contact-notify-flow.js";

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
