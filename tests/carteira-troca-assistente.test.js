/**
 * @file O assistente de carteira (`#/wallet/guia`) com a opção "gerar": se já há uma carteira no aparelho, o assistente
 * pergunta antes de trocar. Em "Cancelar" a chave continua a antiga, o assistente fica onde está e não diz que configurou.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { makeEl, installDom, settle } from "./helpers/cov-t5-dom.mjs";
import { waitUntil } from "./helpers/wait-until.js";

globalThis.fetch = async () => { throw new TypeError("sem rede no teste"); };

const guided = await import("../client/js/app/screens-guided.js");
const wallet = await import("../client/js/wallet.js");
const localAccount = await import("../client/js/identity/index.js");

test("assistente de carteira: gerar com carteira existente pergunta antes; Cancelar mantém a chave e não sai da tela", async () => {
  localStorage.clear();
  globalThis.location = { hash: "#/wallet/guia", search: "", href: "https://vox.exemplo/" };
  globalThis.window.location = globalThis.location;
  await localAccount.ensureLocalAccount();
  const antiga = { kty: "RSA", n: "chave-antiga-do-assistente", e: "AQAB" };
  await wallet.saveJwk(antiga);
  const form = makeEl();
  const cancelar = makeEl();
  const doc = installDom({
    ids: { "form-wallet-wizard": form, "wg-pix": makeEl({ value: "" }), "wg-mode": makeEl(), "btn-wallet-replace-cancel": cancelar },
    qs: { '#wg-mode input[type="radio"]:checked': makeEl({ value: "gerar" }) },
    all: { "[data-wg-hint]": [] },
  });
  await guided.showWalletWizard();
  const envio = form.fire("submit");
  await waitUntil(() => cancelar.listeners.click?.length > 0);
  const dialogo = doc.created.find((e) => e.id === "wallet-replace-modal-container")?.innerHTML || "";
  assert.match(dialogo, /id="wallet-replace-overlay"/, "o diálogo de troca está aberto no assistente");
  assert.match(dialogo, /role="alertdialog"/, "e é um alertdialog");
  assert.equal(wallet.getStoredJwk()?.n, antiga.n, "a chave não é trocada antes da resposta");
  await cancelar.fire("click");
  await envio;
  await settle();
  assert.equal(wallet.getStoredJwk()?.n, antiga.n, "a chave continua a antiga");
  assert.equal(globalThis.location.hash, "#/wallet/guia", "o assistente não foi para a carteira como se tivesse configurado");
  wallet.removeWallet();
});

test("assistente de carteira: importar com carteira existente pergunta antes; Cancelar mantém a chave e não sai da tela", async () => {
  localStorage.clear();
  globalThis.location = { hash: "#/wallet/guia", search: "", href: "https://vox.exemplo/" };
  globalThis.window.location = globalThis.location;
  await localAccount.ensureLocalAccount();
  const antiga = { kty: "RSA", n: "chave-antiga-do-assistente", e: "AQAB", d: "privada-antiga" };
  const nova = { kty: "RSA", n: "chave-nova-do-assistente", e: "AQAB", d: "privada-nova" };
  await wallet.saveJwk(antiga);
  const form = makeEl();
  const cancelar = makeEl();
  const doc = installDom({
    ids: { "form-wallet-wizard": form, "wg-pix": makeEl({ value: "" }), "wg-mode": makeEl(), "wg-jwk": makeEl({ value: JSON.stringify(nova) }), "btn-wallet-replace-cancel": cancelar },
    qs: { '#wg-mode input[type="radio"]:checked': makeEl({ value: "importar" }) },
    all: { "[data-wg-hint]": [] },
  });
  await guided.showWalletWizard();
  const envio = form.fire("submit");
  await waitUntil(() => cancelar.listeners.click?.length > 0);
  const dialogo = doc.created.find((e) => e.id === "wallet-replace-modal-container")?.innerHTML || "";
  assert.match(dialogo, /Importar outra <strong>apaga a chave atual/, "o diálogo de troca abre também ao importar no assistente");
  assert.equal(wallet.getStoredJwk()?.n, antiga.n, "a chave não é trocada antes da resposta");
  await cancelar.fire("click");
  await envio;
  await settle();
  assert.equal(wallet.getStoredJwk()?.n, antiga.n, "a chave continua a antiga");
  assert.equal(globalThis.location.hash, "#/wallet/guia", "o assistente fica onde está");
  wallet.removeWallet();
});
