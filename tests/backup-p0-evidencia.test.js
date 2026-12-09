/**
 * @file P0 de backup: o app só marca "backup feito" com evidência real (envio confirmado ou arquivo gerado com senha
 * válida), e a chave de DM entra no backup e volta na restauração, inclusive em conta sem semente.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { installDom, makeEl, withToasts } from "./helpers/cov-t3-dom.mjs";

const localAccount = await import("../client/js/identity/index.js");
const accountExit = await import("../client/js/identity/account-exit.js");
const identitySeed = await import("../client/js/identity/identity-seed.js");
const cryptoDm = await import("../client/js/crypto-dm.js");
const vaultSync = await import("../client/js/app/profile-vault-sync.js");
const inboxUi = await import("../client/js/app/inbox-backup-ui.js");
const backup = await import("../client/js/identity/index.js");

const PASS = "uma senha soberana bem longa";

/** Conta nova sem semente guardada: só as chaves, como as contas antigas. */
async function freshAccountWithoutSeed() {
  localStorage.clear();
  localAccount.wipeLocalAccount();
  const acc = await localAccount.ensureLocalAccount();
  identitySeed.forgetSeed(acc.routeId);
  assert.equal(await identitySeed.seedForLock(acc.routeId), null, "sem semente");
  return acc;
}

const dmPub = async () => (await cryptoDm.getDmKeypairAtRest()).publicJwk;

test("pacote do cofre leva a chave de DM da conta", async () => {
  await freshAccountWithoutSeed();
  const before = await dmPub();
  const bundle = await localAccount.exportLocalAccountBundle();
  assert.equal(bundle.dmKeypair?.publicJwk?.x, before.x);
  assert.ok(bundle.dmKeypair?.privateJwk?.d, "a metade privada vai no pacote");
});

test("conta sem semente: o pacote do cofre restaurado em aparelho limpo mantém a mesma chave de DM", async () => {
  const acc = await freshAccountWithoutSeed();
  const before = await dmPub();
  const bundle = JSON.parse(JSON.stringify(await localAccount.exportLocalAccountBundle()));
  localStorage.clear();
  localAccount.wipeLocalAccount();
  assert.equal(await localAccount.importLocalAccountBundle(bundle), true);
  assert.equal((await localAccount.ensureLocalAccount()).routeId, acc.routeId);
  assert.equal((await dmPub()).x, before.x, "a chave de DM não pode ser trocada por uma nova");
  assert.equal((await dmPub()).y, before.y);
});

test("conta sem semente: o .voxid com senha restaurado em aparelho limpo mantém a mesma chave de DM", async () => {
  await freshAccountWithoutSeed();
  const before = await dmPub();
  const file = await localAccount.exportAccountBundle(PASS);
  localStorage.clear();
  localAccount.wipeLocalAccount();
  await localAccount.importAccountBundle(file, PASS);
  assert.equal((await dmPub()).x, before.x);
  assert.equal((await dmPub()).y, before.y);
});

test("arquivo com senha curta não conta como backup nem marca saída", async () => {
  const acc = await freshAccountWithoutSeed();
  await assert.rejects(() => localAccount.exportAccountBundle("curta", { asFile: true }), /12 caracteres/);
  assert.equal(accountExit.getAccountExits(acc.routeId).arquivo, undefined);
});

test("arquivo com senha válida marca a saída 'arquivo'", async () => {
  const acc = await freshAccountWithoutSeed();
  await localAccount.exportAccountBundle(PASS, { asFile: true });
  assert.equal(JSON.parse(localStorage.getItem(`vox-account-exits-v1:${acc.routeId}`)).arquivo > 0, true);
});

test("cofre sem servidor que guardou: o botão não diz que o cofre foi gravado", async () => {
  await withToasts(async () => {
    const realFetch = globalThis.fetch;
    globalThis.fetch = async () => { throw new TypeError("sem rede no teste"); };
    try {
      await freshAccountWithoutSeed();
      const save = makeEl();
      const { toasts } = installDom({
        ids: {
          "btn-save-sovereign-vault": save, "sovereignty-sync-feedback": makeEl({ hidden: true }),
          "input-sovereignty-passphrase": makeEl({ value: PASS }), "input-sovereignty-email": makeEl({ value: "" }),
          "input-sovereignty-prev-passphrase": makeEl({ value: "" }),
        },
      });
      globalThis.location = { origin: "https://vox.test", pathname: "/", hash: "" };
      globalThis.confirm = () => true;
      vaultSync.bindProfileVaultSync();
      await save.fire("click");
      assert.ok(toasts.length > 0);
      assert.doesNotMatch(toasts.at(-1).text, /^Cofre gravado\.$/);
      assert.match(toasts.at(-1).text, /só neste navegador/i);
    } finally {
      globalThis.fetch = realFetch;
      localStorage.clear();
    }
  });
});

test("backup do e-mail só baixado não vira saída 'email'; compartilhado vira", async () => {
  localStorage.clear();
  localAccount.wipeLocalAccount();
  URL.createObjectURL = () => "blob:t";
  URL.revokeObjectURL = () => {};
  const acc = await localAccount.ensureLocalAccount();
  await backup.enableInboxBackup(PASS);
  installDom();
  const exits = () => JSON.parse(localStorage.getItem(`vox-account-exits-v1:${acc.routeId}`) || "{}");
  const built = { name: "b.txt", text: "x", to: Date.now() };
  assert.equal(await inboxUi.sendInboxBackup("completo", built), true);
  assert.equal(exits().email, undefined, "baixar não é enviar");
  Object.defineProperty(globalThis.navigator, "canShare", { configurable: true, value: () => true });
  Object.defineProperty(globalThis.navigator, "share", { configurable: true, value: async () => {} });
  try {
    assert.equal(await inboxUi.sendInboxBackup("completo", built), true);
    assert.equal(exits().email > 0, true, "compartilhar confirma o envio");
  } finally {
    Object.defineProperty(globalThis.navigator, "canShare", { configurable: true, value: undefined });
  }
});
