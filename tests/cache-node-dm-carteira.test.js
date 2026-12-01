/**
 * Dono da carteira (F108-3a), readoção: as DMs escondidas ("?") que citam o endereço ATUAL da carteira passam à conta dona só
 * quando a pessoa confirma, numa transação só, cada uma com a marca `ownerVia: "carteira"` para poder desfazer. Contagem
 * exata antes e depois; nada é apagado nem migrado; a falha de gravação aparece e não deixa nada pela metade.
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
const todas = () => dm.getAllDmMessagesOnDevice();
const conta = async (dono) => (await todas()).filter((m) => m.owner === dono).length;
const ids = async (filtro) => (await todas()).filter(filtro).map((m) => m.id).sort();
/** Chamada tolerante: na base a função não existe e o teste precisa falhar por asserção. */
const readopt = async (...a) => (await dm.readoptWalletDms?.(...a)) ?? -1;
const release = async (...a) => (await dm.releaseWalletDms?.(...a)) ?? -1;

/** 3 citam a carteira (de/para/ambos), 1 cita só a conta A, 1 cita a carteira antiga, 1 não cita nada. */
async function semeia() {
  await escondida("c1", W, PAR);
  await escondida("c2", PAR, W);
  await escondida("c3", W, W);
  await escondida("so-conta", A, PAR);
  await escondida("carteira-antiga", W2, PAR);
  await escondida("nada", PAR, PAR);
}

test("a contagem mostrada antes de confirmar: 3 citam a carteira, 6 escondidas no total; nada muda ao contar", async () => {
  await semeia();
  assert.deepEqual(await dm.countHiddenDms?.(W), { citing: 3, hidden: 6 });
  assert.equal(await conta("?"), 6);
});

test("sem endereço, a contagem de quem cita a carteira é zero", async () => {
  await semeia();
  assert.deepEqual(await dm.countHiddenDms?.(""), { citing: 0, hidden: 6 });
});

test("sem confirmar nada muda: a escolha do dono, sozinha, não readota (a readoção é uma chamada à parte)", async () => {
  await semeia();
  owner.setWalletOwner(W, B, "asked");
  assert.equal(await conta("?"), 6);
  assert.equal(await conta(B), 0);
});

test("confirmada: exatamente as 3 que citam o endereço atual passam a B, todas com a marca; 3 seguem escondidas; total intacto", async () => {
  await semeia();
  assert.equal(await readopt(W, B), 3);
  assert.equal(await conta(B), 3);
  assert.equal(await conta("?"), 3);
  assert.equal((await todas()).length, 6, "nenhuma foi apagada");
  assert.deepEqual(await ids((m) => m.owner === B), ["c1", "c2", "c3"]);
  assert.ok((await todas()).filter((m) => m.owner === B).every((m) => m.ownerVia === "carteira"), "todas as readotadas têm a marca");
  assert.deepEqual(await ids((m) => m.owner === "?"), ["carteira-antiga", "nada", "so-conta"]);
  assert.ok((await todas()).filter((m) => m.owner === "?").every((m) => m.ownerVia === undefined), "as que ficaram não ganham marca");
});

test("rodar duas vezes não muda nada (idempotente)", async () => {
  await semeia();
  assert.equal(await readopt(W, B), 3);
  assert.equal(await readopt(W, B), 0);
  assert.equal(await conta(B), 3);
  assert.equal(await conta("?"), 3);
});

test("endereço parecido (mas não igual) não adota; endereço vazio ou conta vazia não fazem nada", async () => {
  await escondida("parecida", `${W}x`, PAR);
  await escondida("sem-enderecos", "", "");
  await escondida("cita", W, PAR);
  assert.equal(await readopt(W, B), 1, "só a que cita a carteira por inteiro");
  await escondida("cita2", W, PAR);
  assert.equal(await readopt("", B), 0, "endereço vazio não casa com DM de from/to vazios");
  assert.equal(await readopt(W, ""), 0, "sem conta, nada se grava");
  assert.deepEqual(await ids((m) => m.owner === "?"), ["cita2", "parecida", "sem-enderecos"]);
});

