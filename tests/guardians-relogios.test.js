/**
 * Guardiões: nenhuma combinação de relógio errado, ordem de chegada e demora na entrega deixa um guardião sem pedaço, e a dona nunca
 * vê como confirmado o que não está guardado. "Tirar todos" é a única forma de ficar sem nada. O transporte e as assinaturas são
 * simulados para percorrer milhares de casos; a cifra da guarda é a de verdade.
 */
import test, { afterEach } from "node:test";
import assert from "node:assert/strict";
import "./setup.js";
import * as guardians from "../client/js/identity/guardians.js";
import * as flow from "../client/js/app/guardians-flow.js";
import { makeDeps, onDevice, resetDevice } from "./guardians-harness.js";
import { receiveAsV7181 } from "./helpers/guardians-v7181.mjs";

const DAY = 86_400_000;
const T0 = 1_800_000_000_000;
const CLOCKS = [-10, -3, 0, 3, 6, 8, 10];
const WAITS = [0, 1, 4, 11];
const OWNER = "vx_dona";
const IDS = ["vx_g1", "vx_g2", "vx_g3"];
const CROWD = [...IDS, "vx_g4"];
const realNow = Date.now;
afterEach(() => {
  Date.now = realNow;
});

/** Todas as combinações de um valor de cada lista. */
const combine = (...lists) => lists.reduce((rows, list) => rows.flatMap((row) => list.map((v) => [...row, v])), [[]]);

const bodyOf = (env) => guardians.parseGuardianDm(env.text);
const ofType = (list, type) => list.filter((env) => bodyOf(env).type === type);
const at = (day, clock) => (Date.now = () => T0 + (day + clock) * DAY);

const deps = (me, outbox) =>
  makeDeps(me, outbox, {
    sign: async (body) => ({ ...body, author: me, sig: "s", pubKey: "p" }),
    verify: async () => true,
    openSecret: async () => ({ secret: new Uint8Array(16).fill(7), kind: "semente" }),
  });

function reset() {
  localStorage.clear();
  CROWD.forEach(resetDevice);
}

async function choose(day, clock, chosen = IDS) {
  at(day, clock);
  const sent = [];
  const res = await flow.sendGuardianShares({ guardians: chosen, m: 2 }, deps(OWNER, sent));
  return { splitId: res.splitId, sent };
}

const sign = (author, body) => ({ from: author, to: body.to, text: guardians.serializeGuardianDm({ ...body, author, sig: "s", pubKey: "p" }) });

/** Entrega uma mensagem no aparelho do guardião, na versão dele, e devolve o que ele responde. */
async function atGuardian(env, old = []) {
  const replies = [];
  await onDevice(env.to, async () => {
    if (!old.includes(env.to)) return flow.receiveGuardianDm({ from: OWNER }, env.text, deps(env.to, replies));
    const receipt = await receiveAsV7181(bodyOf(env), env.to);
    if (receipt) replies.push(sign(env.to, receipt));
  });
  return replies;
}

/** Leva ao guardião, e os recibos à dona, e o que ela responder ao guardião, até ninguém ter mais o que dizer. */
async function settle(world, messages) {
  let pending = messages;
  while (pending.length) {
    const replies = [];
    for (const env of pending) {
      at(world.day, world.guardian);
      replies.push(...(await atGuardian(env, world.old)));
    }
    at(world.day, world.owner);
    pending = [];
    for (const env of replies) await flow.receiveGuardianDm({ from: env.from }, env.text, deps(OWNER, pending));
  }
}

const heldBy = async (id) => (await onDevice(id, () => guardians.listHeld()))[0]?.splitId ?? null;

/** Todo mundo tem um dos pedaços vivos, e a tela não conta mais gente do que guarda o atual. */
async function check(label, splits) {
  const held = [];
  for (const id of IDS) held.push(await heldBy(id));
  assert.ok(held.every((id) => splits.includes(id)), `${label}: ${held.map((id) => splits.indexOf(id))}`);
  const real = held.filter((id) => id === guardians.getOwnerSplit(OWNER).splitId).length;
  assert.ok(guardians.countConfirmed(OWNER).confirmed <= real, `${label}: a tela conta mais do que há`);
}

