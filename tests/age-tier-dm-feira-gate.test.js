/** @file Restrições de menor na prática: DM de estranho é descartada em silêncio e a Feira recusa rascunho. */
import "./setup.js";
import test, { before, afterEach } from "node:test";
import assert from "node:assert/strict";
import * as cacheNode from "../client/js/cache-node.js";
import * as dmMsg from "../client/js/dm-messenger.js";
import * as localAccount from "../client/js/identity/local-account.js";
import { addContact } from "../client/js/contacts.js";
import { TIER_STORAGE_KEY } from "../client/js/age-gate.js";
import { buildListingDraft } from "../client/js/listing.js";
import { ingestDecryptedEnvelope } from "../client/js/app/dm-wire.js";

let me = "";
let seq = 0;
before(async () => {
  localStorage.clear();
  me = (await localAccount.ensureLocalAccount()).routeId;
});
afterEach(() => localStorage.removeItem(TIER_STORAGE_KEY));

const markMinor = () => localStorage.setItem(TIER_STORAGE_KEY, JSON.stringify({ v: 2, tier: "13-17" }));
const env = (from) => ({ id: `age_dm_${++seq}`, from, to: me, ts: Date.now() });
const auth = (from) => ({ level: "verified", from });
const raw = dmMsg.serializeDmPayload({ text: "oi" });

test("menor: DM de quem não é contato é descartada sem gravar; de contato entra", async () => {
  markMinor();
  const stranger = "vx_age_estranho";
  assert.equal(await ingestDecryptedEnvelope(env(stranger), raw, auth(stranger)), false);
  assert.deepEqual(await cacheNode.getDmMessages(stranger), []);
  const friend = "vx_age_contato";
  addContact(friend, "Amigo");
  assert.equal(await ingestDecryptedEnvelope(env(friend), raw, auth(friend)), true);
  assert.equal((await cacheNode.getDmMessages(friend)).length, 1);
});

test("adulto e aparelho sem registro (G1): DM de estranho entra como sempre", async () => {
  const stranger = "vx_age_estranho_2";
  assert.equal(await ingestDecryptedEnvelope(env(stranger), raw, auth(stranger)), true);
  localStorage.setItem(TIER_STORAGE_KEY, JSON.stringify({ v: 2, tier: "18+" }));
  assert.equal(await ingestDecryptedEnvelope(env("vx_age_estranho_3"), raw, auth("vx_age_estranho_3")), true);
});

test("menor: DM de remetente não verificado (v1) também é descartada", async () => {
  markMinor();
  const stranger = "vx_age_v1";
  assert.equal(await ingestDecryptedEnvelope(env(stranger), raw, { level: "claimed", from: stranger }), false);
  assert.deepEqual(await cacheNode.getDmMessages(stranger), []);
});

test("menor: a Feira recusa montar oferta; adulto monta", () => {
  markMinor();
  assert.throws(() => buildListingDraft({ id: "l1", title: "x", body: "y", author: me }), /Feira/);
  localStorage.setItem(TIER_STORAGE_KEY, JSON.stringify({ v: 2, tier: "18+" }));
  assert.equal(buildListingDraft({ id: "l1", title: "x", body: "y", author: me }).type, "listing");
});
