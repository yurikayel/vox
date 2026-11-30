/**
 * @file A conversa de DM acompanha a fronteira `DM_SPLIT_QUERY` com a tela aberta: se a largura da janela ou a fonte padrão
 * do navegador mudam, a divisão em lista e conversa liga ou desliga na hora, sem esperar a próxima navegação, e o texto
 * digitado fica, o foco volta ao campo com o cursor no mesmo lugar e a rolagem do histórico não salta (quem lia o topo fica
 * no topo, quem estava no fim fica no fim). A assinatura de `change` não se acumula a cada montagem e sai ao trocar de rota (`hashchange`).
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
  delete dom.document.activeElement;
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

/** Medidas do histórico que cada montagem entrega (a conversa nova nasce com a rolagem em zero). */
const historico = { scrollHeight: 1000, clientHeight: 200 };

/** Histórico de mensagens falso, com as medidas de `historico`. */
function novoHistorico() {
  const el = makeEl("dm-thread-container");
  Object.assign(el, { scrollTop: 0, scrollHeight: historico.scrollHeight, clientHeight: historico.clientHeight });
  return el;
}

/** Com `congelaBotao`, as montagens seguintes mantêm o botão Enviar que está na tela (como no caminho sem nova montagem). */
const painel = { congelaBotao: false };

/** Painéis da divisão, campo de texto e histórico que o fio monta; cada nova montagem entrega os três novos e vazios. */
function installPaineis() {
  const listPane = dom.add("dm-list-pane");
  const threadPane = dom.add("dm-thread-pane");
  dom.main.querySelector = (sel) => ({ "#dm-list-pane": listPane, "#dm-thread-pane": threadPane })[sel] || null;
  let html = "";
  Object.defineProperty(dom.main, "innerHTML", {
    configurable: true,
    get: () => html,
    set: (v) => {
      html = v;
      dom.byId.set("dm-message-input", makeEl("dm-message-input"));
      dom.byId.set("dm-thread-container", novoHistorico());
      dom.byId.set("form-send-dm", makeEl("form-send-dm"));
      if (!painel.congelaBotao) dom.byId.set("btn-send-dm", makeEl("btn-send-dm"));
    },
  });
  painel.congelaBotao = false;
  dom.byId.set("dm-message-input", makeEl("dm-message-input"));
  dom.byId.set("dm-thread-container", novoHistorico());
  historico.scrollHeight = 1000;
  delete dom.document.activeElement;
}

/**
 * Abre a conversa com `peer` como o app faz: a rota passa a ser a dela e só então a tela é montada (a tela só desenha se a
 * rota ainda é a da conversa, F52). A rota fica até o fim do teste, e as remontagens da divisão precisam dela.
 * @param {string} peer Par da conversa.
 * @returns {Promise<void>}
 */
async function abre(peer) {
  globalThis.location = { ...globalThis.location, hash: `#/dm/${encodeURIComponent(peer)}` };
  await showDmThread(peer);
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
  await abre(setupPeer());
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
  await abre(setupPeer());
  dom.byId.get("dm-message-input").value = "texto pela metade";
  await j.setLargo(true);
  assert.equal(dom.byId.get("dm-message-input").value, "texto pela metade");
});

test("remontar não acumula assinaturas: uma só por vez, na consulta e no hashchange", async () => {
  const j = installJanela();
  installPaineis();
  const peer = setupPeer();
  for (let i = 0; i < 4; i += 1) await abre(peer);
  assert.equal(j.mq.listeners.size, 1);
  assert.equal(j.hash.size, 1);
  await j.setLargo(true);
  assert.equal(j.mq.listeners.size, 1, "a remontagem pela mudança também troca a assinatura em vez de somar");
  assert.equal(j.hash.size, 1);
});

test("ao trocar de rota a assinatura sai e uma mudança de largura não mexe mais na tela", async () => {
  const j = installJanela();
  installPaineis();
  await abre(setupPeer());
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
  await abre(setupPeer());
  assert.equal(dividido(), false);
});

test("o campo que tinha o foco volta a tê-lo, com o cursor e a seleção no mesmo lugar", async () => {
  const j = installJanela();
  installPaineis();
  await abre(setupPeer());
  const antes = dom.byId.get("dm-message-input");
  Object.assign(antes, { value: "texto pela metade", selectionStart: 3, selectionEnd: 9 });
  dom.document.activeElement = antes;
  await j.setLargo(true);
  const depois = dom.byId.get("dm-message-input");
  assert.notEqual(depois, antes, "a conversa foi montada de novo, com campo novo");
  assert.ok(depois.focused > 0, "o campo novo recebe o foco");
  assert.deepEqual(depois.selection, [3, 9], "o cursor (e a seleção) volta ao mesmo lugar");
});

test("sem o foco no campo, a remontagem não puxa o foco para ele", async () => {
  const j = installJanela();
  installPaineis();
  await abre(setupPeer());
  const antes = dom.byId.get("dm-message-input");
  antes.value = "rascunho";
  dom.document.activeElement = { id: "outro-botao" };
  await j.setLargo(true);
  const depois = dom.byId.get("dm-message-input");
  assert.equal(depois.value, "rascunho");
  assert.equal(depois.focused, 0, "quem estava em outro controle continua lá");
  assert.equal(depois.selection, undefined);
});

test("quem lia o topo do histórico continua no topo depois de remontar", async () => {
  const j = installJanela();
  installPaineis();
  await abre(setupPeer());
  const lista = dom.byId.get("dm-thread-container");
  lista.scrollTop = 120;
  await j.setLargo(true);
  assert.equal(dom.byId.get("dm-thread-container").scrollTop, 120, "a posição de leitura volta, não salta para o fim");
});

