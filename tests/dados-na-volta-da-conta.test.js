/**
 * Dados por conta na volta à conta de verdade: quem usava a Vox sem nome leva contatos, salvos e avisos ao voltar pelas
 * palavras, pelos guardiões ou pelo arquivo `.voxid`. Conta com nome, login ou Pix pode ser de outra pessoa: não se junta.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import {
  account, contacts, social, vault, notify, OWNER_KEY, FULL, seen, fillAll, putLegacy, assertLegacyIntact, openApp, freshDevice, newAccount, withFullStorage, removeByProfile, PASS, inList, contactIds,
} from "./helpers/contas-no-aparelho.mjs";
import { WAYS, backInUnnamedAccount, emailKit } from "./helpers/volta-da-conta.mjs";

for (const [way, goBack] of Object.entries(WAYS)) {
  test(`voltar ${way} traz os dados de quem usava sem nome, e remover a conta sem nome não os apaga`, async () => {
    const device = await backInUnnamedAccount();
    fillAll();
    notify.recordIncomingContactNotice({ author: "vx_caio", to: device.visitor, displayName: "Caio", ts: 10 });
    await goBack(device);
    assert.equal(account.getCachedRouteIdSync(), device.owner);
    assert.equal(inList(device.visitor), true, "premissa: por aqui a conta sem nome continua na lista");
    assert.deepEqual(seen(), FULL);
    assert.deepEqual(notify.listIncomingContactNotices().map((n) => n.routeId), ["vx_caio"]);
    await removeByProfile(device.owner, device.visitor);
    assert.deepEqual(seen(), FULL);
  });
}

test("a conta sem nome continua com o que tinha: os dados são copiados, não tirados dela", async () => {
  const device = await backInUnnamedAccount();
  fillAll();
  await WAYS["pelas palavras"](device);
  social.toggleSave("p2");
  await account.switchActiveAccount(device.visitor);
  assert.deepEqual(seen(), FULL);
  await account.switchActiveAccount(device.owner);
  assert.deepEqual(social.getSavedPostIds(), [], "trocar pelo Perfil não traz de volta o que a pessoa tirou");
});

for (const [what, identify] of Object.entries({
  "com nome": () => account.setDisplayName("Bia"),
  "com Pix": () => account.setPixKey("bia@exemplo.org"),
  "com login": () => account.setProfileEnrichment({ oauthProvider: "github", oauthSub: "7" }),
})) {
  test(`voltar pelas palavras não junta os dados de uma conta ${what}`, async () => {
    const device = await backInUnnamedAccount();
    identify();
    fillAll();
    await WAYS["pelas palavras"](device);
    assert.equal(account.getCachedRouteIdSync(), device.owner);
    assert.deepEqual(contactIds(), []);
    assert.deepEqual(social.getSavedPostIds(), []);
  });
}

test("palavras erradas ou da própria conta não juntam nada", async () => {
  const device = await backInUnnamedAccount();
  await WAYS["pelas palavras"](device);
  await account.switchActiveAccount(device.visitor);
  social.toggleSave("so-da-visita");
  await account.switchActiveAccount(device.owner);
  await WAYS["pelas palavras"](device);
  await assert.rejects(emailKit.restoreAccountFromInputs({ phraseText: "palavra que nao existe" }));
  assert.deepEqual(social.getSavedPostIds(), []);
});

test("dados antigos lidos pela conta sem nome vêm junto; depois de removê-la, o que foi tirado não volta", async () => {
  const device = await backInUnnamedAccount();
  localStorage.removeItem(OWNER_KEY);
  putLegacy();
  openApp();
  await WAYS["pelas palavras"](device);
  assert.deepEqual(seen(), FULL);
  social.toggleSave("p2");
  await removeByProfile(device.owner, device.visitor);
  assert.deepEqual(social.getSavedPostIds(), []);
  assert.deepEqual(contactIds(), ["vx_amiga"]);
  assertLegacyIntact();
});

test("a dona que ainda lia a chave antiga não perde os dados dela ao receber os da conta sem nome", async () => {
  await freshDevice();
  const owner = (await account.ensureLocalAccount()).routeId;
  account.setDisplayName("Dona");
  putLegacy();
  openApp();
  assert.equal((await vault.savePassphraseVault(PASS)).ok, true);
  await newAccount("");
  assert.equal(account.removeVaultAccount(owner), true, "fora da lista; segue dona dos dados antigos");
  contacts.addContact("vx_da_leitura");
  social.toggleSave("da-leitura");
  assert.equal((await vault.restoreFromPassphraseVault(PASS)).ok, true);
  assert.deepEqual(contactIds(), ["vx_amiga", "vx_da_leitura"]);
  assert.deepEqual(social.getSavedPostIds().sort(), ["da-leitura", "p2"]);
  assertLegacyIntact();
});

test("cota cheia ao voltar: a junção espera e termina quando houver espaço", async () => {
  const device = await backInUnnamedAccount();
  fillAll();
  const setItem = localStorage.setItem;
  localStorage.setItem = function (key, value) {
    if (String(key).endsWith(`:${device.owner}`) && !String(key).startsWith("vox-age")) throw Object.assign(new Error("cheio"), { name: "QuotaExceededError" });
    return setItem.call(this, key, value);
  };
  try {
    await WAYS["pelas palavras"](device);
    assert.deepEqual(contactIds(), []);
  } finally {
    localStorage.setItem = setItem;
  }
  withFullStorage(() => contactIds());
  assert.deepEqual(seen(), FULL);
});
