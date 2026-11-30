/**
 * @file P0 (perda de dados): importar um JWK com uma carteira já no aparelho a sobrescrevia sem perguntar (o formulário aparece
 * sempre). Agora a troca passa pela mesma confirmação de gerar (a mesma pergunta, com o foco em "Cancelar"): sem o "sim" a chave
 * não muda. E a mensagem diz o que de fato aconteceu: "JSON inválido" só quando o JSON é inválido; se a chave foi guardada e foi a
 * sincronização da identidade que falhou, o aviso diz que a carteira foi importada.
 */
import "./setup.js";
import test, { afterEach } from "node:test";
import assert from "node:assert/strict";
import { installFakeDom, click, captureToasts } from "./helpers/cov-t6-dom.mjs";
import { installDom, makeEl, withToasts, settle } from "./helpers/cov-t3-dom.mjs";
import { waitUntil } from "./helpers/wait-until.js";

const doc = installFakeDom();
captureToasts(doc);
const realFetch = globalThis.fetch;
globalThis.fetch = async () => { throw new Error("offline"); };

const wallet = await import("../client/js/wallet.js");
const confirmar = await import("../client/js/app/wallet-replace-confirm.js");
const walletUi = await import("../client/js/app/profile-screen-wallet.js");
const localAccount = await import("../client/js/identity/index.js");

const ANTIGA = { kty: "RSA", n: "chave-antiga", e: "AQAB" };
const NOVA = { kty: "RSA", n: "chave-nova", e: "AQAB" };

async function comCarteira() {
  wallet.removeWallet();
  await wallet.saveJwk(ANTIGA);
}
const guardada = () => wallet.getStoredJwk()?.n;

afterEach(() => { wallet.removeWallet(); globalThis.fetch = realFetch; });

test("com a carteira existente, importar sem confirmar não troca a chave", async () => {
  await comCarteira();
  await assert.rejects(() => wallet.importJwk(NOVA), (err) => err.code === wallet.WALLET_REPLACE_REFUSED);
  assert.equal(guardada(), ANTIGA.n, "a chave continua a antiga");
});

test("com a carteira existente, a confirmação recusada não troca a chave e a aceita troca (e só pergunta uma vez)", async () => {
  await comCarteira();
  let perguntas = 0;
  await assert.rejects(() => wallet.importJwk(NOVA, { confirmReplace: () => { perguntas += 1; return false; } }), (err) => err.code === wallet.WALLET_REPLACE_REFUSED);
  assert.equal(guardada(), ANTIGA.n);
  await wallet.importJwk(NOVA, { confirmReplace: () => { perguntas += 1; return true; } });
  assert.equal(perguntas, 2);
  assert.equal(guardada(), NOVA.n, "com o sim a chave é a nova");
});

test("sem carteira não há o que perguntar, e um valor que não é objeto é recusado antes de qualquer pergunta", async () => {
  wallet.removeWallet();
  let perguntas = 0;
  const confirmReplace = () => { perguntas += 1; return true; };
  await wallet.importJwk(NOVA, { confirmReplace });
  assert.equal(perguntas, 0);
  assert.equal(guardada(), NOVA.n);
  await assert.rejects(() => wallet.importJwk("texto", { confirmReplace }), /JWK inválido/);
  await assert.rejects(() => wallet.importJwk(null, { confirmReplace }), /JWK inválido/);
  assert.equal(perguntas, 0);
  assert.equal(guardada(), NOVA.n);
});

test("o diálogo da importação diz 'Importar outra', deixa o foco em Cancelar, e Cancelar mantém a chave e avisa", async () => {
  await comCarteira();
  const feito = confirmar.importWalletAsking(NOVA);
  await waitUntil(() => Boolean(doc.getElementById("btn-wallet-replace-cancel")));
  const dialogo = doc.getElementById("wallet-replace-modal-container");
  assert.match(dialogo.textContent, /Importar outra apaga a chave atual deste aparelho/);
  assert.doesNotMatch(dialogo.textContent, /Gerar outra/);
  assert.equal(doc.activeElement, doc.getElementById("btn-wallet-replace-cancel"), "o foco abre em Cancelar");
  click(doc.getElementById("btn-wallet-replace-cancel"));
  assert.equal(await feito, false);
  assert.equal(guardada(), ANTIGA.n);
});

test("o diálogo da importação, com o sim, troca a chave", async () => {
  await comCarteira();
  const feito = confirmar.importWalletAsking(NOVA);
  await waitUntil(() => Boolean(doc.getElementById("btn-wallet-replace-confirm")));
  click(doc.getElementById("btn-wallet-replace-confirm"));
  assert.equal(await feito, true);
  assert.equal(guardada(), NOVA.n);
});

test("o formulário da tela, com carteira, não troca a chave antes do 'sim' (a pergunta fica aberta)", async () => {
  await withToasts(async () => {
    await comCarteira();
    const { form, toasts } = await telaComJwkColado(JSON.stringify(NOVA));
    void form.fire("submit"); // espera a resposta da pergunta: não se aguarda
    await settle();
    await settle();
    assert.equal(guardada(), ANTIGA.n, "com a pergunta sem resposta a chave continua a antiga");
    assert.ok(!toasts.some((t) => /importada/.test(t.text)), "nada foi dado como importado");
  });
});

/** Monta a tela da carteira com o JWK colado no campo; devolve o formulário e os avisos. */
async function telaComJwkColado(texto) {
  const main = makeEl({ innerHTML: "" });
  const form = makeEl();
  const { toasts } = installDom({
    ids: { "app-root": makeEl(), "app-main": main, "btn-generate-wallet": makeEl(), "form-import-wallet": form, "wallet-jwk-input": makeEl({ value: texto }), "btn-disconnect-wallet": makeEl() },
  });
  await walletUi.showWallet();
  return { form, toasts };
}

test("JSON inválido: avisa que o JSON é inválido e não toca na carteira", async () => {
  await withToasts(async () => {
    await comCarteira();
    const { form, toasts } = await telaComJwkColado("não é json");
    await form.fire("submit");
    assert.equal(toasts.at(-1).text, "JSON JWK inválido. Verifique o formato.");
    assert.equal(guardada(), ANTIGA.n);
  });
});

test("a chave foi guardada e a sincronização da identidade falhou: o aviso diz que a carteira foi importada, não que o JSON é inválido", async () => {
  await withToasts(async () => {
    wallet.removeWallet();
    await localAccount.ensureLocalAccount();
    const { form, toasts } = await telaComJwkColado(JSON.stringify(NOVA));
    const subtle = globalThis.crypto.subtle;
    subtle.sign = async () => { throw new Error("falha ao assinar"); };
    try {
      void form.fire("submit"); // sem carteira antes não há pergunta; se houvesse, não se aguarda
      await waitUntil(() => toasts.length > 0, 3000);
    } finally {
      delete subtle.sign;
    }
    assert.ok(toasts.length > 0, "a pessoa recebeu um aviso (a importação não ficou parada numa pergunta)");
    assert.equal(guardada(), NOVA.n, "a chave foi guardada");
    const aviso = toasts.at(-1);
    assert.doesNotMatch(aviso.text, /JSON/, "não diz que o JSON é inválido");
    assert.match(aviso.text, /Carteira importada e salva neste aparelho/);
    assert.equal(aviso.type, "error");
  });
});
