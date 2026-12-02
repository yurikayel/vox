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
import * as hydrate from "../client/js/central-memory-hydrate.js";
import * as listingUi from "../client/js/listing-ui.js";
import { setBroadcastChannel } from "../client/js/peers-transport.js";
import * as localAccount from "../client/js/identity/index.js";
import { openDB, LOCAL_POSTS_STORE } from "../client/js/cache-node-db.js";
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

const lapideDe = (autor, id, t, extra = {}) => autor.sign({ id, type: "tombstone", kind: "post-tombstone", ts: 1000, editedAt: t, ...extra });
const entregaLapide = (tombstone) => peers.handleVoxMessage({ type: "GOSSIP_DELETE", tombstone }, () => {}, "rtc");

test("lápide - Alice apaga, Mallory manda a dela: a de Alice fica e o post não volta", async () => {
  liga();
  const alice = await person();
  const mallory = await person();
  const t = Date.now();
  const post = await postAssinado(alice, { ts: t - 5000 });
  await entregaLapide(await lapideDe(alice, post.id, t));
  for (const quando of [t - 1000, t + 60000]) await entregaLapide(await lapideDe(mallory, post.id, quando));
  assert.equal((await cacheNode.getTombstone(post.id, alice.routeId)).author, alice.routeId);
  assert.equal((await entrega({ type: "GOSSIP", item: post })).vistos.length, 0, "o post não volta");
  assert.equal(await cacheNode.getLocalPost(post.id), null);
});

test("lápide - Mallory manda a dela primeiro, a de Alice chega depois e é guardada: o post não volta", async () => {
  liga();
  const alice = await person();
  const mallory = await person();
  const t = Date.now();
  const post = await postAssinado(alice, { ts: t - 5000 });
  await entregaLapide(await lapideDe(mallory, post.id, t));
  const { repassado, fim } = observaRepasse();
  try {
    await entregaLapide(await lapideDe(alice, post.id, t - 100));
  } finally {
    fim();
  }
  assert.equal(repassado.length, 1, "a lápide verdadeira é aceita e repassada");
  assert.equal((await cacheNode.getTombstone(post.id, mallory.routeId)).author, mallory.routeId, "a de Mallory segue guardada, sem efeito");
  assert.equal((await entrega({ type: "GOSSIP", item: post })).vistos.length, 0, "o post não volta");
});

test("lápide - só a lápide de Mallory guardada: o post de Alice entra", async () => {
  liga();
  const alice = await person();
  const mallory = await person();
  const post = await postAssinado(alice, { ts: Date.now() - 5000 });
  await entregaLapide(await lapideDe(mallory, post.id, Date.now()));
  assert.equal((await entrega({ type: "GOSSIP", item: post })).vistos.length, 1);
  assert.ok(await cacheNode.getLocalPost(post.id));
});

test("lápide - a lista de ofertas não some com a lápide de Mallory, e some com a de Alice", async () => {
  liga();
  const alice = await person();
  const mallory = await person();
  const oferta = { id: novoId(), author: alice.routeId, type: "listing" };
  await cacheNode.saveTombstone(await lapideDe(mallory, oferta.id, Date.now()));
  assert.equal((await listingUi.filterListingsByStoredTombstones([oferta], cacheNode.getTombstone)).length, 1);
  await cacheNode.saveTombstone(await lapideDe(alice, oferta.id, Date.now()));
  assert.equal((await listingUi.filterListingsByStoredTombstones([oferta], cacheNode.getTombstone)).length, 0);
});

