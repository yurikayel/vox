/**
 * @file Volta da conta sem aviso falso: as palavras mostram de quem é a conta antes de entrar, o pedido à malha só é
 * anunciado quando saiu, a conta sem nome recebe o do cartão público, a senha sem e-mail sugere o e-mail e o arquivo da
 * conta só sai com senha. Módulos reais; só o DOM (mini-DOM do repo), a rede e o envio do pedido são falsos.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { makeEl, installDom, settle, waitFor } from "./helpers/cov-t5-dom.mjs";

const sessionData = new Map();
globalThis.sessionStorage = {
  getItem: (k) => (sessionData.has(k) ? sessionData.get(k) : null),
  setItem: (k, v) => void sessionData.set(k, String(v)),
  removeItem: (k) => void sessionData.delete(k),
  clear: () => sessionData.clear(),
};

const onboarding = await import("../client/js/app/onboarding.js");
const email = await import("../client/js/app/onboarding-email.js");
const localAccount = await import("../client/js/identity/index.js");
const profileDirectory = await import("../client/js/profile-directory.js");
const accountScreen = await import("../client/js/app/profile-screen-account.js");

const CONFIRM_IDS = ["genesis-confirm-title", "genesis-confirm-text", "genesis-confirm-name", "btn-genesis-confirm-yes", "btn-genesis-confirm-back"];
const OFFLINE = async () => {
  throw new TypeError("sem rede no teste");
};
/** Servidor de memória que responde e não tem nada. */
const EMPTY_SERVER = async (url) => {
  if (!String(url).endsWith("/memory/sync")) throw new TypeError("sem rede no teste");
  return { ok: true, status: 200, json: async () => ({ status: "ok", upToDate: true, revision: 1 }) };
};

/** Aparelho limpo depois de criar uma conta sem nome; devolve as palavras e a rota dela. */
async function wipedDevice() {
  globalThis.fetch = OFFLINE;
  localStorage.clear();
  sessionStorage.clear();
  globalThis.location = { hash: "#/", search: "", reload() { this.reloads = (this.reloads || 0) + 1; } };
  globalThis.window.location = globalThis.location;
  await localAccount.ensureLocalAccount();
  const words = (await localAccount.getAccountPhrase()).words.join(" ");
  const routeId = await localAccount.getRouteId();
  await localAccount.wipeLocalAccount();
  localStorage.clear();
  localStorage.setItem("vox-central-memory-chosen-v2", "http://memoria.teste");
  return { words, routeId };
}

/** "Já tenho conta" aberto num DOM falso, com os campos dados. */
function openHave(values = {}) {
  const steps = ["entry", "have", "confirm", "pact"].map((k) => makeEl({ dataset: { genesisStep: k }, hidden: k !== "have" }));
  const container = makeEl({ id: "modal-container", kids: { ".genesis-panel--steps": makeEl() }, kidsAll: { "[data-genesis-step]": steps } });
  const ids = { "modal-container": container, "oauth-enrich-error": makeEl({ hidden: true }), "oauth-mesh-status": makeEl() };
  const fields = ["form-oauth-restore-passphrase", "btn-oauth-restore-passphrase", "oauth-restore-email-input", "oauth-sovereign-passphrase-input", "oauth-restore-kit-text", "oauth-restore-phrase"];
  for (const id of [...CONFIRM_IDS, ...fields]) ids[id] = makeEl({ value: values[id] || "" });
  installDom({ ids });
  onboarding.openOAuthEnrichModal({ withPact: true });
  return { ids, error: ids["oauth-enrich-error"], shown: () => steps.find((s) => !s.hidden)?.dataset.genesisStep };
}

const submit = (dom) => dom.ids["form-oauth-restore-passphrase"].fire("submit");
const text = (dom) => dom.ids["genesis-confirm-text"].textContent;
const answered = (dom) => waitFor(() => text(dom) && !/Conferindo/.test(text(dom)));

test("palavras de uma conta que ninguém conhece: pergunta antes de entrar e 'Voltar e corrigir' não deixa rastro", async () => {
  const { words } = await wipedDevice();
  globalThis.fetch = EMPTY_SERVER;
  const dom = openHave({ "oauth-restore-phrase": words });
  await submit(dom);
  assert.equal(dom.shown(), "confirm", "a confirmação vem antes de entrar");
  assert.equal(localAccount.getCachedRouteIdSync() || "", "", "nenhuma chave entrou no aparelho");
  await answered(dom);
  assert.match(text(dom), /Ainda não achamos nada desta conta\. Confira as palavras/);
  dom.ids["btn-genesis-confirm-back"].onclick();
  assert.equal(dom.shown(), "have", "volta às palavras");
  dom.ids["btn-genesis-confirm-yes"].onclick();
  await settle();
  assert.equal(localAccount.getCachedRouteIdSync() || "", "", "o botão da vez anterior não vale mais");
});

test("palavras de uma conta conhecida: mostra o nome e, no sim, entra já com ele", async () => {
  const { words, routeId } = await wipedDevice();
  profileDirectory.setProfileCard(routeId, { name: "Ana Teste" }, { fromNetwork: true });
  const dom = openHave({ "oauth-restore-phrase": words });
  await submit(dom);
  await waitFor(() => dom.shown() !== "confirm" || /Ana/.test(text(dom)));
  assert.match(text(dom), /Esta conta é de Ana Teste/);
  assert.equal(dom.ids["genesis-confirm-name"].hidden, true, "não pergunta o que já sabe");
  dom.ids["btn-genesis-confirm-yes"].onclick();
  await waitFor(() => dom.shown() === "pact");
  assert.equal(await localAccount.getRouteId(), routeId);
  assert.equal(localAccount.getDisplayName(), "Ana Teste");
});