/** Em que ordem o primeiro e o segundo pedaço chegam; `[]` é entrega que ainda não aconteceu. */
const ARRIVALS = [
  { early: ["first"], late: ["second"] },
  { early: ["first"], late: ["second", "first"] },
  { early: [], late: ["second", "first"] },
  { early: ["first"], late: [] },
];

async function runSwap(world, wait, arrival) {
  reset();
  const label = `dona ${world.before}→${world.owner}, guardião ${world.guardian}, ${wait} dias, ${JSON.stringify(arrival)}`;
  const round = { first: await choose(0, world.before) };
  world.day = 0;
  for (const name of arrival.early) await settle({ ...world, owner: world.before }, round[name].sent);
  round.second = await choose(1, world.owner);
  const splits = [round.first.splitId, round.second.splitId];
  await settle({ ...world, day: 1 }, ofType(round.second.sent, guardians.REVOKE_TYPE));
  for (const name of arrival.late) {
    await settle({ ...world, day: 1 + wait }, ofType(round[name].sent, guardians.SHARE_TYPE));
    await check(label, splits);
  }
  if (!arrival.late.length) await check(label, splits);
  await removeAll({ ...world, day: 2 + wait }, label);
}

async function removeAll(world, label) {
  at(world.day, world.owner);
  const out = [];
  await flow.removeAllGuardians(deps(OWNER, out));
  await settle(world, out);
  for (const id of IDS) assert.equal(await heldBy(id), null, `${label}: tirar todos é imediato`);
}

for (const guardian of CLOCKS) {
  test(`guardião com relógio em ${guardian} dias: em qualquer troca ele fica com o pedaço novo ou com o antigo`, async () => {
    for (const [before, owner, wait, arrival] of combine(CLOCKS, CLOCKS, WAITS, ARRIVALS))
      await runSwap({ before, owner, guardian }, wait, arrival);
  });
}

/** Sorteio repetível, para uma falha poder ser refeita pelo número. */
function randomFrom(seed) {
  let state = seed;
  return (n) => {
    state = (Math.imul(state, 1103515245) + 12345) >>> 0;
    return (state >>> 8) % n;
  };
}

/** Três pessoas sorteadas entre quatro: a cada troca alguém pode sair, e depois voltar. */
const pickThree = (pick) => CROWD.toSpliced(pick(CROWD.length), 1);

/** Uma troca com relógio qualquer, ou a entrega fora de ordem, repetida ou perdida de algo que já saiu. */
async function randomStep({ pick, day, traffic, rounds, got, clocks = CLOCKS, old = [] }) {
  const [ownerClock, guardianClock] = [clocks[pick(clocks.length)], clocks[pick(clocks.length)]];
  if (pick(4) === 0) {
    const chosen = pickThree(pick);
    const round = await choose(day, ownerClock, chosen);
    rounds.push({ splitId: round.splitId, chosen });
    traffic.push(...round.sent);
    return;
  }
  const env = traffic[pick(traffic.length)];
  at(day, guardianClock);
  const replies = await atGuardian(env, old);
  if (bodyOf(env).type === guardians.SHARE_TYPE) got.add(`${env.to}|${bodyOf(env).splitId}`);
  at(day, ownerClock);
  for (const reply of replies) await flow.receiveGuardianDm({ from: reply.from }, reply.text, deps(OWNER, traffic));
}

/** Desde qual troca a pessoa está na lista sem interrupção, ou infinito se está fora. */
function memberSince(rounds, id) {
  const lastOut = rounds.findLastIndex((r) => !r.chosen.includes(id));
  return lastOut === rounds.length - 1 ? Infinity : lastOut + 1;
}

/**
 * Quem está na lista e já teve um pedaço desde que entrou continua com algum (quem saiu e voltou só conta quando recebe o da volta), e a
 * tela não conta mais gente do que guarda o atual. Limite conhecido: na v7.181, quem saiu e voltou ainda obedece à revogação que já
 * estava a caminho; por isso, naquela versão, só se cobra de quem nunca saiu.
 */
