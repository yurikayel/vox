/**
 * Conta sem nome que é a conta de verdade de alguém. Quando outra pessoa volta à conta dela no mesmo aparelho, contatos, salvos
 * e apresentação da primeira não passam para a segunda: ficam na conta sem nome, e a tela diz isso.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { mockStores } from "./setup.js";
import { installDom, withToasts } from "./helpers/cov-t3-dom.mjs";
import { account, contacts, social, vault, OWNER_KEY, putLegacy, FULL, EMPTY, seen, fillAll, openApp, freshDevice, newAccount, inList } from "./helpers/contas-no-aparelho.mjs";
import { WAYS, PASSWORD_WAYS, backInUnnamedAccount, emailKit, voxid } from "./helpers/volta-da-conta.mjs";

const cacheNode = await import("../client/js/cache-node.js");
const ALL_WAYS = { ...WAYS, ...PASSWORD_WAYS };
const dm = (extra) => cacheNode.saveDmMessage({ id: `dm-${extra.owner}`, peerAddress: "vx_par", from: "vx_par", to: extra.owner, text: "oi", ts: 1, ...extra });

/** Refaz o aparelho com a conta sem nome de volta por `restore`, em vez de nascida nele. */
async function cameBackHere(restore) {
  await freshDevice();
  await restore();
  openApp();
}

/** O que mostra que a conta sem nome tem dona. */
const OWNER_SIGNS = {
  "voltou pelas próprias palavras": async () => {
    const { words } = await account.getAccountPhrase();
    await cameBackHere(() => emailKit.restoreAccountFromInputs({ phraseText: words.join(" ") }));
  },
  "voltou por um .voxid sem senha": async () => {
    const text = await account.exportAccountBundle("", { asFile: true });
    await cameBackHere(() => emailKit.restoreAccountFromInputs({ files: [voxid(text)] }));
  },
  "guardou Senha Soberana": async () => assert.equal((await vault.savePassphraseVault("outra senha soberana 2026")).ok, true),
  "conferiu as palavras": async () => assert.equal(account.markAccountExit("frase"), true),
  "já publicou": async (id) => assert.equal(await cacheNode.saveLocalPost({ id: `post-${id}`, type: "topic", author: id, title: "Oi", content: "Oi", ts: 1 }), true),
  "tem conversa": (id) => dm({ owner: id }),
  "está num aparelho com conversa sem dona conhecida": () => dm({ owner: "?" }),
};

/** Aparelho com a conta sem nome da Bia aberta, com um sinal de dona e os dados dela. */
async function deviceOfBia(sign, { fill = true } = {}) {
  for (const store of mockStores.values()) store.map?.clear();
  const device = await backInUnnamedAccount();
  await sign(device.visitor === account.getCachedRouteIdSync() ? device.visitor : "");
  const bia = account.getCachedRouteIdSync();
  assert.equal(account.getDisplayName(), "", "premissa: ela não disse o nome");
  if (fill) fillAll();
  return { ...device, visitor: bia };
}

/** O que ainda está guardado como sendo da Bia. */
const stillHers = (bia) => ["vox-contacts-v1", "vox-saved-posts", "vox-profile-readme"].every((base) => social.readAccountData(base, bia)?.length > 2);

async function assertNothingLeaks(device, goBack) {
  await goBack(device);
  assert.equal(account.getCachedRouteIdSync(), device.owner, "premissa: a volta deu certo");
  assert.deepEqual(seen(), EMPTY);
  openApp();
  assert.deepEqual(seen(), EMPTY, "nem ao abrir de novo");
  assert.equal(stillHers(device.visitor), true, "os dados seguem guardados para ela");
}

for (const [sign, apply] of Object.entries(OWNER_SIGNS)) {
  test(`conta sem nome que ${sign}: quem volta pelas palavras não recebe os dados dela`, async () => {
    await assertNothingLeaks(await deviceOfBia(apply), WAYS["pelas palavras"]);
  });
}

for (const [way, goBack] of Object.entries(ALL_WAYS)) {
  test(`voltar ${way} não traz os dados de uma conta sem nome que tem dona`, async () => {
    await assertNothingLeaks(await deviceOfBia(OWNER_SIGNS["voltou pelas próprias palavras"]), goBack);
    await assertNothingLeaks(await deviceOfBia(OWNER_SIGNS["já publicou"]), goBack);
  });
}

