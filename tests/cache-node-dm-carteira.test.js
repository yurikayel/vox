/**
 * Dono da carteira (F108-3a), re-adoção: DMs antigas escondidas ("?") que citam o endereço da carteira passam a ser da conta
 * dona quando ela é registrada. Só essas: a contagem antes e depois é exata, e nada é apagado nem migrado para outro lugar.
 */
import { mockStores } from "./setup.js";
import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import * as owner from "../client/js/dm-owner.js";
import * as dm from "../client/js/cache-node-dm.js";

const A = "vx_conta_a";
const B = "vx_conta_b";
const W = "carteira-endereco-1234567890abcdefghijklmnop";
const W2 = "carteira-outra-1234567890abcdefghijklmnopqrs";
const PAR = "vx_par_externo";

beforeEach(() => {
  localStorage.clear();
  for (const store of mockStores.values()) store.map?.clear();
  owner.__resetWalletOwnerSession?.();
  owner.registerDmOwnerSource({ activeId: () => A, accountIds: () => [A, B] });
});

/** Guarda uma DM escondida (dono "?"). */
const escondida = (id, from, to) => dm.saveDmMessage({ id, owner: dm.DM_OWNER_UNKNOWN, peerAddress: PAR, from, to, text: id, ts: 1 });
const conta = async (dono) => (await dm.getAllDmMessagesOnDevice()).filter((m) => m.owner === dono).length;

/** 3 citam a carteira (de/para), 1 cita só a conta A, 1 cita a outra carteira, 1 não cita nada. */
async function semeia() {
  await escondida("c1", W, PAR);
  await escondida("c2", PAR, W);
  await escondida("c3", W, W);
  await escondida("so-conta", A, PAR);
  await escondida("outra-carteira", W2, PAR);
  await escondida("nada", PAR, PAR);
}

test("sem dona registrada, as 6 escondidas seguem escondidas e nenhuma some", async () => {
  await semeia();
  assert.equal(await conta("?"), 6);
  assert.equal((await dm.getAllDmMessagesOnDevice()).length, 6);
});

test("registrada a dona (B): exatamente as 3 que citam a carteira passam a ser de B; 3 seguem escondidas; total intacto", async () => {
  await semeia();
  assert.equal(await conta("?"), 6, "antes: 6 escondidas, 0 de B");
  assert.equal(await conta(B), 0);
  assert.equal(owner.setWalletOwner?.(W, B, "asked") ?? false, true);
  assert.equal(await conta(B), 3, "depois: 3 de B");
  assert.equal(await conta("?"), 3, "depois: 3 escondidas");
  assert.equal((await dm.getAllDmMessagesOnDevice()).length, 6, "nenhuma foi apagada");
  const deB = (await dm.getAllDmMessagesOnDevice()).filter((m) => m.owner === B).map((m) => m.id).sort();
  assert.deepEqual(deB, ["c1", "c2", "c3"]);
  const escondidas = (await dm.getAllDmMessagesOnDevice()).filter((m) => m.owner === "?").map((m) => m.id).sort();
  assert.deepEqual(escondidas, ["nada", "outra-carteira", "so-conta"]);
});

test("a re-adoção fica gravada: apagar o registro depois não devolve as DMs a '?'", async () => {
  await semeia();
  owner.setWalletOwner?.(W, B, "asked");
  assert.equal(await conta(B), 3);
  owner.clearWalletOwner?.();
  assert.equal(await conta(B), 3);
});

test("a conta ativa só vê as suas: com A ativa, as de B não aparecem; com B ativa, aparecem as 3", async () => {
  await semeia();
  owner.setWalletOwner?.(W, B, "asked");
  assert.equal((await dm.getAllDmMessages()).length, 0);
  owner.registerDmOwnerSource({ activeId: () => B, accountIds: () => [A, B] });
  assert.equal((await dm.getAllDmMessages()).length, 3);
});

test("DM antiga SEM dono que cita a carteira registrada nasce da dona; sem registro, nasce escondida", () => {
  const m = { from: W, to: PAR };
  assert.equal(dm.legacyDmOwner(m, [A, B]), "?");
  owner.setWalletOwner?.(W, B, "asked");
  assert.equal(dm.legacyDmOwner(m, [A, B]), B);
  assert.equal(dm.legacyDmOwner({ from: A, to: W }, [A, B]), "?", "cita a conta A e a carteira de B: duas donas, fica escondida");
  assert.equal(dm.legacyDmOwner({ from: B, to: W }, [A, B]), B, "a conta citada e a dona da carteira são a mesma");
});

test("a carteira registrada vale por exato: endereço parecido não adota", async () => {
  await escondida("parecida", `${W}x`, PAR);
  owner.setWalletOwner?.(W, B, "asked");
  assert.equal(await conta(B), 0);
  assert.equal(await conta("?"), 1);
});

test("uma só conta: nada muda para quem já tinha tudo adotado (sem escrita nova)", async () => {
  owner.registerDmOwnerSource({ activeId: () => A, accountIds: () => [A] });
  await dm.saveDmMessage({ id: "x", owner: A, peerAddress: PAR, from: A, to: PAR, text: "x", ts: 1 });
  owner.resolveWalletOwner?.(W);
  assert.equal(await conta(A), 1);
  assert.equal(await conta("?"), 0);
});