test("quem estava no fim do histórico continua no fim, mesmo com a altura nova", async () => {
  const j = installJanela();
  installPaineis();
  await abre(setupPeer());
  dom.byId.get("dm-thread-container").scrollTop = 800;
  historico.scrollHeight = 1500;
  await j.setLargo(true);
  const nova = dom.byId.get("dm-thread-container");
  assert.equal(nova.scrollTop, nova.scrollHeight, "no fim da conversa nova");
  assert.equal(nova.scrollTop, 1500);
});

test("o texto volta também com o envio em andamento (botão Enviar desabilitado)", async () => {
  const j = installJanela();
  installPaineis();
  await abre(setupPeer());
  dom.add("btn-send-dm").disabled = true;
  dom.byId.get("dm-message-input").value = "mensagem saindo";
  await j.setLargo(true);
  assert.equal(dom.byId.get("dm-message-input").value, "mensagem saindo");
});

/**
 * Segura a entrega ao relay até `soltar()`: o envio fica pendente, como numa rede lenta.
 * @returns {{posts: number, soltar: () => void}} Contagem de entregas e a chave que as libera.
 */
function seguraEntrega() {
  const relay = globalThis.fetch;
  const ctl = { posts: 0, soltar: () => {} };
  const portao = new Promise((r) => { ctl.soltar = r; });
  globalThis.fetch = async (url, init = {}) => {
    if (init.method === "POST" && String(url).includes("/inbox/")) {
      ctl.posts += 1;
      await portao;
    }
    return relay(url, init);
  };
  return ctl;
}

/**
 * Espera `cond()` ficar verdadeira (até 5 s), em vez de um tempo fixo que a carga da suíte pode estourar.
 * @param {() => boolean} cond Condição esperada.
 * @returns {Promise<void>}
 */
async function ate(cond) {
  const limite = Date.now() + 5000;
  while (!cond() && Date.now() < limite) await settle(10);
}

/** Digita `texto` no campo atual e envia o formulário atual. */
function digitaEEnvia(texto) {
  dom.byId.get("dm-message-input").value = texto;
  dom.byId.get("form-send-dm").fire("submit");
}

test("com o envio pendente, virar a janela e enviar de novo não duplica a mensagem", async () => {
  const j = installJanela();
  installPaineis();
  const peer = setupPeer();
  await abre(peer);
  const entrega = seguraEntrega();
  const botaoAntigo = dom.byId.get("btn-send-dm");
  digitaEEnvia("oi");
  await ate(() => entrega.posts === 1);
  assert.equal(entrega.posts, 1, "o primeiro envio saiu e está pendente");
  assert.equal(botaoAntigo.disabled, true);
  await j.setLargo(true);
  const botaoNovo = dom.byId.get("btn-send-dm");
  assert.notEqual(botaoNovo, botaoAntigo, "a conversa foi montada de novo");
  assert.equal(botaoNovo.disabled, true, "o botão novo nasce desabilitado enquanto o envio dura");
  assert.equal(dom.byId.get("dm-message-input").value, "oi");
  dom.byId.get("form-send-dm").fire("submit");
  await settle(60);
  assert.equal(entrega.posts, 1, "o segundo envio com o primeiro pendente é barrado");
  painel.congelaBotao = true;
  entrega.soltar();
  await ate(() => botaoNovo.disabled === false);
  assert.equal(dom.byId.get("btn-send-dm"), botaoNovo, "o botão da tela não foi trocado depois da remontagem");
  assert.equal(botaoNovo.disabled, false, "terminado o envio, o botão da tela atual volta (o antigo não conta)");
  digitaEEnvia("de novo");
  await ate(() => entrega.posts === 2);
  assert.equal(entrega.posts, 2, "a bandeira não fica presa: o envio seguinte sai");
});

test("voltar à conversa pela rota com o envio pendente: o botão novo nasce desabilitado e, ao terminar, volta", async () => {
  installJanela();
  installPaineis();
  const peer = setupPeer();
  await abre(peer);
  const entrega = seguraEntrega();
  digitaEEnvia("oi");
  await ate(() => entrega.posts === 1);
  assert.equal(entrega.posts, 1, "o envio saiu e está pendente");
  await abre(peer); // a pessoa sai e volta: montagem nova, sem passar pela divisão
  const botaoNovo = dom.byId.get("btn-send-dm");
  assert.equal(botaoNovo.disabled, true, "o botão da conversa montada de novo continua desabilitado enquanto o envio dura");
  painel.congelaBotao = true;
  entrega.soltar();
  await ate(() => botaoNovo.disabled === false);
  assert.equal(botaoNovo.disabled, false, "terminado o envio, o botão volta");
});

test("um envio que falha ao cifrar solta a trava e o botão: o próximo envio sai", async () => {
  installJanela();
  installPaineis();
  const peer = `vx_dm_divisao_falha_${++seq}`;
  gql.cacheUserDmPub(peer, { kty: "EC", crv: "P-256", x: "invalida", y: "invalida" });
  const relay = installRelay(me);
  await abre(peer);
  digitaEEnvia("não cifra");
  await ate(() => dom.byId.get("btn-send-dm").disabled === false);
  assert.equal(relay.pushed.length, 0, "a chave do par é inválida: nada saiu");
  assert.equal(dom.byId.get("btn-send-dm").disabled, false, "o botão volta depois do erro");
  gql.cacheUserDmPub(peer, myPub);
  await abre(peer);
  digitaEEnvia("agora vai");
  await ate(() => relay.pushed.length === 1);
  assert.equal(relay.pushed.length, 1, "a falha anterior não deixou o envio travado");
});
