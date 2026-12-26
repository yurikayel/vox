/**
 * @file Guardas pós-revisão do PR #1192: bloqueio de "Pular" no convite de mesa em código,
 * kit de e-mail não reexibido por `hideSkipForInvite(false)`, filtro de `avatarUrl` por
 * `isAllowed("media")` em `syncIdentity()`, `protectNewAccount()` com nome vindo do
 * enriquecimento de perfil pós-recarga e `.catch(() => {})` em "Ajustar rede depois".
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { makeEl, installDom, settle, unrefLongTimers } from "./helpers/cov-t5-dom.mjs";
import { entradaCompleta } from "./helpers/entrada-completa.js";

unrefLongTimers();
globalThis.fetch = async () => { throw new TypeError("sem rede no teste"); };

const onboarding = await import("../client/js/app/onboarding.js");
const { hideSkipForInvite } = await import("../client/js/app/onboarding-side-effects.js");
const facade = await import("../client/js/app/screens-network.js");
const localAccount = await import("../client/js/identity/index.js");
const oauthProfile = await import("../client/js/oauth-profile.js");
const ageGate = await import("../client/js/age-gate.js");
const navigation = await import("../client/js/app/navigation.js");
const profileDirectory = await import("../client/js/profile-directory.js");
const webrtcState = await import("../client/js/webrtc-peer-state.js");

navigation.setRoute(async () => {});

const CONVITE_MESA = "#/dungeon/entrar/convite-mesa?gm=vx_gm#k=chave-de-teste";

function reset(hash = "#/") {
  localStorage.clear();
  globalThis.location = { hash, search: "" };
  globalThis.window.location = globalThis.location;
}

function makeSkipFixture(slotProps = null) {
  const skipLinks = makeEl();
  skipLinks.setAttribute("hidden", "");
  const skipNote = makeEl();
  skipNote.setAttribute("hidden", "");
  const skipBtn = makeEl({ id: "btn-oauth-skip", up: { ".genesis-links": skipLinks } });
  const ids = { "btn-oauth-skip": skipBtn, "oauth-skip-note": skipNote };
  if (slotProps !== null) ids["oauth-email-kit-slot"] = makeEl(slotProps);
  installDom({ ids });
  return { skipLinks, skipNote };
}

test("protectNewAccount publica cartão pós-recarga quando só profileEnrichment.displayName está salvo", async () => {
  reset("#/c/vox");
  await localAccount.ensureLocalAccount();
  const routeId = await localAccount.getRouteId();
  localAccount.setProfileEnrichment({ displayName: "Clara Enrich" });
  localStorage.removeItem("vox-display-name");
  localStorage.removeItem("vox-profile-directory");
  assert.equal(localAccount.getDisplayName(), "", "sem vox-display-name");
  assert.equal(localAccount.getProfileEnrichment()?.displayName, "Clara Enrich", "nome presente no enriquecimento");
  assert.equal(profileDirectory.getProfileCard(routeId), null, "pré-condição: cartão ainda não publicado");
  const accept = makeEl({ dataset: {} });
  const ageBox = makeEl({ checked: false });
  installDom({ ids: { "modal-container": makeEl({ id: "modal-container" }), "btn-pact-accept": accept, "btn-pact-settings": makeEl(), [ageGate.AGE_CHECKBOX_ID]: ageBox } });
  onboarding.checkPactModal();
  ageBox.checked = true;
  await ageBox.fire("change");
  await accept.fire("click");
  await settle();
  assert.equal(profileDirectory.getProfileCard(routeId)?.name, "Clara Enrich");
});

test("#btn-oauth-skip ignora clique quando a rota tem convite de mesa (joinP2p)", async () => {
  reset(CONVITE_MESA);
  const skipBtn = makeEl({ id: "btn-oauth-skip" });
  const container = makeEl({ id: "modal-container" });
  installDom({ ids: { "modal-container": container, "btn-oauth-skip": skipBtn } });
  let completed = false;
  onboarding.openOAuthEnrichModal({ onComplete: () => { completed = true; } });
  const htmlAntes = container.innerHTML;
  await skipBtn.fire("click");
  await settle();
  assert.equal(completed, false, "não conclui o onboarding");
  assert.equal(oauthProfile.hasCompletedOAuthStep(), false, "não marca etapa como concluída");
  assert.equal(container.innerHTML, htmlAntes, "não fecha o modal");
});

test("hideSkipForInvite(false) não reexibe .genesis-links enquanto #oauth-email-kit-slot estiver visível", () => {
  const open = makeSkipFixture({ hidden: false });
  hideSkipForInvite(false);
  assert.equal(open.skipLinks.getAttribute("hidden"), "", "mantém .genesis-links oculto com o kit aberto");
  assert.equal(open.skipNote.getAttribute("hidden"), null, "nota fora do cartão segue visível");

  const closed = makeSkipFixture({ hidden: true });
  hideSkipForInvite(false);
  assert.equal(closed.skipLinks.getAttribute("hidden"), null, "reexibe .genesis-links com o kit oculto");

  const absent = makeSkipFixture(null);
  hideSkipForInvite(false);
  assert.equal(absent.skipLinks.getAttribute("hidden"), null, "reexibe .genesis-links sem slot");
});

test("syncIdentity filtra avatarUrl por isAllowed('media')", async () => {
  reset();
  await localAccount.ensureLocalAccount();
  entradaCompleta();
  localAccount.setProfileEnrichment({ displayName: "Bia", avatarUrl: "https://x.exemplo/foto.png" });
  assert.equal(localAccount.getProfileEnrichment()?.avatarUrl, "https://x.exemplo/foto.png", "pré-condição: avatar salvo no perfil");
  installDom();
  await facade.syncIdentity();
  assert.equal(webrtcState.getCurrentDmPub().avatarUrl, "https://x.exemplo/foto.png", "adulto envia avatar");

  globalThis.location.hostname = "localhost";
  globalThis.__VOX_TEST_MINORS__ = true;
  try {
    localStorage.setItem("vox-pact-accepted", "true");
    localStorage.setItem(ageGate.TIER_STORAGE_KEY, JSON.stringify({ v: 2, tier: "13-17", confirmedAt: Date.now(), request: null, link: null, revoked: false }));
    assert.equal(ageGate.hasDeclaredAge(), true, "faixa declarada para pactComplete()");
    assert.equal(ageGate.isAllowed("media"), false, "mídia bloqueada fora do estado adulto");
    await facade.syncIdentity();
    assert.equal(webrtcState.getCurrentDmPub().avatarUrl, "", "sem media liberada o avatar não sai");
  } finally {
    delete globalThis.__VOX_TEST_MINORS__;
  }
});

test("Ajustar rede depois captura rejeição de getRouteId sem unhandledRejection", async () => {
  reset(CONVITE_MESA);
  await localAccount.wipeLocalAccount();
  localStorage.clear();
  const origDigest = globalThis.crypto.subtle.digest.bind(globalThis.crypto.subtle);
  const rejections = [];
  const onReject = (err) => rejections.push(err);
  process.on("unhandledRejection", onReject);
  globalThis.crypto.subtle.digest = async () => { throw new Error("crypto indisponivel"); };
  try {
    await assert.rejects(() => localAccount.getRouteId(), /crypto indisponivel/, "pré-condição: getRouteId rejeita");
    const ajustar = makeEl({ dataset: {} });
    const aceitar = makeEl({ dataset: {} });
    const idade = makeEl({ checked: false });
    installDom({ ids: { "modal-container": makeEl({ id: "modal-container" }), "btn-pact-accept": aceitar, "btn-pact-settings": ajustar, [ageGate.AGE_CHECKBOX_ID]: idade } });
    onboarding.checkPactModal();
    idade.checked = true;
    await idade.fire("change");
    await ajustar.fire("click");
    await settle();
    await new Promise((r) => setImmediate(r));
    assert.equal(globalThis.location.hash, "#/settings/network", "segue para configurações de rede");
    assert.equal(rejections.length, 0, `nenhuma rejeição sem tratamento: ${rejections[0]?.message || ""}`);
  } finally {
    globalThis.crypto.subtle.digest = origDigest;
    process.off("unhandledRejection", onReject);
  }
});
