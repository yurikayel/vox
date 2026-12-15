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
import { hydratePosts, hydrateTombstones } from "../client/js/central-memory-hydrate.js";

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

/**
 * Publica uma proposta e a apaga pela malha, como faria a autora.
 * @param {object} autora quem publica e apaga.
 * @param {string} id id da proposta.
 * @returns {Promise<object>} a proposta publicada.
 */
async function propostaApagada(autora, id) {
  const proposta = await autora.sign({ id, type: "governance-proposal", communityId: "c1", title: "t", body: "b", createdAt: AGORA - 60_000, closesAt: AGORA + 86_400_000, minQuorum: 5, ts: AGORA - 60_000 });
  await entrega({ type: "GOSSIP", item: proposta });
  await entrega({ type: "GOSSIP_DELETE", tombstone: await autora.sign({ id, type: "tombstone", ts: AGORA - 30_000, editedAt: AGORA - 30_000 }) });
  return proposta;
}

test("proposta apagada não volta como post e depois como proposta com regras novas", async () => {
  ligaMalha();
  const autora = await person();
  const id = `prop_${AGORA}_vira_post`;
  const proposta = await propostaApagada(autora, id);
  const comoPost = await autora.sign({ id, type: "post", communityId: "c1", body: "x", ts: AGORA - 10_000 });
  await entrega({ type: "GOSSIP", item: comoPost });
  const deVolta = await autora.sign({ ...corpo(proposta), closesAt: AGORA - 1000, minQuorum: 1, ts: AGORA - 10_000, editedAt: AGORA });
  await entrega({ type: "GOSSIP_UPDATE", item: deVolta });
  assert.notEqual((await cacheNode.getLocalPost(id))?.type, "governance-proposal");
});

test("convocação apagada não volta como aviso comum e depois como convocação com regras novas", async () => {
  ligaMalha();
  const convocante = await person();
  const id = `asm_${AGORA}_vira_aviso`;
  const conv = await convocante.sign({ id, type: "topic", avisoKind: "convocacao", communityId: "c1", title: "A", body: "b", eventAt: AGORA + 3_600_000, assemblyAgenda: "Item", assemblyClosesAt: AGORA + 7_200_000, assemblyQuorumMin: 5, ts: AGORA - 60_000 });
  await entrega({ type: "GOSSIP", item: conv });
  await entrega({ type: "GOSSIP_DELETE", tombstone: await convocante.sign({ id, type: "tombstone", ts: AGORA - 30_000, editedAt: AGORA - 30_000 }) });
  const semTrava = corpo(conv);
  delete semTrava.avisoKind;
  await entrega({ type: "GOSSIP", item: await convocante.sign({ ...semTrava, ts: AGORA - 10_000 }) });
  await entrega({ type: "GOSSIP_UPDATE", item: await convocante.sign({ ...corpo(conv), assemblyQuorumMin: 1, ts: AGORA - 10_000, editedAt: AGORA }) });
  assert.notEqual((await cacheNode.getLocalPost(id))?.assemblyQuorumMin, 1);
});

test("proposta apagada não volta pelo mesmo id publicada por outra conta", async () => {
  ligaMalha();
  const autora = await person();
  const outra = await person();
  const id = `prop_${AGORA}_outra_conta`;
  const proposta = await propostaApagada(autora, id);
  await entrega({ type: "GOSSIP", item: await outra.sign({ ...corpo(proposta), closesAt: AGORA - 1000, minQuorum: 1, ts: AGORA }) });
  assert.equal(await cacheNode.getLocalPost(id), null);
});

test("pela memória central, proposta apagada não volta pelo mesmo id publicada por outra conta", async () => {
  ligaMalha();
  const autora = await person();
  const outra = await person();
  const id = `prop_${AGORA}_memoria`;
  const proposta = await autora.sign({ id, type: "governance-proposal", communityId: "c1", title: "t", body: "b", createdAt: AGORA - 60_000, closesAt: AGORA + 86_400_000, minQuorum: 5, ts: AGORA - 60_000 });
  await hydratePosts([proposta]);
  await hydrateTombstones([await autora.sign({ id, type: "tombstone", ts: AGORA - 30_000, editedAt: AGORA - 30_000 })]);
  await hydratePosts([await outra.sign({ ...corpo(proposta), closesAt: AGORA - 1000, minQuorum: 1, ts: AGORA })]);
  assert.equal(await cacheNode.getLocalPost(id), null);
});

