/**
 * Guardiões: mensagem antiga que chega atrasada depois de uma troca. O pedaço da escolha atual não pode sumir, em nenhuma ordem de
 * chegada, e a dona só vê como confirmado o que está guardado de fato. Contas, assinaturas e chave do aparelho são de verdade.
 */
import test, { afterEach } from "node:test";
import assert from "node:assert/strict";
import "./setup.js";
import * as guardians from "../client/js/identity/guardians.js";
import * as flow from "../client/js/app/guardians-flow.js";
import * as returnFlow from "../client/js/app/guardian-return-flow.js";
import * as localAccount from "../client/js/identity/local-account.js";
import { sealJsonStrict } from "../client/js/identity/keystore.js";
import { getAccountExits } from "../client/js/identity/account-exit.js";
import { openRecoverySecret } from "../client/js/identity/account-phrase.js";
import { sealDm } from "../client/js/app/dm-seal.js";
import { deliverToGuardians, deliverToOwner, makeDeps, onDevice, resetDevice, setup } from "./guardians-harness.js";

const DAY = 86_400_000;
const realNow = Date.now;
const session = new Map();
globalThis.sessionStorage ||= { getItem: (k) => session.get(k) ?? null, setItem: (k, v) => session.set(k, String(v)), removeItem: (k) => session.delete(k) };
afterEach(() => {
  Date.now = realNow;
});

const bodyOf = (env) => guardians.parseGuardianDm(env.text);
const isRevoke = (env) => bodyOf(env).type === guardians.REVOKE_TYPE;
const shares = (sent) => sent.filter((env) => !isRevoke(env));
const revokes = (sent) => sent.filter(isRevoke);
const atOffset = (ms) => (Date.now = () => realNow() + ms);

/** A dona escolhe `chosen`; devolve o que saiu do aparelho dela. */
async function choose(owner, chosen, m = 2) {
  const sent = [];
  const res = await flow.sendGuardianShares({ guardians: chosen, m }, makeDeps(owner, sent));
  assert.equal(res.ok, true);
  return { sent, splitId: res.splitId };
}

/** Entrega aos guardiões, leva os recibos à dona e devolve as revogações com que ela responde (ainda não entregues). */
const exchange = async (owner, messages) => deliverToOwner(owner, await deliverToGuardians(owner, messages));

/** Quantos guardiões têm de fato, no aparelho deles, o pedaço desta divisão. */
async function reallyHeld(owner, ids, splitId) {
  let count = 0;
  for (const id of ids) count += (await onDevice(id, () => guardians.openHeldShare(owner, id)))?.splitId === splitId ? 1 : 0;
  return count;
}

/** A tela da dona e os aparelhos dos guardiões dizem a mesma coisa. */
async function assertProtected(owner, ids, splitId) {
  assert.equal(await reallyHeld(owner, ids, splitId), ids.length, "todos guardam o pedaço da escolha atual");
  assert.equal(guardians.countConfirmed(owner).confirmed, ids.length, "a tela mostra todos confirmados");
  assert.ok(getAccountExits(owner).guardioes > 0);
}

/** Volta completa num aparelho novo com as respostas de `helpers`. */
async function recover(owner, helpers) {
  const fresh = (await localAccount.createAdditionalAccount({ displayName: "Aparelho novo" })).routeId;
  await localAccount.switchActiveAccount(fresh);
  const { link } = await returnFlow.startRecovery(owner);
  const query = new URLSearchParams(link.split("?")[1]);
  for (const id of helpers) {
    await localAccount.switchActiveAccount(id);
    const deps = { getMe: () => id, openHeld: (o) => onDevice(id, () => guardians.openHeldShare(o, id)), seal: sealDm, push: async () => {}, now: () => Date.now() };
    const prep = await returnFlow.prepareGuardianReturn(query, deps);
    assert.equal(prep.ok, true, "o guardião tem o que devolver");
    const reply = await returnFlow.sendGuardianReturn(prep.request, { confirmed: true }, deps);
    await localAccount.switchActiveAccount(fresh);
    assert.deepEqual(await returnFlow.addPastedReply(reply.pasteText), { ok: true });
  }
  return returnFlow.finishRecovery();
}

