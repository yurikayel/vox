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
const inviteArrival = await import("../client/js/invite-arrival.js");

/** Aceita o pacto com a pessoa no endereço `hash`; devolve quantas vezes a rota rodou de novo. */
async function aceitarEm(hash, aoPreparar = () => {}) {
  localStorage.clear();
  aoPreparar();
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

const CONVITE_MESA = "#/dungeon/entrar/convite-mesa?gm=vx_gm#k=chave-de-teste";

test("aceitar o pacto na rota do convite de mesa redesenha a rota uma vez, para a mesa conectar sozinha", async () => {
  assert.equal(await aceitarEm(CONVITE_MESA), 1);
});

test("convite de contato guardado não desvia quem entra por um convite de mesa, e continua guardado", async () => {
  const sala = "vx_" + "a".repeat(24);
  const token = "T".repeat(22);
  // o convite de contato fica guardado ao entrar (a limpeza do aparelho em aceitarEm roda antes, por isso o semeio vem no 1º redesenho)
  const redesenhos = await aceitarEm(CONVITE_MESA, () => inviteArrival.rememberInviteArrival({ inviter: sala, token, name: "Ana" }));
  assert.equal(redesenhos, 1);
  assert.equal(globalThis.location.hash, CONVITE_MESA, "a pessoa continua na mesa");
  assert.equal(inviteArrival.peekInviteArrival()?.inviter, sala, "o convite de contato continua guardado");
});
