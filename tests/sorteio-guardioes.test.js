/**
 * Guardiões, varredura e sorteio: nenhuma combinação de relógio errado, ordem de chegada, perda, repetição e demora deixa sem pedaço quem
 * está na lista, e a dona nunca vê como confirmado o que não está guardado. "Tirar todos" esvazia sempre.
 */
import test, { afterEach } from "node:test";
import assert from "node:assert/strict";
import "./setup.js";
import * as guardians from "../client/js/identity/index.js";
import * as flow from "../client/js/app/guardians-flow.js";
import { onDevice } from "./guardians-harness.js";
import {
  CLOCKS, CROWD, DAY, IDS, OWNER, T0, WAITS, at, atGuardian, bodyOf, check, choose, combine, deps, heldBy, ofType, removeCrowd, reset, settle,
} from "./helpers/guardians-mundo.mjs";

const realNow = Date.now;
afterEach(() => {
  Date.now = realNow;
});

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

for (const guardian of CLOCKS) {
  test(`guardião com relógio em ${guardian} dias: em qualquer troca ele fica com o pedaço novo ou com o antigo`, async () => {
    for (const [before, owner, wait, arrival] of combine(CLOCKS, CLOCKS, WAITS, ARRIVALS))
      await runSwap({ before, owner, guardian }, wait, arrival);
  });
}

test("trocas seguidas, gente que sai e volta, relógios mudando, mensagens repetidas, atrasadas ou perdidas: ninguém da lista fica sem nada", async () => {
  for (let seed = 1; seed <= 400; seed++) {
    await randomRun(seed, 25);
    await removeCrowd(seed, 26);
  }
});

test("trocas seguidas com guardiões novos e da v7.181 misturados, com os relógios certos: ninguém da lista fica sem nada", async () => {
  const old = [CROWD[0], CROWD[3]];
  for (let seed = 1; seed <= 300; seed++) {
    await randomRun(seed, 25, { clocks: [0], old });
    await removeCrowd(seed, 26, old);
  }
});

test("guardiões na v7.181 com os relógios certos: quem está na lista não fica sem nada, e tirar todos esvazia", async () => {
  for (let seed = 1; seed <= 300; seed++) {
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
