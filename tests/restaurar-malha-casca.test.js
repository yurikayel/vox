/**
 * @file Restaurar a conta pela malha (outro aparelho) dá o mesmo tratamento dos caminhos por e-mail e por frase:
 * ninguém é chamado de "Cidadão" (aviso nem casca), o passo do 18+ abre quando falta e a rota é redesenhada depois.
 * Módulos reais; só o DOM (mini-DOM do repo), a rede e a coleta do cofre na malha são falsos.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { makeEl, installDom, settle, waitFor } from "./helpers/cov-t5-dom.mjs";

globalThis.fetch = async () => {
  throw new TypeError("sem rede no teste");
};
const sessionData = new Map();
globalThis.sessionStorage = {
  getItem: (k) => (sessionData.has(k) ? sessionData.get(k) : null),
  setItem: (k, v) => void sessionData.set(k, String(v)),
  removeItem: (k) => void sessionData.delete(k),
  clear: () => sessionData.clear(),
};

const onboarding = await import("../client/js/app/onboarding.js");
const onboardingEmail = await import("../client/js/app/onboarding-email.js");
const localAccount = await import("../client/js/identity/index.js");
const ageGate = await import("../client/js/age-gate.js");
const vault = await import("../client/js/vault/index.js");
const navigation = await import("../client/js/app/navigation.js");
const { readIdentitySummary } = await import("../client/js/render/shell-chrome.js");

const PASS = "senha-de-teste-da-malha";
const EMAIL = "pessoa@teste.local";

let redraws = 0;
navigation.setRoute(async () => {
  redraws += 1;
});

/** Cria a conta sem nome, guarda o cofre (o registro que a malha entregaria) e apaga o aparelho. */
async function prepareWipedDevice({ pactDone }) {
  localStorage.clear();
  sessionStorage.clear();
  globalThis.location = { hash: "#/", search: "" };
  globalThis.window.location = globalThis.location;
  await localAccount.ensureLocalAccount();
  const saved = await vault.savePassphraseVault(PASS, EMAIL);
  assert.equal(saved.ok, true, "o cofre foi guardado");
  const routeId = await localAccount.getRouteId();
  await localAccount.wipeLocalAccount();
  localStorage.clear();
  if (pactDone) {
    localStorage.setItem("vox-pact-accepted", "true");
    ageGate.declareTier(ageGate.TIER_ADULT);
  }
  return { record: saved.bundle, routeId };
}

/** Entrada falsa na etapa "Já tenho conta", esperando a malha, com e-mail e senha preenchidos. */
function mountHaveDom() {
  const steps = ["entry", "have", "pact"].map((k) => makeEl({ dataset: { genesisStep: k }, hidden: k !== "have" }));
  const container = makeEl({ id: "modal-container", kids: { ".genesis-panel--steps": makeEl() }, kidsAll: { "[data-genesis-step]": steps } });
  const ids = {
    "modal-container": container,
    "oauth-enrich-error": makeEl({ hidden: true }),
    "oauth-mesh-status": makeEl(),
    "oauth-restore-email-input": makeEl({ value: EMAIL }),
    "oauth-sovereign-passphrase-input": makeEl({ value: PASS }),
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
  return { ids, steps, container, toasts };
}

/** A malha entrega o cofre guardado na primeira consulta; abrir o cofre é o código real. */
function meshDeliveringRecord(record) {
  onboardingEmail.setMeshOpsForTest({
    vault: { loadMeshPending: () => ({ address: "teste" }) },
    ops: { collect: async () => ({ ok: true, record }), restore: vault.restoreFromPassphraseVault, cancel: () => {} },
  });
}

/** Abre a entrada retomando "Já tenho conta" com a malha em espera e deixa o cofre chegar. */
async function restoreByMesh({ pactDone = false } = {}) {
  const { record, routeId } = await prepareWipedDevice({ pactDone });
  const dom = mountHaveDom();
  onboardingEmail.writeGenesisResume({ step: "have", meshWaiting: true, vaultEmail: EMAIL });
  meshDeliveringRecord(record);
  redraws = 0;
  const env = process.env.NODE_ENV;
  process.env.NODE_ENV = "development"; // `showToast` é mudo em teste
  try {
    onboarding.openOAuthEnrichModal({ withPact: true });
    assert.ok(await waitFor(() => dom.toasts.length > 0), "a restauração terminou e avisou"); // abrir o cofre leva tempo real
    await settle();
  } finally {
    process.env.NODE_ENV = env;
    onboardingEmail.stopMeshPoll();
    onboardingEmail.setMeshOpsForTest(null);
  }
  return { ...dom, routeId };
}

test("a casca de uma conta restaurada sem nome conhecido não a chama de 'Cidadão'", async () => {
  await prepareWipedDevice({ pactDone: true });
  await localAccount.ensureLocalAccount();
  const routeId = await localAccount.getRouteId();
  const identity = readIdentitySummary(routeId);
  assert.ok(identity.displayName, "a barra tem um rótulo para a conta");
  assert.doesNotMatch(identity.displayName, /Cidadão/);
  assert.equal(readIdentitySummary("").displayName, "Visitante", "sem conta continua Visitante");
});

test("restaurar pela malha sem nome conhecido não chama a pessoa de 'Cidadão' no aviso", async () => {
  const { toasts } = await restoreByMesh();
  const restored = toasts.find((t) => /restaurada/.test(t.text));
  assert.ok(restored, "avisa que a conta foi restaurada");
  assert.doesNotMatch(restored.text, /Cidadão/);
});

test("restaurar pela malha: o 18+ aparece e, ao aceitar, a rota é redesenhada com a conta", async () => {
  const { ids, steps, routeId } = await restoreByMesh();
  assert.equal(await localAccount.getRouteId(), routeId, "mesma conta");
  assert.equal(steps[2].hidden, false, "o passo do 18+ aparece sem recarregar");
  assert.equal(redraws, 0, "com o 18+ pendente a casca espera o aceite");
  ids[ageGate.AGE_CHECKBOX_ID].checked = true;
  await ids[ageGate.AGE_CHECKBOX_ID].fire("change");
  await ids["btn-pact-accept"].fire("click");
  await settle();
  assert.ok(redraws >= 1, "a rota foi redesenhada: barra e perfil leem a conta restaurada");
});

test("restaurar pela malha com pacto e 18+ já dados: fecha o modal e redesenha a rota na hora", async () => {
  const { container } = await restoreByMesh({ pactDone: true });
  assert.equal(container.innerHTML, "", "modal fechado");
  assert.ok(redraws >= 1, "a rota foi redesenhada sem recarregar");
});
