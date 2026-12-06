/**
 * @file M1, admissão manual no host: depois de uma expulsão, quem chega com `routeId` novo e a mesma `roomKey` fica na
 * porta (sem snapshot, `COMMIT_OP`, crônica nem blob; só `PENDING`), entra na fila do Mestre e só passa com a aprovação.
 * A lista de admitidos vem do documento (sobrevive ao F5 do Mestre), a op repassada por outro remetente é recusada,
 * a fila tem teto, o recusado não volta e o remetente não admitido tem limite de taxa.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { createVttOp } from "../client/js/dungeon/vtt-schema.js";
import { generateVttKeypair, signVttOp } from "../client/js/dungeon/vtt-sync-codec.js";
import { MESA_ID, kinds, mesaComPorta } from "./helpers/mesa-porta.js";

/** Mesa com um jogador que fica, um expulso e a porta já fechada pela expulsão. */
async function mesaDepoisDaExpulsao() {
  const mesa = await mesaComPorta();
  const fica = await mesa.entra("Ana");
  const expulso = await mesa.entra("Beto");
  await mesa.expulsa(expulso.routeId);
  return { mesa, fica, expulso };
}

const fala = (text) => ({ type: "CHRONICLE_APPEND", payload: { text } });
const textos = (doc) => doc.chronicle.map((e) => e.text);

test("expulsar fecha a porta: par novo com a mesma roomKey não recebe snapshot, recebe PENDING e aparece na fila", async () => {
  const { mesa } = await mesaDepoisDaExpulsao();
  const presentes = mesa.gmPeer.getPeerCount();
  const volta = await mesa.entra("Beto de novo");
  assert.equal(kinds(volta, "SNAPSHOT_FILTERED"), 0, "quem não foi admitido não recebe o estado da mesa");
  assert.equal(kinds(volta, "PENDING"), 1, "recebe a resposta neutra");
  assert.deepEqual(Object.keys(volta.received.find((m) => m.kind === "PENDING") || {}).sort(), ["from", "kind", "roomKey"], "PENDING não leva nada da campanha");
  assert.deepEqual(mesa.fila(), [volta.routeId], "o pedido está na fila do Mestre");
  assert.equal(mesa.gmPeer.getPeerCount(), presentes, "quem espera não conta como presente");
});

test("quem espera na porta não recebe COMMIT_OP, crônica nem blob; quem ficou segue recebendo", async () => {
  const { mesa, fica } = await mesaDepoisDaExpulsao();
  const volta = await mesa.entra("Beto de novo");
  const antes = kinds(fica, "COMMIT_OP");
  await mesa.gmPeer.dispatchOp(fala("dito depois da expulsão"));
  volta.transport.send(mesa.gm.routeId, { kind: "WANT_BLOB", roomKey: mesa.roomKey, sha256: "a".repeat(64) });
  await mesa.settle();
  assert.deepEqual(volta.received.map((m) => m.kind), ["PENDING"], "nada além do PENDING chega a quem espera");
  assert.ok(kinds(fica, "COMMIT_OP") > antes, "o jogador admitido recebe a crônica");
});

test("ACTION_OP de quem espera na porta é recusado e o documento fica intacto", async () => {
  const { mesa } = await mesaDepoisDaExpulsao();
  const volta = await mesa.entra("Beto de novo");
  await volta.peer.dispatchOp(fala("voltei"));
  await mesa.settle();
  assert.ok(volta.received.some((m) => m.kind === "OP_REJECTED" && m.reason === "not_admitted"), "a op volta recusada");
  assert.ok(!textos(await mesa.doc()).includes("voltei"), "a fala de quem não foi admitido não entra na crônica");
});

test("o Mestre deixa entrar: o par recebe o snapshot, sai da fila e passa a escrever", async () => {
  const { mesa, fica } = await mesaDepoisDaExpulsao();
  const volta = await mesa.entra("Carla");
  assert.equal(await mesa.gmPeer.approveTablePeer?.(volta.routeId), true, "a aprovação vale para quem está na fila");
  await mesa.settle();
  assert.equal(kinds(volta, "SNAPSHOT_FILTERED"), 1, "admitido recebe o estado");
  assert.deepEqual(mesa.fila(), []);
  assert.ok((await mesa.doc()).safety.admitted.includes(volta.routeId), "a admissão fica no documento");
  await volta.peer.dispatchOp(fala("cheguei"));
  await mesa.settle();
  assert.ok(textos(await mesa.doc()).includes("cheguei"));
  assert.ok(textos(await fica.store.loadCampaign(MESA_ID)).includes("cheguei"), "quem já estava na mesa aceita a fala do recém-admitido");
});

