/**
 * Dados por conta quando uma conta sai do aparelho (a provisória de quem só lia, ou a dona dos dados antigos removida pelo
 * Perfil), avisos de "quem adicionou você" por conta e agenda com o armazenamento cheio.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { installDom, withToasts } from "./helpers/cov-t3-dom.mjs";
import {
  account, contacts, social, vault, notify, notifyFlow, people, OWNER_KEY, LEGACY, EMPTY, FULL, seen, fillAll, putLegacy, assertLegacyIntact, openApp, freshDevice, newAccount, withFullStorage, removeByProfile, PASS, inList, contactIds, vaultOnly,
} from "./helpers/contas-no-aparelho.mjs";

test("quem lê sem ter entrado não perde nada ao entrar com a Senha Soberana", async () => {
  const owner = await vaultOnly();
  const visitor = await newAccount("");
  assert.equal(account.removeVaultAccount(owner), true);
  fillAll();
  assert.equal((await vault.restoreFromPassphraseVault(PASS)).ok, true);
  assert.equal(account.getCachedRouteIdSync(), owner);
  assert.equal(inList(visitor), false, "premissa: o cofre tirou a conta provisória da lista");
  assert.deepEqual(seen(), FULL);
  assert.deepEqual(Object.keys(LEGACY).filter((base) => localStorage.getItem(`${base}:${visitor}`) !== null), []);
});

test("entrar com a Senha Soberana junta os dados de quem lia com os da conta, sem apagar os dela", async () => {
  const owner = await vaultOnly(() => {
    contacts.addContact("vx_da_dona");
    social.toggleSave("da-dona");
    social.setLocalReadme("Texto da dona");
  });
  const visitor = await newAccount("");
  assert.equal(account.removeVaultAccount(owner), true, "fora da lista; os dados dela seguem guardados");
  contacts.addContact("vx_da_leitura");
  social.toggleSave("da-leitura");
  social.setLocalReadme("Texto de quem lia");
  assert.equal((await vault.restoreFromPassphraseVault(PASS)).ok, true);
  assert.equal(account.getCachedRouteIdSync(), owner);
  assert.deepEqual(contactIds(), ["vx_da_dona", "vx_da_leitura"]);
  assert.deepEqual(social.getSavedPostIds().sort(), ["da-dona", "da-leitura"]);
  assert.equal(social.getLocalReadme(), "Texto da dona");
  assert.equal(localStorage.getItem(`vox-profile-readme:${visitor}`), "Texto de quem lia", "o texto que não vale não é apagado");
});

test("aparelho atualizado: quem só lia leva os dados antigos ao entrar, e a chave antiga não muda", async () => {
  await vaultOnly();
  const records = Object.entries(localStorage.store ? Object.fromEntries(localStorage.store) : {}).filter(([k]) => k.startsWith("vox-vault-v2"));
  await freshDevice();
  for (const [k, v] of records) localStorage.setItem(k, v);
  await account.ensureLocalAccount();
  putLegacy();
  openApp();
  assert.equal((await vault.restoreFromPassphraseVault(PASS)).ok, true);
  assert.deepEqual(seen(), FULL);
  assertLegacyIntact();
});

test("cota cheia ao juntar: os dados de quem lia esperam e chegam quando houver espaço", async () => {
  const owner = await vaultOnly();
  const visitor = await newAccount("");
  assert.equal(account.removeVaultAccount(owner), true);
  fillAll();
  const setItem = localStorage.setItem;
  localStorage.setItem = function (key, value) {
    if (Object.keys(LEGACY).some((base) => key === `${base}:${owner}`)) throw Object.assign(new Error("cheio"), { name: "QuotaExceededError" });
    return setItem.call(this, key, value);
  };
  try {
    assert.equal((await vault.restoreFromPassphraseVault(PASS)).ok, true);
    assert.equal(inList(visitor), false, "premissa: o cofre tirou a conta provisória da lista");
    assert.deepEqual(contactIds(), []);
  } finally {
    localStorage.setItem = setItem;
  }
  withFullStorage(() => openApp());
  assert.deepEqual(seen(), FULL);
});

test("trocar entre contas que continuam no aparelho não junta nada", async () => {
  await freshDevice();
  const a = (await account.ensureLocalAccount()).routeId;
  fillAll();
  const b = await newAccount("B");
  await account.switchActiveAccount(a);
  await account.switchActiveAccount(b);
  openApp();
  assert.deepEqual(seen(), EMPTY);
});

/** Atualização com a conta secundária aberta: os dados antigos ficam com ela, embora fossem da principal. */
async function upgradedWithSecondaryOpen() {
  await freshDevice();
  localStorage.removeItem(OWNER_KEY);
  const main = (await account.ensureLocalAccount()).routeId;
  const secondary = await newAccount("Secundária");
  localStorage.removeItem(OWNER_KEY);
  putLegacy();
  openApp();
  assert.deepEqual(seen(), FULL);
  await account.switchActiveAccount(main);
  assert.deepEqual(seen(), EMPTY);
  return { main, secondary };
}

