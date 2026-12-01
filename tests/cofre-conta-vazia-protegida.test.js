/**
 * Complementa `cofre-conta-com-dados.test.js` com o que ele não exercita:
 * 1) a conta com nome escolhido, Pix ou login social NÃO é descartável: fica mesmo vazia;
 * 2) o cartão de perfil da conta removida sai junto com ela;
 * 3) no fluxo real (`restoreFromPassphraseVault`), a conta provisória vazia já saiu quando a função retorna (a limpeza é
 *    esperada), e a que tem conversa fica;
 * 4) a leitura do aparelho inteiro só é estrita quando pedida: o outro chamador (conferir id repetido) segue sem lançar.
 */
import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import { mockStores, MockIndexedDBStore } from "./setup.js";
import * as localAccount from "../client/js/identity/index.js";
import * as cacheNode from "../client/js/cache-node.js";
import { restoreOrBindGoogleIdentity } from "../client/js/vault/oauth-vault.js";
import { restoreFromPassphraseVault, savePassphraseVault } from "../client/js/vault/passphrase-vault.js";
import * as profileDirectory from "../client/js/profile-directory.js";
import * as keyLock from "../client/js/identity/key-lock.js";
import { cleanupSupersededIdentity } from "../client/js/vault/passphrase-vault.js";

await import("../client/js/identity/dm-owner-source.js").catch(() => null);

function wipeDevice() {
  localStorage.clear();
  for (const store of mockStores.values()) store.map?.clear();
  keyLock.__resetKeyLockForTests?.();
  localAccount.wipeLocalAccount();
}
beforeEach(() => wipeDevice());

const naLista = (id) => localAccount.listVaultAccountsSync().some((c) => c.routeId === id);

/** Conta anterior vazia, preparada por `prepara`, depois a troca para uma conta nova; devolve os dois ids. */
async function anteriorVaziaDepoisTroca(prepara) {
  const anterior = (await localAccount.ensureLocalAccount()).routeId;
  prepara?.(anterior);
  await localAccount.syncActiveAccountToVault();
  const nova = (await localAccount.createAdditionalAccount({ displayName: "Conta nova" })).routeId;
  assert.notEqual(anterior, nova);
  return { anterior, nova };
}

const PREPAROS = {
  "nome escolhido": () => localAccount.setDisplayName("Maria da Silva"),
  "chave Pix": () => localAccount.setPixKey({ normalized: "11999998888", type: "phone", masked: "(11) *****-8888" }),
  "login social": null,
};

/** Marca a conta como ligada a um login social direto no cofre de contas (a conta nova já existe, sem o mesmo login). */
function ligaALoginSocial(id) {
  const mapa = JSON.parse(localStorage.getItem("vox-accounts-vault-v1") || "{}");
  mapa[id].enrichment = { displayName: "Maria", oauthProvider: "google", oauthSub: "sub-x", oauthEmail: "m@example.com" };
  localStorage.setItem("vox-accounts-vault-v1", JSON.stringify(mapa));
}

for (const [nome, prepara] of Object.entries(PREPAROS)) {
  test(`conta anterior vazia, mas com ${nome}: não é descartável e fica na lista`, async () => {
    const { anterior, nova } = await anteriorVaziaDepoisTroca(prepara);
    if (!prepara) ligaALoginSocial(anterior);
    assert.equal(localAccount.isAccountDisposable(anterior), false, "premissa: a conta deixou de ser descartável");
    await cleanupSupersededIdentity(anterior, nova, "Conta nova");
    assert.equal(naLista(anterior), true, "só a conta provisória (nome padrão, sem Pix nem login) pode ser apagada");
  });
}

test("o cartão de perfil da conta anterior vazia sai junto com ela", async () => {
  const { anterior, nova } = await anteriorVaziaDepoisTroca(() => {});
  profileDirectory.setProfileCard(anterior, { displayName: "Cartão da anterior" });
  assert.ok(profileDirectory.getProfileCard(anterior), "premissa: o cartão existe");
  await cleanupSupersededIdentity(anterior, nova, "Conta nova");
  assert.equal(naLista(anterior), false);
  assert.equal(profileDirectory.getProfileCard(anterior) ?? null, null, "sem a conta, o cartão não fica órfão");
});

const PASS = "senha soberana de teste 2026";

