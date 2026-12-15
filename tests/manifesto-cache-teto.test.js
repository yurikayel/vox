/**
 * @file Manifesto de cache da malha: data adiantada não trava os manifestos seguintes e o armazém tem teto.
 *
 * Qualquer chave assina um manifesto de cache. Sem teto para o `issuedAt`, um manifesto datado no futuro deixava todo
 * manifesto legítimo da comunidade como "mais antigo"; sem teto de comunidades, manifestos inventados lotavam a cota do
 * `localStorage`, onde também ficam a conta e as chaves.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import * as localAccount from "../client/js/identity/local-account.js";
import * as manifest from "../client/js/cache-manifest.js";
import * as mesh from "../client/js/peers-cache-manifest.js";

const TX = "C".repeat(43);

/**
 * Assina um manifesto de cache com a conta de teste.
 * @param {string} communityId comunidade.
 * @param {number} issuedAt data declarada.
 * @returns {Promise<object>} item assinado.
 */
async function assinado(communityId, issuedAt) {
  const body = manifest.buildManifestBody({ communityId, pins: [{ txId: TX, role: "post" }], issuedAt });
  return localAccount.signPayload(mesh.buildCacheManifestGossipDraft({ communityId, manifest: body }));
}

test("manifesto datado muito no futuro é recusado e o legítimo seguinte entra", async () => {
  localStorage.clear();
  const futuro = await mesh.ingestSignedCacheManifestItem(await assinado("comm-x", 9e15), localAccount.verifyPayload);
  assert.equal(futuro.ok, false);
  const agora = await mesh.ingestSignedCacheManifestItem(await assinado("comm-x", Date.now()), localAccount.verifyPayload);
  assert.equal(agora.skipped, false);
});

test("o armazém não guarda mais comunidades que o teto", async () => {
  localStorage.clear();
  const enviados = 60;
  for (let i = 0; i < enviados; i += 1) {
    await mesh.ingestSignedCacheManifestItem(await assinado(`comm-${i}`, Date.now()), localAccount.verifyPayload);
  }
  assert.ok(mesh.listKnownManifests().length < enviados, "guardou todas as comunidades inventadas");
});

test("comunidade já guardada continua recebendo manifesto novo com o armazém cheio", async () => {
  localStorage.clear();
  for (let i = 0; i < mesh.MAX_STORED_MANIFESTS; i += 1) {
    await mesh.ingestSignedCacheManifestItem(await assinado(`comm-${i}`, 1000), localAccount.verifyPayload);
  }
  const novo = await mesh.ingestSignedCacheManifestItem(await assinado("comm-0", 2000), localAccount.verifyPayload);
  assert.equal(novo.skipped, false);
});