test("lápide - memória central, nas duas ordens: a de Alice vale mesmo com a de Mallory guardada, e só a de Mallory não esconde o post", async () => {
  liga();
  const alice = await person();
  const mallory = await person();
  const post = await postAssinado(alice, { ts: 1000 });
  assert.equal(await hydrate.hydrateTombstones([await lapideDe(alice, post.id, 5000), await lapideDe(mallory, post.id, 9000)]), 2);
  assert.equal(await cacheNode.saveLocalPost(post), false, "Alice, depois Mallory: o post segue apagado");
  const outro = await postAssinado(alice, { ts: 1000 });
  assert.equal(await hydrate.hydrateTombstones([await lapideDe(mallory, outro.id, 9000)]), 1);
  assert.equal(await hydrate.hydrateTombstones([await lapideDe(alice, outro.id, 5000)]), 1, "a verdadeira entra depois da falsa");
  assert.equal(await cacheNode.saveLocalPost(outro), false, "Mallory, depois Alice: o post segue apagado");
  const livre = await postAssinado(alice, { ts: 1000 });
  await hydrate.hydrateTombstones([await lapideDe(mallory, livre.id, 9000)]);
  assert.equal(await cacheNode.saveLocalPost(livre), true, "só a de Mallory: o post entra");
});

test("lápide - registro antigo de um autor só continua sendo lido", async () => {
  liga();
  const alice = await person();
  const id = novoId();
  const velha = await alice.sign({ id, type: "tombstone", kind: "post-tombstone", ts: 1000, editedAt: 5000 });
  const db = await openDB();
  await new Promise((ok) => {
    const tx = db.transaction(LOCAL_POSTS_STORE, "readwrite");
    tx.objectStore(LOCAL_POSTS_STORE).put({ ...velha, _wire: 1 });
    tx.oncomplete = ok;
  });
  assert.equal((await cacheNode.getTombstone(id, alice.routeId)).editedAt, 5000);
  assert.equal((await cacheNode.getAllTombstones()).filter((x) => x.id === id).length, 1);
});

test("lápide - getAllTombstones devolve as duas lápides na forma assinada e cada uma verifica", async () => {
  liga();
  const alice = await person();
  const mallory = await person();
  const id = novoId();
  await cacheNode.saveTombstone(await lapideDe(mallory, id, 7000));
  await cacheNode.saveTombstone(await lapideDe(alice, id, 5000));
  const todas = (await cacheNode.getAllTombstones()).filter((x) => x.id === id);
  assert.deepEqual(todas.map((x) => x.author).sort(), [alice.routeId, mallory.routeId].sort());
  for (const x of todas) {
    assert.equal("outros" in x || "_wire" in x, false, "sem campos locais");
    assert.equal(await localAccount.verifyPayload(x), true);
  }
});

test("lápide - teto por id: a 17ª lápide de autor desconhecido é recusada e as guardadas ficam", async () => {
  liga();
  const id = novoId();
  const donos = [];
  for (let i = 0; i < 16; i += 1) {
    const p = await person();
    donos.push(p);
    assert.equal(await cacheNode.saveTombstone(await lapideDe(p, id, 5000 + i)), true, `lápide ${i}`);
  }
  const extra = await person();
  assert.equal(await cacheNode.saveTombstone(await lapideDe(extra, id, 9000)), false);
  assert.equal(await cacheNode.getTombstone(id, extra.routeId), null);
  assert.equal((await cacheNode.getAllTombstones()).filter((x) => x.id === id).length, 16);
  assert.equal(await cacheNode.saveTombstone(await lapideDe(donos[3], id, 9999)), true, "quem já tem lápide ainda pode atualizá-la");
});

test("lápide - com a lápide de Mallory guardada primeiro, a edição antiga de Alice é recusada depois que ela apaga", async () => {
  liga();
  const alice = await person();
  const mallory = await person();
  const t = Date.now();
  const id = novoId();
  await entregaLapide(await lapideDe(mallory, id, t));
  await entregaLapide(await lapideDe(alice, id, t - 100));
  const edicao = await alice.sign({ id, type: "post", body: "editado", ts: t - 5000, editedAt: t - 200 });
  assert.equal((await entregaUpdate(edicao)).length, 0, "a lápide de Alice vence a edição mais velha");
});