test("sem rede: diz que não dá para conferir, e o nome digitado vale", async () => {
  const { words, routeId } = await wipedDevice();
  const dom = openHave({ "oauth-restore-phrase": words });
  await submit(dom);
  await answered(dom);
  assert.match(text(dom), /não dá para conferir agora/);
  assert.doesNotMatch(text(dom), /não achamos/);
  assert.equal(dom.ids["genesis-confirm-name"].hidden, false);
  dom.ids["genesis-confirm-name"].value = "Ana Digitada";
  dom.ids["btn-genesis-confirm-yes"].onclick();
  await waitFor(() => dom.shown() === "pact");
  assert.equal(await localAccount.getRouteId(), routeId);
  assert.equal(localAccount.getDisplayName(), "Ana Digitada");
});

/** Malha falsa: `sent` diz se o pedido sai; conta os envios e guarda o pedido como a real. */
function fakeMesh(sent) {
  const mesh = { requests: 0, pending: null };
  email.setMeshOpsForTest({
    vault: { meshVaultAddress: async (pass, mail) => `${mail}|${pass}`, loadMeshPending: () => mesh.pending },
    flow: {
      requestFromMesh: async (mail, pass) => {
        mesh.requests += 1;
        mesh.pending = { address: `${mail}|${pass}` };
        return { ok: true, viaRelay: sent() };
      },
    },
    ops: { collect: async () => ({ ok: false, reason: "waiting" }), restore: async () => ({ ok: false }), cancel: () => { mesh.pending = null; } },
  });
  return mesh;
}

test("pedido à malha que não saiu: não diz que pediu, e tocar em Entrar de novo reenvia", async () => {
  await wipedDevice();
  const dom = openHave();
  let online = false;
  const mesh = fakeMesh(() => online);
  const creds = { email: "ana@teste.local", pass: "senha de teste bem longa" };
  try {
    await email.startMeshRestore(creds, () => {});
    assert.equal(dom.ids["oauth-mesh-status"].textContent, "", "nada de 'pedimos'");
    assert.match(dom.error.textContent, /não conseguimos pedir à sua rede/);
    assert.equal(email.readGenesisResume(), null, "a recarga não retoma uma espera que não existe");
    online = true;
    await email.startMeshRestore(creds, () => {});
    assert.equal(mesh.requests, 2, "reenviou");
    assert.match(dom.ids["oauth-mesh-status"].textContent, /Se errou algum deles, corrija/, "quem errou a senha fica sabendo");
    assert.equal(dom.error.hidden, true);
    await email.startMeshRestore(creds, () => {});
    assert.equal(mesh.requests, 2, "pedido que saiu não é refeito: a espera não recomeça");
  } finally {
    email.stopMeshPoll();
    email.setMeshOpsForTest(null);
  }
});

test("senha sem e-mail e nada achado: sugere preencher o e-mail usado na cópia", async () => {
  await wipedDevice();
  const dom = openHave({ "oauth-sovereign-passphrase-input": "senha de teste bem longa" });
  email.handleRestoreFailure({ notFound: true, reason: "Nenhum cofre encontrado." }, { email: "", pass: "x" }, () => {});
  assert.match(dom.error.textContent, /Se você usou um e-mail ao guardar a cópia/);
  email.handleRestoreFailure({ notFound: true, noServer: true }, { email: "", pass: "x" }, () => {});
  assert.match(dom.error.textContent, /Nenhum servidor respondeu.*Se você usou um e-mail/);
});

/** Conta de volta neste aparelho, sem nome (as chaves não o trazem). */
async function namelessAccount() {
  const { words, routeId } = await wipedDevice();
  await localAccount.restoreFromPhrase(words);
  assert.equal(localAccount.getDisplayName(), "", "a conta volta sem nome");
  return routeId;
}

test("nome tardio: a conta ativa sem nome adota o do cartão público dela, e um nome escolhido não é trocado", async () => {
  const routeId = await namelessAccount();
  const ui = await import("../client/js/app/onboarding-oauth-ui.js");
  assert.equal(typeof ui.adoptOwnCardName, "function", "há quem adote o nome tardio");
  assert.equal(ui.adoptOwnCardName(), false, "sem cartão não inventa nome");
  profileDirectory.setProfileCard(routeId, { name: "Ana Teste" }, { fromNetwork: true });
  assert.equal(ui.adoptOwnCardName(), true);
  assert.equal(localAccount.getDisplayName(), "Ana Teste");
  localAccount.setDisplayName("Outro Nome");
  assert.equal(ui.adoptOwnCardName(), false);
  assert.equal(localAccount.getDisplayName(), "Outro Nome");
});

test("exportar o arquivo da conta sem senha: não baixa nada, explica e leva ao campo", async () => {
  await wipedDevice();
  await localAccount.ensureLocalAccount();
  const downloads = [];
  globalThis.URL.createObjectURL = (b) => { downloads.push(b); return "blob:x"; };
  globalThis.URL.revokeObjectURL = () => {};
  const btn = makeEl();
  const pass = makeEl({ value: "   " });
  installDom({ ids: { "btn-export-account": btn, "input-sovereignty-passphrase": pass } });
  accountScreen.bindSovereigntyBackup(true, "about", undefined);
  await btn.fire("click");
  assert.equal(downloads.length, 0, "nada sai em claro");
  assert.equal(pass.focused, 1);
});
