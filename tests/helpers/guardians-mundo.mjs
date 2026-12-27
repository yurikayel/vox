/**
 * @file Mundo simulado dos guardiões: uma dona, quatro pessoas com o próprio aparelho e relógios que podem estar errados. Transporte e
 * assinaturas são simulados; a cifra da guarda é a de verdade.
 */
import assert from "node:assert/strict";
import "../setup.js";
import * as guardians from "../../client/js/identity/index.js";
import * as flow from "../../client/js/app/guardians-flow.js";
import { makeDeps, onDevice, resetDevice } from "../guardians-harness.js";
import { receiveAsV7181 } from "./guardians-v7181.mjs";

export const DAY = 86_400_000;
export const T0 = 1_800_000_000_000;
export const CLOCKS = [-10, -3, 0, 3, 6, 8, 10];
export const WAITS = [0, 1, 4, 11];
export const OWNER = "vx_dona";
export const IDS = ["vx_g1", "vx_g2", "vx_g3"];
export const CROWD = [...IDS, "vx_g4"];

/** Todas as combinações de um valor de cada lista. */
export const combine = (...lists) => lists.reduce((rows, list) => rows.flatMap((row) => list.map((v) => [...row, v])), [[]]);

export const bodyOf = (env) => guardians.parseGuardianDm(env.text);
export const ofType = (list, type) => list.filter((env) => bodyOf(env).type === type);
export const at = (day, clock) => (Date.now = () => T0 + (day + clock) * DAY);

export const deps = (me, outbox) =>
  makeDeps(me, outbox, {
    sign: async (body) => ({ ...body, author: me, sig: "s", pubKey: "p" }),
    verify: async () => true,
    openSecret: async () => ({ secret: new Uint8Array(16).fill(7), kind: "semente" }),
  });

export function reset() {
  localStorage.clear();
  CROWD.forEach(resetDevice);
}

export async function choose(day, clock, chosen = IDS) {
  at(day, clock);
  const sent = [];
  const res = await flow.sendGuardianShares({ guardians: chosen, m: 2 }, deps(OWNER, sent));
  return { splitId: res.splitId, sent };
}

export const sign = (author, body) => ({ from: author, to: body.to, text: guardians.serializeGuardianDm({ ...body, author, sig: "s", pubKey: "p" }) });

/** Entrega uma mensagem no aparelho do guardião, na versão dele, e devolve o que ele responde. */
export async function atGuardian(env, old = []) {
  const replies = [];
  await onDevice(env.to, async () => {
    if (!old.includes(env.to)) return flow.receiveGuardianDm({ from: OWNER }, env.text, deps(env.to, replies));
    const receipt = await receiveAsV7181(bodyOf(env), env.to);
    if (receipt) replies.push(sign(env.to, receipt));
  });
  return replies;
}

/** Leva ao guardião, e os recibos à dona, e o que ela responder ao guardião, até ninguém ter mais o que dizer. */
export async function settle(world, messages) {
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

export const heldBy = async (id) => (await onDevice(id, () => guardians.listHeld()))[0]?.splitId ?? null;

/** Todo mundo tem um dos pedaços vivos, e a tela não conta mais gente do que guarda o atual. */
export async function check(label, splits) {
  const held = [];
  for (const id of IDS) held.push(await heldBy(id));
  assert.ok(held.every((id) => splits.includes(id)), `${label}: ${held.map((id) => splits.indexOf(id))}`);
  const real = held.filter((id) => id === guardians.getOwnerSplit(OWNER).splitId).length;
  assert.ok(guardians.countConfirmed(OWNER).confirmed <= real, `${label}: a tela conta mais do que há`);
}

/** Tira todos e entrega o que saiu (também o que ainda estava na caixa); no fim ninguém guarda nada. */
export async function removeCrowd(seed, day, old = []) {
  at(day, 0);
  const out = [];
  await flow.removeAllGuardians(deps(OWNER, out));
  await settle({ day, owner: 0, guardian: 0, old }, out);
  for (const id of CROWD) assert.equal(await heldBy(id), null, `sorteio ${seed}: tirar todos esvazia ${id}`);
}
