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
  await localAccount.syncActiveAccountToVault();
  return a;
}

const rotas = () => localAccount.listVaultAccountsSync().map((c) => c.routeId);

test("criar outra conta: a nova não herda o login e a anterior continua na lista", async () => {
  const a = await contaComLogin();
  const b = (await localAccount.createAdditionalAccount({ displayName: "Nova" })).routeId;
  assert.equal(localAccount.getProfileEnrichment(), null);
  assert.ok(rotas().includes(a), "a conta com login continua na lista");
  assert.ok(rotas().includes(b));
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
