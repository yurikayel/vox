/**
 * @file Restaurar a conta em `#/sync` (e-mail e senha) abre o passo do 18+ e redesenha a casca, como a frase. Módulos
 * reais; só o DOM (mini-DOM do repo) e o roteador são falsos.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { makeEl, installDom, settle } from "./helpers/cov-t5-dom.mjs";

const { finishSyncRestore } = await import("../client/js/app/screens-sync.js");
const navigation = await import("../client/js/app/navigation.js");

let redraws = 0;
navigation.setRoute(async () => {
  redraws += 1;
});

/** Prepara um aparelho que acabou de restaurar: entrada passada, pacto ainda não aceito. */
function restoredDevice(hash) {
  localStorage.clear();
  localStorage.setItem("vox-cantina-v1", "true");
  localStorage.setItem("vox-oauth-skipped", "1");
  globalThis.location = { hash, search: "" };
  globalThis.window.location = globalThis.location;
  const modal = makeEl({ id: "modal-container" });
  installDom({ ids: { "modal-container": modal } });
  redraws = 0;
  return modal;
}

test("restaurar em #/sync abre o passo do 18+ sem recarregar", async () => {
  const modal = restoredDevice("#/sync");
  await finishSyncRestore({ ok: true, displayName: "Ana Teste" });
  await settle();
  assert.equal(window.location.hash, "#/");
  assert.match(modal.innerHTML, /pact-modal-overlay/, "o passo do 18+ aparece");
});

test("restaurar sem nome conhecido não chama a pessoa de 'Cidadão'", async () => {
  const modal = restoredDevice("#/sync");
  const toasts = [];
  document.body.appendChild = (child) => {
    toasts.push(String(child?.textContent));
    return child;
  };
  const env = process.env.NODE_ENV;
  process.env.NODE_ENV = "development"; // `showToast` é mudo em teste
  try {
    await finishSyncRestore({ ok: true });
  } finally {
    process.env.NODE_ENV = env;
  }
  assert.ok(modal);
  assert.ok(toasts.some((t) => /sincronizada/.test(t)), "avisa");
  assert.ok(!toasts.some((t) => /Cidadão/.test(t)));
});

test("se a rota já era a Praça, ela é redesenhada à mão", async () => {
  restoredDevice("#/");
  await finishSyncRestore({ ok: true, displayName: "Ana Teste" });
  assert.equal(redraws, 1);
});
