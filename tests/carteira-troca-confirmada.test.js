/**
 * @file Gerar uma carteira nova com uma já no aparelho apaga a chave atual daqui: o saldo e as publicações dela só voltam com o
 * backup. Por isso a troca só acontece com confirmação explícita, que diz o que se perde e deixa o foco em "Cancelar". Sem a
 * confirmação (nenhuma, "Cancelar" ou Esc) a chave não muda; com ela, troca.
 */
import "./setup.js";
import test, { afterEach } from "node:test";
import assert from "node:assert/strict";
import { installFakeDom, mount, click, captureToasts } from "./helpers/cov-t6-dom.mjs";
import { waitUntil } from "./helpers/wait-until.js";

const doc = installFakeDom();
const toasts = captureToasts(doc);
globalThis.fetch = async () => { throw new Error("offline"); };

const wallet = await import("../client/js/wallet.js");
// Módulo novo: na base ele não existe, e o teste tem de ficar vermelho por asserção, não por erro de importação.
const confirmar = await import("../client/js/app/wallet-replace-confirm.js").catch(() => ({}));
const walletUi = await import("../client/js/app/profile-screen-wallet.js");

const CHAVE_ANTIGA = { kty: "RSA", n: "chave-antiga", e: "AQAB" };

/** Deixa uma carteira (a chave antiga) no aparelho. */
async function comCarteira() {
  wallet.removeWallet();
  await wallet.saveJwk(CHAVE_ANTIGA);
}

const chaveGuardada = () => wallet.getStoredJwk()?.n;
const dialogo = () => doc.getElementById("wallet-replace-modal-container");
const cancelar = () => doc.getElementById("btn-wallet-replace-cancel");
const trocar = () => doc.getElementById("btn-wallet-replace-confirm");

afterEach(() => { wallet.removeWallet(); });

test("com a carteira existente, gerar sem confirmar não troca a chave", async () => {
  await comCarteira();
  await assert.rejects(() => wallet.generateNewWallet(), (err) => err.code === wallet.WALLET_REPLACE_REFUSED);
  assert.equal(chaveGuardada(), CHAVE_ANTIGA.n, "a chave continua a antiga");
});

test("com a carteira existente, a confirmação recusada não troca a chave", async () => {
  await comCarteira();
  let perguntas = 0;
  await assert.rejects(
    () => wallet.generateNewWallet({ confirmReplace: () => { perguntas += 1; return false; } }),
    (err) => err.code === wallet.WALLET_REPLACE_REFUSED
  );
  assert.equal(perguntas, 1);
  assert.equal(chaveGuardada(), CHAVE_ANTIGA.n);
});

test("a carteira cifrada por senha e travada também pede confirmação: gerar sem confirmar não a substitui", async () => {
  wallet.removeWallet();
  wallet.__resetSessionForTests();
  await wallet.saveJwk(CHAVE_ANTIGA);
  await wallet.encryptStoredWallet("senha_secreta_da_carteira");
  wallet.lockWallet();
  assert.equal(wallet.hasWallet(), false, "travada, a carteira cifrada não conta para hasWallet (é por isso que a guarda a considera)");
  const guardada = localStorage.getItem("vox-wallet-jwk");
  await assert.rejects(() => wallet.generateNewWallet(), (err) => err.code === wallet.WALLET_REPLACE_REFUSED);
  await assert.rejects(
    () => wallet.generateNewWallet({ confirmReplace: () => false }),
    (err) => err.code === wallet.WALLET_REPLACE_REFUSED
  );
  assert.equal(localStorage.getItem("vox-wallet-jwk"), guardada, "o envelope cifrado continua o mesmo");
  assert.equal(wallet.isWalletEncrypted(), true);
});

test("com a carteira cifrada e travada, o botão só vira 'gerando' depois do sim", async () => {
  assert.equal(typeof confirmar.generateWalletAsking, "function", "existe a geração com pergunta");
  wallet.removeWallet();
  wallet.__resetSessionForTests();
  await wallet.saveJwk(CHAVE_ANTIGA);
  await wallet.encryptStoredWallet("senha_secreta_da_carteira");
  wallet.lockWallet();
  let comecou = 0;
  const feito = confirmar.generateWalletAsking(() => { comecou += 1; });
  await waitUntil(() => Boolean(cancelar()));
  assert.equal(comecou, 0, "com a pergunta aberta, nada de 'gerando'");
  click(cancelar());
  assert.equal(await feito, false);
  assert.equal(comecou, 0);
  assert.equal(wallet.isWalletEncrypted(), true, "a carteira cifrada continua lá");
});