test("aviso comum já publicado não vira convocação por edição", async () => {
  ligaMalha();
  const autora = await person();
  const id = `av_${AGORA}_comum`;
  const aviso = await autora.sign({ id, type: "topic", avisoKind: "informe", communityId: "c1", title: "A", body: "b", ts: AGORA - 60_000 });
  await entrega({ type: "GOSSIP", item: aviso });
  await entrega({ type: "GOSSIP_UPDATE", item: await autora.sign({ ...corpo(aviso), avisoKind: "convocacao", eventAt: AGORA - 7_200_000, assemblyClosesAt: AGORA - 3_600_000, assemblyQuorumMin: 1, editedAt: AGORA }) });
  assert.notEqual((await cacheNode.getLocalPost(id))?.avisoKind, "convocacao");
});

test("adesão antiga de comunidade com _vx_ no nome e carteira no id continua valendo", async () => {
  ligaMalha();
  const ana = await person();
  const id = "mem_clube_vx_rpg_Wa11etEnderecoArweaveDeTeste000000000000000";
  await entrega({ type: "GOSSIP", item: await ana.sign({ id, type: "membership", communityId: "clube_vx_rpg", joinedAt: AGORA, ts: AGORA }) });
  assert.equal((await cacheNode.getLocalPost(id))?.author, ana.routeId);
});

test("proposta sem createdAt não entra (a abertura cairia no ts, que a edição muda)", async () => {
  ligaMalha();
  const autora = await person();
  const id = `prop_${AGORA}_sem_abertura`;
  await entrega({ type: "GOSSIP", item: await autora.sign({ id, type: "governance-proposal", communityId: "c1", title: "t", body: "b", closesAt: AGORA + 86_400_000, minQuorum: 2, ts: AGORA - 60_000 }) });
  assert.equal(await cacheNode.getLocalPost(id), null);
});

test("proposta guardada sem createdAt não tem a abertura movida por edição do ts", async () => {
  ligaMalha();
  const autora = await person();
  const id = `prop_${AGORA}_antiga`;
  const antiga = await autora.sign({ id, type: "governance-proposal", communityId: "c1", title: "t", body: "b", closesAt: AGORA + 86_400_000, minQuorum: 2, ts: AGORA - 60_000 });
  await cacheNode.saveLocalPost(antiga);
  await entrega({ type: "GOSSIP_UPDATE", item: await autora.sign({ ...corpo(antiga), ts: AGORA - 1000, editedAt: AGORA }) });
  assert.equal((await cacheNode.getLocalPost(id))?.ts, antiga.ts);
});

test("convocação com quórum em texto não tem o quórum de reserva trocado por edição", async () => {
  ligaMalha();
  const convocante = await person();
  const id = `asm_${AGORA}_quorum_texto`;
  const conv = await convocante.sign({ id, type: "topic", avisoKind: "convocacao", communityId: "c1", title: "A", body: "b", eventAt: AGORA + 3_600_000, assemblyAgenda: "Item", assemblyQuorumMin: "5", quorumMin: 5, ts: AGORA - 60_000 });
  await entrega({ type: "GOSSIP", item: conv });
  await entrega({ type: "GOSSIP_UPDATE", item: await convocante.sign({ ...corpo(conv), quorumMin: 1, editedAt: AGORA }) });
  assert.equal((await cacheNode.getLocalPost(id))?.quorumMin, 5);
});

test("convocação sem eventAt não entra (início e fim cairiam no ts)", async () => {
  ligaMalha();
  const convocante = await person();
  const id = `asm_${AGORA}_sem_evento`;
  await entrega({ type: "GOSSIP", item: await convocante.sign({ id, type: "topic", avisoKind: "convocacao", communityId: "c1", title: "A", body: "b", assemblyAgenda: "Item", assemblyQuorumMin: 5, ts: AGORA - 60_000 }) });
  assert.equal(await cacheNode.getLocalPost(id), null);
});

