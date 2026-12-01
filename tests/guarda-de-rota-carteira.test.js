/**
 * @file A carteira não desenha depois de a pessoa já ter ido para outra rota. `showWallet` espera o saldo (rede) e, quando ele
 * voltava, desenhava a carteira e ligava os botões por cima da tela nova; e as ações da carteira (gerar a chave, importar,
 * desconectar) recarregavam a tela ao terminar, mesmo que a pessoa tivesse saído nos segundos que gerar a chave leva. Agora a
 * tela captura o escopo da rota antes do 1º `await`, confere depois de cada espera, e o recarregamento confere a rota de
 * AGORA: roda se a pessoa ficou na carteira ou voltou a ela (e então redesenha a tela nova), não roda se ela está em outra.
 */
import "./setup.js";
import test, { afterEach, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { installDom, makeEl, withToasts } from "./helpers/cov-t3-dom.mjs";
import { waitUntil, drainMicrotasks } from "./helpers/wait-until.js";
import * as navegacao from "../client/js/app/navigation.js";
import { createScope } from "../client/js/shared/signals.js";

const walletUi = await import("../client/js/app/profile-screen-wallet.js");
const wallet = await import("../client/js/wallet.js");
const localAccount = await import("../client/js/identity/index.js");

const { getRouteScope, setRouteScope } = navegacao;
const realFetch = globalThis.fetch;
const RAIZ = "<nav id=\"casco-da-outra-rota\">casco</nav>";
const AVISO = '<p id="aviso-outra-tela">A tela da outra rota.</p>';

/** Handle referenciado: `withToasts` troca o `setTimeout` por um sem referência e, sem outro handle vivo, o Node 22 encerra o teste com a promessa pendente. */
let seguraOLaco;

beforeEach(() => {
  seguraOLaco = setInterval(() => {}, 50);
  globalThis.location.hash = "#/wallet";
});

afterEach(() => {
  clearInterval(seguraOLaco);
  globalThis.fetch = realFetch;
  setRouteScope(null);
  wallet.removeWallet();
  globalThis.location.hash = "#/";
});

/** O que `routeImpl` faz ao começar uma rota nova: muda o hash, descarta o escopo da anterior e abre o seguinte. */
function irPara(hash) {
  globalThis.location.hash = hash;
  getRouteScope()?.dispose();
  setRouteScope(createScope());
}

/** Sai da carteira para outra rota (a home, ou a que se pedir: o recarregamento só vale na rota da carteira, não em qualquer uma). */
const trocaDeRota = (hash = "#/") => irPara(hash);

/** `fetch` que registra as chamadas e as segura até `soltar()`, e então falha (o saldo cai em "Indisponível"). */
function redeTravada() {
  let soltar = () => {};
  const portao = new Promise((r) => { soltar = r; });
  const chamadas = { n: 0 };
  globalThis.fetch = async () => { chamadas.n += 1; await portao; throw new Error("sem rede"); };
  return { soltar, chamadas };
}

test("a) a rota muda enquanto o saldo espera a rede: a carteira não é desenhada nem os botões ligados por cima da tela nova", async () => {
  await localAccount.ensureLocalAccount();
  const main = makeEl({ innerHTML: "" });
  const gen = makeEl();
  installDom({ ids: { "app-root": makeEl(), "app-main": main, "btn-generate-wallet": gen } });
  setRouteScope(createScope());
  const { soltar, chamadas } = redeTravada();
  const montagem = walletUi.showWallet();
  await waitUntil(() => chamadas.n >= 1);
  assert.ok(chamadas.n >= 1, "a carteira está esperando o saldo");
  trocaDeRota();
  main.innerHTML = AVISO;
  soltar();
  await montagem;
  assert.equal(main.innerHTML, AVISO, "a carteira de uma rota deixada não pinta a tela nova");
  assert.equal(gen.listeners.click, undefined, "e não liga o botão de gerar");
});

test("b) a rota já mudou quando a carteira sai do 1º await: nem o casco nem o saldo são desenhados", async () => {
  await localAccount.ensureLocalAccount();
  const main = makeEl({ innerHTML: "" });
  const raiz = makeEl({ innerHTML: RAIZ });
  installDom({ ids: { "app-root": raiz, "app-main": main } });
  setRouteScope(createScope());
  globalThis.fetch = async () => { throw new Error("sem rede"); };
  const montagem = walletUi.showWallet();
  trocaDeRota();
  main.innerHTML = AVISO;
  await montagem;
  assert.equal(main.innerHTML, AVISO);
  assert.equal(raiz.innerHTML, RAIZ, "o casco da outra rota não é refeito");
});

test("c) sem troca de rota a carteira desenha e liga os botões (controle)", async () => {
  await localAccount.ensureLocalAccount();
  const main = makeEl({ innerHTML: "" });
  const gen = makeEl();
  installDom({ ids: { "app-root": makeEl(), "app-main": main, "btn-generate-wallet": gen } });
  setRouteScope(createScope());
  globalThis.fetch = async () => { throw new Error("sem rede"); };
  await walletUi.showWallet();
  assert.match(main.innerHTML, /Carteira Soberana/);
  assert.equal(typeof gen.listeners.click?.[0], "function", "o botão de gerar foi ligado");
});

test("d) gerar a carteira e sair durante a geração: o recarregamento não redesenha a carteira por cima da tela nova", async () => {
  await withToasts(async () => {
    await localAccount.ensureLocalAccount();
    wallet.removeWallet();
    const main = makeEl({ innerHTML: "" });
    const gen = makeEl();
    installDom({ ids: { "app-root": makeEl(), "app-main": main, "btn-generate-wallet": gen } });
    setRouteScope(createScope());
    globalThis.fetch = async () => { throw new Error("sem rede"); };
    await walletUi.showWallet();
    const clique = gen.fire("click"); // a geração da chave começa e leva alguns segundos
    trocaDeRota("#/settings/network"); // a pessoa sai da carteira nesse meio tempo, para uma rota que não é a home
    main.innerHTML = AVISO;
    await clique;
    await drainMicrotasks();
    // O recarregamento (se houvesse) leva cerca de meio segundo para redesenhar: espera mais que isso a tela mudar.
    const mudou = await waitUntil(() => main.innerHTML !== AVISO, 1500);
    assert.equal(Boolean(mudou), false, "a tela da outra rota não foi coberta pelo recarregamento");
    assert.equal(wallet.hasWallet(), true, "a carteira foi criada mesmo assim (a ação não é cancelada)");
    assert.equal(main.innerHTML, AVISO, "mas a tela da outra rota não foi coberta pelo recarregamento");
  });
});

test("f) desconectar a carteira depois de sair da rota: a carteira é removida, mas a tela da outra rota não é recarregada por cima", async () => {
  await withToasts(async () => {
    await localAccount.ensureLocalAccount();
    wallet.removeWallet();
    const main = makeEl({ innerHTML: "" });
    const desconectar = makeEl();
    installDom({ ids: { "app-root": makeEl(), "app-main": main, "btn-disconnect-wallet": desconectar } });
    setRouteScope(createScope());
    globalThis.fetch = async () => { throw new Error("sem rede"); };
    await walletUi.showWallet();
    trocaDeRota();
    main.innerHTML = AVISO;
    globalThis.confirm = () => true;
    await desconectar.fire("click");
    const mudou = await waitUntil(() => main.innerHTML !== AVISO, 1500);
    assert.equal(Boolean(mudou), false, "o recarregamento da carteira não cobre a tela da outra rota");
  });
});

test("g) gerar, sair e voltar durante a geração: a carteira nova mostra a chave", async () => {
  await withToasts(async () => {
    await localAccount.ensureLocalAccount();
    wallet.removeWallet();
    const main = makeEl({ innerHTML: "" });
    const gen = makeEl();
    installDom({ ids: { "app-root": makeEl(), "app-main": main, "btn-generate-wallet": gen } });
    setRouteScope(createScope());
    globalThis.fetch = async () => { throw new Error("sem rede"); };
    await walletUi.showWallet();
    assert.match(main.innerHTML, /Nenhuma carteira neste aparelho/, "a primeira carteira nasce sem chave");
    // A chave só fica pronta quando soltamos o portão: a pessoa tem tempo de sair e voltar antes.
    const subtle = globalThis.crypto.subtle;
    const geraDeVerdade = subtle.generateKey.bind(subtle);
    let soltar = () => {};
    const portao = new Promise((r) => { soltar = r; });
    subtle.generateKey = async (...args) => { await portao; return geraDeVerdade(...args); };
    try {
      const clique = gen.fire("click");
      irPara("#/");
      main.innerHTML = AVISO;
      irPara("#/wallet");
      main.innerHTML = "";
      await walletUi.showWallet(); // a carteira nova, montada na volta, ainda não vê a chave
      assert.match(main.innerHTML, /Nenhuma carteira neste aparelho/);
      soltar();
      await clique;
      await drainMicrotasks();
      await waitUntil(() => /Endereço:/.test(main.innerHTML), 4000);
      assert.equal(wallet.hasWallet(), true);
      assert.match(main.innerHTML, /Endereço:/, "a carteira da volta foi recarregada e mostra a chave");
      // O casco falso só acrescenta: a tela que vale é a última desenhada, e ela é a que tem a chave.
      assert.ok(main.innerHTML.lastIndexOf("Endereço:") > main.innerHTML.lastIndexOf("Nenhuma carteira neste aparelho"), "o último desenho é o da carteira com a chave");
    } finally {
      delete subtle.generateKey;
    }
  });
});

test("h) gerar com carteira já no aparelho: o botão pergunta antes e, em Cancelar, a chave e a tela ficam como estavam", async () => {
  await withToasts(async () => {
    await localAccount.ensureLocalAccount();
    const antiga = { kty: "RSA", n: "chave-antiga", e: "AQAB" };
    await wallet.saveJwk(antiga);
    const main = makeEl({ innerHTML: "" });
    const gen = makeEl({ textContent: "⚡ Gerar Nova Carteira" });
    const cancelar = makeEl();
    installDom({ ids: { "app-root": makeEl(), "app-main": main, "btn-generate-wallet": gen, "btn-wallet-replace-cancel": cancelar } });
    setRouteScope(createScope());
    globalThis.fetch = async () => { throw new Error("sem rede"); };
    await walletUi.showWallet();
    const antes = main.innerHTML;
    const clique = gen.fire("click");
    await waitUntil(() => cancelar.listeners.click?.length > 0);
    const dialogo = globalThis.document.getElementById("wallet-replace-modal-container")?.innerHTML || "";
    assert.match(dialogo, /id="wallet-replace-overlay"/, "o diálogo de troca está aberto");
    assert.match(dialogo, /role="alertdialog"/, "e é um alertdialog");
    assert.equal(gen.disabled, false, "o botão não vira 'gerando' antes do sim");
    await cancelar.fire("click");
    await clique;
    await drainMicrotasks();
    assert.equal(wallet.getStoredJwk()?.n, antiga.n, "a chave continua a antiga");
    assert.equal(gen.disabled, false);
    assert.equal(gen.textContent, "⚡ Gerar Nova Carteira");
    assert.equal(main.innerHTML, antes, "a tela não foi recarregada");
  });
});

test("e) gerar a carteira sem sair recarrega a tela (controle)", async () => {
  await withToasts(async () => {
    await localAccount.ensureLocalAccount();
    wallet.removeWallet();
    const main = makeEl({ innerHTML: "" });
    const gen = makeEl();
    installDom({ ids: { "app-root": makeEl(), "app-main": main, "btn-generate-wallet": gen } });
    setRouteScope(createScope());
    globalThis.fetch = async () => { throw new Error("sem rede"); };
    await walletUi.showWallet();
    main.innerHTML = "";
    await gen.fire("click");
    await drainMicrotasks();
    await waitUntil(() => main.innerHTML !== "");
    assert.match(main.innerHTML, /Carteira Soberana/, "a carteira foi redesenhada depois de gerar");
  });
});
