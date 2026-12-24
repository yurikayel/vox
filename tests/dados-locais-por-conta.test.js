/**
 * Duas contas no mesmo aparelho: agenda, curtidas, salvos, estrelas, acompanhados, fixados, apresentação, GitHub e
 * compartilhamentos são de cada conta. O que já estava no aparelho sem dono fica com a conta ativa, uma vez só, e a
 * chave antiga não muda. `import *` nos nomes novos: no código antigo a falha é de asserção, não de import.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { installDom } from "./helpers/cov-t3-dom.mjs";
import {
  account, contacts, social, linked, oauth, onboarding, OWNER_KEY, LEGACY, EMPTY, FULL, seen, fillAll, putLegacy, assertLegacyIntact, openApp, freshDevice, upgradedDevice, newAccount, withFullStorage, removeByProfile,
} from "./helpers/contas-no-aparelho.mjs";

test("a conta B começa vazia e a conta A reencontra tudo ao voltar", async () => {
  await freshDevice();
  const a = (await account.ensureLocalAccount()).routeId;
  fillAll();
  assert.deepEqual(seen(), FULL);
  await newAccount("B");
  assert.deepEqual(seen(), EMPTY);
  contacts.addContact("vx_da_b");
  social.setLocalReadme("Sou a B");
  await account.switchActiveAccount(a);
  assert.deepEqual(seen(), FULL);
});

test("atualização: os dados sem dono ficam com a conta ativa e a chave antiga não muda", async () => {
  await upgradedDevice();
  assert.deepEqual(seen(), FULL);
  await newAccount("B");
  openApp();
  assert.deepEqual(seen(), EMPTY);
  assertLegacyIntact();
});

test("a segunda conta não herda mesmo que nada tenha sido lido antes de criá-la", async () => {
  const a = await upgradedDevice();
  const b = await newAccount("B");
  assert.deepEqual(seen(), EMPTY);
  await account.switchActiveAccount(a);
  assert.deepEqual(seen(), FULL);
  assert.notEqual(a, b);
});

test("abrir de novo, ou em outra aba, não duplica nem sobrescreve o dado mais novo", async () => {
  await upgradedDevice();
  social.toggleSave("novo");
  contacts.removeContact("vx_amiga");
  social.toggleLike("p1");
  const outraAba = await import("../client/js/social.js?outra-aba");
  outraAba.claimUnownedData?.();
  openApp();
  for (const tab of [social, outraAba]) {
    assert.deepEqual(tab.getSavedPostIds(), ["p2", "novo"]);
    assert.equal(tab.isLiked("p1"), false);
  }
  assert.deepEqual(contacts.listContacts(), []);
  assertLegacyIntact();
});

test("apagar o GitHub não faz o antigo voltar", async () => {
  await upgradedDevice();
  social.setLocalGithubHandle("");
  assert.equal(social.getLocalGithubHandle(), "");
  assert.equal(linked.getSuggestedHandle("github"), "");
  assertLegacyIntact();
});

test("entrar pelo GitHub grava o usuário só na conta que entrou", async () => {
  await freshDevice();
  await account.ensureLocalAccount();
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: true, json: async () => ({ login: "dona-dev" }) });
  try {
    assert.equal((await oauth.signInWithGithub("dona-dev")).ok, true);
  } finally {
    globalThis.fetch = originalFetch;
  }
  assert.equal(social.getLocalGithubHandle(), "dona-dev");
  await newAccount("B");
  assert.equal(social.getLocalGithubHandle(), "");
});

test("sem conta: quem só lê guarda no aparelho, e a primeira conta fica com isso", async () => {
  await freshDevice();
  openApp();
  fillAll();
  assert.deepEqual(seen(), FULL);
  await account.ensureLocalAccount();
  openApp();
  assert.deepEqual(seen(), FULL);
  await newAccount("B");
  assert.deepEqual(seen(), EMPTY);
});

test("sem conta depois de os dados antigos terem dona: não mostra os dela nem grava por cima", async () => {
  await upgradedDevice();
  await account.wipeLocalAccount();
  assert.deepEqual(seen(), EMPTY);
  social.toggleSave("visita");
  assert.deepEqual(social.getSavedPostIds(), ["visita"]);
  assertLegacyIntact();
});

test("armazenamento cheio: a dona segue vendo tudo, nada antigo se perde e a conta seguinte não herda", async () => {
  await freshDevice();
  const a = (await account.ensureLocalAccount()).routeId;
  putLegacy();
  withFullStorage(() => {
    openApp();
    assert.deepEqual(seen(), FULL);
    assert.equal(social.setLocalReadme("não coube"), false);
    social.toggleSave("não coube");
    contacts.addContact("vx_nao_coube");
    assert.deepEqual(seen(), FULL);
  });
  assertLegacyIntact();
  await newAccount("B");
  assert.deepEqual(seen(), EMPTY);
  assert.equal(localStorage.getItem(OWNER_KEY), a);
});

test("remover uma conta pelo Perfil apaga os dados dela, e só os dela", async () => {
  await freshDevice();
  const a = (await account.ensureLocalAccount()).routeId;
  fillAll();
  const b = await newAccount("B");
  fillAll();
  await account.switchActiveAccount(a);
  assert.ok(localStorage.getItem(`vox-contacts-v1:${b}`));
  await removeByProfile(a, b);
  const keys = Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i));
  assert.deepEqual(keys.filter((k) => Object.keys(LEGACY).some((base) => k === `${base}:${b}`)), []);
  assert.deepEqual(seen(), FULL);
});

test("a conta ativa não perde nada se alguém tentar removê-la", async () => {
  await freshDevice();
  const a = (await account.ensureLocalAccount()).routeId;
  fillAll();
  await removeByProfile(a, a);
  assert.deepEqual(seen(), FULL);
});

test("remover a dona dos dados antigos: a chave antiga fica, mas ninguém mais a vê, nem ela ao voltar", async () => {
  const a = await upgradedDevice();
  const file = await account.exportAccountBundle("uma senha longa de teste", { asFile: true });
  const b = await newAccount("B");
  await removeByProfile(b, a);
  assert.deepEqual(seen(), EMPTY);
  assertLegacyIntact();
  assert.equal((await account.importAccountBundle(file, "uma senha longa de teste")).routeId, a);
  openApp();
  assert.deepEqual(seen(), EMPTY);
});

test("cópia no e-mail leva só a agenda da conta ativa, e restaurar não mistura com a de outra", async () => {
  const password = "uma senha longa de teste";
  const a = await upgradedDevice();
  await account.enableInboxBackup(password);
  const file = (await account.buildInboxBackup("completo")).text;
  const b = await newAccount("B");
  contacts.addContact("vx_da_b");
  await account.restoreInboxBackup(file, password);
  assert.equal(account.getCachedRouteIdSync(), a);
  assert.deepEqual(contacts.listContacts().map((c) => c.routeId), ["vx_amiga"]);
  await account.switchActiveAccount(b);
  assert.deepEqual(contacts.listContacts().map((c) => c.routeId), ["vx_da_b"]);
});

test("apagar tudo do aparelho leva os dados de todas as contas e a chave antiga", async () => {
  await upgradedDevice();
  fillAll();
  await newAccount("B");
  fillAll();
  await onboarding.wipeLocalDevice();
  const keys = Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i));
  assert.deepEqual(keys.filter((k) => k === OWNER_KEY || Object.keys(LEGACY).some((base) => k.startsWith(base))), []);
});

test("ligado na abertura: a primeira conta fica com os dados mesmo que nenhuma tela leia nada antes da segunda", async () => {
  await freshDevice();
  putLegacy();
  installDom({});
  const { initSocialInteractions } = await import("../client/js/app/init-social-actions.js");
  initSocialInteractions();
  const a = (await account.ensureLocalAccount()).routeId;
  await newAccount("B");
  assert.deepEqual(seen(), EMPTY);
  await account.switchActiveAccount(a);
  assert.deepEqual(seen(), FULL);
});
