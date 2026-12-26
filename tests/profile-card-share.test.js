import "./setup.js";
import { entradaCompleta } from "./helpers/entrada-completa.js";
import test from "node:test";
import assert from "node:assert/strict";
import * as centralMemory from "../client/js/central-memory.js";
import * as profileCard from "../client/js/profile-card.js";
import * as profileDirectory from "../client/js/profile-directory.js";
import * as gossipProfile from "../client/js/peers-gossip-profile.js";
import * as localAccount from "../client/js/identity/local-account.js";
import * as meshProfile from "../client/js/mesh-profile.js";
import { upsertAuthorCard } from "../client/js/central-memory-directory.js";
import { person } from "./signer.js";

const fresh = () => {
  localStorage.clear();
  entradaCompleta();
  profileDirectory.__resetProfileCardsForTests();
};

/** Roda uma sincronização com a memória central falsa e devolve os cartões enviados. */
async function sentProfiles(reply = {}) {
  const originalFetch = globalThis.fetch;
  let body = null;
  globalThis.fetch = async (url, options = {}) => {
    if (!String(url).endsWith("/memory/sync")) return { ok: false };
    body = JSON.parse(options.body);
    return { ok: true, json: async () => ({ status: "ok", revision: 1, posts: [], tombstones: [], profiles: [], ...reply }) };
  };
  try {
    await centralMemory.syncWithCentralMemory();
  } finally {
    globalThis.fetch = originalFetch;
    centralMemory.setCentralMemoryAutoPush(false);
  }
  // A retirada da busca (`discoverable: false`) também vai, mas não é um cartão: não traz nome, foto nem bio.
  return body.profiles.filter((c) => c.discoverable !== false).map((c) => c.routeId);
}

test("P1 - só cartão com nome escolhido sai do aparelho", () => {
  fresh();
  const signedCard = { sig: "x" };
  profileDirectory.setProfileCard("vx_comnome0000001", { name: "Ana", discoverable: true, signedCard });
  profileDirectory.setProfileCard("vx_semnome0000001", { name: "", discoverable: true, signedCard });
  profileDirectory.setProfileCard("vx_sochave0000001", { name: "vx_sochave", discoverable: true, signedCard });
  const ids = profileDirectory.listShareableProfileCards().map((c) => c.routeId);
  assert.deepEqual(ids, ["vx_comnome0000001"]);
});

test("P1 - conta ativa sem nome não publica cartão na memória central", async () => {
  fresh();
  const acc = await localAccount.ensureLocalAccount();
  assert.equal((await sentProfiles()).includes(acc.routeId), false);
  localAccount.setDisplayName("Ana da Praça");
  await meshProfile.syncMeshProfileCard();
  assert.equal((await sentProfiles()).includes(acc.routeId), true);
});

test("P1 - as outras contas do cofre não são publicadas junto com a ativa", async () => {
  fresh();
  const first = await localAccount.ensureLocalAccount();
  localAccount.setDisplayName("Conta Primeira");
  const second = await localAccount.createAdditionalAccount({ displayName: "Conta Segunda" });
  await meshProfile.syncMeshProfileCard();
  const sent = await sentProfiles();
  assert.equal(sent.includes(second.routeId), true);
  assert.equal(sent.includes(first.routeId), false);
});

test("P1 - quem desligou 'aparecer na malha' não tem o próprio cartão enviado", async () => {
  fresh();
  const acc = await localAccount.ensureLocalAccount();
  localAccount.setDisplayName("Ana Reservada");
  localAccount.setMeshDiscoverable(false);
  profileDirectory.setProfileCard(acc.routeId, { name: "Ana Reservada", discoverable: true });
  assert.equal((await sentProfiles()).includes(acc.routeId), false);
  localAccount.setMeshDiscoverable(true);
});

test("P1 - cartão sem nome vindo da malha ou da memória central não é guardado", async () => {
  fresh();
  const unnamed = await profileCard.buildSignedProfileCard();
  assert.equal(await gossipProfile.applyVerifiedProfileCardItem(unnamed), false, "não guarda nem repassa");
  assert.equal(profileDirectory.getProfileCard(unnamed.routeId), null);
  // Desde 17/11 a memória central só entrega cartão assinado pelo dono (`signedCard`).
  const card = async (who, displayName) =>
    who.sign({ id: `pc_${who.routeId}`, type: "profile-card", routeId: who.routeId, displayName, avatarUrl: "", bio: "", discoverable: true, editedAt: Date.now() });
  const [semNome, comNome] = [await person(), await person()];
  await sentProfiles({
    profiles: [
      { routeId: semNome.routeId, name: "", signedCard: await card(semNome, "") },
      { routeId: comNome.routeId, name: "Bia", signedCard: await card(comNome, "Bia") },
    ],
  });
  assert.equal(profileDirectory.getProfileCard(semNome.routeId), null);
  assert.equal(profileDirectory.getProfileCard(comNome.routeId).name, "Bia");
});

test("cartão sem assinatura não sai: o servidor o trocaria pelo assinado, e a bio e a foto da pessoa sumiriam", async () => {
  fresh();
  const ana = await person();
  upsertAuthorCard({ author: ana.routeId, authorDisplay: "Ana Teste" });
  assert.equal(profileDirectory.getProfileCard(ana.routeId).name, "Ana Teste", "o nome segue valendo neste aparelho");
  const acc = await localAccount.ensureLocalAccount();
  localAccount.setDisplayName("Beto Teste");
  assert.deepEqual(await sentProfiles(), [], "nem o de quem só foi visto num post, nem o próprio antes de assinado");
  const pushed = [];
  profileDirectory.registerProfileMemorySink((e) => pushed.push(e.card.routeId));
  try {
    profileDirectory.setProfileCard(ana.routeId, { name: "Ana T." });
    await meshProfile.syncMeshProfileCard();
  } finally {
    profileDirectory.registerProfileMemorySink(null);
  }
  assert.deepEqual(pushed, [acc.routeId], "o envio imediato segue a mesma regra");
});
