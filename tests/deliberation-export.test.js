/**
 * @file Exportação da deliberação na tela da proposta (A-02): pacote assinado que o verificador aceita,
 * recibo do voto próprio e botões ligados, com conta e cache reais sobre um DOM de mentira.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { installFakeDom, mount, click, captureToasts } from "./helpers/cov-t6-dom.mjs";
import { waitUntil } from "./helpers/wait-until.js";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { verifyDeliberation } from "../scripts/verify-deliberation.mjs";
import { verifySignedItem } from "../scripts/deliberation-signatures.mjs";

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

/** Grava o arquivo baixado e roda o verificador de linha de comando com conferência real de assinatura. */
function cliVerify(text, extra = []) {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "vox-pacote-")), "pacote.json");
  fs.writeFileSync(file, text);
  const r = spawnSync(process.execPath, ["scripts/verify-deliberation.mjs", file, "--signatures", ...extra], { encoding: "utf8" });
  return { out: JSON.parse(r.stdout), err: r.stderr };
}
/** Clica no botão e devolve o texto do arquivo que a tela entregou. */
async function downloadVia(btnId, nth) {
  click(doc.getElementById(btnId));
  assert.ok(await waitUntil(() => saved.length > nth, 3000));
  return saved[nth].text();
}

const me = await account.getRouteId();
const now = Date.now();
const PROPOSAL = await account.signPayload({ id: "prop_x", type: "governance-proposal", communityId: "c-exp", title: "Praça nova", body: "Plantar", author: me, createdAt: now - 5000, ts: now - 5000, closesAt: now + 86400000, minQuorum: 1 });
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

test("pacote: adesão sintética do fundador aparece em omitted com o motivo próprio", () => {
  const vote = { ...myVote, author: "vx_fundador" };
  const b = exp.buildDeliberationBundle({ proposal: PROPOSAL, votes: [vote], memberships: [{ id: "founder_x", author: "vx_fundador", ts: 1 }], syntheticIds: ["founder_x"], now });
  assert.deepEqual(b.omitted.details.filter((d) => d.kind === "membership"), [{ id: "founder_x", author: "vx_fundador", reason: "adesao_sintetica_do_fundador", kind: "membership" }]);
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
  assert.equal(pkg.votes[0].pubKey.kty, "EC");
  assert.equal(Object.hasOwn(pkg.votes[0], "isLocalP2p"), false); // forma assinada, sem campos de tela
  const { out } = cliVerify(await saved[0].text());
  assert.equal(out.signatureMode, "ecdsa_p256");
  assert.equal(out.state, "open");
  assert.deepEqual(out.counts, { yes: 1, no: 0, abstain: 0 }); // o arquivo baixado confere de verdade
  click(doc.getElementById("btn-proposal-export-receipt"));
  assert.ok(await waitUntil(() => saved.length >= 2, 3000));
  assert.equal(saved[1].name, "vox-recibo-prop_x.json");
  const receipt = JSON.parse(await saved[1].text());
  assert.equal(receipt.proposalId, "prop_x");
  assert.equal(await verifySignedItem(receipt.vote), true); // o voto do recibo também confere
  assert.ok(await waitUntil(() => toasts.some((t) => /Recibo do seu voto baixado/.test(t.text)), 3000));
});

test("tela: erro ao carregar o módulo diz offline só quando está offline", async () => {
  await screens.showProposal("c-exp", "prop_x");
  const btn = doc.getElementById("btn-proposal-export-bundle");
  const origLoad = screens.exportModule.load;
  const onLine = Object.getOwnPropertyDescriptor(globalThis.navigator ?? {}, "onLine");
  screens.exportModule.load = () => Promise.reject(new TypeError("Failed to fetch dynamically imported module"));
  const setOnline = (v) => Object.defineProperty(globalThis.navigator, "onLine", { value: v, configurable: true });
  try {
    setOnline(false);
    click(btn);
    assert.ok(await waitUntil(() => toasts.some((t) => /Sem internet/.test(t.text)), 3000));
    assert.equal(btn.disabled, false);
    const antes = toasts.length;
    setOnline(true);
    click(btn);
    assert.ok(await waitUntil(() => toasts.length > antes, 3000));
    assert.doesNotMatch(toasts.at(-1).text, /Sem internet|Failed|module/);
    assert.match(toasts.at(-1).text, /Não consegui abrir o download/);
  } finally {
    screens.exportModule.load = origLoad;
    if (onLine) Object.defineProperty(globalThis.navigator, "onLine", onLine); else delete globalThis.navigator.onLine;
  }
});

