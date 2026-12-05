/**
 * Cartão do dono da carteira na tela #wallet (F108-3a): a readoção só acontece com "sim" na confirmação; o dono só é gravado
 * depois de as conversas passarem; falha na readoção não muda nada e avisa; "Trocar dono" com falha mantém o dono; se o
 * registro do dono falhar depois da readoção, as conversas voltam a escondidas.
 */
import { mockStores } from "./setup.js";
import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import { installDom, makeEl, waitFor, withToasts } from "./helpers/cov-t3-dom.mjs";

const walletUi = await import("../client/js/app/profile-screen-wallet.js");
const wallet = await import("../client/js/wallet.js");
const ans104 = await import("../client/js/ans104.js");
const owner = await import("../client/js/dm-owner.js");
const dm = await import("../client/js/cache-node-dm.js");

const A = "vx_conta_a";
const B = "vx_conta_b";
const PAR = "vx_par_externo";
const JWK = { kty: "RSA", n: "AQABAQABAQAB", e: "AQAB" };
const IDS = ["wallet-owner-save", "wallet-owner-select", "wallet-owner-readopt", "wallet-owner-unsure", "wallet-owner-change"];

let W;
let confirmCalls;

beforeEach(async () => {
  localStorage.clear();
  for (const store of mockStores.values()) store.map?.clear();
  owner.__resetWalletOwnerSession?.();
  owner.registerDmOwnerSource({ activeId: () => A, accountIds: () => [A, B] });
  wallet.removeWallet();
  await wallet.saveJwk(JWK);
  W = await ans104.jwkToAddress(JWK);
  localStorage.removeItem("vox-wallet-owner-v1"); // começa sem dono: a pergunta aparece
  confirmCalls = [];
});

/** Guarda uma DM escondida que cita a carteira. */
const escondida = (id) => dm.saveDmMessage({ id, owner: "?", peerAddress: PAR, from: W, to: PAR, text: id, ts: 1 });
const todas = () => dm.getAllDmMessagesOnDevice();
const donos = async () => (await todas()).map((m) => m.owner).sort();
const registro = () => JSON.parse(localStorage.getItem("vox-wallet-owner-v1") || "null");

/** Monta o cartão com os elementos falsos; devolve main, os botões, o recarregamento e os toasts. */
async function monta(sim) {
  const els = Object.fromEntries(IDS.map((id) => [id, makeEl({ id })]));
  els["wallet-owner-select"].value = B;
  const { toasts } = installDom({ ids: els });
  globalThis.confirm = (texto) => { confirmCalls.push(texto); return sim; };
  const main = makeEl();
  let recarregou = 0;
  await walletUi.mountWalletOwnerCard(main, null, () => { recarregou += 1; });
  return { main, els, toasts, recargas: () => recarregou };
}

/** Faz o armazém de DMs falhar na gravação; devolve a função que desfaz. */
function gravacaoFalha() {
  const store = mockStores.get("dm-threads");
  const original = store.put;
  store.put = () => { throw new Error("disco cheio"); };
  return () => { store.put = original; };
}

test("com duas contas e sem dono, o cartão pergunta e mostra quantas conversas citam a carteira", async () => {
  await escondida("c1");
  await escondida("c2");
  const { main, els } = await monta(true);
  assert.equal(main.children.length, 1, "o cartão entrou na tela");
  assert.match(main.children[0].innerHTML, /2 conversa\(s\) antiga\(s\)/);
  assert.equal(els["wallet-owner-save"].listeners.click.length, 1);
});

test("confirmação negada: nenhuma conversa muda e nenhum dono é gravado", async () => {
  await withToasts(async () => {
    await escondida("c1");
    const { els, recargas } = await monta(false);
    await els["wallet-owner-save"].fire("click");
    assert.equal(confirmCalls.length, 1, "perguntou antes de passar");
    assert.match(confirmCalls[0], /1 conversa\(s\) antiga\(s\).*vx_conta_b/);
    assert.deepEqual(await donos(), ["?"]);
    assert.equal(registro(), null);
    assert.equal(recargas(), 0);
  });
});

