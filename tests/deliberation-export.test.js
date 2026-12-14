/**
 * @file Exportação da deliberação na tela da proposta (A-02): pacote assinado que o verificador aceita,
 * recibo do voto próprio e botões ligados, com conta e cache reais sobre um DOM de mentira.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { installFakeDom, mount, click, captureToasts } from "./helpers/cov-t6-dom.mjs";
import { waitUntil } from "./helpers/wait-until.js";
import { verifyDeliberation } from "../scripts/verify-deliberation.mjs";

const doc = installFakeDom();
const toasts = captureToasts(doc);
mount(doc, '<div id="app-root"></div>');
const saved = [];
globalThis.URL.createObjectURL = (blob) => { saved.push(blob); return "blob:x"; };
const origCreate = doc.createElement.bind(doc);
doc.createElement = (tag) => { const el = origCreate(tag); if (tag === "a") el.click = () => { saved[saved.length - 1].name = el.download; }; return el; };

const screens = await import("../client/js/app/screens-vote.js");
const exp = await import("../client/js/app/deliberation-export.js");
const account = await import("../client/js/identity/index.js");
const cache = await import("../client/js/cache-node.js");

const me = await account.getRouteId();
const now = Date.now();
const PROPOSAL = { id: "prop_x", type: "governance-proposal", communityId: "c-exp", title: "Praça nova", body: "Plantar", author: "vx_a", createdAt: now - 5000, ts: now - 5000, closesAt: now + 86400000, minQuorum: 1 };
await cache.saveLocalPost(PROPOSAL);
const mem = await account.signPayload({ id: "mem_me", type: "membership", communityId: "c-exp", author: me, joinedAt: now - 9000, ts: now - 9000 });
await cache.saveLocalPost(mem);
const myVote = await screens.castGovernanceVote(PROPOSAL, me, "yes");

test("pacote: só entra post assinado com chave pública, e o verificador reapura o mesmo resultado", async () => {
  const unsigned = { id: "v_demo", proposalId: "prop_x", author: "vx_demo", choice: "no", ts: now - 100 };
  const other = { ...myVote, id: "v_other", proposalId: "outra" };
  const b = exp.buildDeliberationBundle({ proposal: PROPOSAL, votes: [myVote, unsigned, other], memberships: [mem, { author: "vx_fundador", ts: 1 }, { ...mem, id: "m_alheia", author: "vx_nao_votou" }], now });
  assert.equal(b.schemaVersion, "vox-deliberation-bundle-v0");
  assert.deepEqual(b.votes.map((v) => v.id), [myVote.id]);
  assert.deepEqual([b.omitted.votes, b.omitted.memberships], [1, 0]); // adesões de quem não votou nem entram
  assert.deepEqual(b.memberships.map((x) => x.id), ["mem_me"]);
  assert.deepEqual(b.omitted.details, [{ id: "v_demo", author: "vx_demo", reason: "sem_assinatura", kind: "vote" }]);
  assert.ok(b.votes[0].pubKey && b.memberships[0].pubKey);
  const r = verifyDeliberation(b);
  assert.deepEqual(r.counts, { yes: 1, no: 0, abstain: 0 });
});

test("pacote: fundador que votou com adesão sintética aparece em omitted com o motivo", () => {
  const vote = { ...myVote, author: "vx_fundador" };
  const b = exp.buildDeliberationBundle({ proposal: PROPOSAL, votes: [vote], memberships: [{ id: "founder_x", author: "vx_fundador", ts: 1 }], now });
  assert.deepEqual(b.omitted.details.filter((d) => d.kind === "membership"), [{ id: "founder_x", author: "vx_fundador", reason: "sem_assinatura", kind: "membership" }]);
  assert.equal(verifyDeliberation(b).counts.yes, 0); // o verificador conta como não membro: o pacote avisa em vez de esconder
});

test("recibo: texto legível, voto assinado inteiro e resumo estável", async () => {
  const r1 = await exp.buildVoteReceipt({ proposal: PROPOSAL, vote: myVote, tally: { state: "open" }, now });
  const r2 = await exp.buildVoteReceipt({ proposal: PROPOSAL, vote: { ...myVote }, tally: { state: "open" }, now: now + 1 });
  assert.match(r1.leitura, /Voto "Sim" na proposta "Praça nova"/);
  assert.equal(r1.voteSha256, r2.voteSha256);
  assert.match(r1.voteSha256, /^[0-9a-f]{64}$/);
  assert.equal(r1.vote.sig, myVote.sig);
  assert.equal(r1.informativo, true);
  assert.match(r1.verificacao, /winners/);
  const semData = await exp.buildVoteReceipt({ proposal: PROPOSAL, vote: { ...myVote, ts: "x" }, now });
  assert.match(semData.leitura, /data desconhecida/);
  const r3 = await exp.buildVoteReceipt({ proposal: PROPOSAL, vote: { ...myVote, choice: "no" }, now });
  assert.notEqual(r3.voteSha256, r1.voteSha256);
});

test("tela: os dois botões existem com voto próprio e baixam o arquivo certo", async () => {
  await screens.showProposal("c-exp", "prop_x");
  const bundleBtn = await waitUntil(() => doc.getElementById("btn-proposal-export-bundle"), 3000);
  assert.ok(bundleBtn);
  assert.ok(doc.getElementById("btn-proposal-export-receipt"));
  click(bundleBtn);
  click(bundleBtn); // duplo clique: trava, um só arquivo
  assert.ok(await waitUntil(() => saved.length >= 1, 3000));
  assert.ok(await waitUntil(() => toasts.some((t) => /Pacote baixado/.test(t.text)), 3000));
  assert.equal(saved.length, 1);
  assert.equal(saved[0].name, "vox-pacote-prop_x.json");
  const pkg = JSON.parse(await saved[0].text());
  assert.equal(pkg.proposal.id, "prop_x");
  assert.ok(pkg.votes.length >= 1);
  click(doc.getElementById("btn-proposal-export-receipt"));
  assert.ok(await waitUntil(() => saved.length >= 2, 3000));
  assert.equal(saved[1].name, "vox-recibo-prop_x.json");
  assert.equal(JSON.parse(await saved[1].text()).proposalId, "prop_x");
  assert.ok(await waitUntil(() => toasts.some((t) => /Recibo do seu voto baixado/.test(t.text)), 3000));
});

test("tela: falha ao carregar o módulo (sem internet) mostra mensagem em português simples e destrava o botão", async () => {
  await screens.showProposal("c-exp", "prop_x");
  const btn = doc.getElementById("btn-proposal-export-bundle");
  const orig = URL.createObjectURL;
  URL.createObjectURL = () => { throw new Error("Failed to fetch dynamically imported module"); };
  try {
    click(btn);
    assert.ok(await waitUntil(() => toasts.some((t) => /Sem internet este botão ainda não funciona/.test(t.text)), 3000));
    assert.doesNotMatch(toasts.at(-1).text, /Failed|module/);
    assert.equal(btn.disabled, false);
  } finally { URL.createObjectURL = orig; }
});
