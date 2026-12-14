/**
 * @file Senha errada em `#/sync`: mostra o erro, reabilita o botão e NÃO segue como se a conta tivesse voltado
 * (sem "Conta sincronizada.", sem trocar o hash para `#/`). Módulos reais; só o DOM (mini-DOM do repo) é falso.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { makeEl, installDom, settle } from "./helpers/cov-t5-dom.mjs";

globalThis.fetch = async () => ({ ok: false, status: 404, json: async () => ({}) });

const localAccount = await import("../client/js/identity/local-account.js");
const vault = await import("../client/js/vault/index.js");
const { showSyncScreen } = await import("../client/js/app/screens-sync.js");

const PASS = "frase longa de teste soberana";
const WRONG = "outra senha totalmente errada";

test("senha errada em #/sync: erro, botão reaberto, sem aviso de sucesso e sem sair de #/sync", async () => {
  localStorage.clear();
  await localAccount.wipeLocalAccount();
  await localAccount.ensureLocalAccount();
  const bundle = vault.encodeVaultBundleForUrl((await vault.buildQrSyncRecord(PASS, 277)).record);
  await localAccount.wipeLocalAccount();
  localStorage.clear();
  globalThis.location = { hash: "#/sync", pathname: "/", search: "" };
  globalThis.window.location = globalThis.location;
  const form = makeEl();
  const btn = makeEl();
  const main = makeEl({ id: "app-main", kids: { "#form-sync-vault": form, "#sync-pass": makeEl({ value: WRONG }), "#sync-email": makeEl(), "#btn-sync-vault": btn } });
  const doc = installDom({ ids: { "app-main": main, "modal-container": makeEl({ id: "modal-container" }) } });
  const toasts = [];
  doc.body.appendChild = (child) => {
    toasts.push(String(child?.textContent));
    return child;
  };
  const env = process.env.NODE_ENV;
  process.env.NODE_ENV = "development"; // `showToast` é mudo em teste
  try {
    await showSyncScreen({ bundle });
    await form.fire("submit");
    await settle();
  } finally {
    process.env.NODE_ENV = env;
  }
  assert.ok(toasts.some((t) => /Não foi possível entrar/.test(t)), "mostra o erro");
  assert.ok(!toasts.some((t) => /sincronizada/.test(t)), "não diz que a conta foi sincronizada");
  assert.equal(btn.disabled, false, "o botão volta");
  assert.equal(window.location.hash, "#/sync", "continua em #/sync");
});