/** Cofre da conta Y salvo; depois uma conta provisória (nome padrão) passa a ser a ativa. Devolve os dois ids. */
async function cofreDeYComProvisoriaAtiva() {
  const y = (await localAccount.ensureLocalAccount()).routeId;
  assert.equal((await savePassphraseVault(PASS)).ok, true);
  const provisoria = (await localAccount.createAdditionalAccount({})).routeId;
  assert.notEqual(provisoria, y);
  assert.ok(localAccount.isAccountDisposable(provisoria), "premissa: a provisória é descartável pelo nome");
  return { y, provisoria };
}

test("restaurar o cofre: a conta provisória vazia já saiu quando a restauração retorna", async () => {
  const { y, provisoria } = await cofreDeYComProvisoriaAtiva();
  const res = await restoreFromPassphraseVault(PASS);
  assert.equal(res.ok, true);
  assert.equal(res.routeId, y);
  assert.equal(naLista(provisoria), false, "a limpeza é esperada: nada fica para depois do retorno");
});

test("restaurar o cofre com a leitura das conversas lenta: a restauração espera a limpeza terminar", async () => {
  const { provisoria } = await cofreDeYComProvisoriaAtiva();
  const store = mockStores.get("dm-threads");
  const original = store.getAll;
  let leituraTerminou = false;
  store.getAll = () => {
    const req = { onsuccess: null, onerror: null, result: [] };
    setTimeout(() => {
      leituraTerminou = true;
      req.result = Array.from(store.map.values());
      req.onsuccess?.();
    }, 1500);
    return req;
  };
  try {
    assert.equal((await restoreFromPassphraseVault(PASS)).ok, true);
    assert.equal(leituraTerminou, true, "a restauração não retorna enquanto a limpeza ainda lê as conversas");
    assert.equal(naLista(provisoria), false);
  } finally {
    store.getAll = original;
  }
});

/** Dá a Y um login social no cofre de contas e deixa uma conta provisória ativa; devolve os dois ids. */
async function yComLoginSocialEProvisoriaAtiva() {
  const y = (await localAccount.ensureLocalAccount()).routeId;
  await localAccount.syncActiveAccountToVault();
  ligaALoginSocial(y);
  const provisoria = (await localAccount.createAdditionalAccount({})).routeId;
  assert.ok(localAccount.isAccountDisposable(provisoria), "premissa: a provisória é descartável pelo nome");
  return { y, provisoria };
}

const PERFIL_GOOGLE = { sub: "sub-x", email: "m@example.com", name: "Maria", picture: "" };

test("login social que volta à conta de Y: a provisória vazia já saiu quando o login retorna", async () => {
  const { y, provisoria } = await yComLoginSocialEProvisoriaAtiva();
  const res = await restoreOrBindGoogleIdentity(PERFIL_GOOGLE);
  assert.equal(res.routeId, y, "premissa: o login levou à conta de Y");
  assert.equal(naLista(provisoria), false);
});

test("login social que volta à conta de Y: a provisória com conversa fica", async () => {
  const { provisoria } = await yComLoginSocialEProvisoriaAtiva();
  await cacheNode.saveDmMessage({ id: "dm_fluxo_2", peerAddress: "vx_amigo_x", from: provisoria, to: "vx_amigo_x", text: "oi", ts: 1 });
  await restoreOrBindGoogleIdentity(PERFIL_GOOGLE);
  assert.equal(naLista(provisoria), true);
});

test("restaurar o cofre: a conta provisória com conversa fica na lista", async () => {
  const { provisoria } = await cofreDeYComProvisoriaAtiva();
  await cacheNode.saveDmMessage({ id: "dm_fluxo_1", peerAddress: "vx_amigo_x", from: provisoria, to: "vx_amigo_x", text: "oi", ts: 1 });
  assert.equal((await restoreFromPassphraseVault(PASS)).ok, true);
  assert.equal(naLista(provisoria), true);
});

test("a leitura do aparelho inteiro não lança por padrão (conferir id repetido) e só lança no modo estrito", async () => {
  const store = mockStores.get("dm-threads") ?? new MockIndexedDBStore();
  mockStores.set("dm-threads", store);
  const original = store.getAll;
  store.getAll = () => {
    const req = { onsuccess: null, onerror: null, error: new Error("leitura falhou") };
    queueMicrotask(() => req.onerror?.());
    return req;
  };
  try {
    assert.deepEqual(await cacheNode.getAllDmMessagesOnDevice(), [], "padrão: falha vira lista vazia");
    await assert.rejects(() => cacheNode.getAllDmMessagesOnDevice({ strict: true }));
  } finally {
    store.getAll = original;
  }
});