test("confirmação aceita: as conversas passam à conta escolhida, o dono é gravado e a tela recarrega", async () => {
  await withToasts(async () => {
    await escondida("c1");
    await escondida("c2");
    const { els, recargas } = await monta(true);
    await els["wallet-owner-save"].fire("click");
    assert.deepEqual(await donos(), [B, B]);
    assert.equal(registro().routeId, B);
    assert.equal(registro().address, W);
    assert.equal(recargas(), 1);
  });
});

test("a readoção lança: nenhuma conversa muda, o dono não é gravado, aparece o aviso de erro e a tela não recarrega", async () => {
  await withToasts(async () => {
    await escondida("c1");
    const { els, toasts, recargas } = await monta(true);
    const desfaz = gravacaoFalha();
    try {
      await els["wallet-owner-save"].fire("click");
    } finally {
      desfaz();
    }
    assert.deepEqual(await donos(), ["?"]);
    assert.equal(registro(), null, "o dono não é gravado quando a readoção falha");
    assert.ok(toasts.some((t) => t.type === "error" && /Nada foi alterado/.test(t.text)), "o erro aparece");
    assert.equal(recargas(), 0);
  });
});

test("o dono não pôde ser registrado depois da readoção: as conversas voltam a escondidas e o erro aparece", async () => {
  await withToasts(async () => {
    await escondida("c1");
    const { els, toasts, recargas } = await monta(true);
    els["wallet-owner-select"].value = "vx_que_o_aparelho_nao_tem";
    await els["wallet-owner-save"].fire("click");
    assert.deepEqual(await donos(), ["?"], "a conta inexistente não fica com conversas");
    assert.ok((await todas()).every((m) => m.ownerVia === undefined), "e sem marca sobrando");
    assert.equal(registro(), null);
    assert.ok(toasts.some((t) => t.type === "error"));
    assert.equal(recargas(), 0);
  });
});

test("'Não sei' esconde o cartão, não grava dono e não pergunta de novo na sessão", async () => {
  await escondida("c1");
  const { main, els } = await monta(true);
  await els["wallet-owner-unsure"].fire("click");
  assert.equal(main.children[0].removed, true);
  assert.equal(registro(), null);
  assert.deepEqual(await donos(), ["?"]);
  const outra = await monta(true);
  assert.equal(outra.main.children.length, 0, "sem cartão na mesma sessão");
});

test("dono já registrado com conversas pendentes: 'Passar' pede confirmação e só então passa", async () => {
  await withToasts(async () => {
    await escondida("c1");
    owner.setWalletOwner(W, B, "asked");
    const { els } = await monta(false);
    await els["wallet-owner-readopt"].fire("click");
    assert.equal(confirmCalls.length, 1);
    assert.deepEqual(await donos(), ["?"]);
    globalThis.confirm = () => true;
    await els["wallet-owner-readopt"].fire("click");
    assert.deepEqual(await donos(), [B]);
  });
});

test("'Trocar dono': devolve as marcadas, esquece o dono e recarrega", async () => {
  await withToasts(async () => {
    await escondida("c1");
    owner.setWalletOwner(W, B, "asked");
    await dm.readoptWalletDms(W, B);
    const { els, recargas } = await monta(true);
    await els["wallet-owner-change"].fire("click");
    assert.deepEqual(await donos(), ["?"]);
    assert.equal(registro(), null);
    assert.equal(recargas(), 1);
  });
});

test("'Trocar dono' com falha ao devolver: o dono continua o mesmo, as conversas ficam, aparece o erro", async () => {
  await withToasts(async () => {
    await escondida("c1");
    owner.setWalletOwner(W, B, "asked");
    await dm.readoptWalletDms(W, B);
    const { els, toasts, recargas } = await monta(true);
    const desfaz = gravacaoFalha();
    try {
      await els["wallet-owner-change"].fire("click");
    } finally {
      desfaz();
    }
    await waitFor(() => toasts.length > 0, 200);
    assert.equal(registro().routeId, B, "o dono continua o mesmo");
    assert.deepEqual(await donos(), [B]);
    assert.ok(toasts.some((t) => t.type === "error"));
    assert.equal(recargas(), 0);
  });
});

test("carteira cifrada e travada: o cartão não aparece (sem endereço legível)", async () => {
  await escondida("c1");
  await wallet.encryptStoredWallet("senha-teste");
  wallet.lockWallet();
  const { main } = await monta(true);
  assert.equal(main.children.length, 0);
});
