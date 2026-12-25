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
