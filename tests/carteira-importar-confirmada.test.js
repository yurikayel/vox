/**
 * @file P0 (perda de dados): importar um JWK com uma carteira já no aparelho a sobrescrevia sem perguntar (o formulário aparece
 * sempre). Agora a troca passa pela mesma confirmação de gerar (a mesma pergunta, com o foco em "Cancelar"): sem o "sim" a chave
 * não muda. E a mensagem diz o que de fato aconteceu: "JSON inválido" só quando o JSON é inválido; se a chave foi guardada e foi a
 * sincronização da identidade que falhou, o aviso diz que a carteira foi importada.
 */
import "./setup.js";
import test, { after, afterEach, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { installFakeDom, click, captureToasts } from "./helpers/cov-t6-dom.mjs";
import { installDom, makeEl, withToasts } from "./helpers/cov-t3-dom.mjs";
import { waitUntil, drainMicrotasks } from "./helpers/wait-until.js";

const doc = installFakeDom();
captureToasts(doc);
const realFetch = globalThis.fetch;
/** Sem rede em todos os testes: o saldo da carteira (`getBalance`) não pode depender da rede do CI para a tela recarregar a tempo. */
const semRede = async () => { throw new Error("offline"); };
globalThis.fetch = semRede;

const wallet = await import("../client/js/wallet.js");
const confirmar = await import("../client/js/app/wallet-replace-confirm.js");
const walletUi = await import("../client/js/app/profile-screen-wallet.js");
const localAccount = await import("../client/js/identity/index.js");

const ANTIGA = { kty: "RSA", n: "chave-antiga", e: "AQAB", d: "privada-antiga" };
const NOVA = { kty: "RSA", n: "chave-nova", e: "AQAB", d: "privada-nova" };

async function comCarteira() {
  wallet.removeWallet();
  await wallet.saveJwk(ANTIGA);
}
const guardada = () => wallet.getStoredJwk()?.n;

/** Handle referenciado: `withToasts` troca o `setTimeout` por um sem referência e, sem outro handle vivo, o Node 22 encerra o teste com a promessa pendente. */
let seguraOLaco;

beforeEach(() => {
  seguraOLaco = setInterval(() => {}, 50);
  globalThis.fetch = semRede;
});

afterEach(() => { clearInterval(seguraOLaco); wallet.removeWallet(); });

after(() => { globalThis.fetch = realFetch; });

test("com a carteira existente, importar sem confirmar não troca a chave", { timeout: 15000 }, async () => {
  await comCarteira();
  await assert.rejects(() => wallet.importJwk(NOVA), (err) => err.code === wallet.WALLET_REPLACE_REFUSED);
  assert.equal(guardada(), ANTIGA.n, "a chave continua a antiga");
});

test("com a carteira existente, a confirmação recusada não troca a chave e a aceita troca (e só pergunta uma vez)", { timeout: 15000 }, async () => {
  await comCarteira();
  let perguntas = 0;
  await assert.rejects(() => wallet.importJwk(NOVA, { confirmReplace: () => { perguntas += 1; return false; } }), (err) => err.code === wallet.WALLET_REPLACE_REFUSED);
  assert.equal(guardada(), ANTIGA.n);
  await wallet.importJwk(NOVA, { confirmReplace: () => { perguntas += 1; return true; } });
  assert.equal(perguntas, 2);
  assert.equal(guardada(), NOVA.n, "com o sim a chave é a nova");
});

test("sem carteira não há o que perguntar, e um valor que não é objeto é recusado antes de qualquer pergunta", { timeout: 15000 }, async () => {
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

test("o diálogo da importação diz 'Importar outra', deixa o foco em Cancelar, e Cancelar mantém a chave e avisa", { timeout: 15000 }, async () => {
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

test("o diálogo da importação, com o sim, troca a chave", { timeout: 15000 }, async () => {
  await comCarteira();
  const feito = confirmar.importWalletAsking(NOVA);
  await waitUntil(() => Boolean(doc.getElementById("btn-wallet-replace-confirm")));
  click(doc.getElementById("btn-wallet-replace-confirm"));
  assert.equal(await feito, true);
  assert.equal(guardada(), NOVA.n);
});

test("o formulário da tela, com carteira, não troca a chave antes do 'sim' (a pergunta fica aberta)", { timeout: 15000 }, async () => {
  await withToasts(async () => {
    await comCarteira();
    const { form, toasts } = await telaComJwkColado(JSON.stringify(NOVA));
    void form.fire("submit"); // espera a resposta da pergunta: não se aguarda
    await drainMicrotasks();
    await drainMicrotasks();
    assert.equal(guardada(), ANTIGA.n, "com a pergunta sem resposta a chave continua a antiga");
    assert.ok(!toasts.some((t) => /importada/.test(t.text)), "nada foi dado como importado");
    await Promise.all((globalThis.document.listeners.keydown || []).map((f) => f({ key: "Escape" }))); // responde "não": não deixa a pergunta aberta para os outros testes
    await drainMicrotasks();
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

test("carteira cifrada por senha e travada: importar abre a pergunta e, sem o 'sim', o envelope não é destruído", { timeout: 15000 }, async () => {
  await comCarteira();
  await wallet.encryptStoredWallet("senha-da-carteira");
  wallet.lockWallet();
  assert.equal(wallet.hasWallet(), false, "travada, a carteira não aparece como aberta");
  const envelope = localStorage.getItem("vox-wallet-jwk");
  let perguntas = 0;
  await assert.rejects(() => wallet.importJwk(NOVA, { confirmReplace: () => { perguntas += 1; return false; } }), (err) => err.code === wallet.WALLET_REPLACE_REFUSED);
  assert.equal(perguntas, 1, "a pergunta foi feita mesmo com a carteira travada");
  assert.equal(localStorage.getItem("vox-wallet-jwk"), envelope, "o envelope cifrado continua byte a byte");
  const dom = installFakeDom(); // os testes de tela acima trocaram o documento falso
  const feito = confirmar.importWalletAsking(NOVA);
  await waitUntil(() => Boolean(dom.getElementById("btn-wallet-replace-cancel")));
  click(dom.getElementById("btn-wallet-replace-cancel"));
  assert.equal(await feito, false);
  assert.equal(localStorage.getItem("vox-wallet-jwk"), envelope, "Cancelar no diálogo também preserva o envelope");
});

test("a forma da chave é conferida: [], {}, {\"a\":1} e chave sem n, e ou d são recusados antes de qualquer pergunta", { timeout: 15000 }, async () => {
  wallet.removeWallet();
  let perguntas = 0;
  const confirmReplace = () => { perguntas += 1; return true; };
  const n = NOVA.n; // n legível: a recusa tem de vir da forma, não de a checagem de endereço falhar
  for (const ruim of [[], {}, { a: 1 }, { kty: "EC", n, e: "AQAB", d: "y" }, { e: "AQAB", n, d: "y" }, { kty: "RSA", n, e: "AQAB" }, { kty: "RSA", e: "AQAB", d: "y" }, { kty: "RSA", n, d: "y" }, { kty: "RSA", n: 1, e: "AQAB", d: "y" }, { kty: "RSA", n, e: "AQAB", d: "" }, { kty: "RSA", n, e: "", d: "y" }]) {
    await assert.rejects(() => wallet.importJwk(ruim, { confirmReplace }), /JWK inválido/, JSON.stringify(ruim));
  }
  assert.equal(perguntas, 0);
  assert.equal(wallet.hasStoredWallet(), false, "nada foi guardado");
});

test("a gravação lançou: a sessão mantém a chave antiga (a nova só vale depois de gravada)", { timeout: 15000 }, async () => {
  await comCarteira();
  const setItem = localStorage.setItem.bind(localStorage);
  localStorage.setItem = () => { throw new Error("armazenamento cheio"); };
  try {
    await assert.rejects(() => wallet.importJwk(NOVA, { confirmReplace: () => true }), /armazenamento cheio/);
  } finally {
    localStorage.setItem = setItem;
  }
  assert.equal(guardada(), ANTIGA.n, "a sessão segue com a chave antiga");
  assert.equal((await wallet.openStoredWallet()).n, ANTIGA.n);
});

test("o formulário, com carteira: Cancelar não mostra 'importada' nem recarrega a tela; o sim avisa e recarrega", { timeout: 15000 }, async () => {
  await withToasts(async () => {
    await comCarteira();
    globalThis.location = { hash: "#/wallet", search: "", href: "https://vox.exemplo/" };
    globalThis.window.location = globalThis.location;
    const main = makeEl({ innerHTML: "" });
    let desenhos = 0;
    Object.defineProperty(main, "innerHTML", { get: () => "", set: () => { desenhos += 1; } });
    const form = makeEl();
    const cancelar = makeEl();
    const confirmarTroca = makeEl();
    const { toasts } = installDom({
      ids: { "app-root": makeEl(), "app-main": main, "btn-generate-wallet": makeEl(), "form-import-wallet": form, "wallet-jwk-input": makeEl({ value: JSON.stringify(NOVA) }), "btn-disconnect-wallet": makeEl(), "btn-wallet-replace-cancel": cancelar, "btn-wallet-replace-confirm": confirmarTroca },
    });
    await walletUi.showWallet();
    const base = desenhos;
    const envio = form.fire("submit");
    await waitUntil(() => cancelar.listeners.click?.length > 0);
    await cancelar.fire("click");
    await envio;
    await drainMicrotasks();
    assert.equal(guardada(), ANTIGA.n, "a chave continua a antiga");
    assert.ok(!toasts.some((t) => /importada/.test(t.text)), "Cancelar não diz que importou");
    assert.equal(desenhos, base, "a tela não recarrega");
    const jaOuvindo = confirmarTroca.listeners.click?.length ?? 0; // o diálogo da 1ª pergunta já ligou o botão: espera o da 2ª
    const envio2 = form.fire("submit");
    await waitUntil(() => confirmarTroca.listeners.click?.length > jaOuvindo);
    await confirmarTroca.fire("click");
    await envio2;
    await waitUntil(() => toasts.some((t) => /Carteira importada/.test(t.text)), 10000);
    assert.equal(guardada(), NOVA.n, "com o sim a chave é a nova");
    assert.ok(toasts.some((t) => /Carteira importada/.test(t.text)), "o sucesso avisa");
    await waitUntil(() => desenhos > base, 10000);
    assert.ok(desenhos > base, "e a tela recarrega");
  });
});

test("JSON inválido: avisa que o JSON é inválido e não toca na carteira", { timeout: 15000 }, async () => {
  await withToasts(async () => {
    await comCarteira();
    const { form, toasts } = await telaComJwkColado("não é json");
    await form.fire("submit");
    assert.equal(toasts.at(-1).text, "JSON JWK inválido. Verifique o formato.");
    assert.equal(guardada(), ANTIGA.n);
  });
});

test("a chave foi guardada e a sincronização da identidade falhou: o aviso diz que a carteira foi importada, não que o JSON é inválido", { timeout: 15000 }, async () => {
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

test("uma chave com a forma certa mas que não deriva endereço é recusada antes de perguntar e não troca a boa", { timeout: 15000 }, async () => {
  await comCarteira();
  let perguntou = false;
  const lixo = { kty: "RSA", n: "a", e: "b", d: "c" };
  await assert.rejects(() => wallet.importJwk(lixo, { confirmReplace: () => { perguntou = true; return true; } }), /JWK inválido/);
  assert.equal(perguntou, false, "nem pergunta");
  assert.equal(guardada(), ANTIGA.n, "a chave boa continua");
});
