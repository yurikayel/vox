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

const listingUi = await import("../client/js/listing-ui.js");
const hydrate = await import("../client/js/central-memory-hydrate.js");

/** Entrega um GOSSIP_UPDATE e devolve o que os ouvintes de post viram. */
const entregaUpdate = async (item) => {
  const vistos = [];
  const off = peers.onGossipPost((i) => vistos.push(i));
  try {
    await peers.handleVoxMessage({ type: "GOSSIP_UPDATE", item }, () => {}, "rtc");
  } finally {
    off();
  }
  return vistos;
};

test("lápide - atualização de Alice que chega antes do post: a lápide de Mallory não a barra, a da própria Alice sim", async () => {
  liga();
  const alice = await person();
  const mallory = await person();
  const t = Date.now();
  const post = await postAssinado(alice, { ts: t - 5000, editedAt: t - 1000 });
  await cacheNode.saveTombstone(await mallory.sign({ id: post.id, type: "tombstone", ts: t, editedAt: t }));
  assert.equal((await entregaUpdate(post)).length, 1, "a lápide de Mallory não vale");
  const post2 = await postAssinado(alice, { ts: t - 5000, editedAt: t - 1000 });
  await cacheNode.saveTombstone(await alice.sign({ id: post2.id, type: "tombstone", ts: t, editedAt: t }));
  assert.equal((await entregaUpdate(post2)).length, 0, "a lápide da própria autora vale");
});

test("lápide - lápide legada sem autor continua bloqueando o post de mesmo id e não apaga cartão", async () => {
  liga();
  const alice = await person();
  const post = await postAssinado(alice, { ts: Date.now() - 1000 });
  await cacheNode.saveTombstone({ id: post.id, type: "tombstone", kind: "post-tombstone", ts: Date.now(), editedAt: Date.now() });
  assert.equal(await cacheNode.saveLocalPost(post), false, "sem autor na lápide, vale como antes");
  profileDirectory.setProfileCard(alice.routeId, { name: "Alice da Silva" });
  await peers.handleVoxMessage({ type: "GOSSIP_DELETE", tombstone: { id: `pc_${alice.routeId}`, type: "tombstone", ts: Date.now() } }, () => {}, "rtc");
  assert.equal(profileDirectory.getProfileCard(alice.routeId)?.name, "Alice da Silva");
});

test("lápide - a lápide de Alice guardada não é trocada pela de Mallory, e o post de Alice não ressuscita", async () => {
  liga();
  const alice = await person();
  const mallory = await person();
  const t = Date.now();
  const post = await postAssinado(alice, { ts: t - 5000 });
  await peers.handleVoxMessage({ type: "GOSSIP_DELETE", tombstone: await alice.sign({ id: post.id, type: "tombstone", ts: t - 5000, editedAt: t }) }, () => {}, "rtc");
  for (const quando of [t - 1000, t + 60000]) {
    await peers.handleVoxMessage({ type: "GOSSIP_DELETE", tombstone: await mallory.sign({ id: post.id, type: "tombstone", ts: quando, editedAt: quando }) }, () => {}, "rtc");
  }
  assert.equal((await cacheNode.getTombstone(post.id)).author, alice.routeId, "a lápide de Alice continua");
  assert.equal((await entrega({ type: "GOSSIP", item: post })).vistos.length, 0, "o post não volta");
  assert.equal(await cacheNode.getLocalPost(post.id), null);
});

test("lápide - a lápide de Mallory guardada primeiro não é trocada pela de Alice (primeira vence), mas não esconde o post de Alice", async () => {
  liga();
  const alice = await person();
  const mallory = await person();
  const t = Date.now();
  const post = await postAssinado(alice, { ts: t - 5000 });
  await cacheNode.saveTombstone(await mallory.sign({ id: post.id, type: "tombstone", ts: t, editedAt: t }));
  await peers.handleVoxMessage({ type: "GOSSIP_DELETE", tombstone: await alice.sign({ id: post.id, type: "tombstone", ts: t - 5000, editedAt: t + 5 }) }, () => {}, "rtc");
  assert.equal((await cacheNode.getTombstone(post.id)).author, mallory.routeId);
  assert.equal((await entrega({ type: "GOSSIP", item: post })).vistos.length, 1);
});

test("lápide - a lista de ofertas não some com a lápide de Mallory, e some com a de Alice", async () => {
  liga();
  const alice = await person();
  const mallory = await person();
  const oferta = { id: novoId(), author: alice.routeId, type: "listing" };
  await cacheNode.saveTombstone(await mallory.sign({ id: oferta.id, type: "tombstone", ts: Date.now(), editedAt: Date.now() }));
  assert.equal((await listingUi.filterListingsByStoredTombstones([oferta], cacheNode.getTombstone)).length, 1);
  await cacheNode.saveTombstone(await alice.sign({ id: oferta.id, type: "tombstone", ts: Date.now(), editedAt: Date.now() }));
  assert.equal((await listingUi.filterListingsByStoredTombstones([oferta], cacheNode.getTombstone)).length, 0);
});

test("lápide - memória central: a lápide de Alice guardada não é trocada pela de Mallory e o post de Alice não volta", async () => {
  liga();
  const alice = await person();
  const mallory = await person();
  const post = await postAssinado(alice, { ts: 1000 });
  const doDona = await alice.sign({ id: post.id, type: "tombstone", kind: "post-tombstone", ts: 1000, editedAt: 5000 });
  assert.equal(await hydrate.hydrateTombstones([doDona]), 1);
  const rival = await mallory.sign({ id: post.id, type: "tombstone", kind: "post-tombstone", ts: 1000, editedAt: 9000 });
  assert.equal(await hydrate.hydrateTombstones([rival]), 0);
  assert.equal((await cacheNode.getTombstone(post.id)).author, alice.routeId);
  assert.equal(await cacheNode.saveLocalPost(post), false, "o post de Alice segue apagado");
});
