/**
 * Guardiões: os limites exatos das regras de data, de quem conta e do que ainda falta revogar. Cada caso fica na fronteira, onde trocar
 * `>` por `>=` ou inverter uma condição muda o resultado.
 */
import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import "./setup.js";
import * as guardians from "../client/js/identity/guardians.js";

const NOW = 1_800_000_000_000;
const LIMIT = guardians.FUTURE_LIMIT_MS;
const ME = "vx_dona";
const MAP = `vox-guardians-v1:${ME}`;
const MEMORY = "vox-guardian-memory-v1";
const read = () => JSON.parse(localStorage.getItem(MAP));
const put = (map) => localStorage.setItem(MAP, JSON.stringify(map));
const row = (routeId, extra = {}) => ({ routeId, x: 1, sentAt: 1, heldAt: null, ...extra });
const split = (rows, extra = {}) => ({ splitId: "atual", m: 2, n: rows.length, guardians: rows, ...extra });
const receipt = (author, extra = {}) => ({ author, splitId: "atual", x: 1, released: false, heldAt: NOW, others: [], ...extra });
const share = (splitId, createdAt, extra = {}) => ({ type: guardians.SHARE_TYPE, author: ME, to: "vx_g", splitId, x: 1, createdAt, ...extra });
const pair = (to, splitId) => ({ to, splitId });
const heldId = async (me = "vx_g") => (await guardians.openHeldShare(ME, me))?.splitId ?? null;
beforeEach(() => localStorage.clear());

test("próxima data: exatamente 7 dias à frente ainda é normal, e recibos a exatamente 7 dias ainda provam", () => {
  put({ lastSentAt: NOW + LIMIT });
  assert.equal(guardians.nextSplitTime(ME, NOW), NOW + LIMIT + 1);
  put({ lastSentAt: NOW + LIMIT + 1 });
  assert.equal(guardians.nextSplitTime(ME, NOW), NOW);
  const far = NOW + 100 * LIMIT;
  put({ lastSentAt: far, seenAt: far - LIMIT });
  assert.equal(guardians.nextSplitTime(ME, NOW), far + 1);
  put({ lastSentAt: far, seenAt: far - LIMIT - 1 });
  assert.equal(guardians.nextSplitTime(ME, NOW), NOW);
});

test("datas inválidas no mapa valem como nenhuma data", () => {
  put({ lastSentAt: "2030", seenAt: -5 });
  assert.equal(guardians.nextSplitTime(ME, NOW), NOW);
  put({ lastSentAt: -5 });
  assert.equal(guardians.nextSplitTime(ME, -10), 1);
});

test("revogações por mandar: registros estragados são ignorados", () => {
  put({ past: [null, "x", { to: "vx_a" }, { splitId: "s" }, { to: "vx_a", splitId: 7 }, { to: "vx_a", splitId: "" }, { to: "vx_a", splitId: "s".repeat(65) }, pair("vx_a", "s".repeat(64))] });
  assert.deepEqual(guardians.dueRevocations(ME), [pair("vx_a", "s".repeat(64))]);
  put({ past: "x" });
  assert.deepEqual(guardians.dueRevocations(ME), []);
});

test("quem está na lista só é revogado se confirmou e a versão dele sabe lidar; quem saiu, com o mínimo exato", () => {
  const past = [pair("vx_a", "velha"), pair("vx_b", "velha"), pair("vx_c", "velha"), pair("vx_fora", "velha")];
  const rows = (b) => [row("vx_a", { heldAt: 1, modern: true }), row("vx_b", b), row("vx_c", { modern: true })];
  put(split(rows({}), { past }));
  assert.deepEqual(guardians.dueRevocations(ME).map((p) => p.to), ["vx_a"], "só 1 de 2 confirmou");
  put(split(rows({ heldAt: 1 }), { past }));
  assert.deepEqual(guardians.dueRevocations(ME).map((p) => p.to), ["vx_a", "vx_fora"], "2 de 2; B é da v7.181");
});

