/**
 * @file A conversa de DM acompanha a fronteira `DM_SPLIT_QUERY` com a tela aberta: se a largura da janela ou a fonte padrão
 * do navegador mudam, a divisão em lista e conversa liga ou desliga na hora, sem esperar a próxima navegação, e o texto
 * digitado fica. A assinatura de `change` não se acumula a cada montagem e sai ao trocar de rota (`hashchange`).
 * Sem navegador: `matchMedia` falso que dispara `change`, e `hashchange` capturado na janela falsa.
 */
import "./setup.js";
import test, { before, afterEach } from "node:test";
import assert from "node:assert/strict";
import { installFakeDom, makeEl } from "./helpers/cov-t1-dom.mjs";
import { installRelay, restoreEnv, settle } from "./helpers/cov-t1-dm-env.mjs";
import * as cryptoDm from "../client/js/crypto-dm.js";
import * as gql from "../client/js/graphql.js";
import * as localAccount from "../client/js/identity/local-account.js";
import { showDmThread } from "../client/js/app/screens-dm.js";
import { DM_SPLIT_QUERY } from "../client/js/breakpoints.js";

const dom = installFakeDom();
let me = "";
let myPub = null;
let seq = 0;

before(async () => {
  localStorage.clear();
  me = (await localAccount.ensureLocalAccount()).routeId;
  myPub = (await cryptoDm.ensureDmKeys()).publicJwk;
});

afterEach(() => {
  restoreEnv();
  dom.reset();
  delete globalThis.matchMedia;
  delete globalThis.addEventListener;
  delete globalThis.removeEventListener;
  globalThis.location = { hash: "#/dm", origin: "https://vox.test", pathname: "/app/", search: "" };
});

/**
 * Janela falsa: `matchMedia` que obedece a `largo`, com os ouvintes de `change` à vista, e `hashchange` capturado.
 * @returns {{mq: {listeners: Set<Function>, queries: string[]}, hash: Set<Function>, setLargo: (v: boolean) => Promise<void>}} Controle.
 */
function installJanela() {
  const estado = { largo: false };
  const mq = { listeners: new Set(), queries: [] };
  const hash = new Set();
  globalThis.matchMedia = (q) => {
    mq.queries.push(q);
    return {
      get matches() { return estado.largo; },
      addEventListener: (type, fn) => { if (type === "change") mq.listeners.add(fn); },
      removeEventListener: (type, fn) => { if (type === "change") mq.listeners.delete(fn); },
    };
  };
  globalThis.addEventListener = (type, fn) => { if (type === "hashchange") hash.add(fn); };
  globalThis.removeEventListener = (type, fn) => { if (type === "hashchange") hash.delete(fn); };
  const setLargo = async (v) => {
    estado.largo = v;
    [...mq.listeners].forEach((fn) => fn({ matches: v }));
    await settle(120);
  };
  return { mq, hash, setLargo };
}

/** Painéis da divisão e campo de texto que o fio monta; cada nova montagem entrega um campo novo e vazio. */
function installPaineis() {
  const listPane = dom.add("dm-list-pane");
  const threadPane = dom.add("dm-thread-pane");
  dom.main.querySelector = (sel) => ({ "#dm-list-pane": listPane, "#dm-thread-pane": threadPane })[sel] || null;
  let html = "";
  Object.defineProperty(dom.main, "innerHTML", {
    configurable: true,
    get: () => html,
    set: (v) => { html = v; dom.byId.set("dm-message-input", makeEl("dm-message-input")); },
  });
  dom.byId.set("dm-message-input", makeEl("dm-message-input"));
}

/** Peer com chave de DM conhecida e relay em memória. */
function setupPeer() {
  const peer = `vx_dm_divisao_${++seq}`;
  gql.cacheUserDmPub(peer, myPub);
  installRelay(me);
  return peer;
}

const dividido = () => /agora-dm-split/.test(dom.main.innerHTML);

test("a conversa liga a divisão quando a janela passa a fronteira e desliga quando volta", async () => {
  const j = installJanela();
  installPaineis();
  await showDmThread(setupPeer());
  assert.equal(dividido(), false, "estreita: sem divisão");
  await j.setLargo(true);
  assert.equal(dividido(), true, "a janela ficou larga com a conversa aberta: a divisão liga na hora");
  await j.setLargo(false);
  assert.equal(dividido(), false, "voltou a ficar estreita: a divisão desliga");
  assert.ok(j.mq.queries.every((q) => q === DM_SPLIT_QUERY), "a assinatura é da constante, não de um texto próprio");
});

test("o texto que estava sendo digitado fica depois de remontar a conversa", async () => {
  const j = installJanela();
  installPaineis();
  await showDmThread(setupPeer());
  dom.byId.get("dm-message-input").value = "texto pela metade";
  await j.setLargo(true);
  assert.equal(dom.byId.get("dm-message-input").value, "texto pela metade");
});

test("remontar não acumula assinaturas: uma só por vez, na consulta e no hashchange", async () => {
  const j = installJanela();
  installPaineis();
  const peer = setupPeer();
  for (let i = 0; i < 4; i += 1) await showDmThread(peer);
  assert.equal(j.mq.listeners.size, 1);
  assert.equal(j.hash.size, 1);
  await j.setLargo(true);
  assert.equal(j.mq.listeners.size, 1, "a remontagem pela mudança também troca a assinatura em vez de somar");
  assert.equal(j.hash.size, 1);
});

test("ao trocar de rota a assinatura sai e uma mudança de largura não mexe mais na tela", async () => {
  const j = installJanela();
  installPaineis();
  await showDmThread(setupPeer());
  [...j.hash].forEach((fn) => fn({ type: "hashchange" }));
  assert.equal(j.mq.listeners.size, 0, "o ouvinte de change saiu");
  assert.equal(j.hash.size, 0, "o ouvinte de hashchange saiu");
  dom.main.innerHTML = "OUTRA-TELA";
  await j.setLargo(true);
  assert.equal(dom.main.innerHTML, "OUTRA-TELA", "a mudança de largura não remonta a DM fora da DM");
});

test("sem addEventListener na consulta (navegador antigo) a conversa monta sem assinar nada", async () => {
  installPaineis();
  globalThis.matchMedia = () => ({ matches: false });
  await showDmThread(setupPeer());
  assert.equal(dividido(), false);
});
