/**
 * P0 (perda de dados): restaurar o cofre ou entrar por login social troca a conta ativa e, até aqui, apagava a anterior
 * (chave, frase e chaves travadas) só porque o nome era o padrão `vx_`, sem olhar se havia post ou conversa nela. Agora a conta
 * anterior só sai se estiver vazia; com dado seu neste aparelho, fica na lista de contas, com a chave e a frase.
 */
import test from "node:test";
import assert from "node:assert/strict";
import "./setup.js";
import * as localAccount from "../client/js/identity/index.js";
import * as cacheNode from "../client/js/cache-node.js";
import { cleanupSupersededIdentity } from "../client/js/vault/passphrase-vault.js";

/** A conta anterior (nome padrão, sem Pix nem login) e a que ficou depois da troca; a anterior já não é a ativa. */
async function contaAnteriorEContaNova() {
  localStorage.clear();
  localAccount.wipeLocalAccount();
  const anterior = (await localAccount.ensureLocalAccount()).routeId;
  const nova = (await localAccount.createAdditionalAccount({ displayName: "Conta nova" })).routeId;
  assert.notEqual(anterior, nova);
  assert.ok(localAccount.isAccountDisposable(anterior), "premissa: a conta anterior é 'descartável' pelo nome");
  return { anterior, nova };
}

const naLista = (id) => localAccount.listVaultAccountsSync().some((c) => c.routeId === id);

test("conta anterior vazia: sai da lista (a limpeza das contas provisórias segue funcionando)", async () => {
  const { anterior, nova } = await contaAnteriorEContaNova();
  await cleanupSupersededIdentity(anterior, nova, "Conta nova");
  assert.equal(naLista(anterior), false);
  assert.equal(naLista(nova), true);
});

test("conta anterior com uma conversa neste aparelho: fica na lista, com a chave", async () => {
  const { anterior, nova } = await contaAnteriorEContaNova();
  await cacheNode.saveDmMessage({ id: "dm_cofre_1", peerAddress: "vx_outra", from: anterior, to: "vx_outra", text: "oi", ts: 1, status: "delivered" });
  await cleanupSupersededIdentity(anterior, nova, "Conta nova");
  assert.equal(naLista(anterior), true, "a conta com conversa não pode ser apagada sem perguntar");
});

test("conversa recebida (a conta é o destino) também conta", async () => {
  const { anterior, nova } = await contaAnteriorEContaNova();
  await cacheNode.saveDmMessage({ id: "dm_cofre_2", peerAddress: "vx_outra", from: "vx_outra", to: anterior, text: "oi", ts: 2, status: "received" });
  await cleanupSupersededIdentity(anterior, nova, "Conta nova");
  assert.equal(naLista(anterior), true);
});

test("conta anterior com um post próprio neste aparelho: fica na lista", async () => {
  const { anterior, nova } = await contaAnteriorEContaNova();
  await cacheNode.saveLocalPost({ id: "post_cofre_1", type: "topic", author: anterior, owner: anterior, title: "Meu", body: "texto", ts: 3 });
  assert.equal(await localAccount.countOwnPosts(anterior), 1, "premissa: o post é visto como da conta");
  await cleanupSupersededIdentity(anterior, nova, "Conta nova");
  assert.equal(naLista(anterior), true, "a conta com post não pode ser apagada sem perguntar");
});

test("dado de outra conta no aparelho não segura uma conta vazia", async () => {
  const { anterior, nova } = await contaAnteriorEContaNova();
  await cacheNode.saveDmMessage({ id: "dm_cofre_3", peerAddress: "vx_x", from: nova, to: "vx_x", text: "oi", ts: 4, status: "delivered" });
  await cleanupSupersededIdentity(anterior, nova, "Conta nova");
  assert.equal(naLista(anterior), false);
});