test("revogações enviadas têm teto de 64, das mais novas; a pendente nunca sai da lista", () => {
  const sent = Array.from({ length: 64 }, (_, i) => ({ ...pair("vx_a", `s${i}`), sent: true }));
  put({ past: [pair("vx_a", "pendente"), ...sent.slice(0, 63), pair("vx_a", "s63")] });
  assert.equal(guardians.markRevocationSent(ME, pair("vx_a", "s63")), true);
  assert.equal(read().past.length, 65, "64 enviadas cabem");
  put({ past: [...read().past, pair("vx_a", "s64")] });
  guardians.markRevocationSent(ME, pair("vx_a", "s64"));
  assert.deepEqual([read().past.length, read().past[0], read().past[1].splitId], [65, pair("vx_a", "pendente"), "s1"]);
  assert.deepEqual(guardians.dueRevocations(ME), [pair("vx_a", "pendente")]);
});

test("a tela separa quem falta responder, quem guarda a anterior, quem guarda outra e quem saiu", () => {
  const rows = [
    row("vx_ok", { heldAt: 1, other: null }), row("vx_soltou", { released: true }), row("vx_espera"),
    row("vx_antes", { other: "velha" }), row("vx_feita_aqui", { other: "minha" }), row("vx_fora_daqui", { other: "estranha" }),
  ];
  put(split(rows, { mine: ["minha"], past: [pair("vx_saiu", "velha"), pair("vx_ok", "velha"), { ...pair("vx_avisado", "velha"), sent: true }] }));
  assert.deepEqual(guardians.describeOwnerSplit(ME), {
    waiting: ["vx_espera"], outdated: ["vx_antes", "vx_feita_aqui"], elsewhere: ["vx_fora_daqui"], leaving: ["vx_saiu"],
  });
});

test("recibo de quem saiu: soltou tira da lista; guarda uma divisão feita aqui volta a ser revogado, com as outras que conhece", () => {
  const past = [pair("vx_fora", "velha"), pair("vx_a", "velha")];
  const base = split([row("vx_a")], { mine: ["velha", "atual"], past });
  put(base);
  guardians.applyReceipt(ME, receipt("vx_fora", { splitId: "velha", released: true }));
  assert.deepEqual(read().past, [pair("vx_a", "velha")]);
  guardians.applyReceipt(ME, receipt("vx_a", { splitId: "velha", released: true }));
  assert.deepEqual(read().past, [pair("vx_a", "velha")], "quem está na lista não perde a revogação por isso");
  put(base);
  guardians.applyReceipt(ME, receipt("vx_fora", { splitId: "de_outro_aparelho", others: ["z"] }));
  assert.deepEqual(read().past, past, "divisão que não é daqui não é da conta deste aparelho");
  guardians.applyReceipt(ME, receipt("vx_fora", { splitId: "velha", others: ["z", "atual", 5] }));
  assert.deepEqual(read().past, [pair("vx_a", "velha"), pair("vx_fora", "z"), pair("vx_fora", "velha")]);
});

test("recibo de quem está na lista: as outras divisões só viram revogação se ele guarda a atual", () => {
  put(split([row("vx_a")], { past: [] }));
  guardians.applyReceipt(ME, receipt("vx_a", { splitId: "outra", others: ["z"] }));
  assert.deepEqual(read().past, []);
  guardians.applyReceipt(ME, receipt("vx_a", { heldAt: NOW + 1, others: ["z"] }));
  assert.deepEqual(read().past, [pair("vx_a", "z")]);
});

test("um guardião não enche a lista da dona: no máximo 64 pares por conta própria", () => {
  const many = (n) => Array.from({ length: n }, (_, i) => pair("vx_a", `s${i}`));
  for (const [count, grows] of [[63, true], [64, false]]) {
    put(split([row("vx_a")], { past: [...many(count), pair("vx_b", "s")] }));
    guardians.applyReceipt(ME, receipt("vx_a", { others: ["nova"] }));
    assert.equal(read().past.some((p) => p.splitId === "nova"), grows);
  }
});

test("recibo: pedaço de número trocado não conta, e com a mesma data a confirmação vale", () => {
  put(split([row("vx_a", { otherAt: NOW })]));
  assert.equal(guardians.applyReceipt(ME, receipt("vx_a", { x: 2 })), false);
  assert.equal(guardians.applyReceipt(ME, receipt("vx_a", { heldAt: NOW - 1 })), false);
  assert.equal(guardians.countConfirmed(ME).confirmed, 0);
  assert.equal(guardians.applyReceipt(ME, receipt("vx_a")), true);
  assert.equal(guardians.countConfirmed(ME).confirmed, 1);
});

