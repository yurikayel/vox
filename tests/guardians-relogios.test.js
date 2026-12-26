/**
 * Guardiões: casos nomeados de relógio errado, revogação atrasada, versões misturadas e gravação simultânea. A varredura de milhares de
 * combinações fica em `sorteio-guardioes.test.js`.
 */
import test, { afterEach } from "node:test";
import assert from "node:assert/strict";
import "./setup.js";
import * as guardians from "../client/js/identity/guardians.js";
import * as flow from "../client/js/app/guardians-flow.js";
import { resetDevice } from "./guardians-harness.js";
import {
  DAY, IDS, OWNER, T0, at, atGuardian, choose, deps, heldBy, removeCrowd, reset, settle,
} from "./helpers/guardians-mundo.mjs";

const realNow = Date.now;
afterEach(() => {
  Date.now = realNow;
});

test("saiu, voltou e recusou o pedaço novo: a revogação atrasada não a deixa sem nada", async () => {
  for (const ownerAhead of [0, 9]) {
    reset();
    const world = { day: 0, owner: 0, guardian: 0 };
    const back = IDS[2];
    const first = await choose(0, 0);
    await settle(world, first.sent);
    const second = await choose(1, 0, [IDS[0], IDS[1], "vx_g4"]);
    const late = [];
    at(1, 0);
    for (const env of second.sent) for (const reply of await atGuardian(env)) await flow.receiveGuardianDm({ from: reply.from }, reply.text, deps(OWNER, late));
    const revoke = late.filter((env) => env.to === back);
    assert.equal(revoke.length, 1, "quem saiu recebe a revogação quando o mínimo confirma");
    const third = await choose(2, ownerAhead);
    at(2, ownerAhead ? 0 : -9);
    const replies = [];
    for (const env of [...third.sent.filter((e) => e.to === back), ...revoke]) replies.push(...(await atGuardian(env)));
    assert.equal(await heldBy(back), first.splitId);
    assert.equal(replies.length, 2, "responde à recusa e à revogação que não pôde cumprir");
  }
});

test("tirar todos num aparelho novo da dona também leva a divisão que só o guardião conhece", async () => {
  for (const settled of [true, false]) {
    reset();
    const world = { day: 0, owner: 0, guardian: 0 };
    await settle(world, (await choose(0, 0)).sent);
    localStorage.removeItem(`vox-guardians-v1:${OWNER}`);
    const second = await choose(1, 0);
    if (settled) await settle({ ...world, day: 1 }, second.sent);
    at(2, 0);
    const out = settled ? [] : [...second.sent];
    await flow.removeAllGuardians(deps(OWNER, out));
    await settle({ ...world, day: 2 }, out);
    for (const id of IDS) assert.equal(await heldBy(id), null);
  }
});

test("revogação que não saiu fica pendente e é tentada de novo, sem repetir a que saiu", async () => {
  reset();
  const world = { day: 0, owner: 0, guardian: 0 };
  await settle(world, (await choose(0, 0)).sent);
  const second = await choose(1, 0, [IDS[0], IDS[1], "vx_g4"]);
  const noKey = (outbox) => ({ ...deps(OWNER, outbox), getDmPub: async (id) => (id === IDS[2] ? null : { kty: "EC" }) });
  const sent = [];
  at(1, 0);
  for (const env of second.sent) for (const reply of await atGuardian(env)) await flow.receiveGuardianDm({ from: reply.from }, reply.text, noKey(sent));
  assert.deepEqual(sent.map((env) => env.to).sort(), IDS.slice(0, 2));
  assert.deepEqual(guardians.describeOwnerSplit(OWNER).leaving, [IDS[2]], "a tela sabe que falta uma pessoa");
  const retry = [];
  await flow.retryRevocations(deps(OWNER, retry));
  await flow.retryRevocations(deps(OWNER, retry));
  assert.deepEqual(retry.map((env) => env.to), [IDS[2]]);
  assert.deepEqual(guardians.describeOwnerSplit(OWNER).leaving, []);
});

test("vinte trocas sem confirmação não fazem a dona esquecer quem ainda guarda a primeira", async () => {
  reset();
  const world = { day: 0, owner: 0, guardian: 0 };
  await settle(world, (await choose(0, 0)).sent);
  for (let day = 1; day <= 25; day++) await choose(day, 0, [IDS[0], IDS[1], "vx_g4"]);
  await removeCrowd("sem confirmação", 26);
});

test("data absurda é julgada uma vez: dias depois a troca continua valendo", async () => {
  reset();
  const first = await choose(0, 10);
  const world = { owner: 0, guardian: 0 };
  await settle({ ...world, day: 0 }, first.sent);
  const second = await choose(1, 0);
  await settle({ ...world, day: 5 }, second.sent);
  for (const id of IDS) assert.equal(await heldBy(id), second.splitId);
  assert.equal(guardians.countConfirmed(OWNER).confirmed, 3);
});

