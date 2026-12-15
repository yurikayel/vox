/**
 * @file Chave de conversa de conta `vx_`: a provada pela própria conta vale mesmo com ela fora da malha, passa na frente
 * da guardada sem prova, e pedaço de guardião ou cópia do cofre só vão para chave provada. O código colado à mão só
 * entra com a assinatura da dona da rota.
 */
import "./setup.js";
import test, { afterEach } from "node:test";
import assert from "node:assert/strict";
import * as msg from "../client/js/webrtc-messaging.js";
import * as state from "../client/js/webrtc-peer-state.js";
import * as gql from "../client/js/graphql.js";
import { person } from "./signer.js";

const CHAVE = Object.freeze({ kty: "EC", crv: "P-256", x: "A".repeat(43), y: "B".repeat(43) });
const OUTRA = Object.freeze({ kty: "EC", crv: "P-256", x: "C".repeat(43), y: "D".repeat(43) });

/**
 * Como o aparelho escolhia a chave antes desta mudança: a guardada, depois a da malha, depois o gateway.
 * @param {string} addr rota.
 * @returns {Promise<object|null>}
 */
const escolhaAntiga = async (addr) => gql.getCachedUserDmPub(addr) || msg.getPeerDmPub(addr) || (await gql.fetchUserDmPub(addr));
const escolhe = (addr, opts) => (gql.resolveDmPub ? gql.resolveDmPub(addr, opts) : escolhaAntiga(addr));
const colar = async (addr, texto) => {
  if (gql.acceptPastedDmPub) return gql.acceptPastedDmPub(addr, texto);
  gql.cacheUserDmPub(addr, JSON.parse(texto));
  return true;
};

/**
 * Prova assinada da chave de conversa.
 * @param {object} quem pessoa que assina.
 * @param {object} chave chave descrita.
 * @param {string} peerId par declarado.
 * @returns {Promise<object>}
 */
const prova = (quem, chave, peerId) => quem.sign({ type: "vox-dm-pub-v1", dmKty: chave.kty, dmCrv: chave.crv, dmX: chave.x, dmY: chave.y, peerId, ts: Date.now() });

afterEach(() => {
  state.addressToPeer.clear();
  state.dmPubByAddress.clear();
  localStorage.clear();
});

test("a chave provada pela malha vale com a pessoa fora da malha e passa na frente da guardada sem prova", async () => {
  const ana = await person();
  await msg.registerAddressMapping(ana.routeId, "peer_ana", { ...CHAVE, proof: await prova(ana, CHAVE, "peer_ana") });
  state.dmPubByAddress.clear();
  gql.cacheUserDmPub(ana.routeId, OUTRA);
  assert.equal((await escolhe(ana.routeId))?.x, CHAVE.x);
});

test("guardião e cofre não usam chave guardada sem prova para conta vx_", async () => {
  const bia = await person();
  gql.cacheUserDmPub(bia.routeId, OUTRA);
  assert.equal(await escolhe(bia.routeId, { requireProof: true }), null);
});

test("código colado com a assinatura de outra conta não é guardado", async () => {
  const ana = await person();
  const outra = await person();
  const texto = JSON.stringify({ ...OUTRA, proof: await prova(outra, OUTRA, "codigo-da-conversa") });
  assert.equal(await colar(ana.routeId, texto), false);
  assert.equal((await escolhe(ana.routeId))?.x ?? null, null);
});

test("código colado com a assinatura da própria pessoa é guardado e vale", async () => {
  const ana = await person();
  const texto = JSON.stringify({ ...CHAVE, proof: await prova(ana, CHAVE, "codigo-da-conversa") });
  assert.equal(await colar(ana.routeId, texto), true);
  assert.equal((await escolhe(ana.routeId, { requireProof: true }))?.x, CHAVE.x);
});
