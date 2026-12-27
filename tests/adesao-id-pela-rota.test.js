/**
 * @file Adesão, saída e adesão do fundador levam no id a rota que assina, também para quem tem carteira.
 *
 * Os outros aparelhos só aceitam `mem_<comunidade>_<rota>` e `mem_leave_<comunidade>_<rota>` com a rota do autor no
 * fim. Montado com o endereço da carteira, o registro ficaria só no aparelho de quem entrou ou saiu.
 */
import "./setup.js";
import { contaEntrou } from "./helpers/conta-entrou.js";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { installFakeDom, withToasts } from "./helpers/cov-t2-dom.mjs";
import { waitUntil } from "./helpers/wait-until.js";

const GATEWAYS = JSON.parse(readFileSync(new URL("../client/config/gateways.json", import.meta.url), "utf8"));
globalThis.fetch = async (url) => {
  if (String(url).includes("gateways.json")) return { ok: true, status: 200, json: async () => GATEWAYS, text: async () => JSON.stringify(GATEWAYS) };
  throw new Error("offline");
};

const sc = await import("../client/js/app/screens-community.js");
const cacheNode = await import("../client/js/cache-node.js");
const localAccount = await import("../client/js/identity/index.js");
const wallet = await import("../client/js/wallet.js");
const navigation = await import("../client/js/app/navigation.js");
navigation.setRoute(async () => {});

/**
 * Conta local com carteira gerada.
 * @returns {Promise<string>} rota da conta.
 */
async function contaComCarteira() {
  await cacheNode.clearLocalPosts();
  await localAccount.ensureLocalAccount();
  contaEntrou();
  if (!wallet.hasWallet()) await wallet.generateNewWallet();
  assert.ok(await wallet.getAddress(), "a carteira existe");
  return localAccount.getRouteId();
}

/**
 * Monta a página da comunidade num DOM falso e devolve os botões de entrar e sair.
 * @param {string} id comunidade.
 * @param {string} [dono] autor do post da comunidade.
 * @returns {Promise<{doc: object, join: object, leave: object}>}
 */
async function pagina(id, dono = "vx_dono") {
  await cacheNode.saveLocalPost({ id: `c_${id}`, type: "community", communityId: id, title: id, author: dono, createdAt: 1 });
  const doc = installFakeDom();
  doc.add("div", { id: "app-root" });
  const main = doc.add("main", { id: "app-main" });
  const join = doc.add("button", { id: "btn-join-comm", parent: main });
  const leave = doc.add("button", { id: "btn-leave-comm", parent: main });
  await sc.showCommunity(id, "posts");
  return { doc, join, leave };
}

test("quem tem carteira entra com a rota no id da adesão", async () => {
  const rota = await contaComCarteira();
  const { doc, join } = await pagina("bairro-carteira");
  let adesao;
  await withToasts(doc, async () => {
    join.fire("click");
    adesao = await waitUntil(async () => (await cacheNode.getLocalPosts({ type: "membership", communityId: "bairro-carteira" }))[0]);
  });
  assert.equal(adesao?.id, `mem_bairro-carteira_${rota}`);
});

test("quem tem carteira sai com a rota no id da saída", async () => {
  const rota = await contaComCarteira();
  // A tela reconhece como membro quem tem carteira pelo dono da comunidade (endereço da carteira).
  const { doc, leave } = await pagina("saida-carteira", await wallet.getAddress());
  let saida;
  await withToasts(doc, async () => {
    leave.fire("click");
    saida = await waitUntil(async () => (await cacheNode.getLocalPosts({ type: "membership_leave", communityId: "saida-carteira" }))[0]);
  });
  assert.equal(saida?.id, `mem_leave_saida-carteira_${rota}`);
});