for (const [way, goBack] of Object.entries(PASSWORD_WAYS)) {
  test(`voltar ${way} traz os dados da conta sem nome que nasceu no aparelho`, async () => {
    for (const store of mockStores.values()) store.map?.clear();
    const device = await backInUnnamedAccount();
    fillAll();
    await goBack(device);
    assert.equal(account.getCachedRouteIdSync(), device.owner);
    assert.deepEqual(seen(), FULL);
  });
}

test("aparelho em que já se trocou de conta: não dá para saber de quem é a conta sem nome, e nada se junta", async () => {
  const device = await deviceOfBia(async (id) => {
    await newAccount("Outra");
    await account.switchActiveAccount(id);
  });
  await assertNothingLeaks(device, WAYS["pelas palavras"]);
});

/** Segunda conta criada pelo Perfil, num aparelho que já tem dona, com o nome apagado depois. */
async function secondAccountWithNameErased() {
  await newAccount("Bia");
  account.setDisplayName("");
  localStorage.setItem("vox-accounts-vault-v1", localStorage.getItem("vox-accounts-vault-v1").replace('"displayName":"Bia"', '"displayName":""'));
}

for (const [when, legacy] of [["", false], [", com os dados da versão anterior", true]]) {
  test(`segunda conta do aparelho, sem nome${when}: quem volta não recebe os dados dela`, async () => {
    const device = await deviceOfBia(async () => {
      account.setDisplayName("Dona do aparelho");
      await secondAccountWithNameErased();
      if (!legacy) return;
      localStorage.removeItem(OWNER_KEY);
      putLegacy();
      openApp();
      assert.deepEqual(seen(), FULL, "premissa: ela lê os dados antigos do aparelho");
    }, { fill: !legacy });
    await assertNothingLeaks(device, WAYS["pelas palavras"]);
  });
}

test("a dona do aparelho volta à conta dela: também não recebe os dados da segunda conta sem nome", async () => {
  await freshDevice();
  const ana = (await account.ensureLocalAccount()).routeId;
  account.setDisplayName("Ana");
  const words = (await account.getAccountPhrase()).words.join(" ");
  openApp();
  await secondAccountWithNameErased();
  const visitor = account.getCachedRouteIdSync();
  fillAll();
  await assertNothingLeaks({ owner: ana, visitor, words }, WAYS["pelas palavras"]);
});

test("a dona da conta sem nome reencontra tudo ao voltar a ela", async () => {
  const device = await deviceOfBia(OWNER_SIGNS["voltou pelas próprias palavras"]);
  const mine = (await account.getAccountPhrase()).words.join(" ");
  await PASSWORD_WAYS["pela senha, na entrada"](device);
  await emailKit.restoreAccountFromInputs({ phraseText: mine });
  assert.equal(account.getCachedRouteIdSync(), device.visitor);
  assert.deepEqual(seen(), FULL);
});

/** Avisos na tela depois de voltar, pedindo o aviso duas vezes. */
async function noticesAfter(device, goBack) {
  const texts = [];
  await goBack(device);
  await withToasts(async () => {
    const { toasts } = installDom({});
    emailKit.warnDataLeftBehind?.();
    emailKit.warnDataLeftBehind?.();
    texts.push(...toasts.map((t) => t.text));
  });
  return texts;
}

test("a pessoa é avisada, uma vez, de que os dados ficaram na conta sem nome", async () => {
  const device = await deviceOfBia(OWNER_SIGNS["já publicou"]);
  const texts = await noticesAfter(device, WAYS["pelos guardiões"]);
  assert.equal(inList(device.visitor), true);
  assert.equal(texts.length, 1);
  assert.match(texts[0], /contatos.*conta sem nome.*não vieram/i);
  assert.match(texts[0], /Perfil/);
});

test("se a conta sem nome saiu da lista, o aviso diz como reencontrar os dados", async () => {
  const device = await deviceOfBia(OWNER_SIGNS["voltou pelas próprias palavras"]);
  const texts = await noticesAfter(device, PASSWORD_WAYS["pela senha, na entrada"]);
  assert.equal(inList(device.visitor), false);
  assert.equal(texts.length, 1);
  assert.match(texts[0], /entrar de novo nela/i);
});

test("sem dados a trazer, ou com tudo trazido, não há aviso", async () => {
  for (const store of mockStores.values()) store.map?.clear();
  const empty = await backInUnnamedAccount();
  await OWNER_SIGNS["conferiu as palavras"]();
  assert.deepEqual(await noticesAfter(empty, WAYS["pelas palavras"]), []);
  const joined = await backInUnnamedAccount();
  contacts.addContact("vx_amiga");
  assert.deepEqual(await noticesAfter(joined, WAYS["pelas palavras"]), []);
});
