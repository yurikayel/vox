/**
 * @file Restaurar a conta em `#/sync` (e-mail e senha) abre o passo do 18+ e redesenha a casca, como a frase. Módulos
 * reais; só o DOM (mini-DOM do repo) e o roteador são falsos.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { makeEl, installDom, settle } from "./helpers/cov-t5-dom.mjs";

globalThis.fetch = async () => ({ ok: false, status: 404, json: async () => ({}) });

const localAccount = await import("../client/js/identity/local-account.js");
const vault = await import("../client/js/vault/index.js");
const { showSyncScreen } = await import("../client/js/app/screens-sync.js");
const navigation = await import("../client/js/app/navigation.js");

const PASS = "frase longa de teste soberana";

let redraws = 0;
navigation.setRoute(async () => {
  redraws += 1;
});

/** Cria a conta, guarda o cofre num link, apaga o aparelho e abre `#/sync` com a senha digitada. */
async function submitSyncRestore() {
  localStorage.clear();
  await localAccount.wipeLocalAccount();
  await localAccount.ensureLocalAccount();
  const record = (await vault.buildQrSyncRecord(PASS, 277)).record;
  const bundle = vault.encodeVaultBundleForUrl(record);
  await localAccount.wipeLocalAccount();
  localStorage.clear();
  globalThis.location = { hash: "#/sync", pathname: "/", search: "" };
  globalThis.window.location = globalThis.location;
  const form = makeEl();
  const main = makeEl({ id: "app-main", kids: { "#form-sync-vault": form, "#sync-pass": makeEl({ value: PASS }), "#sync-email": makeEl(), "#btn-sync-vault": makeEl() } });
  const modal = makeEl({ id: "modal-container" });
  const doc = installDom({ ids: { "app-main": main, "modal-container": modal } });
  const toasts = [];
  doc.body.appendChild = (child) => {
    toasts.push(String(child?.textContent));
    return child;
  };
  redraws = 0;
  const env = process.env.NODE_ENV;
  process.env.NODE_ENV = "development"; // `showToast` é mudo em teste
  try {
    await showSyncScreen({ bundle });
    await form.fire("submit");
    await settle();
  } finally {
    process.env.NODE_ENV = env;
  }
  return { modal, toasts };
}

test("restaurar em #/sync abre o passo do 18+ sem recarregar", async () => {
  const { modal } = await submitSyncRestore();
  assert.equal(window.location.hash, "#/");
  assert.match(modal.innerHTML, /pact-modal-overlay/, "o passo do 18+ aparece");
});

test("restaurar em #/sync sem nome conhecido não chama a pessoa de 'Cidadão'", async () => {
  const { toasts } = await submitSyncRestore();
  const ok = toasts.find((t) => /sincronizada/.test(t));
  assert.ok(ok, "avisa que a conta foi sincronizada");
  assert.doesNotMatch(ok, /Cidadão/);
});
