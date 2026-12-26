/**
 * CodeQL #314 — `oauth-vault` reencontra contas do cofre local apenas pelo `routeId` público validado
 * e alterna dentro de `identity/local-account.js` (`switchActiveAccount`).
 */
import test from "node:test";
import assert from "node:assert/strict";
import "./setup.js";
import * as localAccount from "../client/js/identity/local-account.js";
import * as oauthVault from "../client/js/vault/oauth-vault.js";
import * as keystore from "../client/js/identity/keystore.js";
import * as cryptoDm from "../client/js/crypto-dm.js";

const VAULT_KEY = "vox-accounts-vault-v1";
const ACCOUNT_KEY = "vox-local-account-v1";
const LEGACY_JWK = { kty: "EC", crv: "P-256", x: "x-leg", y: "y-leg", d: "SEGREDO-LEGADO" };

test("restoreOrBindOAuthIdentity sem correspondência devolve restored=false e reutiliza conta ativa", async () => {
  localStorage.clear();
  await localAccount.wipeLocalAccount();
  const active = await localAccount.ensureLocalAccount();

  const res = await oauthVault.restoreOrBindOAuthIdentity({
    provider: "google",
    sub: "sub-novo-1",
    email: "novo@example.org",
    name: "Novo",
    picture: "",
  });
  assert.equal(res.restored, false);
  assert.equal(res.routeId, active.routeId);
});

test("restoreOrBindOAuthIdentity com correspondência igual à ativa devolve restored=true sem recriar", async () => {
  localStorage.clear();
  await localAccount.wipeLocalAccount();
  const active = await localAccount.ensureLocalAccount();
  localAccount.setProfileEnrichment({ displayName: "Ana", oauthProvider: "google", oauthSub: "sub-ana-1" });
  await localAccount.syncActiveAccountToVault();
  const createdBefore = JSON.parse(localStorage.getItem(ACCOUNT_KEY)).createdAt;

  const res = await oauthVault.restoreOrBindOAuthIdentity({
    provider: "google",
    sub: "sub-ana-1",
    email: "ana@example.org",
    name: "Ana",
    picture: "",
  });
  assert.equal(res.restored, true);
  assert.equal(res.routeId, active.routeId);
  assert.equal(JSON.parse(localStorage.getItem(ACCOUNT_KEY)).createdAt, createdBefore);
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

  localStorage.setItem(VAULT_KEY, JSON.stringify({
    vx_legada1: {
      routeId: "vx_legada1",
      publicJwk: { kty: "EC", crv: "P-256", x: "x-leg", y: "y-leg" },
      privateJwk: LEGACY_JWK,
      displayName: "Legada",
      enrichment: { oauthProvider: "google", oauthSub: "sub-leg-1", oauthEmail: "leg@example.org" },
      createdAt: 1700000000000,
    },
  }));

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
  assert.equal(rawStored.includes("SEGREDO-LEGADO"), false);
  assert.equal(keystore.isSealed(JSON.parse(rawStored).privateJwk), true);
  assert.deepEqual(Object.keys(JSON.parse(localStorage.getItem(VAULT_KEY))), ["vx_legada1"]);
});
