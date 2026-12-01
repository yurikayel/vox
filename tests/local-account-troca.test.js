/**
 * Troca e criação de conta: a chave de DM de cada conta volta com ela (sem chave guardada, gera uma nova, nunca a da anterior);
 * o nome ao trocar vem do cofre, depois do perfil vinculado, depois vazio; o nome dado ao criar vai para o aparelho e para o cofre;
 * e um cofre que já tem duplicatas (dado do defeito antigo) não é gravado nem apagado ao ler a lista.
 */
import test from "node:test";
import assert from "node:assert/strict";
import "./setup.js";
import * as localAccount from "../client/js/identity/local-account.js";
import * as cryptoDm from "../client/js/crypto-dm.js";

const LOGIN = { displayName: "Maria Social", oauthProvider: "google", oauthSub: "sub-123", oauthEmail: "maria@example.com" };
const PIX = { normalized: "11999990000", type: "phone", masked: "(11) *****-0000" };
const VAULT = "vox-accounts-vault-v1";
const cofre = () => JSON.parse(localStorage.getItem(VAULT) || "{}");
const gravaCofre = (v) => localStorage.setItem(VAULT, JSON.stringify(v));
const dmPub = async () => JSON.stringify((await cryptoDm.getDmKeypairAtRest()).publicJwk);

/** Duas contas: A (com login, nome e Pix) e B (nova, ativa). */
async function duasContas() {
  localStorage.clear();
  const a = (await localAccount.ensureLocalAccount()).routeId;
  localAccount.setProfileEnrichment(LOGIN);
  localAccount.setDisplayName("Maria");
  localAccount.setPixKey(PIX);
  await localAccount.syncActiveAccountToVault();
  const dmA = await dmPub();
  const b = (await localAccount.createAdditionalAccount({ displayName: "Bruno" })).routeId;
  return { a, b, dmA, dmB: await dmPub() };
}

test("trocar de conta devolve a chave de DM dela (nem a da anterior, nem uma nova)", async () => {
  const { a, b, dmA, dmB } = await duasContas();
  assert.notEqual(dmA, dmB);
  await localAccount.switchActiveAccount(a);
  assert.equal(await dmPub(), dmA, "voltou a chave de A");
  await localAccount.switchActiveAccount(b);
  assert.equal(await dmPub(), dmB, "voltou a chave de B");
});

test("trocar para conta sem chave de DM guardada gera uma nova; a da anterior nunca passa", async () => {
  const { a, b, dmA } = await duasContas();
  await localAccount.switchActiveAccount(a);
  const v = cofre();
  delete v[b].dmKeypair;
  gravaCofre(v);
  await localAccount.switchActiveAccount(b);
  const depois = await dmPub();
  assert.notEqual(depois, dmA, "não herdou a chave de A");
  assert.ok(depois && depois !== "undefined", "gerou uma chave");
});

test("nome ao trocar: o do cofre; sem ele, o do perfil vinculado; sem nenhum dos dois, vazio", async () => {
  const { a, b } = await duasContas();
  await localAccount.switchActiveAccount(a);
  let v = cofre();
  v[b].displayName = "";
  v[b].enrichment = { oauthProvider: "google", oauthSub: "sub-b", displayName: "Bruno Social" };
  gravaCofre(v);
  await localAccount.switchActiveAccount(b);
  assert.equal(localAccount.getDisplayName(), "Bruno Social", "sem nome no cofre, vale o do perfil vinculado");

  v = cofre();
  v[a].displayName = "Maria";
  v[a].enrichment = { ...LOGIN, displayName: "Maria Social" };
  gravaCofre(v);
  await localAccount.switchActiveAccount(a);
  assert.equal(localAccount.getDisplayName(), "Maria", "com os dois, vale o do cofre");

  v = cofre();
  v[b].displayName = "Bruno";
  v[b].enrichment = null;
  gravaCofre(v);
  await localAccount.switchActiveAccount(b);
  assert.equal(localAccount.getDisplayName(), "Bruno", "só o nome do cofre");

  v = cofre();
  v[a].displayName = "";
  v[a].enrichment = null;
  gravaCofre(v);
  await localAccount.switchActiveAccount(a);
  assert.equal(localAccount.getDisplayName(), "", "sem nenhum dos dois: vazio");
});

test("criar outra conta com nome: o nome vai para o aparelho e para a entrada dela no cofre", async () => {
  const { b } = await duasContas();
  assert.equal(localAccount.getDisplayName(), "Bruno");
  assert.equal(cofre()[b].displayName, "Bruno");
});

test("cofre já com duplicatas (dado do bug): ler a lista não grava; a lista assíncrona não apaga ninguém nem migra o dado", async () => {
  const { a, b } = await duasContas();
  const v = cofre();
  v[b].enrichment = { ...LOGIN };
  v[b].pixKey = { ...PIX };
  gravaCofre(v);
  const bruto = localStorage.getItem(VAULT);
  localAccount.listVaultAccountsSync();
  assert.equal(localStorage.getItem(VAULT), bruto, "a leitura síncrona não grava");
  await localAccount.listVaultAccounts();
  const depois = cofre();
  assert.deepEqual(Object.keys(depois).sort(), [a, b].sort(), "ninguém apagado");
  assert.equal(depois[b].enrichment.oauthSub, LOGIN.oauthSub, "o dado duplicado não é apagado nem migrado");
  assert.deepEqual(depois[a], JSON.parse(bruto)[a], "a entrada da outra conta não é tocada");
});
