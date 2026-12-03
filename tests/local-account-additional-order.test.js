/**
 * @file P0-4 — ao criar conta adicional, o registro ativo (`vox-local-account-v1`) só é gravado com o login vinculado e
 * o Pix da conta anterior já apagados: outra aba (`tab-sync`) recarrega a identidade no evento de `storage` da conta e
 * não pode ler a conta nova com o perfil/Pix da anterior.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import * as localAccount from "../client/js/identity/local-account.js";

const ACCOUNT = "vox-local-account-v1";
const ENRICHMENT = "vox-profile-enrichment-v1";
const PIX = "vox-pix-key-v1";
const NAME = "vox-display-name";
const VAULT = "vox-accounts-vault-v1";

test("conta adicional: ao gravar a conta ativa, enriquecimento, Pix e nome da anterior já saíram", async () => {
  localStorage.clear();
  const first = await localAccount.ensureLocalAccount();
  localStorage.setItem(ENRICHMENT, JSON.stringify({ displayName: "Anterior", oauthSub: "sub-1" }));
  localStorage.setItem(PIX, JSON.stringify({ key: "pix-da-anterior" }));
  localStorage.setItem(NAME, "Nome Anterior");

  const seenAtAccountWrite = [];
  const realSet = localStorage.setItem.bind(localStorage);
  localStorage.setItem = (k, v) => {
    if (k === ACCOUNT && JSON.parse(v).routeId !== first.routeId) {
      seenAtAccountWrite.push({ enrichment: localStorage.getItem(ENRICHMENT), pix: localStorage.getItem(PIX), name: localStorage.getItem(NAME) });
    }
    realSet(k, v);
  };
  try {
    const next = await localAccount.createAdditionalAccount({ displayName: "Nova" });
    assert.notEqual(next.routeId, first.routeId);
  } finally {
    localStorage.setItem = realSet;
  }
  assert.equal(seenAtAccountWrite.length, 1, "a conta nova é gravada uma vez");
  assert.deepEqual(seenAtAccountWrite[0], { enrichment: null, pix: null, name: null }, "estado já limpo no momento da gravação");
});

test("janela entre abas: outra aba sincroniza o cofre com a conta antiga ainda ativa e sem perfil/Pix; o cofre não perde o perfil", async () => {
  localStorage.clear();
  const first = await localAccount.ensureLocalAccount();
  localStorage.setItem(ENRICHMENT, JSON.stringify({ displayName: "Perfil Anterior", oauthSub: "sub-1" }));
  localStorage.setItem(NAME, "Nome Anterior");
  await localAccount.syncActiveAccountToVault(); // o cofre da anterior guarda perfil e nome

  // A "outra aba" reage ao `removeItem` do perfil recarregando a identidade (conta antiga ainda é a ativa no storage).
  const realRemove = localStorage.removeItem.bind(localStorage);
  const reloads = [];
  localStorage.removeItem = (k) => {
    realRemove(k);
    if (k === ENRICHMENT || k === NAME) {
      assert.equal(JSON.parse(localStorage.getItem(ACCOUNT)).routeId, first.routeId, "conta antiga ainda ativa na janela");
      localAccount.__resetEnsureLocalAccountInflightForTests();
      reloads.push(localAccount.ensureLocalAccount());
    }
  };
  try {
    await localAccount.createAdditionalAccount({ displayName: "Nova" });
  } finally {
    localStorage.removeItem = realRemove;
  }
  await Promise.all(reloads);
  assert.ok(reloads.length >= 1, "a outra aba recarregou na janela");
  const old = JSON.parse(localStorage.getItem(VAULT))[first.routeId];
  assert.equal(old.enrichment?.displayName, "Perfil Anterior", "perfil vazio não é gravado no cofre da anterior");
  assert.equal(old.displayName, "Nome Anterior");
});

test("falha parcial: se gravar a conta lança, o cache em memória segue a conta anterior", async () => {
  localStorage.clear();
  const first = await localAccount.ensureLocalAccount();
  const realSet = localStorage.setItem.bind(localStorage);
  localStorage.setItem = (k, v) => {
    if (k === ACCOUNT && JSON.parse(v).routeId !== first.routeId) throw new DOMException("cheio", "QuotaExceededError");
    realSet(k, v);
  };
  try {
    await assert.rejects(localAccount.createAdditionalAccount({ displayName: "Nova" }), /cheio/);
  } finally {
    localStorage.setItem = realSet;
  }
  assert.equal(localAccount.getCachedRouteIdSync(), first.routeId, "cache não adotou a conta que não foi gravada");
  assert.equal(JSON.parse(localStorage.getItem(ACCOUNT)).routeId, first.routeId);
});

test("guarda de classe: em createAdditionalAccount nenhuma limpeza de estado vem depois de storeActiveAccount", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("../client/js/identity/local-account.js", import.meta.url), "utf8");
  const start = src.indexOf("export async function createAdditionalAccount");
  const body = src.slice(start, src.indexOf("\n}\n", start));
  const store = body.indexOf("storeActiveAccount(");
  assert.ok(store > 0);
  assert.equal(body.slice(store).includes("removeItem"), false, "removeItem só antes de gravar a conta ativa");
});
