/**
 * @file Quem conclui a entrada a partir de uma comunidade vê a página redesenhada, com a capa de quem participa.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { makeEl, installDom, settle, unrefLongTimers } from "./helpers/cov-t5-dom.mjs";

unrefLongTimers();
globalThis.fetch = async () => { throw new TypeError("sem rede no teste"); };

const onboarding = await import("../client/js/app/onboarding.js");
const ageGate = await import("../client/js/age-gate.js");
const localAccount = await import("../client/js/identity/index.js");
const navigation = await import("../client/js/app/navigation.js");

/** Aceita o pacto com a pessoa no endereço `hash`; devolve quantas vezes a rota rodou de novo. */
async function aceitarEm(hash) {
  localStorage.clear();
  await localAccount.ensureLocalAccount();
  globalThis.location = { hash, search: "" };
  globalThis.window.location = globalThis.location;
  let redesenhos = 0;
  navigation.setRoute(async () => { redesenhos++; });
  const aceite = makeEl({ dataset: {} });
  const idade = makeEl({ checked: false });
  installDom({ ids: { "modal-container": makeEl({ id: "modal-container" }), "btn-pact-accept": aceite, "btn-pact-settings": makeEl(), [ageGate.AGE_CHECKBOX_ID]: idade } });
  onboarding.checkPactModal();
  idade.checked = true;
  await idade.fire("change");
  await aceite.fire("click");
  await settle();
  assert.equal(localStorage.getItem("vox-pact-accepted"), "true");
  return redesenhos;
}

test("aceitar o pacto numa comunidade redesenha a página; em outra tela de leitura, não", async () => {
  assert.equal(await aceitarEm("#/c/vox"), 1);
  assert.equal(await aceitarEm("#/people"), 0);
});
