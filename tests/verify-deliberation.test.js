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