test("remover a conta que ficou com os dados antigos devolve a leitura à outra que já existia", async () => {
  const { main, secondary } = await upgradedWithSecondaryOpen();
  const question = await removeByProfile(main, secondary);
  assert.match(question, /contatos/i);
  assert.match(question, /salvos/i);
  assert.deepEqual(seen(), FULL);
  assertLegacyIntact();
});

test("a conta que herda os dados antigos mantém o que já tinha guardado", async () => {
  const { main, secondary } = await upgradedWithSecondaryOpen();
  contacts.addContact("vx_nova_da_principal");
  social.toggleSave("novo-da-principal");
  await removeByProfile(main, secondary);
  assert.deepEqual(contactIds(), ["vx_amiga", "vx_nova_da_principal"]);
  assert.deepEqual(social.getSavedPostIds().sort(), ["novo-da-principal", "p2"]);
});

test("conta criada depois da atualização nunca herda os dados antigos", async () => {
  const { main, secondary } = await upgradedWithSecondaryOpen();
  const later = await newAccount("Depois");
  await removeByProfile(later, secondary);
  assert.deepEqual(seen(), EMPTY);
  await account.switchActiveAccount(main);
  assert.deepEqual(seen(), FULL);
});

const noticeIds = () => notify.listIncomingContactNotices().map((n) => n.routeId);

test("aviso de quem adicionou você aparece só para a conta que o recebeu", async () => {
  await freshDevice();
  const a = (await account.ensureLocalAccount()).routeId;
  notify.recordIncomingContactNotice({ author: "vx_caio", to: a, displayName: "Caio", ts: 10 });
  const b = await newAccount("B");
  assert.deepEqual(noticeIds(), []);
  assert.equal(notify.hasAddedYou("vx_caio"), false);
  notify.recordIncomingContactNotice({ author: "vx_caio", to: b, displayName: "Caio", ts: 5 });
  assert.deepEqual(noticeIds(), ["vx_caio"], "o mesmo autor pode adicionar as duas contas");
  notify.dismissIncomingContactNotice("vx_caio");
  await account.switchActiveAccount(a);
  assert.deepEqual(noticeIds(), ["vx_caio"], "dispensar em B não dispensa em A");
});

test("aviso que termina de ser conferido depois da troca de conta fica com o destinatário", async () => {
  await freshDevice();
  const a = (await account.ensureLocalAccount()).routeId;
  await newAccount("B");
  notify.recordIncomingContactNotice({ author: "vx_caio", to: a, displayName: "Caio", ts: 10 });
  assert.deepEqual(noticeIds(), []);
  await account.switchActiveAccount(a);
  assert.deepEqual(noticeIds(), ["vx_caio"]);
});

test("aviso antigo, sem destinatário, fica com a dona dos dados antigos", async () => {
  await freshDevice();
  await account.ensureLocalAccount();
  localStorage.setItem(notify.ADDED_BY_STORAGE_KEY, '[{"routeId":"vx_caio","name":"Caio","ts":1,"dismissed":false}]');
  openApp();
  assert.deepEqual(noticeIds(), ["vx_caio"]);
  await newAccount("B");
  assert.deepEqual(noticeIds(), []);
});

test("agenda: armazenamento cheio devolve false ao adicionar e ao remover, e não avisa a outra pessoa", async () => {
  await freshDevice();
  await account.ensureLocalAccount();
  contacts.addContact("vx_amiga");
  const sent = [];
  const deps = { getMe: () => { sent.push(1); return ""; } };
  withFullStorage(() => {
    assert.equal(contacts.addContact("vx_nao_coube"), false);
    assert.equal(contacts.removeContact("vx_amiga"), false);
    assert.equal(notifyFlow.addContactAndNotify("vx_nao_coube", "", deps), false);
  });
  assert.deepEqual(sent, []);
  assert.deepEqual(contactIds(), ["vx_amiga"]);
  assert.equal(contacts.removeContact("vx_amiga"), true);
});

test("a tela diz que o contato não foi salvo quando não há espaço", async () => {
  await withToasts(async () => {
    await freshDevice();
    await account.ensureLocalAccount();
    const { toasts } = installDom({});
    withFullStorage(() => people.addContactFromScreen?.("vx_nao_coube", "Caio"));
    assert.equal(toasts.length, 1);
    assert.equal(toasts[0].type, "error");
    assert.match(toasts[0].text, /não foi salvo/i);
    people.addContactFromScreen("vx_coube", "Bia");
    assert.equal(toasts.at(-1).text, "Contato adicionado.");
  });
});
