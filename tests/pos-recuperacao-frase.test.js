/**
 * @file A-05: depois de recuperar a conta pela frase, a casca mostra a conta (sem "Cidadão" inventado) e a rota é
 * redesenhada ao fim do 18+, sem recarregar. Módulos reais; só o DOM (mini-DOM do repo) e a rede são falsos.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { makeEl, installDom, settle } from "./helpers/cov-t5-dom.mjs";

globalThis.fetch = async () => {
  throw new TypeError("sem rede no teste");
};

const onboarding = await import("../client/js/app/onboarding.js");
const localAccount = await import("../client/js/identity/index.js");
const phrase = await import("../client/js/identity/account-phrase.js");
const ageGate = await import("../client/js/age-gate.js");
const navigation = await import("../client/js/app/navigation.js");

let redraws = 0;
navigation.setRoute(async () => {
  redraws += 1;
});

/** Cria a conta, anota a frase, apaga o aparelho e abre a entrada com a frase digitada. */
async function openRestoreWithPhrase({ pactDone = false } = {}) {
  localStorage.clear();
  globalThis.location = { hash: "#/", search: "" };
  globalThis.window.location = globalThis.location;
  await localAccount.ensureLocalAccount();
  const words = (await phrase.getAccountPhrase()).words.join(" ");
  const routeId = await localAccount.getRouteId();
  await localAccount.wipeLocalAccount();
  localStorage.clear();
  if (pactDone) {
    localStorage.setItem("vox-pact-accepted", "true");
    ageGate.declareTier(ageGate.TIER_ADULT);
  }
  const steps = ["entry", "have", "pact"].map((k) => makeEl({ dataset: { genesisStep: k }, hidden: k !== "entry" }));
  const container = makeEl({ id: "modal-container", kids: { ".genesis-panel--steps": makeEl() }, kidsAll: { "[data-genesis-step]": steps } });
  const ids = {
    "modal-container": container,
    "oauth-enrich-error": makeEl({ hidden: true }),
    "form-oauth-restore-passphrase": makeEl(),
    "btn-oauth-restore-passphrase": makeEl(),
    "oauth-restore-phrase": makeEl({ value: words }),
    "btn-pact-accept": makeEl({ dataset: {} }),
    "btn-pact-settings": makeEl(),
    [ageGate.AGE_CHECKBOX_ID]: makeEl({ checked: false }),
  };
  const doc = installDom({ ids });
  const toasts = [];
  const append = doc.body.appendChild?.bind(doc.body);
  doc.body.appendChild = (child) => {
    if (String(child?.className).startsWith("vox-toast")) toasts.push({ text: child.textContent });
    return append ? append(child) : child;
  };
  redraws = 0;
  const env = process.env.NODE_ENV;
  process.env.NODE_ENV = "development"; // `showToast` é mudo em teste
  try {
    onboarding.openOAuthEnrichModal({ withPact: true });
    await ids["form-oauth-restore-passphrase"].fire("submit");
    await settle();
  } finally {
    process.env.NODE_ENV = env;
  }
  return { ids, steps, routeId, toasts, container };
}

test("recuperar pela frase sem nome conhecido não chama a pessoa de 'Cidadão' no aviso", async () => {
  const { toasts } = await openRestoreWithPhrase();
  const restored = toasts.find((t) => /restaurada/.test(t.text));
  assert.ok(restored, "avisa que a conta foi restaurada");
  assert.doesNotMatch(restored.text, /Cidadão/);
});

test("recuperar pela frase: o 18+ aparece e, ao aceitar, a rota é redesenhada com a conta", async () => {
  const { ids, steps, routeId } = await openRestoreWithPhrase();
  assert.equal(await localAccount.getRouteId(), routeId, "mesma conta");
  assert.equal(steps[2].hidden, false, "o passo do 18+ aparece sem recarregar");
  assert.equal(redraws, 0, "com o 18+ pendente a casca espera o aceite");
  ids[ageGate.AGE_CHECKBOX_ID].checked = true;
  await ids[ageGate.AGE_CHECKBOX_ID].fire("change");
  await ids["btn-pact-accept"].fire("click");
  await settle();
  assert.ok(redraws >= 1, "a rota foi redesenhada: barra e perfil leem a conta recuperada");
});

test("recuperar pela frase com pacto e 18+ já dados: fecha o modal e redesenha a rota na hora", async () => {
  const { container } = await openRestoreWithPhrase({ pactDone: true });
  assert.equal(container.innerHTML, "", "modal fechado");
  assert.ok(redraws >= 1, "a rota foi redesenhada sem recarregar");
});
