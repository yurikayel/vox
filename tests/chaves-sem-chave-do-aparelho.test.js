/**
 * Sem chave do aparelho (IndexedDB indisponível) nenhum segredo pode ser gravado em claro nem parecer gravado.
 */
import test from "node:test";
import assert from "node:assert/strict";
import "./setup.js";
import * as keystore from "../client/js/identity/keystore.js";
import { sealKeysAtRest } from "../client/js/identity/key-at-rest.js";
import * as localAccount from "../client/js/identity/local-account.js";
import * as identitySeed from "../client/js/identity/identity-seed.js";
import * as cryptoDm from "../client/js/crypto-dm.js";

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
const reset = () => { localStorage.clear(); localAccount.wipeLocalAccount(); };
const unavailable = keystore.KeystoreUnavailableError;
const JWK = { kty: "EC", crv: "P-256", x: "x", y: "y", d: "SEGREDO" };

test("sealSecret: sem chave lança; nulo, cifrado e travado passam", async () => {
  const sealed = await keystore.sealSecret(JWK);
  assert.equal(keystore.isSealed(sealed), true);
  await withoutKeystore(async () => {
    await assert.rejects(() => keystore.sealSecret(JWK), unavailable);
    assert.equal(await keystore.sealSecret(null), null);
    assert.equal(await keystore.sealSecret(sealed), sealed);
    const locked = { locked: keystore.LOCKED_TAG, kid: "k" };
    assert.equal(await keystore.sealSecret(locked), locked);
  });
});

test("crypto-dm: sem chave não grava o par de DM", async () => {
  reset();
  await withoutKeystore(async () => {
    await assert.rejects(() => cryptoDm.ensureDmKeys(), unavailable);
    await assert.rejects(() => cryptoDm.setDmKeypair({ publicJwk: JWK, privateJwk: JWK }), unavailable);
  });
  assert.equal(localStorage.getItem("vox-dm-keypair"), null);
});

test("identity-seed: sem chave a semente não é gravada e a conta nasce 'não persistida'", async () => {
  reset();
  await withoutKeystore(async () => {
    await assert.rejects(() => identitySeed.storeSeed("vx_a", new Uint8Array(32)), unavailable);
    const born = await identitySeed.createSeededAccount();
    assert.equal(born.persisted, false);
    assert.equal(identitySeed.hasSeed(born.routeId), false);
  });
  assert.equal(localStorage.getItem(identitySeed.SEED_STORAGE), null);
});

test("conta nova sem chave: nada em claro no armazenamento e aviso de não persistida", async () => {
  reset();
  await withoutKeystore(async () => {
    const acc = await localAccount.ensureLocalAccount();
    assert.ok(acc.routeId);
    assert.equal(localAccount.getAccountStorageIssue()?.reason, "KeystoreUnavailableError");
  });
  assert.equal(localStorage.getItem("vox-local-account-v1"), null);
  assert.equal(localStorage.getItem("vox-dm-keypair"), null);
  assert.equal(localStorage.getItem(identitySeed.SEED_STORAGE), null);
  assert.equal(JSON.stringify(Object.entries(localStorage)).includes("\"d\":"), false);
});

test("conta adicional, import e troca sem chave lançam e não gravam em claro", async () => {
  reset();
  const first = await localAccount.ensureLocalAccount();
  const before = localStorage.getItem("vox-local-account-v1");
  await withoutKeystore(async () => {
    await assert.rejects(() => localAccount.createAdditionalAccount({ displayName: "x" }), unavailable);
    await assert.rejects(() => localAccount.importLocalAccountBundle({ routeId: "vx_zz", publicJwk: JWK, privateJwk: JWK }), (e) => e instanceof unavailable || e instanceof Error);
  });
  assert.equal(localStorage.getItem("vox-local-account-v1"), before);
  assert.equal(JSON.parse(before).routeId, first.routeId);
});

test("migração: sem chave não regrava nada; em claro antigo continua legível e é cifrado depois", async () => {
  reset();
  localStorage.setItem("vox-dm-keypair", JSON.stringify({ publicJwk: JWK, privateJwk: JWK }));
  await withoutKeystore(async () => {
    assert.equal(await sealKeysAtRest(), -1);
  });
  assert.deepEqual(JSON.parse(localStorage.getItem("vox-dm-keypair")).privateJwk, JWK);
  assert.deepEqual((await cryptoDm.getDmKeypair()).privateJwk, JWK, "leitura retrocompatível");
  assert.equal(await sealKeysAtRest(), 1);
  assert.equal(keystore.isSealed(JSON.parse(localStorage.getItem("vox-dm-keypair")).privateJwk), true);
});

test("dropDmKeypairOf: remove só o par com a mesma chave pública", () => {
  reset();
  const pair = { publicJwk: { ...JWK, x: "um" }, privateJwk: JWK };
  localStorage.setItem("vox-dm-keypair", JSON.stringify(pair));
  cryptoDm.dropDmKeypairOf({ ...JWK, x: "outro" });
  assert.ok(localStorage.getItem("vox-dm-keypair"), "par de outra conta fica");
  cryptoDm.dropDmKeypairOf(pair.publicJwk);
  assert.equal(localStorage.getItem("vox-dm-keypair"), null);
});

test("conta em memória não vence conta gravada por outra aba durante a criação", async () => {
  reset();
  const other = { routeId: "vx_outraaba", publicJwk: JWK, privateJwk: JWK, createdAt: 1 };
  await withoutKeystore(async () => {
    // A outra aba grava no instante em que a chave do aparelho é pedida (depois da checagem de corrida, antes de gravar).
    Object.defineProperty(globalThis, "indexedDB", {
      configurable: true,
      get() {
        localStorage.setItem("vox-local-account-v1", JSON.stringify(other));
        localStorage.setItem("vox-dm-keypair", JSON.stringify({ publicJwk: JWK, privateJwk: JWK }));
        Object.defineProperty(globalThis, "indexedDB", { value: undefined, writable: true, configurable: true });
        return undefined;
      },
      set(v) { Object.defineProperty(globalThis, "indexedDB", { value: v, writable: true, configurable: true }); },
    });
    keystore.__resetKeystoreForTests();
    const acc = await localAccount.ensureLocalAccount();
    assert.equal(acc.routeId, "vx_outraaba");
    assert.equal(localAccount.getAccountStorageIssue(), null);
  });
});
