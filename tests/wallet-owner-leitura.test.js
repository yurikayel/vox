/**
 * Leitura do dono da carteira já validado (F108-3a, para a F120): devolve a conta só quando o registro é da carteira atual e a
 * conta existe; todo o resto é "sem dono". Só lê: não grava nem limpa nada.
 */
import "./setup.js";
import test, { beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import * as owner from "../client/js/dm-owner.js";
import * as wallet from "../client/js/wallet.js";
import * as ans104 from "../client/js/ans104.js";

const walletOwner = await import("../client/js/identity/wallet-owner.js").catch(() => ({}));
const lerDono = async () => (await walletOwner.currentWalletOwner?.()) ?? "NÃO EXISTE";

const A = "vx_conta_a";
const B = "vx_conta_b";
const JWK1 = { kty: "RSA", n: "AQABAQABAQAB", e: "AQAB" };
const JWK2 = { kty: "RSA", n: "BQABBQABBQAB", e: "AQAB" };

beforeEach(() => {
  localStorage.clear();
  wallet.__resetSessionForTests();
  owner.__resetWalletOwnerSession?.();
  owner.registerDmOwnerSource({ activeId: () => A, accountIds: () => [A, B] });
});
afterEach(() => wallet.removeWallet());

test("carteira com dona registrada: devolve a dona", async () => {
  await wallet.saveJwk(JWK1);
  assert.equal(await lerDono(), A);
});

test("sem carteira: sem dono", async () => {
  assert.equal(await lerDono(), "");
});

test("registro de outra carteira (endereço diferente): sem dono", async () => {
  await wallet.saveJwk(JWK1);
  localStorage.setItem("vox-wallet-owner-v1", JSON.stringify({ address: await ans104.jwkToAddress(JWK2), routeId: A, how: "asked" }));
  assert.equal(await lerDono(), "");
});

test("dono que não existe mais neste aparelho: sem dono", async () => {
  await wallet.saveJwk(JWK1);
  owner.registerDmOwnerSource({ activeId: () => B, accountIds: () => [B] });
  assert.equal(await lerDono(), "");
});

test("sem registro, registro corrompido ou 'não sei': sem dono", async () => {
  await wallet.saveJwk(JWK1);
  localStorage.removeItem("vox-wallet-owner-v1");
  assert.equal(await lerDono(), "");
  localStorage.setItem("vox-wallet-owner-v1", "{não é json");
  assert.equal(await lerDono(), "");
  localStorage.removeItem("vox-wallet-owner-v1");
  owner.markWalletOwnerNotSure?.(await ans104.jwkToAddress(JWK1));
  assert.equal(await lerDono(), "");
});

test("carteira cifrada e travada (sem endereço legível): sem dono, e o registro não é tocado", async () => {
  await wallet.saveJwk(JWK1);
  const antes = localStorage.getItem("vox-wallet-owner-v1");
  assert.ok(antes, "premissa: há registro");
  await wallet.encryptStoredWallet("senha-teste");
  wallet.lockWallet();
  assert.equal(await lerDono(), "");
  assert.equal(localStorage.getItem("vox-wallet-owner-v1"), antes);
});

test("leitura que falha: sem dono, sem lançar", async () => {
  await wallet.saveJwk(JWK1);
  localStorage.setItem("vox-wallet-jwk", JSON.stringify({ kty: "RSA", n: "@@@", e: "AQAB" })); // n inválido: derivar o endereço lança
  await assert.rejects(() => ans104.jwkToAddress({ kty: "RSA", n: "@@@", e: "AQAB" }), "premissa: ler o endereço lança");
  wallet.__resetSessionForTests();
  assert.equal(await lerDono(), "");
});

test("só lê: ler não grava nem limpa o registro nem as marcas", async () => {
  await wallet.saveJwk(JWK1);
  const antes = localStorage.getItem("vox-wallet-owner-v1");
  await lerDono();
  await lerDono();
  assert.equal(localStorage.getItem("vox-wallet-owner-v1"), antes);
});