test("pedaço antigo atrasado depois da troca: os novos ficam, a tela diz a verdade e a conta volta", async () => {
  const { owner, ids } = await setup(4);
  const next = [ids[0], ids[1], ids[3]];
  const first = await choose(owner, ids.slice(0, 3));
  const second = await choose(owner, next);
  assert.deepEqual(revokes(second.sent), [], "a troca não revoga ninguém antes da confirmação");
  const revoked = await exchange(owner, second.sent);
  await exchange(owner, first.sent);
  await exchange(owner, revoked);
  await assertProtected(owner, next, second.splitId);
  assert.equal(await onDevice(ids[2], () => guardians.openHeldShare(owner, ids[2])), null, "quem saiu não guarda nada");
  const back = await recover(owner, [ids[0], ids[3]]);
  assert.equal(back.ok, true);
  assert.equal(back.routeId, owner);
});

/** Todas as ordens de uma lista curta. */
const orders = (list) => (list.length < 2 ? [list] : list.flatMap((item, i) => orders(list.toSpliced(i, 1)).map((rest) => [item, ...rest])));

test("qualquer ordem de chegada, com repetição, termina com o pedaço da escolha atual", async () => {
  const { owner, ids } = await setup(3);
  const rounds = [await choose(owner, ids), await choose(owner, ids), await choose(owner, ids)];
  const revoke = async (r) => ({ from: owner, to: ids[0], text: guardians.serializeGuardianDm(await localAccount.signPayload(guardians.buildRevokeBody({ to: ids[0], splitId: r.splitId }))) });
  const mine = [...rounds.map((r) => r.sent[0]), await revoke(rounds[0]), await revoke(rounds[1])];
  assert.equal(mine.length, 5, "três pedaços e duas revogações");
  for (const order of orders(mine)) {
    resetDevice(ids[0]);
    await deliverToGuardians(owner, [...order, order[0], order[2]]);
    const held = await onDevice(ids[0], () => guardians.openHeldShare(owner, ids[0]));
    assert.equal(held?.splitId, rounds[2].splitId, order.map((env) => `${bodyOf(env).type}:${rounds.findIndex((r) => r.splitId === bodyOf(env).splitId)}`).join(" > "));
  }
});

test("mensagens que chegam juntas não se atropelam", async () => {
  const { owner, ids } = await setup(3);
  const first = await choose(owner, ids);
  const second = await choose(owner, ids);
  const me = ids[0];
  await localAccount.switchActiveAccount(me);
  const mine = [...second.sent, ...first.sent].filter((env) => env.to === me);
  await Promise.all(mine.map((env) => flow.receiveGuardianDm({ from: owner }, env.text, makeDeps(me, []))));
  assert.equal((await guardians.openHeldShare(owner, me))?.splitId, second.splitId);
});

test("revogação que chega antes do próprio pedaço é lembrada, também depois de recarregar", async () => {
  const { owner, ids } = await setup(3);
  const first = await choose(owner, ids);
  const out = [];
  await flow.removeAllGuardians(makeDeps(owner, out));
  await deliverToGuardians(owner, out);
  const reloaded = await import("../client/js/identity/guardians.js?recarregado");
  const late = bodyOf(first.sent[0]);
  assert.equal(await onDevice(ids[0], () => reloaded.storeHeldShare(late, ids[0])), false);
  assert.deepEqual(await deliverToGuardians(owner, first.sent), [], "ninguém confirma um pedaço revogado");
  assert.equal(await reallyHeld(owner, ids, first.splitId), 0);
});

test("tirar todos: pedaço atrasado de uma divisão ainda mais antiga não volta", async () => {
  const { owner, ids } = await setup(3);
  const first = await choose(owner, ids);
  const second = await choose(owner, ids);
  await exchange(owner, shares(second.sent));
  const out = [];
  await flow.removeAllGuardians(makeDeps(owner, out));
  await deliverToGuardians(owner, out);
  await deliverToGuardians(owner, shares(first.sent));
  assert.equal(await reallyHeld(owner, ids, first.splitId), 0);
});

