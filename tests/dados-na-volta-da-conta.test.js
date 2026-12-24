/**
 * Dados por conta na volta à conta de verdade: quem usava a Vox sem nome leva contatos, salvos e avisos ao voltar pelas
 * palavras, pelos guardiões ou pelo arquivo `.voxid`. Conta com nome, login ou Pix pode ser de outra pessoa: não se junta.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { installDom, makeEl, waitFor, withToasts } from "./helpers/cov-t3-dom.mjs";
import {
  account, contacts, social, vault, notify, profileAccount, OWNER_KEY, FULL, seen, fillAll, putLegacy, assertLegacyIntact, openApp, freshDevice, newAccount, withFullStorage, removeByProfile, PASS, inList, contactIds,
} from "./helpers/contas-no-aparelho.mjs";
import { buildShareBodies } from "../client/js/identity/guardians.js";
import { openRecoverySecret } from "../client/js/identity/account-phrase.js";

const emailKit = await import("../client/js/email-kit.js");
const guardianReturn = await import("../client/js/app/guardian-return-flow.js");
const { sealDm } = await import("../client/js/app/dm-seal.js");
if (!globalThis.sessionStorage) {
  const data = new Map();
  globalThis.sessionStorage = { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, String(v)), removeItem: (k) => data.delete(k), clear: () => data.clear() };
}

/** Conta "Dona" com as três formas de voltar já guardadas; o aparelho fica limpo, com uma conta sem nome aberta. */
async function backInUnnamedAccount() {
  await freshDevice();
  const owner = (await account.ensureLocalAccount()).routeId;
  account.setDisplayName("Dona");
  const { words } = await account.getAccountPhrase();
  const { bodies } = buildShareBodies({ ...(await openRecoverySecret()), ownerName: "Dona", guardians: ["vx_g1", "vx_g2"], m: 2 });
  const shares = await Promise.all(bodies.map(({ body }) => account.signPayload(body)));
  const file = await account.exportAccountBundle(PASS, { asFile: true }); // trava a conta: por último
  await freshDevice();
  const visitor = (await account.ensureLocalAccount()).routeId;
  openApp();
  return { owner, visitor, words: words.join(" "), file, shares };
}

const voxid = (text) => ({ text: async () => text });

/** Pede a conta, cola as respostas seladas de dois guardiões e entra, pelo fluxo real. */
async function backByGuardians({ owner, visitor, shares }) {
  const { request } = await guardianReturn.startRecovery(owner);
  for (const share of shares) {
    const meta = { from: visitor, to: await account.mailboxFor(request.k) };
    const text = account.buildReplyText(share, await account.requestId(request));
    const envelope = await sealDm(account.decodeTempPub(request.k), text, meta);
    assert.equal((await guardianReturn.addPastedReply(account.encodePasteText(envelope))).ok, true);
  }
  assert.equal((await guardianReturn.finishRecovery()).ok, true);
}

/** Volta pelo arquivo, no campo do Perfil. */
async function backByProfileFile({ file }) {
  await withToasts(async () => {
    const input = makeEl({ files: [voxid(file)] });
    installDom({ ids: { "file-import-account": input, "input-sovereignty-passphrase": makeEl({ value: PASS }) } });
    let reloaded = 0;
    profileAccount.bindSovereigntyBackup(true, "about", () => { reloaded += 1; });
    await input.fire("change");
    await waitFor(() => reloaded === 1);
  });
}

const WAYS = {
  "pelas palavras": ({ words }) => emailKit.restoreAccountFromInputs({ phraseText: words }),
  "pelos guardiões": backByGuardians,
  "pelo arquivo .voxid, na entrada": ({ file }) => emailKit.restoreAccountFromInputs({ files: [voxid(file)], pass: PASS }),
  "pelo arquivo .voxid, no Perfil": backByProfileFile,
};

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
  await account.ensureLocalAccount();
  account.setDisplayName("Dona");
  putLegacy();
  openApp();
  assert.equal((await vault.savePassphraseVault(PASS)).ok, true);
  await newAccount("");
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