test("tela: falha ao montar o arquivo, mesmo online, não culpa a internet", async () => {
  await screens.showProposal("c-exp", "prop_x");
  const btn = doc.getElementById("btn-proposal-export-bundle");
  const orig = URL.createObjectURL;
  URL.createObjectURL = () => { throw new Error("quota"); };
  try {
    click(btn);
    assert.ok(await waitUntil(() => toasts.some((t) => /Não deu para montar o arquivo/.test(t.text)), 3000));
    assert.doesNotMatch(toasts.at(-1).text, /internet|quota/);
    assert.equal(btn.disabled, false);
  } finally { URL.createObjectURL = orig; }
});

test("fluxo real: fundador sem adesão publicada aparece em omitted, no aviso e no verificador", async () => {
  const t0 = Date.now();
  await cache.saveLocalPost(await account.signPayload({ id: "c_c-fund", type: "community", communityId: "c-fund", owner: me, title: "Fundada", ts: t0 - 20000, createdAt: t0 - 20000 }));
  const prop = await account.signPayload({ id: "prop_f", type: "governance-proposal", communityId: "c-fund", title: "Do fundador", body: "x", author: me, createdAt: t0 - 5000, ts: t0 - 5000, closesAt: t0 + 86400000, minQuorum: 1 });
  await cache.saveLocalPost(prop);
  await screens.castGovernanceVote(prop, me, "yes");
  await screens.showProposal("c-fund", "prop_f");
  assert.ok(await waitUntil(() => doc.getElementById("btn-proposal-export-bundle"), 3000));
  const n = saved.length;
  const pkg = JSON.parse(await downloadVia("btn-proposal-export-bundle", n));
  assert.deepEqual(pkg.omitted.details.map((d) => [d.kind, d.reason]), [["membership", "adesao_sintetica_do_fundador"]]);
  assert.ok(await waitUntil(() => toasts.some((t) => /sem assinatura ficaram de fora/.test(t.text)), 3000));
  const { out, err } = cliVerify(JSON.stringify(pkg));
  assert.equal(out.counts.yes, 0); // fora do app o voto do fundador não conta: o arquivo diz por quê
  assert.match(err, /1/);
});

test("determinismo: dois downloads da mesma votação encerrada dão o mesmo resultHash", async () => {
  const t0 = Date.now();
  const prop = await account.signPayload({ id: "prop_d", type: "governance-proposal", communityId: "c-exp", title: "Encerrada", body: "x", author: me, createdAt: t0 - 9000, ts: t0 - 9000, closesAt: t0 - 1000, minQuorum: 1 });
  await cache.saveLocalPost(prop);
  await cache.saveLocalPost(await account.signPayload({ id: "vote_d_1", type: "governance-vote", communityId: "c-exp", proposalId: "prop_d", choice: "yes", author: me, ts: t0 - 4000 }));
  await screens.showProposal("c-exp", "prop_d");
  assert.ok(await waitUntil(() => doc.getElementById("btn-proposal-export-bundle"), 3000));
  const n = saved.length;
  const first = await downloadVia("btn-proposal-export-bundle", n);
  await waitUntil(() => Date.now() > JSON.parse(first).exportedAt, 1000); // o relógio avança entre os dois downloads
  const second = await downloadVia("btn-proposal-export-bundle", n + 1);
  assert.notEqual(JSON.parse(first).exportedAt, JSON.parse(second).exportedAt);
  const a = cliVerify(first).out;
  const b = cliVerify(second).out;
  assert.equal(a.counts.yes, 1);
  assert.equal(a.state, "merged");
  assert.equal(a.resultHash, b.resultHash);
  assert.equal(a.logHash, b.logHash);
});
