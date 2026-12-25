/** @file Welcome onboarding after pact (no UI modals) and the "is someone typing?" guard that late redraws respect. */

import * as welcomeProfile from "../vox-welcome-profile.js";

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
 * Entrada já aberta na Praça e convite de mesa aberto na mesma aba: nome e idade são pedidos, então o "Pular" some.
 * @returns {void}
 */
export function hideSkipForInvite() {
  document.getElementById("btn-oauth-skip")?.closest(".genesis-links")?.setAttribute("hidden", "");
  document.getElementById("oauth-skip-note")?.setAttribute("hidden", "");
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