test("limite da data absurda: 6 dias à frente vale, 8 dias não toma o lugar de uma normal", async () => {
  for (const [ahead, wins] of [[6, true], [8, false]]) {
    reset();
    const world = { owner: ahead, guardian: 0, day: 1 };
    const first = await choose(0, 0);
    await settle({ ...world, owner: 0, day: 0 }, first.sent);
    const second = await choose(1, ahead);
    await settle(world, second.sent);
    assert.equal(await heldBy(IDS[0]), wins ? second.splitId : first.splitId);
    assert.equal(guardians.countConfirmed(OWNER).confirmed, wins ? 3 : 0);
    assert.equal(guardians.describeOwnerSplit(OWNER).outdated.length, wins ? 0 : 3, "a dona fica sabendo que eles seguem com a escolha anterior");
  }
});

test("um recibo sozinho com data muito à frente não empurra as próximas datas; o mínimo deles, sim", async () => {
  const far = T0 + 400 * DAY;
  for (const [count, pushed] of [[1, false], [2, true]]) {
    reset();
    const { splitId } = await choose(0, 400);
    at(0, 0);
    for (const [i, id] of IDS.slice(0, count).entries()) guardians.applyReceipt(OWNER, { author: id, splitId, x: i + 1, heldAt: far });
    assert.equal(guardians.nextSplitTime(OWNER, T0), pushed ? far + 1 : T0);
  }
});

test("confirmação com data à frente não esconde o recibo de que o guardião voltou ao pedaço antigo", async () => {
  reset();
  const { splitId } = await choose(0, 0);
  at(0, 0);
  guardians.applyReceipt(OWNER, { author: IDS[0], splitId, x: 1, heldAt: T0 + 10 * DAY });
  at(1, 0);
  guardians.applyReceipt(OWNER, { author: IDS[0], splitId: "antiga", x: 1, heldAt: T0 + DAY });
  assert.equal(guardians.countConfirmed(OWNER).confirmed, 0);
});

test("três donas que chegam juntas ficam as três guardadas", async () => {
  reset();
  Date.now = realNow;
  const share = (author) => ({ type: guardians.SHARE_TYPE, author, to: "vx_a", splitId: `s_${author}`, x: 1, createdAt: Date.now() });
  const stored = await Promise.all(["vx_1", "vx_2", "vx_3"].map((author) => guardians.storeHeldShare(share(author), "vx_a")));
  assert.deepEqual(stored, [true, true, true]);
  assert.deepEqual(guardians.listHeld().map((h) => h.owner).sort(), ["vx_1", "vx_2", "vx_3"]);
});

test("aba antiga que regrava os pedaços não apaga a lembrança das revogações nem o pedaço da segunda conta", async () => {
  reset();
  Date.now = realNow;
  const share = (to, splitId, createdAt) => ({ type: guardians.SHARE_TYPE, author: OWNER, to, splitId, x: 1, createdAt });
  await guardians.storeHeldShare(share("vx_a", "s1", 1000), "vx_a");
  await guardians.storeHeldShare(share("vx_b", "s1", 1000), "vx_b");
  await guardians.dropHeldShare(OWNER, "s9", { me: "vx_a" });
  const held = JSON.parse(localStorage.getItem(guardians.HELD_STORAGE));
  const known = Object.entries(held).filter(([id, e]) => e.owner === id);
  localStorage.setItem(guardians.HELD_STORAGE, JSON.stringify(Object.fromEntries(known)));
  assert.equal((await guardians.openHeldShare(OWNER, "vx_b"))?.to, "vx_b");
  assert.equal(await guardians.storeHeldShare(share("vx_a", "s9", 9000), "vx_a"), false, "a revogação continua lembrada");
});

test("a última escolha foi feita na v7.181: quem sai depois da atualização perde o pedaço, e tirar todos também o alcança", async () => {
  const others = ["vx_n1", "vx_n2", "vx_n3"];
  for (const leave of ["trocar", "tirar todos"]) {
    reset();
    others.forEach(resetDevice);
    const first = await choose(0, 0);
    for (const env of first.sent) await atGuardian(env);
    localStorage.clear();
    const second = await choose(1, 0);
    for (const env of second.sent) await atGuardian(env);
    const key = `vox-guardians-v1:${OWNER}`;
    const { splitId, m, n, guardians: rows } = JSON.parse(localStorage.getItem(key));
    localStorage.setItem(key, JSON.stringify({ splitId, m, n, guardians: rows }));
    const world = { day: 2, owner: 0, guardian: 0, old: [] };
    if (leave === "trocar") await settle(world, (await choose(2, 0, others)).sent);
    else await removeCrowd(leave, 2);
    for (const id of IDS) assert.equal(await heldBy(id), null, `${leave}: ${id} ainda guarda`);
  }
});
