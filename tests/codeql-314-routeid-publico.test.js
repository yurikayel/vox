/**
 * CodeQL #314 — `oauth-vault` reencontra contas do cofre local apenas pelo `routeId` público validado
 * e troca dentro de `identity/local-account.js` (`switchActiveAccount`), sem trafegar chaves ou metadados
 * privados fora de `identity/`.
 */
import test from "node:test";
import assert from "node:assert/strict";
import "./setup.js";
import * as localAccount from "../client/js/identity/local-account.js";
import * as oauthVault from "../client/js/vault/index.js";
import * as keystore from "../client/js/identity/keystore.js";
import * as cryptoDm from "../client/js/crypto-dm.js";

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
  vault.vx_semchave = {
    routeId: "vx_semchave",
    enrichment: { oauthProvider: "google", oauthSub: "sub-sem-chave" },
  };
  vault["../invalido"] = {
    routeId: "../invalido",
    publicJwk: LEGACY_JWK,
    privateJwk: LEGACY_JWK,
    enrichment: { oauthProvider: "google", oauthSub: "sub-invalido" },
  };
  localStorage.setItem(VAULT_KEY, JSON.stringify(vault));

  assert.equal(localAccount.findVaultRouteId({ provider: "google", sub: "sub-sem-chave" }), "");
  assert.equal(localAccount.findVaultRouteId({ provider: "google", sub: "sub-invalido" }), "");
  assert.equal(localAccount.findVaultRouteId({ provider: "google", sub: "inexistente" }), "");
});

test("switchActiveAccount recusa ids malformados/protótipo e não cria conta fantasma sem conta ativa", async () => {
  localStorage.clear();
  await localAccount.wipeLocalAccount();

  assert.equal(await localAccount.switchActiveAccount(""), false);
  assert.equal(await localAccount.switchActiveAccount("constructor"), false);
  assert.equal(await localAccount.switchActiveAccount("__proto__"), false);
  assert.equal(await localAccount.switchActiveAccount("vx_a/../b"), false);
  assert.equal(await localAccount.switchActiveAccount("sem_prefixo"), false);
  assert.equal(localStorage.getItem(ACCOUNT_KEY), null);
  assert.equal(localStorage.getItem(VAULT_KEY), null);
});

test("restoreOrBindOAuthIdentity alterna via switchActiveAccount preservando createdAt, dmKeypair e chave selada", async () => {
  localStorage.clear();
  await localAccount.wipeLocalAccount();

  const acc1 = await localAccount.ensureLocalAccount();
  localAccount.setProfileEnrichment({
    displayName: "Bia",
    oauthProvider: "google",
    oauthSub: "sub-bia-42",
    oauthEmail: "bia@example.org",
  });
  localAccount.setMeshDiscoverable(false);
  localAccount.setPixKey({ normalized: "bia@example.org", type: "email", masked: "bi***@example.org" });
  await localAccount.syncActiveAccountToVault();
  const created1 = JSON.parse(localStorage.getItem(ACCOUNT_KEY)).createdAt;
  const dmPub1 = JSON.stringify((await cryptoDm.getDmKeypairAtRest()).publicJwk);

  const acc2 = await localAccount.createAdditionalAccount({ displayName: "Temp" });
  assert.notEqual(acc2.routeId, acc1.routeId);
  localAccount.setMeshDiscoverable(true);

  const res = await oauthVault.restoreOrBindOAuthIdentity({
    provider: "google",
    sub: "sub-bia-42",
    email: "bia@example.org",
    name: "Bia",
    picture: "",
  });
  assert.equal(res.restored, true);
  assert.equal(res.routeId, acc1.routeId);
  assert.equal(localAccount.getCachedRouteIdSync(), acc1.routeId);

  const stored = JSON.parse(localStorage.getItem(ACCOUNT_KEY));
  assert.equal(stored.createdAt, created1, "data de criação preservada");
  assert.equal(keystore.isSealed(stored.privateJwk), true, "chave privada segue selada em repouso");
  assert.equal(JSON.stringify((await cryptoDm.getDmKeypairAtRest()).publicJwk), dmPub1, "chave de DM preservada");
  assert.equal(localAccount.getMeshDiscoverable(), false, "descoberta na rede preservada");
  assert.equal(localAccount.getPixKey()?.normalized, "bia@example.org", "Pix preservado");
});

test("restoreOrBindOAuthIdentity sem conta ativa não cria conta fantasma e sela conta legada em claro", async () => {
  localStorage.clear();
  await localAccount.wipeLocalAccount();

  const legacyVault = {
    vx_legada1: {
      routeId: "vx_legada1",
      publicJwk: { kty: "EC", crv: "P-256", x: "x-leg", y: "y-leg" },
      privateJwk: LEGACY_JWK,
      displayName: "Legada",
      enrichment: { oauthProvider: "google", oauthSub: "sub-leg-1", oauthEmail: "leg@example.org" },
      createdAt: 1700000000000,
    },
  };
  localStorage.setItem(VAULT_KEY, JSON.stringify(legacyVault));

  await withoutKeystore(async () => {
    await assert.rejects(
      () => oauthVault.restoreOrBindOAuthIdentity({ provider: "google", sub: "sub-leg-1", name: "Legada" }),
      keystore.KeystoreUnavailableError,
    );
  });
  assert.equal(localStorage.getItem(ACCOUNT_KEY), null, "sem chave do aparelho, não grava em claro");

  const res = await oauthVault.restoreOrBindOAuthIdentity({
    provider: "google",
    sub: "sub-leg-1",
    email: "leg@example.org",
    name: "Legada",
    picture: "",
  });
  assert.equal(res.restored, true);
  assert.equal(res.routeId, "vx_legada1");
  const rawStored = localStorage.getItem(ACCOUNT_KEY);
  assert.equal(rawStored.includes("SEGREDO-LEGADO"), false, "chave privada legada foi selada em repouso");
  assert.equal(keystore.isSealed(JSON.parse(rawStored).privateJwk), true);
  assert.deepEqual(Object.keys(JSON.parse(localStorage.getItem(VAULT_KEY))), ["vx_legada1"], "nenhuma conta fantasma criada");
});