async function checkCrowd(run, label) {
  let real = 0;
  for (const id of CROWD) {
    const held = await heldBy(id);
    const since = memberSince(run.rounds, id);
    if (held === run.rounds.at(-1).splitId) real++;
    const got = run.rounds.slice(since).some((r) => run.got.has(`${id}|${r.splitId}`));
    const oldAndBack = since > 0 && run.old?.includes(id);
    assert.ok(held || since === Infinity || !got || oldAndBack, `${label}: ${id} está na lista e ficou sem nada`);
  }
  assert.ok(guardians.countConfirmed(OWNER).confirmed <= real, `${label}: a tela conta mais do que há`);
}

async function randomRun(seed, steps, opts = {}) {
  reset();
  const first = await choose(0, 0);
  const run = { ...opts, pick: randomFrom(seed), traffic: [...first.sent], rounds: [{ splitId: first.splitId, chosen: IDS }], got: new Set(IDS.map((id) => `${id}|${first.splitId}`)) };
  await settle({ day: 0, owner: 0, guardian: 0, old: opts.old }, first.sent);
  for (let day = 1; day <= steps; day++) {
    await randomStep({ ...run, day });
    await checkCrowd(run, `sorteio ${seed}, dia ${day}`);
  }
  return run;
}

/** Tira todos e entrega o que saiu (também o que ainda estava na caixa); no fim ninguém guarda nada. */
async function removeCrowd(seed, day, old = []) {
  at(day, 0);
  const out = [];
  await flow.removeAllGuardians(deps(OWNER, out));
  await settle({ day, owner: 0, guardian: 0, old }, out);
  for (const id of CROWD) assert.equal(await heldBy(id), null, `sorteio ${seed}: tirar todos esvazia ${id}`);
}

test("trocas seguidas, gente que sai e volta, relógios mudando, mensagens repetidas, atrasadas ou perdidas: ninguém da lista fica sem nada", async () => {
  for (let seed = 1; seed <= 150; seed++) {
    await randomRun(seed, 25);
    await removeCrowd(seed, 26);
  }
});

test("trocas seguidas com guardiões novos e da v7.181 misturados, com os relógios certos: ninguém da lista fica sem nada", async () => {
  const old = [CROWD[0], CROWD[3]];
  for (let seed = 1; seed <= 100; seed++) {
    await randomRun(seed, 25, { clocks: [0], old });
    await removeCrowd(seed, 26, old);
  }
});

test("guardiões na v7.181 com os relógios certos: quem está na lista não fica sem nada, e tirar todos esvazia", async () => {
  for (let seed = 1; seed <= 100; seed++) {
    reset();
    const pick = randomFrom(seed);
    const [first, second] = [await choose(0, 0), await choose(1, 0)];
    const waiting = [...first.sent, ...second.sent];
    while (waiting.length) {
      const [env] = waiting.splice(pick(waiting.length), 1);
      at(2 - waiting.length / 1000, 0);
      const back = await atGuardian(env, CROWD);
      for (const reply of back) await flow.receiveGuardianDm({ from: reply.from }, reply.text, deps(OWNER, waiting));
    }
    await check(`sorteio ${seed}`, [first.splitId, second.splitId]);
    await removeCrowd(seed, 3, CROWD);
  }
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

test("dona ainda na v7.181, que revoga na hora: em nenhuma ordem o guardião fica sem nada", async () => {
  const id = IDS[0];
  const orders = [["s1", "s2", "r1"], ["s1", "r1", "s2"], ["s2", "s1", "r1"], ["s2", "r1", "s1"], ["r1", "s1", "s2"], ["r1", "s2", "s1"]];
  const share = (splitId, day) => ({ type: guardians.SHARE_TYPE, author: OWNER, to: id, splitId, x: 1, createdAt: T0 + day * DAY });
  for (const [clock, before, after, wait, order] of combine(CLOCKS, CLOCKS, CLOCKS, WAITS, orders)) {
    reset();
    const act = {
      s1: () => guardians.storeHeldShare(share("s1", before), id),
      s2: () => guardians.storeHeldShare(share("s2", after + 1), id),
      r1: () => guardians.dropHeldShare(OWNER, "s1", { me: id }),
    };
    for (const [i, step] of order.entries()) {
      at(i ? 1 + wait : 1, clock);
      await onDevice(id, act[step]);
    }
    assert.ok(["s1", "s2"].includes(await heldBy(id)), `guardião ${clock}, dona ${before}→${after}, ${wait} dias, ${order}`);
  }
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
