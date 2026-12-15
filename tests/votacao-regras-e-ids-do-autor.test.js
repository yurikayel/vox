/**
 * @file Votação: as regras publicadas não mudam e os ids que levam a rota de alguém só valem com essa pessoa.
 *
 * - Proposta de governança e convocação de assembleia: prazo, quórum, abertura e pauta ficam como foram publicados,
 *   também pela edição (`GOSSIP_UPDATE`).
 * - Adesão (`mem_<comunidade>_<rota>`), voto cívico (`civicvote_<post>_<rota>`) e cartão (`pc_<rota>`) assinados por
 *   outra rota não entram, e não impedem a pessoa certa de publicar o dela.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import * as peers from "../client/js/peers.js";
import * as cacheNode from "../client/js/cache-node.js";
import * as profileDirectory from "../client/js/profile-directory.js";
import { person } from "./signer.js";

const AGORA = Date.now();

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

/**
 * Copia o item assinado sem a assinatura, para assinar de novo com mudanças.
 * @param {object} item item assinado.
 * @returns {object} corpo sem `sig`, `pubKey` e `sigv`.
 */
const corpo = (item) => Object.fromEntries(Object.entries(item).filter(([k]) => !["sig", "pubKey", "sigv"].includes(k)));

test("edição da proposta não muda prazo nem quórum", async () => {
  ligaMalha();
  const autora = await person();
  const id = `prop_${AGORA}_regras`;
  const proposta = await autora.sign({ id, type: "governance-proposal", communityId: "c1", title: "t", body: "b", createdAt: AGORA - 60_000, closesAt: AGORA + 86_400_000, minQuorum: 5, ts: AGORA - 60_000 });
  await entrega({ type: "GOSSIP", item: proposta });
  const editada = await autora.sign({ ...corpo(proposta), closesAt: AGORA - 1000, minQuorum: 1, editedAt: AGORA });
  await entrega({ type: "GOSSIP_UPDATE", item: editada });
  const guardada = await cacheNode.getLocalPost(id);
  assert.equal(guardada.closesAt, proposta.closesAt);
  assert.equal(guardada.minQuorum, 5);
});

test("edição só do texto da proposta continua valendo", async () => {
  ligaMalha();
  const autora = await person();
  const id = `prop_${AGORA}_texto`;
  const proposta = await autora.sign({ id, type: "governance-proposal", communityId: "c1", title: "t", body: "b", createdAt: AGORA - 60_000, closesAt: AGORA + 86_400_000, minQuorum: 5, ts: AGORA - 60_000 });
  await entrega({ type: "GOSSIP", item: proposta });
  const editada = await autora.sign({ ...corpo(proposta), body: "texto novo", editedAt: AGORA });
  await entrega({ type: "GOSSIP_UPDATE", item: editada });
  assert.equal((await cacheNode.getLocalPost(id)).body, "texto novo");
});

test("edição da convocação não muda prazo, quórum nem pauta da assembleia", async () => {
  ligaMalha();
  const convocante = await person();
  const id = `asm_${AGORA}_regras`;
  const conv = await convocante.sign({
    id, type: "topic", avisoKind: "convocacao", communityId: "c1", title: "Assembleia", body: "b", eventAt: AGORA + 3_600_000,
    assemblyAgenda: "Item um\nItem dois", assemblyClosesAt: AGORA + 7_200_000, assemblyQuorumMin: 5, ts: AGORA - 1000,
  });
  await entrega({ type: "GOSSIP", item: conv });
  const editada = await convocante.sign({ ...corpo(conv), assemblyAgenda: "Item dois\nItem um", assemblyQuorumMin: 1, editedAt: AGORA });
  await entrega({ type: "GOSSIP_UPDATE", item: editada });
  const guardada = await cacheNode.getLocalPost(id);
  assert.equal(guardada.assemblyQuorumMin, 5);
  assert.equal(guardada.assemblyAgenda, conv.assemblyAgenda);
});

