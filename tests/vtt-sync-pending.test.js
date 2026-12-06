/**
 * @file `PENDING` no par do jogador (admissão manual): só o Mestre do convite põe o jogador em espera. Vindo dele, o
 * jogador para de reenviar o `HELLO_SYNC` e avisa a tela; vindo de qualquer outro par, é ignorado.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { createMemoryVttBackend, createVttStore } from "../client/js/dungeon/vtt-store.js";
import { generateVttKeypair } from "../client/js/dungeon/vtt-sync-codec.js";
import { createInMemorySyncHub, createVttSyncPeer } from "../client/js/dungeon/vtt-sync.js";

const ROOM = "sala-de-teste";

/** Jogador ligado a um hub, com o reenvio do HELLO sob controle do teste (os timers ficam numa lista). */
async function jogadorNaPorta() {
  const [kp, hub] = [await generateVttKeypair(), createInMemorySyncHub()];
  const log = { pending: 0, timers: new Set() };
  const peer = createVttSyncPeer({
    role: "player", campaignId: "mesa", keypair: kp, store: createVttStore(createMemoryVttBackend()), transport: hub.connect(kp.routeId),
    roomKey: ROOM, gmRouteId: "vx_mestre", onPending: () => { log.pending += 1; },
    schedule: (fn) => { log.timers.add(fn); return fn; }, cancel: (h) => log.timers.delete(h),
  });
  peer.join();
  return { peer, kp, hub, log };
}

test("PENDING do Mestre do convite: o jogador entra em espera e para de reenviar o HELLO", async () => {
  const { peer, kp, hub, log } = await jogadorNaPorta();
  assert.equal(log.timers.size, 1, "o reenvio do HELLO estava agendado");
  hub.connect("vx_mestre").send(kp.routeId, { kind: "PENDING", roomKey: ROOM });
  await peer.flush();
  assert.equal(log.pending, 1);
  assert.equal(log.timers.size, 0, "com o pedido na fila do Mestre, insistir não adianta");
});

test("PENDING de outro par é ignorado: não põe o jogador em espera nem cancela o reenvio", async () => {
  const { peer, kp, hub, log } = await jogadorNaPorta();
  hub.connect("vx_intruso").send(kp.routeId, { kind: "PENDING", roomKey: ROOM });
  await peer.flush();
  assert.equal(log.pending, 0);
  assert.equal(log.timers.size, 1, "o jogador segue tentando falar com o Mestre de verdade");
});
