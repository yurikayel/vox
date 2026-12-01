/**
 * Conta nova ou restaurada não herda o login social da anterior; e a lista de contas não apaga conta nenhuma ao ser lida.
 * Antes, o nome era gravado (e o cofre sincronizado) com o login da conta anterior ainda no aparelho; a lista, ao ser lida,
 * achava duas contas com o mesmo login e apagava a anterior.
 */
import test from "node:test";
import assert from "node:assert/strict";
import "./setup.js";
import * as localAccount from "../client/js/identity/local-account.js";

const LOGIN = { displayName: "Maria Social", oauthProvider: "google", oauthSub: "sub-123", oauthEmail: "maria@example.com" };

/** Conta A com login social ativa. */
async function contaComLogin() {
  localStorage.clear();
  const a = (await localAccount.ensureLocalAccount()).routeId;
  localAccount.setProfileEnrichment(LOGIN);
  localAccount.setPixKey(PIX);
  await localAccount.syncActiveAccountToVault();
  return a;
}

const cofre = () => JSON.parse(localStorage.getItem("vox-accounts-vault-v1") || "{}");
const PIX = { normalized: "11999990000", type: "phone", masked: "(11) *****-0000" };

const rotas = () => localAccount.listVaultAccountsSync().map((c) => c.routeId);

test("criar outra conta: a nova não herda o login e a anterior continua na lista", async () => {
  const a = await contaComLogin();
  const b = (await localAccount.createAdditionalAccount({ displayName: "Nova" })).routeId;
  assert.equal(localAccount.getProfileEnrichment(), null);
  assert.ok(rotas().includes(a), "a conta com login continua na lista");
  assert.ok(rotas().includes(b));
  assert.ok(!cofre()[b].enrichment, "a entrada da nova no cofre não tem o login da anterior");
  assert.ok(!cofre()[b].avatarUrl, "nem a foto");
  assert.equal(cofre()[a].enrichment.oauthSub, LOGIN.oauthSub, "a anterior mantém o seu");
});

test("criar outra conta: o Pix da anterior não vai para a nova no cofre", async () => {
  const a = await contaComLogin();
  const b = (await localAccount.createAdditionalAccount({ displayName: "Sem Pix" })).routeId;
  assert.ok(!cofre()[b].pixKey, "a nova não tem Pix no cofre");
  assert.equal(cofre()[a].pixKey.normalized, PIX.normalized, "a anterior mantém o seu");
});

test("restaurar outra conta (pacote sem login): ela não herda o login e a anterior continua na lista", async () => {
  const a = await contaComLogin();
  const outra = await localAccount.createAdditionalAccount({ displayName: "Outra" });
  const bundle = await localAccount.exportLocalAccountBundle();
  await localAccount.switchActiveAccount(a);
  localAccount.removeVaultAccount(outra.routeId);
  assert.equal(await localAccount.importLocalAccountBundle({ ...bundle, displayName: "Restaurada", enrichment: null }), true);
  assert.equal(localAccount.getProfileEnrichment(), null);
  assert.ok(rotas().includes(a), "a conta com login continua na lista");
  assert.ok(rotas().includes(outra.routeId));
  assert.ok(!cofre()[outra.routeId].enrichment, "a restaurada não tem o login da anterior no cofre");
  assert.ok(!cofre()[outra.routeId].avatarUrl, "nem a foto");
  assert.ok(!cofre()[outra.routeId].pixKey, "nem o Pix");
});

test("ler a lista não grava no cofre nem apaga conta, mesmo com duas contas no mesmo login", async () => {
  const a = await contaComLogin();
  const b = (await localAccount.createAdditionalAccount({ displayName: "Dois" })).routeId;
  localAccount.setProfileEnrichment(LOGIN);
  await localAccount.syncActiveAccountToVault();
  const antes = localStorage.getItem("vox-accounts-vault-v1");
  const lista = rotas();
  assert.deepEqual(lista.sort(), [a, b].sort(), "mesmo login: as duas aparecem (a leitura não prova que a outra está vazia)");
  assert.equal(localStorage.getItem("vox-accounts-vault-v1"), antes, "a leitura não regravou o cofre");
  assert.ok(Object.keys(JSON.parse(antes || "{}")).includes(a), "a outra conta continua guardada");
  await localAccount.switchActiveAccount(a);
  assert.deepEqual(rotas().sort(), [a, b].sort(), "trocando de ativa, continuam as duas");
});

test("trocar para a conta com login: o login e o Pix dela voltam ao aparelho", async () => {
  const a = await contaComLogin();
  await localAccount.createAdditionalAccount({ displayName: "Outra" });
  assert.equal(localAccount.getProfileEnrichment(), null);
  assert.equal(await localAccount.switchActiveAccount(a), true);
  assert.equal(localAccount.getProfileEnrichment()?.oauthSub, LOGIN.oauthSub);
  assert.equal(localAccount.getPixKey()?.normalized, PIX.normalized);
});