test("recibo de outra divisão: com a mesma data não desfaz; se soltou a outra, não a guarda", () => {
  put(split([row("vx_a", { heldAt: NOW, confirmedAt: NOW })]));
  assert.equal(guardians.applyReceipt(ME, receipt("vx_a", { splitId: "outra" })), false);
  assert.equal(guardians.applyReceipt(ME, receipt("vx_a", { splitId: "outra", released: true, heldAt: NOW + 1 })), true);
  assert.equal(read().guardians[0].other, null);
  assert.equal(guardians.applyReceipt(ME, receipt("vx_a", { splitId: "outra", heldAt: NOW + 2 })), true);
  assert.equal(read().guardians[0].other, "outra");
});

test("tirar todos a partir de um mapa da v7.181 lembra que a divisão era daqui", () => {
  put(split([row("vx_a")]));
  guardians.clearOwnerSplit(ME);
  assert.deepEqual([read().mine, read().past], [["atual"], [pair("vx_a", "atual")]]);
  guardians.clearOwnerSplit(ME);
  assert.deepEqual(read().mine, ["atual"], "sem divisão ativa nada muda");
});

test("quem guarda: exatamente 7 dias à frente ainda é normal, e a mesma data não troca", async () => {
  await guardians.storeHeldShare(share("s1", NOW), "vx_g", NOW);
  assert.equal(await guardians.storeHeldShare(share("s2", NOW), "vx_g", NOW), false, "mesma data");
  assert.equal(await guardians.storeHeldShare(share("s3", NOW + LIMIT + 1), "vx_g", NOW), false);
  assert.equal(await guardians.storeHeldShare(share("s4", NOW + LIMIT), "vx_g", NOW), true);
  assert.equal(await heldId(), "s4");
});

test("quem parou de guardar: uma escolha da mesma data não volta, uma mais nova sim", async () => {
  await guardians.storeHeldShare(share("s1", NOW), "vx_g", NOW);
  assert.deepEqual(await guardians.dropHeldShare(ME, "", { me: "vx_g" }), { splitId: "s1", x: 1 });
  assert.equal(await guardians.storeHeldShare(share("s2", NOW), "vx_g", NOW), false);
  assert.equal(await guardians.storeHeldShare(share("s3", NOW + 1), "vx_g", NOW), true);
});

test("repetição do pedaço guardado não vira 'outra divisão': a revogação dele o apaga", async () => {
  await guardians.storeHeldShare(share("s1", NOW), "vx_g", NOW);
  assert.equal(await guardians.storeHeldShare(share("s1", NOW), "vx_g", NOW), true);
  assert.equal(await guardians.storeHeldShare(share("s1", NOW - 1, { x: 2 }), "vx_g", NOW), false, "mesma divisão, outro número");
  assert.deepEqual((await guardians.nextReceipt(ME, "vx_g", NOW)).others, []);
  assert.deepEqual(await guardians.dropHeldShare(ME, "s1", { me: "vx_g" }), { splitId: "s1", x: 1 });
  assert.equal(await heldId(), null);
});

test("pedaço trocado passa a ser 'outra divisão', e revogado não volta a ser", async () => {
  await guardians.storeHeldShare(share("s1", NOW), "vx_g", NOW);
  await guardians.storeHeldShare(share("s2", NOW + 1), "vx_g", NOW);
  assert.deepEqual((await guardians.nextReceipt(ME, "vx_g", NOW)).others, ["s1"]);
  await guardians.dropHeldShare(ME, "s1", { me: "vx_g" });
  assert.equal(await guardians.storeHeldShare(share("s1", NOW), "vx_g", NOW), false);
  assert.deepEqual((await guardians.nextReceipt(ME, "vx_g", NOW)).others, []);
});

test("memória estragada vale como nenhuma, e a de outra conta não se mistura", async () => {
  localStorage.setItem(MEMORY, JSON.stringify({ "vx_g|vx_dona": { owner: ME, to: "vx_outra", revoked: ["s1"] }, x: 5 }));
  assert.equal(await guardians.storeHeldShare(share("s1", NOW), "vx_g", NOW), true);
  assert.equal(await guardians.storeHeldShare(share("s1", NOW, { to: "vx_h", x: 2 }), "vx_h", NOW), true);
  assert.deepEqual([(await guardians.openHeldShare(ME, "vx_g")).x, (await guardians.openHeldShare(ME, "vx_h")).x], [1, 2]);
  assert.equal((await guardians.openHeldShare(ME, "vx_terceira")).splitId, "s1", "sem pedaço próprio, vale o de outra conta");
  assert.equal(await guardians.openHeldShare("vx_ninguem", "vx_g"), null);
});