test("F5 do Mestre: admissão manual e lista de admitidos continuam (vêm do documento), e a fila se refaz no novo pedido", async () => {
  const { mesa, fica } = await mesaDepoisDaExpulsao();
  const volta = await mesa.entra("Beto de novo");
  await mesa.f5();
  const doc = await mesa.doc();
  assert.equal(doc.safety.admission, "manual");
  assert.deepEqual(doc.safety.admitted, [fica.routeId], "quem já estava na mesa segue admitido, sem depender da memória do Mestre");
  const snaps = kinds(fica, "SNAPSHOT_FILTERED");
  fica.peer.join();
  volta.peer.join();
  await mesa.settle();
  assert.equal(kinds(fica, "SNAPSHOT_FILTERED"), snaps + 1, "o admitido volta a receber sem passar pela fila");
  assert.equal(kinds(volta, "SNAPSHOT_FILTERED"), 0, "o Mestre recarregado segue segurando quem não foi admitido");
  assert.deepEqual(mesa.fila(), [volta.routeId]);
});

test("op assinada por um admitido e repassada por outro remetente é recusada (op.actor tem de ser msg.from)", async () => {
  const mesa = await mesaComPorta();
  const [ana, beto] = [await mesa.entra("Ana"), await mesa.entra("Beto")];
  const op = await signVttOp(createVttOp({ ...fala("dito por Ana, enviado por Beto"), lamport: ((await mesa.doc()).lamport || 0) + 1 }), ana.kp);
  beto.transport.send(mesa.gm.routeId, { kind: "ACTION_OP", roomKey: mesa.roomKey, op });
  await mesa.settle();
  assert.ok(!textos(await mesa.doc()).includes("dito por Ana, enviado por Beto"), "a op alheia não é aplicada");
  assert.ok(beto.received.some((m) => m.kind === "OP_REJECTED" && m.opId === op.opId), "quem repassou recebe a recusa");
});

test("jogador não consegue se incluir na lista: SAFETY_ADMIT e SAFETY_ADMISSION_SET são só do Mestre", async () => {
  const { mesa } = await mesaDepoisDaExpulsao();
  const volta = await mesa.entra("Beto de novo");
  await volta.peer.dispatchOp({ type: "SAFETY_ADMIT", payload: { routeId: volta.routeId } });
  await mesa.settle();
  const doc = await mesa.doc();
  assert.equal(doc.safety.admission, "manual");
  assert.ok(!doc.safety.admitted.includes(volta.routeId));
});

test("a fila do Mestre tem teto: com mais de 20 pedidos, saem os mais antigos", async () => {
  const { mesa } = await mesaDepoisDaExpulsao();
  const pedidos = [];
  for (let i = 0; i < 23; i += 1) pedidos.push(await mesa.entra(`Aba ${i}`));
  assert.deepEqual(mesa.fila(), pedidos.slice(3).map((p) => p.routeId), "ficam os 20 pedidos mais recentes");
});

test("recusado não volta à fila, nem depois do F5 do Mestre (a recusa fica no documento)", async () => {
  const { mesa } = await mesaDepoisDaExpulsao();
  const volta = await mesa.entra("Beto de novo");
  assert.equal(await mesa.gmPeer.refuseTablePeer?.(volta.routeId), true);
  await mesa.settle();
  assert.ok((await mesa.doc()).safety.refused.includes(volta.routeId));
  await mesa.f5();
  volta.peer.join();
  await mesa.settle();
  assert.deepEqual(mesa.fila(), [], "o recusado não reaparece na fila");
  assert.equal(kinds(volta, "SNAPSHOT_FILTERED"), 0);
  assert.ok(volta.received.some((m) => m.kind === "OP_REJECTED" && m.reason === "revoked"), "recebe a recusa final");
});

test("limite de taxa por routeId não admitido: o excesso de pedidos na janela fica sem resposta", async () => {
  let agora = 1000;
  const mesa = await mesaComPorta({ safety: { admission: "manual" }, now: () => agora });
  const kp = await generateVttKeypair();
  const transport = mesa.hub.connect(kp.routeId);
  const recebidas = [];
  transport.onMessage((m) => recebidas.push(m.kind));
  const insiste = async (vezes) => {
    for (let i = 0; i < vezes; i += 1) transport.send(mesa.gm.routeId, { kind: "HELLO_SYNC", roomKey: mesa.roomKey });
    await mesa.settle();
  };
  await insiste(15);
  assert.deepEqual(recebidas, Array(6).fill("PENDING"), "seis respostas por janela, nenhum snapshot");
  agora += 2000;
  await insiste(1);
  assert.equal(recebidas.length, 7, "na janela seguinte o par volta a ser ouvido");
  assert.equal(mesa.fila().length, 1, "insistir não multiplica o pedido na fila");
});
