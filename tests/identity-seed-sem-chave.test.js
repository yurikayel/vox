/**
 * Sem chave do aparelho (IndexedDB indisponível) nenhum segredo pode ser gravado em claro nem parecer gravado.
 */
import test from "node:test";
import assert from "node:assert/strict";
import "./setup.js";
import * as keystore from "../client/js/identity/keystore.js";
import * as localAccount from "../client/js/identity/local-account.js";
import * as identitySeed from "../client/js/identity/identity-seed.js";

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
