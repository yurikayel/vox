/**
 * @file Piloto 13+: a regra que decide se a conta só aplica DM com remetente provado (`requiresSenderProof`), por
 * tabela de estados e com falha fechada; as chaves de vínculo lidas pelo nome são as das telas do responsável; e o
 * aviso de chegada só vale para o que foi guardado. O efeito na caixa de entrada e nas telas é testado em
 * `dm-remetente-provado-menor.test.js`.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { TIER_STORAGE_KEY } from "../client/js/age-gate.js";
import { WARDS_STORAGE_KEY } from "../client/js/age-guardian-store.js";
import { ISSUED_KEY } from "../client/js/app/guardian-link-flow.js";
import { GUARDIAN_RECORD_KEYS, requiresSenderProof, shouldAnnounceIncoming } from "../client/js/dm-envelope-ledger.js";

test("requiresSenderProof: tabela de estados, com falha fechada", () => {
  const store = (items) => ({ getItem: (k) => items[k] ?? null });
  const tier = (rec) => JSON.stringify({ v: 2, ...rec });
  const on = (items) => requiresSenderProof({ storage: store(items), minorsEnabled: true });
  assert.equal(on({ [TIER_STORAGE_KEY]: tier({ tier: "18+" }) }), false, "adulto comum");
  assert.equal(on({ [TIER_STORAGE_KEY]: tier({ tier: "13-17" }) }), true, "13-17");
  assert.equal(on({}), true, "sem faixa");
  assert.equal(on({ [TIER_STORAGE_KEY]: "{lixo" }), true, "registro ilegível");
  assert.equal(on({ [TIER_STORAGE_KEY]: tier({ tier: "18+" }), [ISSUED_KEY]: JSON.stringify([{ minorRouteId: "vx_a" }]) }), true, "responsável");
  assert.equal(on({ [TIER_STORAGE_KEY]: tier({ tier: "18+" }), [WARDS_STORAGE_KEY]: "{lixo" }), true, "registro de vínculo ilegível");
  assert.equal(on({ [TIER_STORAGE_KEY]: tier({ tier: "18+" }), [ISSUED_KEY]: "[]" }), false, "lista vazia");
  assert.equal(requiresSenderProof({ storage: store({ [TIER_STORAGE_KEY]: tier({ tier: "13-17" }) }), minorsEnabled: false }), false, "desligada");
  assert.equal(requiresSenderProof({ storage: store({ [TIER_STORAGE_KEY]: tier({ tier: "13-17" }), [ISSUED_KEY]: JSON.stringify([{ minorRouteId: "vx_a" }]) }) }), false, "padrão do build: desligada");
});

test("as chaves de vínculo lidas são as das telas do responsável; aviso de chegada só do que foi guardado", () => {
  assert.deepEqual([...GUARDIAN_RECORD_KEYS].sort(), [ISSUED_KEY, WARDS_STORAGE_KEY].sort());
  const minor = { storage: { getItem: () => null }, minorsEnabled: true };
  assert.equal(shouldAnnounceIncoming(false, minor), false, "descartada em conta protegida: sem aviso com o nome declarado");
  assert.equal(shouldAnnounceIncoming(true, minor), true);
  assert.equal(shouldAnnounceIncoming(false, { ...minor, minorsEnabled: false }), true, "desligada: como hoje");
});
