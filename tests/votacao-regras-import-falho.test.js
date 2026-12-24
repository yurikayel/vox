/**
 * @file Votação sem o módulo das regras: quando o `import()` de `vote-locked-rules.js` falha (sem rede, fora do
 * precache), proposta e convocação são recusadas sem lançar erro, e os outros posts do mesmo lote continuam entrando
 * pela malha, pela memória central e pela restauração de "meus posts".
 */
import "./setup.js";
import { register } from "node:module";
import test from "node:test";
import assert from "node:assert/strict";
import * as peers from "../client/js/peers.js";
import * as cacheNode from "../client/js/cache-node.js";
import { hydratePosts } from "../client/js/central-memory-hydrate.js";
import { restoreOwnPostEntries } from "../client/js/own-posts.js";
import { isSupersededLocally } from "../client/js/post-supersede.js";
import { person } from "./signer.js";

register("./helpers/regras-import-falho-hook.mjs", import.meta.url);

const AGORA = Date.now();
let seq = 0;
const uid = (prefixo) => `${prefixo}_${AGORA}_semregras${++seq}`;

/** Liga a malha com o armazenamento limpo. */
function ligaMalha() {
  localStorage.clear();
  peers.savePeerSettings({ enabled: true, dailyCapMb: 50, wifiOnly: false });
}

const proposta = (id) => ({ id, type: "governance-proposal", communityId: "c1", title: "t", body: "b", createdAt: AGORA - 60_000, closesAt: AGORA + 86_400_000, minQuorum: 1, ts: AGORA - 60_000 });
const comum = (id) => ({ id, type: "post", title: "oi", body: "post comum", ts: AGORA - 30_000 });
const guardado = async (id) => Boolean(await cacheNode.getLocalPost(id));

test("o módulo das regras não carrega neste arquivo", async () => {
  await assert.rejects(import("../client/js/vote-locked-rules.js"));
});

test("malha: a proposta é recusada sem erro e o post comum seguinte entra", async () => {
  ligaMalha();
  const a = await person();
  const [p, c] = [uid("prop"), uid("post")];
  await peers.handleVoxMessage({ type: "GOSSIP", item: await a.sign(proposta(p)) }, () => {}, "rtc");
  await peers.handleVoxMessage({ type: "GOSSIP", item: await a.sign(comum(c)) }, () => {}, "rtc");
  assert.equal(await guardado(p), false);
  assert.equal(await guardado(c), true);
});

test("memória central: no lote [proposta, comum], o comum entra", async () => {
  ligaMalha();
  const a = await person();
  const [p, c] = [uid("prop"), uid("post")];
  const n = await hydratePosts([await a.sign(proposta(p)), await a.sign(comum(c))]);
  assert.equal(n, 1);
  assert.equal(await guardado(p), false);
  assert.equal(await guardado(c), true);
});

test("restauração de meus posts: no arquivo [proposta, comum], o comum volta", async () => {
  ligaMalha();
  const a = await person();
  const [p, c] = [uid("prop"), uid("post")];
  const entradas = [{ post: await a.sign(proposta(p)) }, { post: await a.sign(comum(c)) }];
  const deps = { isSuperseded: (post) => isSupersededLocally(post), verify: async () => true, blobForPost: async () => null, save: (post) => cacheNode.saveLocalPost(post) };
  const r = await restoreOwnPostEntries(entradas, a.routeId, deps);
  assert.deepEqual(r, { restored: 1, skipped: 1 });
  assert.equal(await guardado(c), true);
});

test("edição de proposta já guardada é recusada e apagar não lança", async () => {
  ligaMalha();
  const a = await person();
  const p = uid("prop");
  const original = await a.sign(proposta(p));
  await cacheNode.saveLocalPost(original);
  const { sig: _sig, pubKey: _pubKey, sigv: _sigv, ...corpo } = original;
  await peers.handleVoxMessage({ type: "GOSSIP_UPDATE", item: await a.sign({ ...corpo, title: "novo", editedAt: Date.now() }) }, () => {}, "rtc");
  assert.equal((await cacheNode.getLocalPost(p)).title, "t");
  await peers.handleVoxMessage({ type: "GOSSIP_DELETE", item: await a.sign({ id: p, deleted: true, editedAt: Date.now() + 1, ts: original.ts }) }, () => {}, "rtc");
});