test("quem parou de guardar não volta a guardar por uma repetição, só por uma escolha nova", async () => {
  const { owner, ids } = await setup(3);
  const first = await choose(owner, ids);
  await exchange(owner, first.sent);
  const released = [];
  await localAccount.switchActiveAccount(ids[0]);
  assert.equal((await onDevice(ids[0], () => flow.stopGuarding(owner, makeDeps(ids[0], released)))).stopped, true);
  await localAccount.switchActiveAccount(owner);
  await exchange(owner, first.sent.slice(0, 1));
  assert.equal(await reallyHeld(owner, ids, first.splitId), 2);
  const second = await choose(owner, ids);
  await exchange(owner, second.sent);
  await assertProtected(owner, ids, second.splitId);
});

for (const [name, offset] of [["1 hora", 3_600_000], ["3 dias", 3 * DAY], ["70 anos", 70 * 365 * DAY]]) {
  test(`relógio da dona adiantado ${name}: depois de acertado, a troca vale em qualquer ordem`, async () => {
    const { owner, ids } = await setup(3);
    atOffset(offset);
    const first = await choose(owner, ids);
    Date.now = realNow;
    await exchange(owner, first.sent);
    const second = await choose(owner, ids);
    const revoked = await exchange(owner, second.sent);
    assert.equal(revoked.length, 3, "cada um que confirmou recebe a revogação da anterior");
    await exchange(owner, revoked);
    await exchange(owner, first.sent);
    await assertProtected(owner, ids, second.splitId);
  });
}

test("data absurda de outro aparelho da dona não trava a troca feita sem o mapa antigo", async () => {
  const { owner, ids } = await setup(3);
  atOffset(70 * 365 * DAY);
  const first = await choose(owner, ids);
  Date.now = realNow;
  await exchange(owner, first.sent);
  localStorage.removeItem(`vox-guardians-v1:${owner}`);
  const second = await choose(owner, ids);
  await exchange(owner, second.sent);
  await exchange(owner, first.sent);
  await assertProtected(owner, ids, second.splitId);
});

for (const removeFirst of [false, true]) {
  test(`relógio da dona atrasado${removeFirst ? ", depois de tirar todos" : ""}: a escolha nova continua sendo a mais nova`, async () => {
    const { owner, ids } = await setup(3);
    const first = await choose(owner, ids);
    await exchange(owner, first.sent);
    atOffset(-400 * DAY);
    if (removeFirst) await flow.removeAllGuardians(makeDeps(owner, []));
    const second = await choose(owner, ids);
    Date.now = realNow;
    await exchange(owner, second.sent);
    await assertProtected(owner, ids, second.splitId);
  });
}

test("data absurda recusada por quem já guardava uma normal não trava a escolha seguinte", async () => {
  const { owner, ids } = await setup(3);
  await exchange(owner, (await choose(owner, ids)).sent);
  atOffset(70 * 365 * DAY);
  const absurd = await choose(owner, ids);
  Date.now = realNow;
  await exchange(owner, shares(absurd.sent));
  assert.equal(guardians.countConfirmed(owner).confirmed, 0, "a tela não diz que está protegida");
  const third = await choose(owner, ids);
  await exchange(owner, [...third.sent, ...absurd.sent]);
  await assertProtected(owner, ids, third.splitId);
});

test("recibo de outra divisão, mais novo que a confirmação, desfaz a confirmação: a tela não promete o que não há", async () => {
  const { owner, ids } = await setup(3);
  const first = await choose(owner, ids);
  const second = await choose(owner, ids);
  await exchange(owner, second.sent);
  assert.equal(guardians.countConfirmed(owner).confirmed, 3);
  const x = bodyOf(first.sent[0]).x;
  const at = Date.now();
  assert.equal(guardians.applyReceipt(owner, { author: ids[0], splitId: first.splitId, x, heldAt: at - DAY }), false, "recibo velho não mexe");
  assert.equal(guardians.countConfirmed(owner).confirmed, 3);
  guardians.applyReceipt(owner, { author: ids[0], splitId: first.splitId, x, heldAt: at + 1000 });
  assert.equal(guardians.countConfirmed(owner).confirmed, 2, "aquele aparelho passou a guardar a divisão antiga");
});

