/**
 * @file Apoio dos testes de volta à conta: uma conta com todas as saídas já guardadas e os caminhos reais de volta.
 * @module tests/helpers/volta-da-conta
 */
import "../setup.js";
import assert from "node:assert/strict";
import { installDom, makeEl, waitFor, withToasts } from "./cov-t3-dom.mjs";
import * as screen from "./cov-t5-dom.mjs";
import { account, vault, profileAccount, openApp, freshDevice, PASS } from "./contas-no-aparelho.mjs";
import { buildShareBodies } from "../../client/js/identity/guardians.js";
import { openRecoverySecret } from "../../client/js/identity/account-phrase.js";

export const emailKit = await import("../../client/js/email-kit.js");
const onboardingEmail = await import("../../client/js/app/onboarding-email.js");
const { showSyncScreen } = await import("../../client/js/app/screens-sync.js");
const guardianReturn = await import("../../client/js/app/guardian-return-flow.js");
const { sealDm } = await import("../../client/js/app/dm-seal.js");
if (!globalThis.sessionStorage) {
  const data = new Map();
  globalThis.sessionStorage = { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, String(v)), removeItem: (k) => data.delete(k), clear: () => data.clear() };
}

/** Conta "Dona" com todas as formas de voltar já guardadas; o aparelho fica limpo, com uma conta sem nome aberta. */
export async function backInUnnamedAccount() {
  await freshDevice();
  const owner = (await account.ensureLocalAccount()).routeId;
  account.setDisplayName("Dona");
  const { words } = await account.getAccountPhrase();
  const plainFile = await account.exportAccountBundle("", { asFile: true });
  const { record } = await vault.buildQrSyncRecord(PASS, 277);
  const { bodies } = buildShareBodies({ ...(await openRecoverySecret()), ownerName: "Dona", guardians: ["vx_g1", "vx_g2"], m: 2 });
  const shares = await Promise.all(bodies.map(({ body }) => account.signPayload(body)));
  const file = await account.exportAccountBundle(PASS, { asFile: true }); // trava a conta: por último
  await freshDevice();
  const visitor = (await account.ensureLocalAccount()).routeId;
  openApp();
  return { owner, visitor, words: words.join(" "), file, plainFile, record, shares };
}

export const voxid = (text) => ({ text: async () => text });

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

export const WAYS = {
  "pelas palavras": ({ words }) => emailKit.restoreAccountFromInputs({ phraseText: words }),
  "pelos guardiões": backByGuardians,
  "pelo arquivo .voxid, na entrada": ({ file }) => emailKit.restoreAccountFromInputs({ files: [voxid(file)], pass: PASS }),
  "pelo arquivo .voxid, no Perfil": backByProfileFile,
};


/** Voltas pela Senha Soberana: a tela de entrada, o link em `#/sync` e a cópia que chega pela rede. */
export const PASSWORD_WAYS = {
  "pela senha, na entrada": ({ record }) => emailKit.restoreAccountFromInputs({ kitText: `https://vox.test/#/sync?b=${vault.encodeVaultBundleForUrl(record)}`, pass: PASS }),
  "pelo link em #/sync": backBySyncScreen,
  "pela cópia recebida da rede": ({ record }) => onboardingEmail.tryMeshRestoreOnce({ email: "", pass: PASS }, { collect: async () => ({ ok: true, record }), restore: vault.restoreFromPassphraseVault, cancel: () => {} }),
};

/** Envia o formulário da tela `#/sync`, como a pessoa faria. */
async function backBySyncScreen({ record }) {
  const form = screen.makeEl();
  const main = screen.makeEl({ id: "app-main", kids: { "#form-sync-vault": form, "#sync-pass": screen.makeEl({ value: PASS }), "#sync-email": screen.makeEl(), "#btn-sync-vault": screen.makeEl() } });
  screen.installDom({ ids: { "app-main": main, "modal-container": screen.makeEl({ id: "modal-container" }) } });
  globalThis.location = { hash: "#/sync", pathname: "/", search: "" };
  globalThis.window.location = globalThis.location;
  await showSyncScreen({ bundle: vault.encodeVaultBundleForUrl(record) });
  await form.fire("submit");
  await screen.settle();
}
