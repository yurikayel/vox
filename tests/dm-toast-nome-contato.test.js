/**
 * @file Aviso de mensagem nova (`initDmListeners`): mostra o nome conhecido da pessoa (contato ou perfil),
 * e só cai no código `vx_` quando não há nome nenhum.
 */
import "./setup.js";
import test, { before } from "node:test";
import assert from "node:assert/strict";
import { installFakeDom, captureToasts } from "./helpers/cov-t6-dom.mjs";
import { installRelay, settle } from "./helpers/cov-t1-dm-env.mjs";
import * as cryptoDm from "../client/js/crypto-dm.js";
import * as localAccount from "../client/js/identity/local-account.js";
import * as contacts from "../client/js/contacts.js";
import { dispatchDirectMessage } from "../client/js/peers-events.js";
import { initDmListeners } from "../client/js/app/screens-dm.js";
import { newPeerRoute, sealAsPeer } from "./helpers/dm-auth.js";

const doc = installFakeDom();
const toasts = captureToasts(doc);
let me = "";
let myPub = null;

before(async () => {
  localStorage.clear();
  me = (await localAccount.ensureLocalAccount()).routeId;
  myPub = (await cryptoDm.ensureDmKeys()).publicJwk;
  installRelay(me);
  globalThis.location = { hash: "#/feed", origin: "https://vox.test", pathname: "/app/", search: "" };
  initDmListeners();
});

async function chega(peer) {
  toasts.length = 0;
  dispatchDirectMessage(await sealAsPeer(myPub, "oi", { from: peer, to: me }));
  await settle(300);
  return toasts.map((t) => t.text).join("|");
}

test("aviso de mensagem nova usa o nome do contato salvo, não o código vx_", async () => {
  const peer = await newPeerRoute();
  contacts.addContact(peer, "Mariana Arqueira");
  const texto = await chega(peer);
  assert.match(texto, /Mariana Arqueira/);
  assert.doesNotMatch(texto, /vx_/);
});

test("aviso de mensagem nova de quem não tem nome conhecido segue com o código curto", async () => {
  const peer = await newPeerRoute();
  const texto = await chega(peer);
  assert.match(texto, new RegExp(`Nova mensagem de ${peer.slice(0, 8)}`));
});
