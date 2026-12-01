/**
 * Dono da carteira (F108-3a): remover pelo Perfil a conta dona da carteira limpa o registro e devolve a escondidas as conversas
 * que ela recebeu pela carteira (sem isso o dono ficaria apontando para uma conta que não existe). Remover outra conta não mexe.
 */
import { mockStores } from "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { installDom, makeEl, withToasts } from "./helpers/cov-t3-dom.mjs";

const account = await import("../client/js/app/profile-screen-account.js");
const localAccount = await import("../client/js/identity/index.js");
const owner = await import("../client/js/dm-owner.js");
const dm = await import("../client/js/cache-node-dm.js");

const W = "carteira-endereco-1234567890abcdefghijklmnop";
const PAR = "vx_par_externo";

/** Cria duas contas e devolve [ativa, outra]. */
async function duasContas() {
  localStorage.clear();
  for (const store of mockStores.values()) store.map?.clear();
  const ativa = (await localAccount.ensureLocalAccount()).routeId;
  const outra = (await localAccount.createAdditionalAccount({ displayName: "Outra" })).routeId;
  await localAccount.switchActiveAccount(ativa);
  return [ativa, outra];
}

/** Remove a conta pelo botão do Perfil, confirmando. */
async function removePeloPerfil(ativa, alvo) {
  const rm = makeEl({ dataset: { route: alvo } });
  const { toasts } = installDom({ all: { ".btn-remove-vault-account": [rm] } });
  globalThis.confirm = () => true;
  account.bindVaultAccountButtons(ativa, true, async () => {});
  await rm.fire("click");
  return toasts;
}

test("remover a conta dona: o registro some e as conversas readotadas voltam a escondidas", async () => {
  await withToasts(async () => {
    const [ativa, outra] = await duasContas();
    await dm.saveDmMessage({ id: "c1", owner: "?", peerAddress: PAR, from: W, to: PAR, text: "c1", ts: 1 });
    assert.equal(owner.setWalletOwner(W, outra, "asked"), true);
    assert.equal(await dm.readoptWalletDms(W, outra), 1);
    await removePeloPerfil(ativa, outra);
    assert.equal(localStorage.getItem("vox-wallet-owner-v1"), null, "o registro foi limpo");
    assert.equal(localAccount.listVaultAccountsSync().some((c) => c.routeId === outra), false, "a conta saiu");
    const m = (await dm.getAllDmMessagesOnDevice()).find((x) => x.id === "c1");
    assert.equal(m.owner, "?");
    assert.equal(m.ownerVia, undefined);
  });
});

test("remover outra conta (não a dona) não mexe no registro nem nas conversas", async () => {
  await withToasts(async () => {
    const [ativa, outra] = await duasContas();
    await dm.saveDmMessage({ id: "c1", owner: "?", peerAddress: PAR, from: W, to: PAR, text: "c1", ts: 1 });
    assert.equal(owner.setWalletOwner(W, ativa, "asked"), true);
    assert.equal(await dm.readoptWalletDms(W, ativa), 1);
    await removePeloPerfil(ativa, outra);
    assert.equal(owner.getWalletOwner(W), ativa);
    const m = (await dm.getAllDmMessagesOnDevice()).find((x) => x.id === "c1");
    assert.equal(m.owner, ativa);
    assert.equal(m.ownerVia, "carteira");
  });
});

test("a devolução das conversas falha: a conta dona NÃO é removida, o erro aparece e o registro continua apontando para ela", async () => {
  await withToasts(async () => {
    const [ativa, outra] = await duasContas();
    await dm.saveDmMessage({ id: "c1", owner: "?", peerAddress: PAR, from: W, to: PAR, text: "c1", ts: 1 });
    assert.equal(owner.setWalletOwner(W, outra, "asked"), true);
    assert.equal(await dm.readoptWalletDms(W, outra), 1);
    const store = mockStores.get("dm-threads");
    const original = store.put;
    store.put = () => { throw new Error("disco cheio"); };
    let toasts;
    try {
      toasts = await removePeloPerfil(ativa, outra);
    } finally {
      store.put = original;
    }
    assert.equal(localAccount.listVaultAccountsSync().some((c) => c.routeId === outra), true, "a conta continua no cofre");
    assert.equal(owner.registeredWalletOwnerRoute(), outra, "o registro continua apontando para ela");
    assert.ok(toasts.some((t) => t.type === "error" && /A conta não foi removida/.test(t.text)), "o erro aparece");
    const m = (await dm.getAllDmMessagesOnDevice()).find((x) => x.id === "c1");
    assert.equal(m.owner, outra, "a conversa continua readotada (nada pela metade)");
  });
});