test("sem carteira não há o que perguntar; com a confirmação aceita a chave é trocada", async () => {
  wallet.removeWallet();
  let perguntas = 0;
  const confirmReplace = () => { perguntas += 1; return true; };
  const primeira = await wallet.generateNewWallet({ confirmReplace });
  assert.equal(perguntas, 0, "a primeira carteira não pergunta nada");
  assert.equal(chaveGuardada(), primeira.jwk.n);
  const segunda = await wallet.generateNewWallet({ confirmReplace });
  assert.equal(perguntas, 1, "a troca pergunta uma vez");
  assert.notEqual(segunda.jwk.n, primeira.jwk.n);
  assert.equal(chaveGuardada(), segunda.jwk.n, "a chave guardada é a nova");
});

/** O diálogo existe: na base o módulo não está lá, e o teste cai aqui por asserção, não por erro de chamada. */
const dialogoExiste = () => assert.equal(typeof confirmar.confirmWalletReplace, "function", "existe o diálogo de confirmação da troca");

test("o diálogo diz o que se perde e deixa o foco em Cancelar", async () => {
  dialogoExiste();
  const resposta = confirmar.confirmWalletReplace();
  assert.match(dialogo().textContent, /a carteira atual e o saldo só voltam com o backup/);
  assert.equal(doc.activeElement, cancelar(), "o foco abre em Cancelar, não no botão que troca");
  click(cancelar());
  assert.equal(await resposta, false);
  assert.equal(dialogo().innerHTML, "", "o diálogo fecha");
});

test("Esc responde não, e Trocar a carteira responde sim", async () => {
  dialogoExiste();
  const esc = confirmar.confirmWalletReplace();
  doc.dispatchEvent({ type: "keydown", key: "Escape", target: doc.body });
  assert.equal(await esc, false);
  const sim = confirmar.confirmWalletReplace();
  click(trocar());
  assert.equal(await sim, true);
});

test("perguntar de novo com o diálogo aberto devolve a mesma pergunta, sem empilhar outro", async () => {
  dialogoExiste();
  const a = confirmar.confirmWalletReplace();
  const b = confirmar.confirmWalletReplace();
  assert.equal(a, b);
  click(cancelar());
  assert.equal(await a, false);
});

test("uma falha que não é a recusa da troca continua sendo erro, para quem chamou mostrar", async () => {
  wallet.removeWallet();
  assert.equal(typeof confirmar.generateWalletAsking, "function", "existe a geração com pergunta");
  const subtle = globalThis.crypto.subtle;
  subtle.generateKey = async () => { throw new Error("falha da chave"); };
  try {
    await assert.rejects(() => confirmar.generateWalletAsking(), /falha da chave/);
  } finally {
    delete subtle.generateKey;
  }
});

test("gerar pelo assistente com carteira: Cancelar mantém a chave, não liga o 'gerando' e avisa que nada mudou", async () => {
  await comCarteira();
  assert.equal(typeof confirmar.generateWalletAsking, "function", "existe a geração com pergunta");
  let comecou = 0;
  const feito = confirmar.generateWalletAsking(() => { comecou += 1; });
  await waitUntil(() => Boolean(cancelar()));
  click(cancelar());
  assert.equal(await feito, false);
  assert.equal(comecou, 0, "o botão de quem chamou não vira 'gerando' sem o sim");
  assert.equal(chaveGuardada(), CHAVE_ANTIGA.n);
  assert.ok(toasts.some((t) => /Nada mudou/.test(t.text)), "a pessoa é avisada de que nada mudou");
});

test("o botão de gerar da tela de perfil com carteira abre o diálogo e Cancelar não troca a chave nem recarrega", async () => {
  await comCarteira();
  const botao = mount(doc, `<button id="btn-generate-wallet">⚡ Gerar Carteira Arweave</button>`);
  let recarregou = 0;
  walletUi.bindWalletAndDmButtons("addr", true, null, "addr", () => { recarregou += 1; });
  click(botao);
  await waitUntil(() => Boolean(cancelar()));
  assert.ok(dialogo(), "o botão abriu o diálogo antes de gerar");
  const overlay = dialogo().querySelector("#wallet-replace-overlay");
  assert.ok(overlay, "o diálogo de troca está aberto (overlay)");
  assert.equal(overlay.getAttribute("role"), "alertdialog", "e é um alertdialog");
  assert.match(dialogo().textContent, /só voltam com o backup/);
  click(cancelar());
  await waitUntil(() => dialogo().innerHTML === "");
  assert.equal(botao.disabled, false, "o botão não ficou preso em 'gerando'");
  assert.equal(botao.textContent, "⚡ Gerar Carteira Arweave");
  assert.equal(chaveGuardada(), CHAVE_ANTIGA.n);
  assert.equal(recarregou, 0);
});
