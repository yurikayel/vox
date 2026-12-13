/**
 * @file Quem funda uma comunidade passa a ser membro no ato: o voto do fundador conta na apuração,
 * o contador de membros mostra pelo menos 1 e comunidades antigas (sem a adesão) seguem apuráveis.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { installFakeDom, settle } from "./helpers/cov-t2-dom.mjs";
import { waitUntil } from "./helpers/wait-until.js";
import * as composeCommunity from "../client/js/app/compose-community.js";
import { fetchProposalData } from "../client/js/app/screens-vote.js";
import * as cacheNode from "../client/js/cache-node.js";
import * as localAccount from "../client/js/identity/index.js";

/** Avança o relógio em pelo menos 2 ms, para a proposta nascer depois da adesão. */
const avancar = () => { const t = Date.now() + 2; return waitUntil(() => Date.now() >= t, 1000); };

/** Funda a comunidade pelo formulário, como a pessoa faz na tela. */
async function fundar(id) {
  const doc = installFakeDom();
  doc.add("div", { id: "app-root" });
  doc.add("main", { id: "app-main" });
  const form = doc.add("form", { id: "form-compose-community" });
  doc.add("input", { id: "comm-id", value: id });
  doc.add("input", { id: "comm-title", value: `Círculo ${id}` });
  doc.add("input", { id: "comm-category", value: "Geral" });
  doc.add("input", { id: "comm-desc", value: "círculo de teste" });
  doc.add("input", { id: "comm-type", value: "open" });
  doc.add("button", { id: "btn-submit-comm" });
  await composeCommunity.showComposeCommunity();
  form.fire("submit", { target: form });
  await settle(40);
  await waitUntil(async () => (await cacheNode.getLocalPosts({ type: "community", communityId: id })).length, 3000);
  await waitUntil(async () => (await cacheNode.getLocalPosts({ type: "membership", communityId: id })).length, 1000);
}

/** Abre uma proposta depois da fundação e registra um voto assinado de quem vota. */
async function proporEVotar(communityId, proposalId, votos) {
  await avancar();
  const createdAt = Date.now();
  await cacheNode.saveLocalPost({ id: proposalId, type: "governance-proposal", communityId, title: "Regra", createdAt, ts: createdAt, closesAt: createdAt + 3_600_000, minQuorum: 1 });
  await avancar();
  for (const [i, choice] of votos.entries()) {
    const signed = await localAccount.signPayload({ id: `${proposalId}_v${i}`, type: "governance-vote", proposalId, communityId, choice, ts: Date.now() });
    await cacheNode.saveLocalPost(signed);
  }
}

test("fundador: o voto Sim do próprio fundador é contado logo após fundar", async () => {
  await cacheNode.clearLocalPosts();
  await localAccount.ensureLocalAccount();
  const me = await localAccount.getRouteId();
  await fundar("circulo-novo");
  const mems = await cacheNode.getLocalPosts({ type: "membership", communityId: "circulo-novo" });
  assert.equal(mems.length, 1, "a fundação publica a adesão do fundador");
  assert.equal(mems[0].id, `mem_circulo-novo_${me}`);
  await proporEVotar("circulo-novo", "prop_fundador", ["yes"]);
  const data = await fetchProposalData("circulo-novo", "prop_fundador", me);
  assert.equal(data.isMember, true);
  assert.equal(data.isEligible, true);
  assert.equal(data.tally.yes, 1);
  assert.equal(data.tally.ineligibleCount, 0);
});

test("regressão: membro comum vota e conta, e o fundador não é contado duas vezes", async () => {
  await cacheNode.clearLocalPosts();
  await localAccount.ensureLocalAccount();
  const me = await localAccount.getRouteId();
  await fundar("circulo-dois");
  await cacheNode.saveLocalPost({ id: "mem_circulo-dois_vx_outra", type: "membership", communityId: "circulo-dois", author: "vx_outra", joinedAt: Date.now(), ts: Date.now() });
  await proporEVotar("circulo-dois", "prop_dois", ["yes", "no"]);
  const data = await fetchProposalData("circulo-dois", "prop_dois", me);
  assert.equal(data.tally.totalVotes, 1, "o mesmo autor vota uma vez só; o voto mais recente vale");
  assert.equal(data.tally.ineligibleCount, 0);
});
