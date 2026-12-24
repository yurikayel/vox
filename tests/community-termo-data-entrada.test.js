/**
 * @file Reassinar o termo da comunidade não muda a data de entrada (`joinedAt`), que decide quem vota nas propostas
 * abertas; o instante da concordância vai em `termoAcceptedAt` e a assinatura nova confere.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { installFakeDom, withToasts } from "./helpers/cov-t2-dom.mjs";

globalThis.fetch = () => Promise.reject(new Error("offline"));
installFakeDom();

const termoFlow = await import("../client/js/app/community-termo-flow.js");
const termoLib = await import("../client/js/community-termo.js");
const cacheNode = await import("../client/js/cache-node.js");
const localAccount = await import("../client/js/identity/index.js");
const { fetchProposalData } = await import("../client/js/app/screens-vote.js");
const { AVISO_LAB_KEY } = await import("../client/js/app/aviso-flow.js");

const COMM = "termo-data-entrada";
const ENTRADA = Date.now() - 48 * 3_600_000;
const PROPOSTA = { id: "prop_termo", type: "governance-proposal", communityId: COMM, title: "Reforma", author: "vx_dona", createdAt: ENTRADA + 1000, ts: ENTRADA + 1000, closesAt: Date.now() + 3_600_000, minQuorum: 1 };

/** Publica termo antigo, entrada com ele e termo novo; depois clica em "Assinar o termo atual". */
async function reassinar(me) {
  const assina = async (payload) => cacheNode.saveLocalPost(await localAccount.signPayload(payload));
  const antigo = termoLib.buildTermo(COMM, "Termo antigo com texto suficiente para valer.", 1000);
  const novo = termoLib.buildTermo(COMM, "Termo novo com texto suficiente para valer.", 2000);
  await assina(antigo);
  await assina({ id: `mem_${COMM}_${me}`, type: "membership", communityId: COMM, joinedAt: ENTRADA, ts: ENTRADA, ...(await termoLib.membershipTermoFields(antigo)) });
  await assina(novo);
  const doc = installFakeDom();
  const main = doc.add("div", { id: "main" });
  const btn = doc.add("button", { id: "btn-termo-assinar", parent: main });
  await termoFlow.mountCommunityTermo(main, { communityId: COMM, meta: { id: COMM, owner: me }, isMember: true, isMod: false });
  const toasts = await withToasts(doc, async () => { btn.fire("click"); });
  assert.ok(toasts.includes("Termo assinado."));
  return novo;
}

test("termo: reassinar preserva a data de entrada, guarda a concordância à parte e mantém o direito de votar", async () => {
  await cacheNode.clearLocalPosts();
  await localAccount.ensureLocalAccount();
  const me = await localAccount.getRouteId();
  await cacheNode.saveLocalPost(PROPOSTA);
  localStorage.setItem(AVISO_LAB_KEY, "1");
  const novo = await reassinar(me);
  localStorage.removeItem(AVISO_LAB_KEY);
  const [membership, ...outras] = (await cacheNode.getWirePosts()).filter((p) => p.type === "membership");
  assert.deepEqual(outras, []);
  assert.equal(membership.termoHash, await termoLib.termoHash(novo));
  assert.equal(membership.joinedAt, ENTRADA);
  assert.ok(membership.ts > ENTRADA && membership.termoAcceptedAt > ENTRADA);
  assert.equal(await localAccount.verifyPayload(membership), true);
  assert.equal((await fetchProposalData(COMM, PROPOSTA.id, me)).isEligible, true);
});
