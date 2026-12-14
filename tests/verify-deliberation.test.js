/**
 * @file Testes do verificador CLI independente da apuração (`scripts/verify-deliberation.mjs`, RS-05).
 * Prova independência de `client/`, conformidade com os casos da spec (`deliberacao-v0.md`),
 * invariância a permutação com semente fixa e reprovação a adulteração de 1 byte no recibo SHA-256.
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { canonicalJson, main, verifyDeliberation, verifyReceipt } from "../scripts/verify-deliberation.mjs";

const SCRIPT_PATH = fileURLToPath(new URL("../scripts/verify-deliberation.mjs", import.meta.url));
const BASE_PROPOSAL = { id: "P", communityId: "c1", createdAt: 1000, closesAt: 2000, minQuorum: 1 };
const sign = (item) => `ok:${item.author}:${item.id || "m"}:${item.choice || "mem"}:${item.ts}`;
const checkSig = (item) => item?.sig === sign(item);
const mem = (author, ts, sig) => { const m = { author, ts }; return { ...m, sig: sig ?? sign(m) }; };
const vote = (author, choice, ts, id, extra = {}) => {
  const v = { id, proposalId: "P", author, choice, ts, ...extra };
  return { ...v, sig: Object.hasOwn(extra, "sig") ? extra.sig : sign(v) };
};
const BASE_MEMBERS = [mem("A", 500), mem("B", 800), mem("C", 1000), mem("D", 1500), mem("G", 600), mem("H", 700)];

/** PRNG determinístico Mulberry32 para fuzz de permutação. */
function mulberry32(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test("RS-05 independência: verify-deliberation.mjs não importa nada de client/", () => {
  const src = fs.readFileSync(SCRIPT_PATH, "utf8");
  assert.doesNotMatch(src, /from\s+["'][^"']*client\//);
  assert.doesNotMatch(src, /import\s*\([^)]*client\//);
});

test("RS-05 spec: janela [createdAt, closesAt], desempate binário (ts, id), assinatura e proposal.state ignorado", () => {
  const r1 = verifyDeliberation({ proposal: BASE_PROPOSAL, votes: [vote("A", "yes", 1200, "B"), vote("A", "no", 1200, "a")], memberships: BASE_MEMBERS }, { now: 3000, verify: checkSig });
  assert.equal(r1.counts.no, 1);
  assert.equal(r1.state, "rejected");

  const r2 = verifyDeliberation({ proposal: BASE_PROPOSAL, votes: [vote("A", "yes", 2000, "v1"), vote("B", "yes", 2001, "v2"), vote("C", "yes", 999, "v3")], memberships: BASE_MEMBERS }, { now: 3000, verify: checkSig });
  assert.deepEqual(r2.counts, { yes: 1, no: 0, abstain: 0 });
  assert.deepEqual(r2.lateVotes.map((v) => v.id), ["v2"]);

  const r3 = verifyDeliberation({ proposal: { ...BASE_PROPOSAL, state: "merged" }, votes: [], memberships: BASE_MEMBERS }, { now: 3000, verify: checkSig });
  assert.equal(r3.state, "expired");
  assert.equal(r3.provisional, true);

  const r4 = verifyDeliberation({ proposal: { ...BASE_PROPOSAL, closesAt: 0 }, votes: [vote("A", "yes", 1500, "v1")], memberships: BASE_MEMBERS }, { now: 3000, verify: checkSig });
  assert.equal(r4.state, "invalid");
  assert.equal(r4.counts.yes, 0);
});

test("RS-05 quórum com abstenção e piso de votos decisivos ceil(minQuorum/2)", () => {
  const run = (minQuorum, votes) => verifyDeliberation({ proposal: { ...BASE_PROPOSAL, minQuorum }, votes, memberships: BASE_MEMBERS }, { now: 3000, verify: checkSig });
  assert.equal(run(2, [vote("A", "yes", 1500, "v1"), vote("B", "abstain", 1500, "v2")]).state, "merged");
  assert.equal(run(2, [vote("A", "abstain", 1500, "v1"), vote("B", "abstain", 1500, "v2")]).state, "expired");
  assert.equal(run(5, [vote("A", "abstain", 1500, "v1"), vote("B", "abstain", 1500, "v2"), vote("C", "abstain", 1500, "v3"), vote("G", "abstain", 1500, "v4"), vote("H", "yes", 1500, "v5")]).state, "expired");
  assert.equal(run(5, [vote("A", "abstain", 1500, "v1"), vote("B", "abstain", 1500, "v2"), vote("C", "yes", 1500, "v3"), vote("G", "yes", 1500, "v4"), vote("H", "yes", 1500, "v5")]).state, "merged");
});

test("RS-05 fuzz com semente fixa: permutações e duplicatas produzem contagem e estado idênticos", () => {
  const rng = mulberry32(0x52533035);
  const votes = [
    vote("A", "yes", 1200, "v1"), vote("A", "no", 1300, "v2"), vote("A", "no", 1300, "v2"),
    vote("B", "Sim", 1500, "v3"), vote("C", "abstenção", 1600, "v4"), vote("D", "yes", 1700, "v5"),
    vote("A", "yes", 2500, "v6"), vote("B", "no", 1600, "v7", { sig: "forjada" }),
  ];
  const base = verifyDeliberation({ proposal: { ...BASE_PROPOSAL, minQuorum: 2 }, votes, memberships: BASE_MEMBERS }, { now: 3000, verify: checkSig });
  for (let i = 0; i < 40; i++) {
    const shuffled = [...votes].sort(() => rng() - 0.5);
    const shuffledMem = [...BASE_MEMBERS].sort(() => rng() - 0.5);
    const cur = verifyDeliberation({ proposal: { ...BASE_PROPOSAL, minQuorum: 2 }, votes: shuffled, memberships: shuffledMem }, { now: 3000, verify: checkSig });
    assert.deepEqual(cur.counts, base.counts);
    assert.equal(cur.state, base.state);
    assert.equal(canonicalJson(cur.winners), canonicalJson(base.winners));
  }
});

test("RS-05 integridade SHA-256: recibo válido passa e adulterar 1 byte reprova", () => {
  const bundle = { proposal: BASE_PROPOSAL, votes: [vote("A", "yes", 1500, "v1"), vote("B", "no", 1600, "v2")], memberships: BASE_MEMBERS };
  const receipt = verifyDeliberation(bundle, { now: 3000, verify: checkSig });
  assert.equal(verifyReceipt(receipt, { verify: checkSig }).ok, true);

  const alteredResult = { ...receipt, counts: { ...receipt.counts, yes: 2 } };
  assert.equal(verifyReceipt(alteredResult, { verify: checkSig }).ok, false);

  const alteredLog = JSON.parse(JSON.stringify(receipt));
  alteredLog.bundle.votes[0].choice = "no";
  assert.equal(verifyReceipt(alteredLog, { verify: checkSig }).ok, false);
});

test("RS-05 CLI: exporta recibo em arquivo e --verify reprova arquivo adulterado", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vox-rs05-"));
  try {
    const bundlePath = path.join(dir, "bundle.json");
    const receiptPath = path.join(dir, "receipt.json");
    const tamperedPath = path.join(dir, "tampered.json");
    fs.writeFileSync(bundlePath, JSON.stringify({ proposal: BASE_PROPOSAL, votes: [vote("A", "yes", 1500, "v1")], memberships: BASE_MEMBERS }), "utf8");
    assert.equal(main([bundlePath, "--now", "3000", "--out", receiptPath]), 0);
    assert.equal(main(["--verify", receiptPath]), 0);
    const tampered = fs.readFileSync(receiptPath, "utf8").replace('"yes": 1', '"yes": 2');
    fs.writeFileSync(tamperedPath, tampered, "utf8");
    assert.equal(main(["--verify", tamperedPath]), 1);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});


// A-03: conferência criptográfica de assinatura, com paridade contra o código do app.
await import("./setup.js");
const appId = await import("../client/js/identity/index.js");
const { verifyPayload, computeRouteId, bytesToB64Url } = await import("../client/js/signed-verify.js");
const appSig = await import("../client/js/sig-format.js");
const sigs = await import("../scripts/deliberation-signatures.mjs");
const { runCli } = await import("../scripts/verify-deliberation.mjs");
const { webcrypto } = await import("node:crypto");

/** Conta de teste com chave própria; assina na forma v1 (sem `sigv`) ou v2, com o `canonicalString` do app. */
async function makeSigner() {
  const kp = await webcrypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const pubKey = await webcrypto.subtle.exportKey("jwk", kp.publicKey);
  const route = await computeRouteId(pubKey);
  const sign = async (fields, { v2 = true, as = route } = {}) => {
    const body = { ...fields, author: as, ...(v2 ? { sigv: 2 } : {}) };
    const raw = await webcrypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, kp.privateKey, new TextEncoder().encode(appSig.canonicalString(body)));
    return { ...body, pubKey, sig: bytesToB64Url(raw) };
  };
  return { route, pubKey, sign };
}
const both = async (item) => [await verifyPayload(item), await sigs.verifySignedItem(item)];

test("A-03 paridade: v1 com objeto aninhado, v2, personificação, sigv desconhecido e lixo na assinatura dão o mesmo que o app", async () => {
  const a = await makeSigner();
  const b = await makeSigner();
  const nested = { id: "p1", type: "post", ts: 1, photoTags: { zz: 1, a: 2 } };
  const v1 = await a.sign(nested, { v2: false });
  assert.deepEqual(await both(v1), [true, true]); // v1: chaves internas fora do texto assinado
  assert.deepEqual(await both({ ...v1, photoTags: { zz: 99, a: 2 } }), [true, true]);
  const v2 = await a.sign(nested);
  assert.deepEqual(await both(v2), [true, true]);
  assert.deepEqual(await both({ ...v2, photoTags: { zz: 99, a: 2 } }), [false, false]); // v2: em profundidade
  assert.deepEqual(await both(await a.sign({ id: "x", ts: 1 }, { as: b.route })), [false, false]); // chave de A, autor B
  const sig3 = await a.sign({ id: "x", ts: 1, sigv: 3 }, { v2: false });
  assert.deepEqual(await both(sig3), [false, false]); // sigv 3 refeito: recusa explícita
  assert.deepEqual(await both({ ...v2, sig: `${v2.sig}!!` }), [false, false]);
  assert.deepEqual(await both({ ...v2, sig: `${v2.sig}AAAA` }), [false, false]);
  assert.deepEqual(await both({ ...v2, sig: v2.sig.replace(/-/g, "+").replace(/_/g, "/") }), [true, true]);
});

test("A-03 paridade do texto canônico: corpus com __proto__, unicode, números e aninhados", () => {
  const corpus = [
    { a: 1, b: { y: 2, x: [1, { q: 1, p: 2 }] }, sigv: 2 },
    { a: 1, b: { y: 2, x: 3 } },
    JSON.parse('{"__proto__":{"a":1},"z":1,"sigv":2}'),
    JSON.parse('{"__proto__":{"a":1},"z":1}'),
    { txt: "ação ☃ \u0000 \"aspas\"", n: [0, -1.5, 1e21, 1e-7], nul: null, sigv: 2 },
  ];
  for (const obj of corpus) assert.equal(sigs.canonicalString(obj), appSig.canonicalString(obj));
});

/** Pacote mínimo assinado de ponta a ponta: proposta, adesão e voto. */
async function signedBundle(overrides = {}) {
  const u = await makeSigner();
  const proposal = await u.sign({ id: "P", type: "governance-proposal", communityId: "c1", createdAt: 1000, closesAt: 2000, minQuorum: 1, ts: 1000 });
  const mem = await u.sign({ id: "m1", type: "membership", communityId: "c1", ts: 500 });
  const vote = await u.sign({ id: "v1", type: "governance-vote", proposalId: "P", communityId: "c1", choice: "yes", ts: 1500 });
  return { u, bundle: { proposal, votes: [vote], memberships: [mem], ...overrides } };
}
const apurar = async (bundle) => verifyDeliberation(bundle, { now: 3000, verify: await sigs.buildSignatureVerifier(bundle), signatureMode: "ecdsa_p256", requireSignedProposal: true });

test("A-03 pacote íntegro conta; voto adulterado e assinatura só na forma não contam", async () => {
  const { bundle, u } = await signedBundle();
  assert.deepEqual((await apurar(bundle)).counts, { yes: 1, no: 0, abstain: 0 });
  assert.deepEqual((await apurar({ ...bundle, votes: [{ ...bundle.votes[0], choice: "no" }] })).counts, { yes: 0, no: 0, abstain: 0 });
  const fake = { id: "v3", type: "governance-vote", proposalId: "P", communityId: "c1", author: u.route, choice: "no", ts: 1700, sig: "x" };
  assert.deepEqual((await apurar({ ...bundle, votes: [fake] })).counts, { yes: 0, no: 0, abstain: 0 });
  assert.equal(verifyDeliberation({ ...bundle, votes: [fake] }, { now: 3000 }).counts.no, 1); // só a forma: o forjado vale
});

test("A-03 função do post: comentário de outra comunidade não vira adesão e outro tipo não vira voto", async () => {
  const { bundle, u } = await signedBundle();
  const comment = await u.sign({ id: "c9", type: "comment", communityId: "outra", ts: 400 });
  const foreignMem = await u.sign({ id: "m2", type: "membership", communityId: "outra", ts: 400 });
  assert.equal((await apurar({ ...bundle, memberships: [comment] })).counts.yes, 0);
  assert.equal((await apurar({ ...bundle, memberships: [foreignMem] })).counts.yes, 0);
  const poll = await u.sign({ id: "pa", type: "poll-answer", proposalId: "P", communityId: "c1", choice: "no", ts: 1600 });
  const asVote = await u.sign({ id: "v7", type: "governance-vote", proposalId: "P", communityId: "outra", choice: "no", ts: 1600 });
  assert.deepEqual((await apurar({ ...bundle, votes: [poll, asVote] })).counts, { yes: 0, no: 0, abstain: 0 });
  assert.equal((await apurar({ ...bundle, memberships: [bundle.votes[0]] })).counts.yes, 0); // voto posto como adesão
});

test("A-03 proposta autenticada: prazo ou quórum forjados deixam o recibo inválido", async () => {
  const { bundle } = await signedBundle();
  const forged = await apurar({ ...bundle, proposal: { ...bundle.proposal, closesAt: 9999, minQuorum: 5 } });
  assert.equal(forged.state, "invalid");
  assert.match(forged.reason, /proposta sem assinatura/);
  assert.equal(verifyReceipt(forged, { verify: await sigs.buildSignatureVerifier(forged.bundle), signatureMode: "ecdsa_p256", requireSignedProposal: true }).ok, true);
  assert.notEqual((await apurar(bundle)).state, "invalid");
});

test("A-03 CLI --signatures: pacote íntegro passa, adulteração muda o resultado e opções não confundem o arquivo", async () => {
  const { bundle } = await signedBundle();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vox-sig-"));
  const out = path.join(dir, "r.json");
  const write = (name, b) => { const f = path.join(dir, name); fs.writeFileSync(f, JSON.stringify(b)); return f; };
  assert.equal(await runCli(["--now", "3000", write("ok.json", bundle), "--signatures", "--out", out]), 0);
  const receipt = JSON.parse(fs.readFileSync(out, "utf8"));
  assert.equal(receipt.signatureMode, "ecdsa_p256");
  assert.deepEqual(receipt.counts, { yes: 1, no: 0, abstain: 0 });
  assert.equal(await runCli(["--verify", out, "--signatures"]), 0);
  await runCli([write("bad.json", { ...bundle, votes: [{ ...bundle.votes[0], choice: "no" }] }), "--now", "3000", "--signatures", "--out", out]);
  assert.deepEqual(JSON.parse(fs.readFileSync(out, "utf8")).counts, { yes: 0, no: 0, abstain: 0 });
});

test("A-03 item patológico não derruba o predicado", async () => {
  const { bundle, u } = await signedBundle();
  let deep = { v: 1 };
  for (let i = 0; i < 8000; i++) deep = { n: deep };
  const bad = { ...bundle.votes[0], sigv: 2, extra: deep };
  const verify = await sigs.buildSignatureVerifier({ ...bundle, votes: [bad] });
  assert.equal(verify(bad, "vote"), false);
  assert.equal(u.route.startsWith("vx_"), true);
});
