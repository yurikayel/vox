/**
 * P0 (perda de dados): restaurar o cofre ou entrar por login social troca a conta ativa e, até aqui, apagava a anterior
 * (chave, frase e chaves travadas) só porque o nome era o padrão `vx_`, sem olhar se havia post ou conversa nela. Agora a conta
 * anterior só sai se estiver vazia; com dado seu neste aparelho, fica na lista de contas, com a chave e a frase.
 *
 * As conversas são contadas pela conta dona (`owner`), na ordem real: a DM é gravada com a conta anterior ainda ativa (pelo
 * caminho de envio ou de recebimento), só depois vem a troca e a limpeza. Quando não dá para ler o armazém, a conta fica.
 */
import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import { mockStores } from "./setup.js";
import * as localAccount from "../client/js/identity/index.js";
import * as cacheNode from "../client/js/cache-node.js";
import * as dmMsg from "../client/js/dm-messenger.js";
import * as keyLock from "../client/js/identity/key-lock.js";
import { ingestVerified as ingestDecryptedEnvelope } from "./helpers/dm-auth.js";
import { cleanupSupersededIdentity } from "../client/js/vault/passphrase-vault.js";

await import("../client/js/identity/dm-owner-source.js").catch(() => null);

const X = "vx_amigo_externo_x";

/** Aparelho zerado (contas, DMs e chaves travadas). */
function wipeDevice() {
  localStorage.clear();
  for (const store of mockStores.values()) store.map?.clear();
  keyLock.__resetKeyLockForTests?.();
  localAccount.wipeLocalAccount();
}

beforeEach(() => wipeDevice());

/** A conta anterior, ainda ativa, com nome padrão e sem Pix nem login: descartável pelo nome. */
async function contaAnterior() {
  const anterior = (await localAccount.ensureLocalAccount()).routeId;
  assert.ok(localAccount.isAccountDisposable(anterior), "premissa: a conta anterior é 'descartável' pelo nome");
  return anterior;
}

/** Troca a conta ativa (a anterior deixa de ser a ativa) e devolve a nova. */
async function trocaParaContaNova(anterior) {
  const nova = (await localAccount.createAdditionalAccount({ displayName: "Conta nova" })).routeId;
  assert.notEqual(anterior, nova);
  assert.notEqual(localAccount.getActiveUser?.() ?? nova, anterior, "premissa: a anterior já não é a ativa");
  return nova;
}

const naLista = (id) => localAccount.listVaultAccountsSync().some((c) => c.routeId === id);

/** Faz o armazém de DMs falhar na leitura; devolve a função que desfaz. */
function armazemDeDmFalha(modo) {
  const store = mockStores.get("dm-threads");
  assert.ok(store, "premissa: o armazém de DMs existe");
  const original = store.getAll;
  store.getAll = () => {
    if (modo === "lanca") throw new Error("armazém indisponível");
    const req = { onsuccess: null, onerror: null, error: new Error("leitura falhou") };
    queueMicrotask(() => req.onerror?.());
    return req;
  };
  return () => {
    store.getAll = original;
  };
}

test("conta anterior vazia: sai da lista (a limpeza das contas provisórias segue funcionando)", async () => {
  const anterior = await contaAnterior();
  const nova = await trocaParaContaNova(anterior);
  await cleanupSupersededIdentity(anterior, nova, "Conta nova");
  assert.equal(naLista(anterior), false);
  assert.equal(naLista(nova), true);
});

test("conversa enviada com a anterior ativa, depois a troca: a anterior fica na lista", async () => {
  const anterior = await contaAnterior();
  await cacheNode.saveDmMessage({ id: "dm_cofre_1", peerAddress: X, from: anterior, to: X, text: "oi", ts: 1, status: "delivered" });
  const nova = await trocaParaContaNova(anterior);
  assert.deepEqual(await cacheNode.getAllDmMessages(), [], "premissa: a conta nova não enxerga a conversa da anterior");
  await cleanupSupersededIdentity(anterior, nova, "Conta nova");
  assert.equal(naLista(anterior), true, "a conta com conversa não pode ser apagada sem perguntar");
});

test("conversa recebida pelo caminho real com a anterior ativa, depois a troca: a anterior fica", async () => {
  const anterior = await contaAnterior();
  const raw = dmMsg.serializeDmPayload({ text: "oi, recebida" });
  assert.equal(await ingestDecryptedEnvelope({ id: "dm_cofre_2", from: X, to: anterior, ts: Date.now() }, raw), true);
  const nova = await trocaParaContaNova(anterior);
  await cleanupSupersededIdentity(anterior, nova, "Conta nova");
  assert.equal(naLista(anterior), true);
});

test("a conversa guardada com owner 'sem dono' ('?') conta como dado: a anterior fica", async () => {
  const anterior = await contaAnterior();
  await cacheNode.saveDmMessage({ id: "dm_cofre_3", owner: "?", peerAddress: X, from: X, to: "carteira_do_aparelho", text: "?", ts: 2 });
  const nova = await trocaParaContaNova(anterior);
  await cleanupSupersededIdentity(anterior, nova, "Conta nova");
  assert.equal(naLista(anterior), true, "na dúvida de quem é a conversa, não se apaga a chave");
});

test("conta anterior com um post próprio neste aparelho: fica na lista", async () => {
  const anterior = await contaAnterior();
  await cacheNode.saveLocalPost({ id: "post_cofre_1", type: "topic", author: anterior, owner: anterior, title: "Meu", body: "texto", ts: 3 });
  assert.equal(await localAccount.countOwnPosts(anterior), 1, "premissa: o post é visto como da conta");
  const nova = await trocaParaContaNova(anterior);
  await cleanupSupersededIdentity(anterior, nova, "Conta nova");
  assert.equal(naLista(anterior), true, "a conta com post não pode ser apagada sem perguntar");
});

test("conversa de outra conta no aparelho não segura uma conta anterior vazia", async () => {
  const anterior = await contaAnterior();
  const nova = await trocaParaContaNova(anterior);
  await cacheNode.saveDmMessage({ id: "dm_cofre_4", peerAddress: X, from: nova, to: X, text: "oi", ts: 4, status: "delivered" });
  await cleanupSupersededIdentity(anterior, nova, "Conta nova");
  assert.equal(naLista(anterior), false);
  assert.equal(naLista(nova), true);
});

for (const modo of ["lanca", "erro"]) {
  test(`armazém de DMs que não lê (${modo}): a conta anterior fica, mesmo vazia`, async () => {
    const anterior = await contaAnterior();
    const nova = await trocaParaContaNova(anterior);
    const desfaz = armazemDeDmFalha(modo);
    try {
      await cleanupSupersededIdentity(anterior, nova, "Conta nova");
    } finally {
      desfaz();
    }
    assert.equal(naLista(anterior), true, "sem conseguir ler, 'não sei' não pode virar 'está vazia'");
  });
}
