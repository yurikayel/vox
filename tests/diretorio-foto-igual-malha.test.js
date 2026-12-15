/**
 * @file Diretório de perfis: cartão vindo da malha com a mesma foto de outra pessoa não apaga o cartão dela.
 *
 * A poda por foto igual junta identidades sociais deste aparelho. Vinda de outro aparelho, ela deixava qualquer
 * chave copiar a foto pública de alguém, assinar um post e apagar o cartão dessa pessoa em todo aparelho que o recebe.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import * as peers from "../client/js/peers.js";
import * as profileDirectory from "../client/js/profile-directory.js";
import { person } from "./signer.js";

const FOTO = "https://example.org/fotos/alice.jpg";

/** Liga a malha com o armazenamento limpo. */
function ligaMalha() {
  localStorage.clear();
  peers.savePeerSettings({ enabled: true, dailyCapMb: 50, wifiOnly: false });
}

/**
 * Entrega uma mensagem como se viesse de um par.
 * @param {object} msg mensagem da malha.
 * @returns {Promise<void>}
 */
async function entrega(msg) {
  await peers.handleVoxMessage(msg, () => {}, "rtc");
}

test("post de outra chave com a foto e o nome de Alice não apaga o cartão de Alice", async () => {
  ligaMalha();
  const alice = await person();
  const outra = await person();
  profileDirectory.setProfileCard(alice.routeId, { name: "Alice", avatarUrl: FOTO, discoverable: true });
  const post = await outra.sign({ id: `p_${Date.now()}`, type: "post", body: "oi", ts: Date.now(), authorDisplay: "Alice", authorAvatar: FOTO });
  await entrega({ type: "GOSSIP", item: post });
  assert.equal(profileDirectory.getProfileCard(alice.routeId)?.name, "Alice");
});

test("cartão de perfil assinado por outra chave com a foto de Alice não apaga o cartão de Alice", async () => {
  ligaMalha();
  const alice = await person();
  const outra = await person();
  profileDirectory.setProfileCard(alice.routeId, { name: "Alice", avatarUrl: FOTO, discoverable: true });
  const card = await outra.sign({
    id: `pc_${outra.routeId}`, type: "profile-card", routeId: outra.routeId, displayName: "Alice", avatarUrl: FOTO,
    bio: "", discoverable: true, editedAt: Date.now(),
  });
  await entrega({ type: "GOSSIP", item: card });
  assert.equal(profileDirectory.getProfileCard(alice.routeId)?.name, "Alice");
});

test("no próprio aparelho a poda por foto igual segue juntando a identidade", () => {
  localStorage.clear();
  profileDirectory.setProfileCard("vx_antiga", { name: "Bia", avatarUrl: FOTO, discoverable: true });
  profileDirectory.setProfileCard("vx_nova", { name: "Bia", avatarUrl: FOTO, discoverable: true });
  assert.equal(profileDirectory.getProfileCard("vx_antiga"), null);
});