test("adesão com a rota de outra pessoa no id não impede a adesão dela", async () => {
  ligaMalha();
  const ana = await person();
  const outra = await person();
  const id = `mem_c1_${ana.routeId}`;
  await entrega({ type: "GOSSIP", item: await outra.sign({ id, type: "membership", communityId: "c1", joinedAt: AGORA + 10, ts: AGORA + 10 }) });
  await entrega({ type: "GOSSIP", item: await ana.sign({ id, type: "membership", communityId: "c1", joinedAt: AGORA, ts: AGORA }) });
  const adesoes = await cacheNode.getLocalPosts({ type: "membership", communityId: "c1" });
  assert.ok(adesoes.some((m) => m.author === ana.routeId));
});

test("voto cívico com a rota de outra pessoa no id não impede o voto dela", async () => {
  ligaMalha();
  const ana = await person();
  const outra = await person();
  const id = `civicvote_P1_${ana.routeId}`;
  await entrega({ type: "GOSSIP", item: await outra.sign({ id, type: "civic-vote", postId: "P1", ts: AGORA }) });
  await entrega({ type: "GOSSIP", item: await ana.sign({ id, type: "civic-vote", postId: "P1", ts: AGORA + 5 }) });
  assert.equal((await cacheNode.getLocalPost(id))?.author, ana.routeId);
});

test("post com id do cartão de outra pessoa não impede o cartão dela", async () => {
  ligaMalha();
  const ana = await person();
  const outra = await person();
  await entrega({ type: "GOSSIP", item: await outra.sign({ id: `pc_${ana.routeId}`, type: "post", body: "x", ts: AGORA + 60_000 }) });
  const cartao = await ana.sign({ id: `pc_${ana.routeId}`, type: "profile-card", routeId: ana.routeId, displayName: "Ana Silva", avatarUrl: "", bio: "", discoverable: true, editedAt: AGORA });
  await entrega({ type: "GOSSIP", item: cartao });
  assert.equal(profileDirectory.getProfileCard(ana.routeId)?.name, "Ana Silva");
});

test("proposta apagada não volta com o mesmo id e regras novas", async () => {
  ligaMalha();
  const autora = await person();
  const id = `prop_${AGORA}_apagada`;
  const proposta = await autora.sign({ id, type: "governance-proposal", communityId: "c1", title: "t", body: "b", createdAt: AGORA - 60_000, closesAt: AGORA + 86_400_000, minQuorum: 5, ts: AGORA - 60_000 });
  await entrega({ type: "GOSSIP", item: proposta });
  await entrega({ type: "GOSSIP_DELETE", tombstone: await autora.sign({ id, type: "tombstone", ts: AGORA - 30_000, editedAt: AGORA - 30_000 }) });
  const deNovo = await autora.sign({ ...corpo(proposta), closesAt: AGORA - 1000, minQuorum: 1, ts: AGORA, editedAt: AGORA });
  await entrega({ type: "GOSSIP", item: deNovo });
  await entrega({ type: "GOSSIP_UPDATE", item: deNovo });
  assert.equal((await cacheNode.getLocalPost(id))?.minQuorum ?? null, null);
});

test("adesão e saída no formato antigo, com o endereço da carteira no id, continuam valendo", async () => {
  ligaMalha();
  const ana = await person();
  const carteira = "Wa11etEnderecoArweaveDeTeste000000000000000";
  await entrega({ type: "GOSSIP", item: await ana.sign({ id: `mem_c1_${carteira}`, type: "membership", communityId: "c1", joinedAt: AGORA, ts: AGORA }) });
  await entrega({ type: "GOSSIP", item: await ana.sign({ id: `mem_leave_c1_${carteira}`, type: "membership_leave", communityId: "c1", leftAt: AGORA + 1, ts: AGORA + 1 }) });
  assert.equal((await cacheNode.getLocalPost(`mem_c1_${carteira}`))?.author, ana.routeId);
  assert.equal((await cacheNode.getLocalPost(`mem_leave_c1_${carteira}`))?.author, ana.routeId);
});
