/**
 * Lápide assinada vale só para quem a assinou: a de outra pessoa não apaga o cartão de perfil de ninguém, não é repassada
 * à malha e não bloqueia o post de quem o escreveu (mesmo chegando antes dele). Complementa `p2p-gossip-malicioso.test.js`.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import * as peers from "../client/js/peers.js";
import * as cacheNode from "../client/js/cache-node.js";
import * as profileDirectory from "../client/js/profile-directory.js";
import { setBroadcastChannel } from "../client/js/peers-transport.js";
import { person } from "./signer.js";

function liga() {
  localStorage.clear();
  peers.savePeerSettings({ enabled: true, dailyCapMb: 50, wifiOnly: false });
}

let seq = 0;
const novoId = () => `lapide_${Date.now()}_${++seq}`;

/** Post assinado válido, datado de agora. */
const postAssinado = (autor, extra = {}) => autor.sign({ id: novoId(), type: "post", body: "olá malha", ts: Date.now(), ...extra });

/** Entrega pela malha e devolve o que os ouvintes de post viram. */
async function entrega(msg) {
  const vistos = [];
  const off = peers.onGossipPost((item) => vistos.push(item));
  try {
    await peers.handleVoxMessage(msg, () => {}, "rtc");
  } finally {
    off();
  }
  return { vistos };
}

/** Troca o canal local por um que anota o que o aparelho repassa; devolve a lista e a função que o restaura. */
function observaRepasse() {
  const repassado = [];
  setBroadcastChannel({ postMessage: (m) => repassado.push(m) });
  return { repassado, fim: () => setBroadcastChannel(null) };
}

test("lápide - lápide válida de outro autor contra o cartão de perfil de Alice: o cartão fica e nada é repassado", async () => {
  liga();
  const alice = await person();
  const mallory = await person();
  profileDirectory.setProfileCard(alice.routeId, { name: "Alice da Silva" });
  const lapide = await mallory.sign({ id: `pc_${alice.routeId}`, type: "tombstone", ts: Date.now() });
  const { repassado, fim } = observaRepasse();
  try {
    await peers.handleVoxMessage({ type: "GOSSIP_DELETE", tombstone: lapide }, () => {}, "rtc");
  } finally {
    fim();
  }
  assert.equal(profileDirectory.getProfileCard(alice.routeId)?.name, "Alice da Silva", "o cartão de Alice continua");
  assert.deepEqual(repassado, [], "a lápide recusada não segue para a malha");
});

test("lápide - a lápide da própria dona do cartão apaga o cartão e é repassada", async () => {
  liga();
  const alice = await person();
  profileDirectory.setProfileCard(alice.routeId, { name: "Alice da Silva" });
  const lapide = await alice.sign({ id: `pc_${alice.routeId}`, type: "tombstone", ts: Date.now() });
  const { repassado, fim } = observaRepasse();
  try {
    await peers.handleVoxMessage({ type: "GOSSIP_DELETE", tombstone: lapide }, () => {}, "rtc");
  } finally {
    fim();
  }
  assert.equal(profileDirectory.getProfileCard(alice.routeId), null);
  assert.equal(repassado.length, 1);
});

test("lápide - lápide de Mallory que chega antes do post de Alice não bloqueia o post", async () => {
  liga();
  const alice = await person();
  const mallory = await person();
  const post = await postAssinado(alice, { ts: Date.now() - 1000 });
  const lapide = await mallory.sign({ id: post.id, type: "tombstone", ts: Date.now() });
  await peers.handleVoxMessage({ type: "GOSSIP_DELETE", tombstone: lapide }, () => {}, "rtc");
  const { vistos } = await entrega({ type: "GOSSIP", item: post });
  assert.equal(vistos.length, 1, "o post de Alice é aceito e anunciado");
  assert.ok(await cacheNode.getLocalPost(post.id), "e fica guardado");
});

test("lápide - a lápide da própria autora, chegando antes do post, ainda o bloqueia", async () => {
  liga();
  const alice = await person();
  const post = await postAssinado(alice, { ts: Date.now() - 1000, editedAt: Date.now() - 1000 });
  const lapide = await alice.sign({ id: post.id, type: "tombstone", ts: Date.now(), editedAt: Date.now() });
  await peers.handleVoxMessage({ type: "GOSSIP_DELETE", tombstone: lapide }, () => {}, "rtc");
  const { vistos } = await entrega({ type: "GOSSIP", item: post });
  assert.equal(vistos.length, 0);
  assert.equal(await cacheNode.getLocalPost(post.id), null);
});

test("lápide - saveLocalPost grava o post de Alice mesmo com lápide guardada de Mallory para o mesmo id", async () => {
  liga();
  const alice = await person();
  const mallory = await person();
  const post = await postAssinado(alice, { ts: Date.now() - 1000 });
  await cacheNode.saveTombstone(await mallory.sign({ id: post.id, type: "tombstone", ts: Date.now(), editedAt: Date.now() }));
  assert.equal(await cacheNode.saveLocalPost(post), true);
  assert.ok(await cacheNode.getLocalPost(post.id));
});
