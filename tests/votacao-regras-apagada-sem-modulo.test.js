/**
 * @file Votação: a lápide de proposta que chega quando o módulo das regras não carrega (sem rede, fora do precache)
 * ainda anota o id apagado. Depois que o módulo volta, outra conta não republica o mesmo id com regras novas, nem pela
 * malha (`GOSSIP_DELETE`) nem pela memória central (`hydrateTombstones`).
 */
import { registerHooks } from "node:module";
import test from "node:test";
import assert from "node:assert/strict";

let moduloFalha = false;
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (moduloFalha && specifier.endsWith("vote-locked-rules.js")) throw new Error("sem rede: vote-locked-rules.js fora do precache");
    return nextResolve(specifier, context);
  },
});

await import("./setup.js");
const peers = await import("../client/js/peers.js");
const cacheNode = await import("../client/js/cache-node.js");
const { hydratePosts, hydrateTombstones } = await import("../client/js/central-memory-hydrate.js");
const { person } = await import("./signer.js");

const AGORA = Date.now();

/** Liga a malha com o armazenamento limpo. */
function ligaMalha() {
  localStorage.clear();
  peers.savePeerSettings({ enabled: true, dailyCapMb: 50, wifiOnly: false });
}

const entrega = (msg) => peers.handleVoxMessage(msg, () => {}, "rtc");
const proposta = (id) => ({ id, type: "governance-proposal", communityId: "c1", title: "t", body: "b", createdAt: AGORA - 60_000, closesAt: AGORA + 86_400_000, minQuorum: 5, ts: AGORA - 60_000 });
const lapide = (id) => ({ id, type: "tombstone", ts: AGORA - 30_000, editedAt: AGORA - 30_000 });

/**
 * A mesma proposta, assinada por outra conta, com quórum 1 e prazo vencido.
 * @param {object} assinada Proposta original.
 * @returns {object}
 */
function sequestro(assinada) {
  const { sig: _sig, pubKey: _pubKey, author: _author, sigv: _sigv, ...corpo } = assinada;
  return { ...corpo, closesAt: AGORA - 1000, minQuorum: 1, ts: AGORA };
}

test("pela malha: lápide com o módulo fora do ar ainda barra a republicação por outra conta", async () => {
  ligaMalha();
  const [autora, outra] = [await person(), await person()];
  const id = `prop_${AGORA}_malha`;
  const original = await autora.sign(proposta(id));
  await entrega({ type: "GOSSIP", item: original });
  moduloFalha = true;
  try {
    await entrega({ type: "GOSSIP_DELETE", tombstone: await autora.sign(lapide(id)) });
  } finally {
    moduloFalha = false;
  }
  assert.ok(JSON.parse(localStorage.getItem("vox-locked-deleted-ids") || "[]").includes(id), "id apagado não anotado");
  await entrega({ type: "GOSSIP", item: await outra.sign(sequestro(original)) });
  assert.equal(await cacheNode.getLocalPost(id), null);
});

test("pela memória central: lápide com o módulo fora do ar ainda barra a republicação por outra conta", async () => {
  ligaMalha();
  const [autora, outra] = [await person(), await person()];
  const id = `prop_${AGORA}_central`;
  const original = await autora.sign(proposta(id));
  await hydratePosts([original]);
  moduloFalha = true;
  try {
    await hydrateTombstones([await autora.sign(lapide(id))]);
  } finally {
    moduloFalha = false;
  }
  await hydratePosts([await outra.sign(sequestro(original))]);
  assert.equal(await cacheNode.getLocalPost(id), null);
});