test("recibos fora de ordem: quem soltou não volta a contar", async () => {
  const { owner, ids } = await setup(3);
  const { splitId } = await choose(owner, ids);
  const receipt = { author: ids[0], splitId, x: 1, heldAt: Date.now() };
  guardians.applyReceipt(owner, { ...receipt, released: true, heldAt: receipt.heldAt + 5 });
  guardians.applyReceipt(owner, receipt);
  assert.equal(guardians.countConfirmed(owner).confirmed, 0);
});

test("recibo que chega enquanto os outros pedaços ainda saem também conta", async () => {
  const { owner, ids } = await setup(3);
  const deps = makeDeps(owner, [], {
    dispatch: async (_to, env) => {
      if (!isRevoke(env)) await exchange(owner, [env]);
      return "delivered";
    },
  });
  const res = await flow.sendGuardianShares({ guardians: ids, m: 2 }, deps);
  await assertProtected(owner, ids, res.splitId);
});

test("sem espaço para anotar a escolha nova, nenhum pedaço sai e a proteção anterior segue inteira", async () => {
  const { owner, ids } = await setup(3);
  const first = await choose(owner, ids);
  await exchange(owner, first.sent);
  const setItem = localStorage.setItem;
  const sent = [];
  localStorage.setItem = function (key, value) {
    if (key.startsWith("vox-guardians-v1:")) throw new Error("cheio");
    return setItem.call(this, key, value);
  };
  try {
    assert.equal((await flow.sendGuardianShares({ guardians: ids, m: 3 }, makeDeps(owner, sent))).reason, "storage-full");
  } finally {
    localStorage.setItem = setItem;
  }
  assert.equal(sent.length, 0);
  await assertProtected(owner, ids, first.splitId);
});

test("uma falha no meio do envio é dita, e quem não recebeu segue com o pedaço anterior", async () => {
  const { owner, ids } = await setup(3);
  const first = await choose(owner, ids);
  await exchange(owner, first.sent);
  const sent = [];
  const deps = makeDeps(owner, sent);
  const { dispatch } = deps;
  deps.dispatch = async (to, env) => {
    if (to === ids[0] && !isRevoke(env)) throw new Error("sem rede");
    return dispatch(to, env);
  };
  const res = await flow.sendGuardianShares({ guardians: ids, m: 2 }, deps);
  assert.deepEqual([res.ok, res.reason, sent.length], [false, "partial", 2]);
  assert.equal(guardians.countConfirmed(owner).confirmed, 0, "nada da escolha anterior conta");
  await exchange(owner, await exchange(owner, sent));
  assert.equal(guardians.countConfirmed(owner).confirmed, 2);
  assert.deepEqual([await reallyHeld(owner, ids, res.splitId), await reallyHeld(owner, ids, first.splitId)], [2, 1]);
});

/** Regrava a guarda como a v7.181 gravava: sem conta nem data fora da cifra. */
async function asOlderVersion(owner, share, heldAt) {
  const entry = { owner, ownerName: share.ownerName, splitId: share.splitId, x: share.x, heldAt, sealed: await sealJsonStrict(share) };
  localStorage.setItem(guardians.HELD_STORAGE, JSON.stringify({ [owner]: entry }));
}

test("pedaços guardados pela v7.181 devolvem a conta, recusam o antigo e aceitam a troca", async () => {
  const { owner, ids } = await setup(3);
  const first = await choose(owner, ids);
  const second = await choose(owner, ids);
  for (const env of shares(second.sent)) await onDevice(env.to, () => asOlderVersion(owner, bodyOf(env), Date.now()));
  await deliverToGuardians(owner, shares(first.sent));
  assert.equal(await reallyHeld(owner, ids, second.splitId), 3);
  const back = await recover(owner, ids.slice(1));
  assert.equal(back.routeId, owner);
  await localAccount.switchActiveAccount(owner);
  const third = await choose(owner, ids);
  await exchange(owner, third.sent);
  await assertProtected(owner, ids, third.splitId);
});

