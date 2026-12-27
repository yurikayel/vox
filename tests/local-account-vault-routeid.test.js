/**
 * CodeQL #314 — `findVaultRouteId` devolve apenas o `routeId` público validado (`vx_…`) de contas completas
 * e `switchActiveAccount` valida formato/propriedade antes de trocar dentro de `identity/local-account.js`.
 */
import test from "node:test";
import assert from "node:assert/strict";
import "./setup.js";
import * as localAccount from "../client/js/identity/local-account.js";
import * as keystore from "../client/js/identity/keystore.js";

const VAULT_KEY = "vox-accounts-vault-v1";
const ACCOUNT_KEY = "vox-local-account-v1";
const LEGACY_JWK = { kty: "EC", crv: "P-256", x: "x-leg", y: "y-leg", d: "SEGREDO-LEGADO" };

async function withoutKeystore(fn) {
  const saved = globalThis.indexedDB;
  globalThis.indexedDB = undefined;
  keystore.__resetKeystoreForTests();
  try {
    return await fn();
  } finally {
    globalThis.indexedDB = saved;
    keystore.__resetKeystoreForTests();
  }
}

test("findVaultRouteId devolve apenas routeId público validado e recusa entradas incompletas ou inválidas", async () => {
  localStorage.clear();
  await localAccount.wipeLocalAccount();

  const acc = await localAccount.ensureLocalAccount();
  localAccount.setProfileEnrichment({
    displayName: "Ana",
    oauthProvider: "google",
    oauthSub: "sub-publico-1",
    oauthEmail: "ana@example.org",
  });
  await localAccount.syncActiveAccountToVault();

  const routeId = localAccount.findVaultRouteId({ provider: "google", sub: "sub-publico-1" });
  assert.equal(typeof routeId, "string");
  assert.equal(routeId, acc.routeId);
  assert.match(routeId, /^vx_[A-Za-z0-9_-]{1,61}$/);
  assert.equal("findVaultAccountByOAuth" in localAccount, false, "API que expunha entrada bruta do cofre foi removida");

  const vault = JSON.parse(localStorage.getItem(VAULT_KEY));
  vault.vx_sempriv = { routeId: "vx_sempriv", publicJwk: LEGACY_JWK, enrichment: { oauthProvider: "google", oauthSub: "sub-sem-priv" } };
  vault.vx_sempub = { routeId: "vx_sempub", privateJwk: LEGACY_JWK, enrichment: { oauthProvider: "google", oauthSub: "sub-sem-pub" } };
  vault.vx_undef = { routeId: "vx_undef", publicJwk: LEGACY_JWK, privateJwk: LEGACY_JWK, enrichment: { oauthProvider: "google", oauthSub: "undefined", oauthEmail: "undefined" } };
  vault["../invalido"] = { routeId: "../invalido", publicJwk: LEGACY_JWK, privateJwk: LEGACY_JWK, enrichment: { oauthProvider: "google", oauthSub: "sub-invalido" } };
  localStorage.setItem(VAULT_KEY, JSON.stringify(vault));

  assert.equal(localAccount.findVaultRouteId({ provider: "google", sub: "sub-sem-priv" }), "");
  assert.equal(localAccount.findVaultRouteId({ provider: "google", sub: "sub-sem-pub" }), "");
  assert.equal(localAccount.findVaultRouteId({ provider: "google", sub: "sub-invalido" }), "");
  assert.equal(localAccount.findVaultRouteId({ provider: "google" }), "");
  assert.equal(localAccount.findVaultRouteId({ provider: "google", sub: "inexistente" }), "");
  assert.equal(localAccount.findVaultRouteId({ provider: "google", email: "ANA@example.org" }), acc.routeId);
});

test("switchActiveAccount recusa ids malformados, não-string, protótipo e entradas inconsistentes sem conta fantasma", async () => {
  localStorage.clear();
  await localAccount.wipeLocalAccount();

  const spoof = { toString: () => "vx_spoof1" };
  localStorage.setItem(VAULT_KEY, JSON.stringify({
    vx_spoof1: { routeId: "vx_spoof1", publicJwk: LEGACY_JWK, privateJwk: LEGACY_JWK },
    vx_trocada: { routeId: "vx_outra", publicJwk: LEGACY_JWK, privateJwk: LEGACY_JWK },
    vx_sempriv: { routeId: "vx_sempriv", publicJwk: LEGACY_JWK },
    vx_sempub: { routeId: "vx_sempub", privateJwk: LEGACY_JWK },
  }));

  assert.equal(await localAccount.switchActiveAccount(""), false);
  assert.equal(await localAccount.switchActiveAccount(spoof), false);
  assert.equal(await localAccount.switchActiveAccount("constructor"), false);
  assert.equal(await localAccount.switchActiveAccount("__proto__"), false);
  assert.equal(await localAccount.switchActiveAccount("vx_a/../b"), false);
  assert.equal(await localAccount.switchActiveAccount("sem_prefixo"), false);
  assert.equal(await localAccount.switchActiveAccount("vx_trocada"), false);
  assert.equal(await localAccount.switchActiveAccount("vx_sempriv"), false);
  assert.equal(await localAccount.switchActiveAccount("vx_sempub"), false);
  assert.equal(localStorage.getItem(ACCOUNT_KEY), null, "nenhuma conta fantasma criada");
});

test("switchActiveAccount sem conta ativa sela conta legada e exige chave do aparelho", async () => {
  localStorage.clear();
  await localAccount.wipeLocalAccount();

  localStorage.setItem(VAULT_KEY, JSON.stringify({
    vx_legada1: {
      routeId: "vx_legada1",
      publicJwk: { kty: "EC", crv: "P-256", x: "x-leg", y: "y-leg" },
      privateJwk: LEGACY_JWK,
      displayName: "Legada",
      createdAt: 1700000000000,
    },
  }));

  await withoutKeystore(async () => {
    await assert.rejects(() => localAccount.switchActiveAccount("vx_legada1"), keystore.KeystoreUnavailableError);
  });
  assert.equal(localStorage.getItem(ACCOUNT_KEY), null);

  assert.equal(await localAccount.switchActiveAccount("vx_legada1"), true);
  const rawStored = localStorage.getItem(ACCOUNT_KEY);
  assert.equal(rawStored.includes("SEGREDO-LEGADO"), false);
  assert.equal(keystore.isSealed(JSON.parse(rawStored).privateJwk), true);
  assert.equal(JSON.parse(rawStored).createdAt, 1700000000000);
  assert.deepEqual(Object.keys(JSON.parse(localStorage.getItem(VAULT_KEY))), ["vx_legada1"]);
});