test("convocação guardada sem eventAt não tem início e fim movidos por edição do ts", async () => {
  ligaMalha();
  const convocante = await person();
  const id = `asm_${AGORA}_evento_antigo`;
  const antiga = await convocante.sign({ id, type: "topic", avisoKind: "convocacao", communityId: "c1", title: "A", body: "b", assemblyAgenda: "Item", assemblyQuorumMin: 5, ts: AGORA - 60_000 });
  await cacheNode.saveLocalPost(antiga);
  await entrega({ type: "GOSSIP_UPDATE", item: await convocante.sign({ ...corpo(antiga), ts: AGORA - 1000, editedAt: AGORA }) });
  assert.equal((await cacheNode.getLocalPost(id))?.ts, antiga.ts);
});

test("edição não tira a regra de ritual da convocação", async () => {
  ligaMalha();
  const convocante = await person();
  const id = `asm_${AGORA}_ritual`;
  const conv = await convocante.sign({ id, type: "topic", avisoKind: "convocacao", communityId: "c1", title: "A", body: "b", eventAt: AGORA + 3_600_000, ritualRule: "monthly", assemblyQuorumMin: 1, ts: AGORA - 60_000 });
  await entrega({ type: "GOSSIP", item: conv });
  const semRitual = corpo(conv);
  delete semRitual.ritualRule;
  await entrega({ type: "GOSSIP_UPDATE", item: await convocante.sign({ ...semRitual, editedAt: AGORA }) });
  assert.equal((await cacheNode.getLocalPost(id))?.ritualRule, "monthly");
});

test("edição só de texto em forma de fio, sem os padrões locais, continua valendo", async () => {
  ligaMalha();
  const convocante = await person();
  const id = `asm_${AGORA}_fio`;
  const conv = await convocante.sign({ id, type: "topic", avisoKind: "convocacao", communityId: "c1", title: "A", body: "b", eventAt: AGORA + 3_600_000, assemblyAgenda: "Item", assemblyQuorumMin: 3, assemblyClosesAt: AGORA + 7_200_000, ts: AGORA - 60_000 });
  await entrega({ type: "GOSSIP", item: conv });
  await entrega({ type: "GOSSIP_UPDATE", item: await convocante.sign({ ...corpo(conv), body: "texto novo", editedAt: AGORA }) });
  assert.equal((await cacheNode.getLocalPost(id))?.body, "texto novo");
});

test("muitos apagamentos depois não deixam outra conta republicar uma proposta apagada", async () => {
  ligaMalha();
  const autora = await person();
  const outra = await person();
  const id = `prop_${AGORA}_inundada`;
  const proposta = await propostaApagada(autora, id);
  // A proposta apagada é a marca mais antiga, seguida de 5.000 apagamentos cujas lápides já sumiram.
  localStorage.setItem("vox-locked-deleted-ids", JSON.stringify([id, ...Array.from({ length: 5000 }, (_, i) => `prop_enchimento_${i}`)]));
  for (let i = 0; i < 3; i += 1) await propostaApagada(outra, `prop_${AGORA}_sybil_${i}`);
  await entrega({ type: "GOSSIP", item: await outra.sign({ ...corpo(proposta), closesAt: AGORA - 1000, minQuorum: 1, ts: AGORA }) });
  assert.equal(await cacheNode.getLocalPost(id), null);
});

test("lápide que chega antes da proposta também barra a republicação por outra conta", async () => {
  ligaMalha();
  const autora = await person();
  const outra = await person();
  const id = `prop_${AGORA}_lapide_antes`;
  const proposta = await autora.sign({ id, type: "governance-proposal", communityId: "c1", title: "t", body: "b", createdAt: AGORA - 60_000, closesAt: AGORA + 86_400_000, minQuorum: 5, ts: AGORA - 60_000 });
  await entrega({ type: "GOSSIP_DELETE", tombstone: await autora.sign({ id, type: "tombstone", ts: AGORA - 30_000, editedAt: AGORA - 30_000 }) });
  await entrega({ type: "GOSSIP", item: proposta });
  await entrega({ type: "GOSSIP", item: await outra.sign({ ...corpo(proposta), closesAt: AGORA - 1000, minQuorum: 1, ts: AGORA }) });
  assert.equal(await cacheNode.getLocalPost(id), null);
});