test("só as escondidas: a DM que a conta B já tinha e cita a carteira não é tocada nem marcada", async () => {
  await dm.saveDmMessage({ id: "de-b", owner: B, peerAddress: PAR, from: W, to: PAR, text: "de-b", ts: 1 });
  await escondida("c1", W, PAR);
  assert.equal(await readopt(W, B), 1);
  const deB = (await todas()).find((m) => m.id === "de-b");
  assert.equal(deB.ownerVia, undefined, "a que B recebeu de fato não ganha marca");
});

test("desfazer: só as marcadas voltam a escondidas; a que a conta recebeu de fato continua dela", async () => {
  await semeia();
  await dm.saveDmMessage({ id: "de-b", owner: B, peerAddress: PAR, from: W, to: PAR, text: "de-b", ts: 1 });
  assert.equal(await readopt(W, B), 3);
  assert.equal(await release(B), 3);
  assert.deepEqual(await ids((m) => m.owner === B), ["de-b"], "só a recebida de fato fica com B");
  assert.equal(await conta("?"), 6);
  assert.ok((await todas()).every((m) => m.ownerVia === undefined), "a marca sai ao desfazer");
  assert.equal(await release(B), 0, "desfazer de novo não muda nada");
  assert.equal(await release(""), 0);
});

test("falha na gravação: lança, nada fica pela metade (nenhuma DM muda)", async () => {
  await semeia();
  const store = mockStores.get("dm-threads");
  const original = store.put;
  let puts = 0;
  store.put = function (...a) {
    puts += 1;
    if (puts === 1) throw new Error("disco cheio");
    return original.apply(this, a);
  };
  try {
    await assert.rejects(() => dm.readoptWalletDms(W, B));
  } finally {
    store.put = original;
  }
  assert.equal(await conta(B), 0, "nenhuma passou a B");
  assert.equal(await conta("?"), 6);
});

test("a leitura estrita falha alto: sem ler o armazém não se conta nem se readota", async () => {
  await semeia();
  const store = mockStores.get("dm-threads");
  const original = store.getAll;
  store.getAll = () => { throw new Error("armazém indisponível"); };
  try {
    await assert.rejects(() => dm.countHiddenDms(W));
    await assert.rejects(() => dm.readoptWalletDms(W, B));
    await assert.rejects(() => dm.releaseWalletDms(B));
  } finally {
    store.getAll = original;
  }
});

test("a adoção de DMs sem dono não usa a carteira: com 2 contas, a DM antiga que só cita a carteira nasce escondida", () => {
  owner.setWalletOwner(W, B, "asked");
  assert.equal(dm.legacyDmOwner({ from: W, to: PAR }, [A, B]), "?");
  assert.equal(dm.legacyDmOwner({ from: B, to: W }, [A, B]), B);
});

test("a marca sobrevive à regravação da DM (leitura do par, reação, status): depois, desfazer ainda a devolve", async () => {
  await escondida("c1", W, PAR);
  await escondida("c2", PAR, W);
  assert.equal(await readopt(W, B), 2);
  owner.registerDmOwnerSource({ activeId: () => B, accountIds: () => [A, B] });
  for (const m of await dm.getDmMessages(PAR)) {
    m.status = "read";
    m.reactions = { "👍": [PAR] };
    await dm.saveDmMessage(m);
  }
  const regravadas = (await todas()).filter((m) => m.owner === B);
  assert.equal(regravadas.length, 2);
  assert.ok(regravadas.every((m) => m.ownerVia === "carteira" && m.status === "read"), "a marca e a mudança ficaram");
  assert.equal(await release(B), 2, "as regravadas ainda voltam");
  assert.equal(await conta("?"), 2);
});

test("DM nova guardada sem marca continua sem marca", async () => {
  await dm.saveDmMessage({ id: "nova", owner: B, peerAddress: PAR, from: PAR, to: W, text: "oi", ts: 2 });
  assert.equal((await todas()).find((m) => m.id === "nova").ownerVia, undefined);
});