test("lápide - lápide de Mallory com `outros` forjado é recusada e o post de Alice entra", async () => {
  liga();
  const alice = await person();
  const mallory = await person();
  const post = await postAssinado(alice, { ts: Date.now() - 5000 });
  const forjada = { id: post.id, author: alice.routeId, type: "tombstone", ts: 1, editedAt: Date.now() + 1e9 };
  const lapide = await lapideDe(mallory, post.id, Date.now(), { outros: { [alice.routeId]: forjada } });
  assert.equal(await cacheNode.saveTombstone(lapide), false, "o campo reservado não entra");
  await entregaLapide(lapide);
  assert.equal(await cacheNode.getTombstone(post.id, alice.routeId), null);
  assert.equal((await entrega({ type: "GOSSIP", item: post })).vistos.length, 1, "o post de Alice entra");
});

test("lápide - entrada de `outros` com id ou autor que não bate com a chave é ignorada na leitura; tipo estranho é recusado", async () => {
  liga();
  const alice = await person();
  const id = novoId();
  const db = await openDB();
  const falsa = { id, author: alice.routeId, editedAt: Date.now() + 1e9 };
  await new Promise((ok) => {
    const tx = db.transaction(LOCAL_POSTS_STORE, "readwrite");
    tx.objectStore(LOCAL_POSTS_STORE).put({ id, type: "tombstone", author: "vx_outro", editedAt: 1, _wire: 1, outros: { [alice.routeId]: { ...falsa, id: "outro" }, vx_x: falsa } });
    tx.oncomplete = ok;
  });
  assert.equal(await cacheNode.getTombstone(id, alice.routeId), null);
  assert.equal((await cacheNode.getAllTombstones()).filter((x) => x.id === id).length, 1);
  assert.equal(await cacheNode.saveTombstone({ id: novoId(), author: alice.routeId, type: "post" }), false);
});

test("lápide - item de tipo lápide forjado por GOSSIP ou GOSSIP_UPDATE não vira lápide guardada e o post de Alice entra", async () => {
  liga();
  const alice = await person();
  const mallory = await person();
  for (const tipo of ["GOSSIP", "GOSSIP_UPDATE"]) {
    const post = await postAssinado(alice, { ts: Date.now() - 5000 });
    const forjada = { id: post.id, author: alice.routeId, editedAt: Date.now() + 1e9, sig: "x" };
    const item = await mallory.sign({ id: post.id, type: "tombstone", ts: Date.now(), editedAt: Date.now(), outros: { [alice.routeId]: forjada } });
    await entrega({ type: tipo, item });
    assert.equal((await cacheNode.getAllTombstones()).some((x) => x.author === alice.routeId && x.id === post.id), false, `${tipo}: sem lápide de Alice`);
    assert.equal(await cacheNode.getTombstone(post.id, alice.routeId), null);
    assert.equal((await entrega({ type: "GOSSIP", item: post })).vistos.length, 1, `${tipo}: o post de Alice entra`);
  }
  const simples = await mallory.sign({ id: novoId(), type: "tombstone", ts: Date.now(), editedAt: Date.now() });
  for (const tipo of ["GOSSIP", "GOSSIP_UPDATE"]) await entrega({ type: tipo, item: simples });
  assert.equal(await cacheNode.getTombstone(simples.id, mallory.routeId), null, "lápide só entra por GOSSIP_DELETE");
  assert.equal(await cacheNode.saveLocalPost({ id: novoId(), type: "post", kind: "post-tombstone", author: alice.routeId }), false);
  assert.equal(await cacheNode.saveLocalPost({ id: novoId(), type: "post", author: alice.routeId, outros: {} }), false);
});

test("lápide - item de tipo lápide com `outros` forjado pela memória central não é gravado e o post de Alice entra", async () => {
  liga();
  const alice = await person();
  const mallory = await person();
  const post = await postAssinado(alice, { ts: Date.now() - 5000 });
  const forjada = { id: post.id, author: alice.routeId, editedAt: Date.now() + 1e9, sig: "x" };
  const item = await mallory.sign({ id: post.id, type: "tombstone", ts: Date.now(), editedAt: Date.now(), outros: { [alice.routeId]: forjada } });
  assert.equal(await hydrate.hydratePosts([item]), 0);
  assert.equal(await cacheNode.getTombstone(post.id, alice.routeId), null);
  assert.equal(await hydrate.hydratePosts([post]), 1, "o post de Alice entra");
});
