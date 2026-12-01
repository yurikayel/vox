/**
 * Dono da carteira (F108-3a): gerar ou importar a carteira é ato da conta ativa (ela vira a dona, sem pergunta) e invalida a
 * dona da carteira anterior; remover a carteira limpa o registro; a carteira trocada não deixa a dona antiga valendo.
 */
import "./setup.js";
import test, { beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import * as owner from "../client/js/dm-owner.js";
import * as wallet from "../client/js/wallet.js";
import * as ans104 from "../client/js/ans104.js";

const A = "vx_conta_a";
const B = "vx_conta_b";
const JWK1 = { kty: "RSA", n: "AQABAQABAQAB", e: "AQAB" };
const JWK2 = { kty: "RSA", n: "BQABBQABBQAB", e: "AQAB" };

beforeEach(() => {
  localStorage.clear();
  owner.__resetWalletOwnerSession?.();
  owner.registerDmOwnerSource({ activeId: () => A, accountIds: () => [A, B] });
});
afterEach(() => wallet.removeWallet());

test("importar/gerar a carteira: a conta ativa vira a dona, sem pergunta", async () => {
  await wallet.saveJwk(JWK1);
  const address = await ans104.jwkToAddress(JWK1);
  assert.equal(owner.getWalletOwner?.(address), A);
});

test("trocar a carteira: a dona da carteira anterior não vale para a nova; a nova é da conta que a importou", async () => {
  await wallet.saveJwk(JWK1);
  const antigo = await ans104.jwkToAddress(JWK1);
  owner.registerDmOwnerSource({ activeId: () => B, accountIds: () => [A, B] });
  await wallet.saveJwk(JWK2);
  const novo = await ans104.jwkToAddress(JWK2);
  assert.equal(owner.getWalletOwner?.(novo), B);
  assert.equal(owner.getWalletOwner?.(antigo), "", "a carteira antiga não fica com dona");
});

test("remover a carteira limpa o registro, e importar a mesma de volta não ressuscita a dona antiga", async () => {
  await wallet.saveJwk(JWK1);
  const address = await ans104.jwkToAddress(JWK1);
  wallet.removeWallet();
  assert.equal(localStorage.getItem("vox-wallet-owner-v1"), null);
  owner.registerDmOwnerSource({ activeId: () => B, accountIds: () => [A, B] });
  await wallet.saveJwk(JWK1);
  assert.equal(owner.getWalletOwner?.(address), B);
});

test("sem conta ativa nada é registrado, e o registro da carteira anterior sai", async () => {
  await wallet.saveJwk(JWK1);
  assert.notEqual(localStorage.getItem("vox-wallet-owner-v1"), null, "premissa: a carteira 1 tinha dona");
  owner.registerDmOwnerSource({ activeId: () => "", accountIds: () => [] });
  await wallet.saveJwk(JWK2);
  assert.equal(localStorage.getItem("vox-wallet-owner-v1"), null);
});