/** Duas contas do mesmo aparelho guardam para a mesma dona: a guarda é uma só, sem `onDevice`. */
async function twoAccountsOneDevice() {
  const { owner, ids } = await setup(3);
  const receive = async (messages) => {
    const replies = [];
    for (const env of messages.filter((e) => e.to !== ids[2])) {
      await localAccount.switchActiveAccount(env.to);
      await flow.receiveGuardianDm({ from: owner }, env.text, makeDeps(env.to, replies));
    }
    await localAccount.switchActiveAccount(owner);
    return replies;
  };
  return { owner, a: ids[0], b: ids[1], ids, receive };
}

for (const legacy of [false, true]) {
  test(`duas contas no mesmo aparelho${legacy ? ", com pedaço da v7.181" : ""}: o pedaço de uma não substitui o da outra`, async () => {
    const { owner, a, b, ids, receive } = await twoAccountsOneDevice();
    const first = await choose(owner, ids);
    if (legacy) await asOlderVersion(owner, bodyOf(first.sent[0]), Date.now());
    await deliverToOwner(owner, await receive(first.sent));
    assert.deepEqual([(await guardians.openHeldShare(owner, a))?.x, (await guardians.openHeldShare(owner, b))?.x], [1, 2]);
    assert.equal(guardians.countConfirmed(owner).confirmed, 2);
    const second = await choose(owner, ids);
    await receive(second.sent.filter((env) => env.to === a));
    assert.equal((await guardians.openHeldShare(owner, a)).splitId, second.splitId);
    assert.equal((await guardians.openHeldShare(owner, b)).splitId, first.splitId, "a revogação endereçada a A não mexe no de B");
    await localAccount.switchActiveAccount(a);
    const released = [];
    assert.equal((await flow.stopGuarding(owner, makeDeps(a, released))).stopped, true);
    assert.equal(bodyOf(released[0]).x, 1);
    assert.equal((await guardians.openHeldShare(owner, b))?.x, 2, "A parou; B continua");
    await receive([...second.sent].filter((env) => env.to === b));
    assert.equal((await guardians.openHeldShare(owner, b)).splitId, second.splitId, "B segue recebendo trocas");
  });
}

test("o teto de donas é por conta: uma conta cheia não impede a outra", async () => {
  await localAccount.wipeLocalAccount();
  localStorage.clear();
  const share = (author, to) => ({ type: guardians.SHARE_TYPE, author, to, ownerName: author, splitId: `s_${author}`, x: 1, createdAt: 1000 });
  for (let i = 0; i < guardians.MAX_HELD; i++) assert.equal(await guardians.storeHeldShare(share(`vx_${i}`, "vx_a"), "vx_a"), true);
  assert.equal(await guardians.storeHeldShare(share("vx_mais", "vx_a"), "vx_a"), false);
  assert.equal(await guardians.storeHeldShare(share("vx_mais", "vx_b"), "vx_b"), true);
});

test("revogação de quem eu não sigo e de quem não guardo nada não ocupa espaço", async () => {
  const { owner, ids } = await setup(3);
  await choose(owner, ids);
  const out = [];
  await flow.removeAllGuardians(makeDeps(owner, out));
  await deliverToGuardians(owner, out, { follows: () => false });
  assert.equal(await onDevice(ids[0], () => Object.keys(JSON.parse(localStorage.getItem(guardians.HELD_STORAGE) || "{}")).length), 0);
});

test("o segredo continua fora do armazenamento: nem pedaço nem frase em claro", async () => {
  const { owner, ids } = await setup(3);
  const { sent } = await choose(owner, ids);
  await exchange(owner, sent);
  const whole = Buffer.from((await openRecoverySecret()).secret).toString("base64url");
  const stored = await onDevice(ids[0], () => localStorage.getItem(guardians.HELD_STORAGE));
  const map = localStorage.getItem(`vox-guardians-v1:${owner}`);
  for (const secret of [whole, bodyOf(sent[0]).y]) assert.equal(stored.includes(secret) || map.includes(secret), false);
});
