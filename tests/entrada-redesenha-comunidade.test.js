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
const contacts = await import("../client/js/contacts.js");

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

test("convite de contato guardado vira contato sem desviar quem entra por um convite de mesa", async () => {
  const sala = "vx_" + "a".repeat(24);
  const redesenhos = await aceitarEm(CONVITE_MESA, () => inviteArrival.rememberInviteArrival({ inviter: sala, token: "T".repeat(22), name: "Ana" }));
  assert.equal(redesenhos, 1);
  assert.equal(globalThis.location.hash, CONVITE_MESA, "a pessoa continua na mesa");
  assert.equal(inviteArrival.peekInviteArrival(), null, "o convite de contato foi usado");
  assert.equal(contacts.hasContact(sala), true, "o contato foi criado");
});

test("nome digitado antes de uma recarga: ao aceitar o pacto o cartão é publicado mesmo sem a pendência na memória", async () => {
  const profileDirectory = await import("../client/js/profile-directory.js");
  // a recarga zerou o módulo; só o nome ficou guardado no aparelho (aceitarEm limpa o aparelho antes de chamar aoPreparar)
  await aceitarEm("#/c/vox", () => localStorage.setItem("vox-display-name", "Ana"));
  const routeId = await localAccount.getRouteId();
  await settle();
  assert.equal(profileDirectory.getProfileCard(routeId)?.name, "Ana");
});

test("\"Ajustar rede depois\" também cria o contato prometido, e o convite guardado some", async () => {
  const sala = "vx_" + "b".repeat(24);
  localStorage.clear();
  await localAccount.ensureLocalAccount();
  inviteArrival.rememberInviteArrival({ inviter: sala, token: "T".repeat(22), name: "Bia" });
  globalThis.location = { hash: CONVITE_MESA, search: "" };
  globalThis.window.location = globalThis.location;
  navigation.setRoute(async () => {});
  const ajustar = makeEl({ dataset: {} });
  const idade = makeEl({ checked: false });
  const aceitar = makeEl({ dataset: {} });
  installDom({ ids: { "modal-container": makeEl({ id: "modal-container" }), "btn-pact-accept": aceitar, "btn-pact-settings": ajustar, [ageGate.AGE_CHECKBOX_ID]: idade } });
  onboarding.checkPactModal();
  idade.checked = true;
  await idade.fire("change");
  await ajustar.fire("click");
  await settle();
  assert.equal(contacts.hasContact(sala), true, "o contato foi criado");
  assert.equal(inviteArrival.peekInviteArrival(), null, "o convite guardado foi usado");
});

test("o pedido só do nome fecha quando a rota deixa de ser a do convite; o \"Pular\" volta fora do convite", async () => {
  const fechado = [];
  const skipLinks = makeEl({ attrs: undefined });
  skipLinks.setAttribute("hidden", "");
  const skipBtn = makeEl({ id: "btn-oauth-skip", up: { ".genesis-links": skipLinks } });
  const container = makeEl({ id: "modal-container" });
  container.innerHTML = "<div id=\"oauth-enrich-overlay\"></div>";
  installDom({ ids: { "modal-container": container, "oauth-name-only": makeEl(), "oauth-enrich-overlay": makeEl(), "btn-oauth-skip": skipBtn } });
  globalThis.localStorage.clear();
  globalThis.location = { hash: "#/people", search: "" };
  globalThis.window.location = globalThis.location;
  onboarding.checkOAuthEnrichStep();
  fechado.push(container.innerHTML);
  assert.equal(fechado[0], "", "o pedido do nome fechou fora da mesa");
  assert.equal(skipLinks.getAttribute("hidden"), null, "o Pular voltou fora do convite");
});