for (const key of [MEMORY, guardians.HELD_STORAGE]) {
  test(`sem espaço em ${key}: o pedaço novo é recusado e o antigo continua inteiro`, async () => {
    await guardians.storeHeldShare(share("s1", NOW), "vx_g", NOW);
    const before = [localStorage.getItem(MEMORY), localStorage.getItem(guardians.HELD_STORAGE)];
    const { setItem } = localStorage;
    localStorage.setItem = function (name, value) {
      if (name === key) throw new Error("cheio");
      return setItem.call(this, name, value);
    };
    try {
      assert.equal(await guardians.storeHeldShare(share("s2", NOW + 1), "vx_g", NOW), false);
    } finally {
      localStorage.setItem = setItem;
    }
    assert.equal(await heldId(), "s1");
    assert.equal(localStorage.getItem(guardians.HELD_STORAGE), before[1]);
    assert.deepEqual(JSON.parse(localStorage.getItem(MEMORY) || "{}"), JSON.parse(before[0] || "{}"));
  });
}

/** Roda `work` num navegador em que só cabem mais `free` caracteres, ou em que `denied` nunca grava. */
async function withQuota({ free = Infinity, denied = "" }, work) {
  const { setItem } = localStorage;
  const size = (key) => (localStorage.getItem(key) === null ? 0 : key.length + localStorage.getItem(key).length);
  const used = () => size(MEMORY) + size(guardians.HELD_STORAGE);
  const cap = used() + free;
  localStorage.setItem = function (key, value) {
    if (key === denied || used() - size(key) + key.length + String(value).length > cap) throw new Error("cheio");
    return setItem.call(this, key, value);
  };
  try {
    return await work();
  } finally {
    localStorage.setItem = setItem;
  }
}

for (const [name, splitId] of [["parar de guardar", ""], ["a revogação", "s1"]]) {
  test(`aparelho sem nenhum espaço: ${name} apaga o pedaço e ainda lembra que ele não volta`, async () => {
    await guardians.storeHeldShare(share("s1", NOW), "vx_g", NOW);
    const dropped = await withQuota({ free: 0 }, () => guardians.dropHeldShare(ME, splitId, { me: "vx_g" }));
    assert.deepEqual(dropped, { splitId: "s1", x: 1 });
    assert.equal(await heldId(), null);
    assert.equal(await guardians.storeHeldShare(share("s1", NOW), "vx_g", NOW), false);
  });

  test(`a memória não grava: ${name} apaga o pedaço mesmo assim`, async () => {
    await guardians.storeHeldShare(share("s1", NOW), "vx_g", NOW);
    const dropped = await withQuota({ denied: MEMORY }, () => guardians.dropHeldShare(ME, splitId, { me: "vx_g" }));
    assert.deepEqual(dropped, { splitId: "s1", x: 1 });
    assert.equal(await heldId(), null);
  });

  test(`a guarda não grava: ${name} não diz que apagou`, async () => {
    await guardians.storeHeldShare(share("s1", NOW), "vx_g", NOW);
    const dropped = await withQuota({ denied: guardians.HELD_STORAGE }, () => guardians.dropHeldShare(ME, splitId, { me: "vx_g" }));
    assert.equal(dropped, null);
    assert.equal(await heldId(), "s1");
  });
}

test("aparelho sem nenhum espaço: a segunda conta também para de guardar, sem mexer no pedaço da primeira", async () => {
  await guardians.storeHeldShare(share("s1", NOW), "vx_g", NOW);
  await guardians.storeHeldShare(share("s1", NOW, { to: "vx_h", x: 2 }), "vx_h", NOW);
  assert.deepEqual(await withQuota({ free: 0 }, () => guardians.dropHeldShare(ME, "", { me: "vx_h" })), { splitId: "s1", x: 2 });
  assert.deepEqual((await guardians.listHeldBy("vx_h")).length, 0);
  assert.equal((await guardians.openHeldShare(ME, "vx_g")).x, 1);
});

test("a dona só conhece as próprias divisões depois de escolher aqui", () => {
  assert.equal(guardians.hasSplitHistory(ME), false);
  put(split([row("vx_a")]));
  assert.equal(guardians.hasSplitHistory(ME), true, "escolha da v7.181");
  guardians.clearOwnerSplit(ME);
  assert.equal(guardians.hasSplitHistory(ME), true, "depois de tirar todos");
});
