/**
 * @file A trava de envio da DM é por conversa. Enquanto uma mensagem para A é cifrada e entregue (rede lenta), a pessoa
 * pode abrir B e enviar para B; o segundo envio na mesma conversa A continua barrado (mesmo com a conversa montada de novo,
 * com o botão desabilitado); o fim do envio de A não desenha A por cima de B nem apaga o rascunho de B (texto, resposta,
 * cartão ou foto); a mensagem de A leva o rascunho que A tinha ao começar; e, se a pessoa saiu das conversas, o fim do
 * envio não a puxa de volta. O rascunho (resposta, cartão e foto) é por conversa: a mensagem enviada em B nunca leva o
 * anexo de A, nem com o envio de A pendente nem com a foto de A anexada e não enviada, e cada tela mostra só o rascunho
 * da sua conversa. Sem rede: relay em memória com a entrega para A segura até `soltar()`.
 */
import "./setup.js";
import test, { before, afterEach } from "node:test";
import assert from "node:assert/strict";
import { installFakeDom, makeEl } from "./helpers/cov-t1-dom.mjs";
import { installRelay, restoreEnv, settle } from "./helpers/cov-t1-dm-env.mjs";
import * as cacheNode from "../client/js/cache-node.js";
import * as cryptoDm from "../client/js/crypto-dm.js";
import * as dmMsg from "../client/js/dm-messenger.js";
import * as gql from "../client/js/graphql.js";
import * as localAccount from "../client/js/identity/local-account.js";
import { showDmThread } from "../client/js/app/screens-dm.js";
import * as draftModule from "../client/js/app/screens-dm-draft.js";

/** O rascunho por conversa (`getDmDraft`/`setDmDraft`) ou, na implementação antiga, o objeto global: o teste roda nas duas. */
const porConversa = typeof draftModule.getDmDraft === "function";
const legado = draftModule.dmDraft;
const setDraft = (peer, p) => {
  if (porConversa) return draftModule.setDmDraft(peer, p);
  if ("replyTo" in p) legado.activeReplyDraft = p.replyTo;
  if ("contextCard" in p) legado.pendingContextDraft = p.contextCard;
  if ("mediaDataUrl" in p) legado.activeMediaDraft = p.mediaDataUrl;
  return undefined;
};
const getDraft = (peer) => (porConversa ? draftModule.getDmDraft(peer) : { replyTo: legado.activeReplyDraft, contextCard: legado.pendingContextDraft, mediaDataUrl: legado.activeMediaDraft });
const vazio = (d) => !d.replyTo && !d.contextCard && !d.mediaDataUrl;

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
  if (!porConversa) setDraft("", { replyTo: null, contextCard: null, mediaDataUrl: "" });
  globalThis.location = { hash: "#/dm", origin: "https://vox.test", pathname: "/app/", search: "" };
});

/** Cada montagem entrega campo, histórico, formulário e botão novos e vazios (como a tela de verdade). */
function installPaineis() {
  let html = "";
  Object.defineProperty(dom.main, "innerHTML", {
    configurable: true,
    get: () => html,
    set: (v) => {
      html = v;
      dom.byId.set("dm-message-input", makeEl("dm-message-input"));
      dom.byId.set("dm-thread-container", Object.assign(makeEl("dm-thread-container"), { scrollTop: 0, scrollHeight: 1000, clientHeight: 200 }));
      dom.byId.set("form-send-dm", makeEl("form-send-dm"));
      dom.byId.set("btn-send-dm", makeEl("btn-send-dm"));
      for (const barra of ["dm-reply-draft-bar", "dm-media-draft-bar"]) dom.byId.set(barra, Object.assign(makeEl(barra), { hidden: true }));
      dom.byId.set("dm-reply-draft-text", makeEl("dm-reply-draft-text"));
      dom.byId.set("btn-cancel-dm-media", makeEl("btn-cancel-dm-media"));
    },
  });
  delete dom.document.activeElement;
}

/** Dois pares com chave de DM conhecida e relay em memória. */
function duasConversas() {
  const a = `vx_trava_a_${++seq}`;
  const b = `vx_trava_b_${++seq}`;
  gql.cacheUserDmPub(a, myPub);
  gql.cacheUserDmPub(b, myPub);
  return { a, b, relay: installRelay(me) };
}

/**
 * Segura só a entrega para `alvo` até `soltar()`; as outras passam. Registra o destino de cada entrega que chegou ao relay.
 * @param {string} alvo Par cuja entrega fica pendente.
 * @returns {{chegou: string[], soltar: () => void}} Destinos que já chegaram e a chave que libera a entrega segura.
 */
function seguraEntregaPara(alvo) {
  const relay = globalThis.fetch;
  const ctl = { chegou: [], soltar: () => {} };
  const portao = new Promise((r) => { ctl.soltar = r; });
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    if (init.method === "POST" && u.includes("/inbox/")) {
      const para = decodeURIComponent(u.split("/inbox/")[1]);
      ctl.chegou.push(para);
      if (para === alvo) await portao;
    }
    return relay(url, init);
  };
  return ctl;
}

const entregas = (ctl, par) => ctl.chegou.filter((p) => p === par).length;

/**
 * Espera `cond()` ficar verdadeira (até 3 s), em vez de um tempo fixo que a carga da suíte pode estourar.
 * @param {() => boolean | Promise<boolean>} cond Condição esperada.
 * @returns {Promise<void>}
 */
async function ate(cond) {
  const limite = Date.now() + 3000;
  while (!(await cond()) && Date.now() < limite) await settle(10);
}

const campo = () => dom.byId.get("dm-message-input");
const botao = () => dom.byId.get("btn-send-dm");

/** Digita `texto` no campo da conversa na tela e envia o formulário dela. */
function digitaEEnvia(texto) {
  campo().value = texto;
  dom.byId.get("form-send-dm").fire("submit");
}

/** Abre A, envia "para A" e espera a entrega de A ficar pendente no relay. */
async function enviaAEsperaPendente(a, ctl) {
  await showDmThread(a);
  digitaEEnvia("para A");
  await ate(() => entregas(ctl, a) === 1);
  assert.equal(entregas(ctl, a), 1, "o envio para A saiu e está pendente");
}

const mensagensDe = async (par) => (await cacheNode.getDmMessages(par)).length;

test("a) com o envio para A pendente, a pessoa abre B e envia para B: sai na hora, sem esperar A", async () => {
  installPaineis();
  const { a, b } = duasConversas();
  const ctl = seguraEntregaPara(a);
  await enviaAEsperaPendente(a, ctl);
  await showDmThread(b);
  assert.equal(botao().disabled, false, "o botão de B não herda a trava de A");
  digitaEEnvia("para B");
  await ate(() => entregas(ctl, b) === 1);
  assert.equal(entregas(ctl, b), 1, "o envio para B saiu enquanto o de A segue pendente");
  assert.equal(entregas(ctl, a), 1, "A segue com uma só entrega");
  ctl.soltar();
  await ate(async () => (await mensagensDe(a)) === 1);
  assert.equal(await mensagensDe(a), 1);
  assert.equal(await mensagensDe(b), 1);
});

test("b) o segundo envio na mesma conversa A segue barrado, também com A montada de novo (botão desabilitado)", async () => {
  installPaineis();
  const { a } = duasConversas();
  const ctl = seguraEntregaPara(a);
  await enviaAEsperaPendente(a, ctl);
  assert.equal(botao().disabled, true, "durante o envio o botão de A fica desabilitado");
  digitaEEnvia("duplicada");
  await settle(80);
  assert.equal(entregas(ctl, a), 1, "o segundo envio na mesma conversa é barrado");
  await showDmThread(a);
  assert.equal(botao().disabled, true, "montar A de novo com o envio pendente traz o botão desabilitado");
  digitaEEnvia("duplicada de novo");
  await settle(80);
  assert.equal(entregas(ctl, a), 1, "continua barrado depois de montar de novo");
  ctl.soltar();
  await ate(async () => (await mensagensDe(a)) === 1);
  assert.equal(await mensagensDe(a), 1, "só a primeira mensagem foi gravada");
});

test("c) o fim do envio de A não desenha A por cima de B nem mexe no botão de B", async () => {
  installPaineis();
  const { a, b } = duasConversas();
  const ctl = seguraEntregaPara(a);
  await enviaAEsperaPendente(a, ctl);
  await showDmThread(b);
  const campoB = campo();
  const botaoB = botao();
  ctl.soltar();
  await ate(async () => (await mensagensDe(a)) === 1);
  await settle(80);
  assert.equal(await mensagensDe(a), 1, "o envio de A terminou");
  assert.equal(campo(), campoB, "a tela continua a de B: o fim do envio de A não montou A por cima");
  assert.equal(botao(), botaoB);
  assert.equal(botaoB.disabled, false, "o fim do envio de A não troca o estado do botão de B");
});

test("d) o rascunho de B (texto, resposta, cartão e foto) sobrevive ao fim do envio de A", async () => {
  installPaineis();
  const { a, b } = duasConversas();
  const ctl = seguraEntregaPara(a);
  await enviaAEsperaPendente(a, ctl);
  await showDmThread(b);
  campo().value = "rascunho de B";
  const resposta = { id: "m1", author: "b", snippet: "oi" };
  const cartao = { title: "Cartão de B" };
  setDraft(b, { replyTo: resposta, contextCard: cartao, mediaDataUrl: "data:image/png;base64,QkI=" });
  ctl.soltar();
  await ate(async () => (await mensagensDe(a)) === 1);
  await settle(80);
  assert.equal(campo().value, "rascunho de B", "o texto de B fica");
  assert.equal(getDraft(b).replyTo, resposta, "a resposta de B fica");
  assert.equal(getDraft(b).contextCard, cartao, "o cartão de B fica");
  assert.equal(getDraft(b).mediaDataUrl, "data:image/png;base64,QkI=", "a foto de B fica");
});

test("e) a mensagem de A leva o rascunho que A tinha ao começar, não o que a pessoa montou em B depois", async () => {
  installPaineis();
  const { a, b, relay } = duasConversas();
  const ctl = seguraEntregaPara(a);
  const respostaA = { id: "ma", author: "a", snippet: "pergunta de A" };
  setDraft(a, { replyTo: respostaA });
  await enviaAEsperaPendente(a, ctl);
  await showDmThread(b);
  const respostaB = { id: "mb", author: "b", snippet: "pergunta de B" };
  setDraft(b, { replyTo: respostaB });
  ctl.soltar();
  await ate(async () => (await mensagensDe(a)) === 1);
  const salva = (await cacheNode.getDmMessages(a)).at(-1);
  assert.deepEqual(salva.replyTo, respostaA, "a resposta gravada em A é a de A");
  await ate(() => relay.pushed.some((p) => p.to === a));
  const noFio = dmMsg.parseDmPayload(await cryptoDm.open(relay.pushed.find((p) => p.to === a).env));
  assert.deepEqual(noFio.replyTo, respostaA, "a resposta que vai cifrada para A também é a de A");
  assert.equal(getDraft(b).replyTo, respostaB, "e a de B não foi apagada");
});

test("f) o rascunho de A sai quando o envio de A termina com A ainda na tela", async () => {
  installPaineis();
  const { a } = duasConversas();
  const ctl = seguraEntregaPara(a);
  setDraft(a, { replyTo: { id: "ma", author: "a", snippet: "x" }, contextCard: { title: "Cartão de A" }, mediaDataUrl: "data:image/png;base64,QUE=" });
  await enviaAEsperaPendente(a, ctl);
  ctl.soltar();
  await ate(async () => (await mensagensDe(a)) === 1);
  await ate(() => vazio(getDraft(a)));
  assert.equal(getDraft(a).replyTo, null, "a resposta enviada sai do rascunho");
  assert.equal(getDraft(a).contextCard, null, "o cartão enviado sai do rascunho");
  assert.equal(getDraft(a).mediaDataUrl, "", "a foto enviada sai do rascunho");
});

test("g) se a pessoa saiu das conversas, o fim do envio de A não a puxa de volta para A", async () => {
  installPaineis();
  const { a } = duasConversas();
  const ctl = seguraEntregaPara(a);
  await enviaAEsperaPendente(a, ctl);
  dom.byId.delete("dm-thread-container");
  dom.byId.delete("dm-message-input");
  ctl.soltar();
  await ate(async () => (await mensagensDe(a)) === 1);
  await settle(80);
  assert.equal(await mensagensDe(a), 1, "a mensagem foi enviada e gravada");
  assert.equal(dom.byId.has("dm-thread-container"), false, "a tela não voltou para a conversa A");
});

test("i) o fim do envio de A não reabilita o botão de B enquanto B ainda envia", async () => {
  installPaineis();
  const { a, b } = duasConversas();
  const ctlA = seguraEntregaPara(a);
  const ctlB = seguraEntregaPara(b);
  await enviaAEsperaPendente(a, ctlA);
  await showDmThread(b);
  digitaEEnvia("para B");
  await ate(() => entregas(ctlB, b) === 1);
  const botaoB = botao();
  assert.equal(botaoB.disabled, true, "B envia: o botão de B está desabilitado");
  ctlA.soltar();
  await ate(async () => (await mensagensDe(a)) === 1);
  await settle(80);
  assert.equal(await mensagensDe(a), 1, "o envio de A terminou");
  assert.equal(botaoB.disabled, true, "o fim do envio de A não devolve o botão de B");
  digitaEEnvia("duplicada de B");
  await settle(80);
  assert.equal(entregas(ctlB, b), 1, "B segue barrada na própria conversa");
  ctlB.soltar();
  await ate(async () => (await mensagensDe(b)) === 1);
  await ate(() => botao().disabled === false);
  assert.equal(botao().disabled, false, "terminado o envio de B, o botão volta");
});

test("h) um envio de A que falha ao cifrar solta só a trava de A: o próximo envio para A e o de B saem", async () => {
  installPaineis();
  const a = `vx_trava_falha_${++seq}`;
  const b = `vx_trava_ok_${++seq}`;
  gql.cacheUserDmPub(a, { kty: "EC", crv: "P-256", x: "invalida", y: "invalida" });
  gql.cacheUserDmPub(b, myPub);
  const relay = installRelay(me);
  await showDmThread(a);
  digitaEEnvia("não cifra");
  await ate(() => botao().disabled === false);
  assert.equal(relay.pushed.length, 0, "a chave de A é inválida: nada saiu");
  gql.cacheUserDmPub(a, myPub);
  await showDmThread(a);
  digitaEEnvia("agora vai");
  await ate(() => relay.pushed.length === 1);
  assert.equal(relay.pushed.length, 1, "a falha anterior não deixou A travada");
  await showDmThread(b);
  digitaEEnvia("para B");
  await ate(() => relay.pushed.length === 2);
  assert.equal(relay.pushed.length, 2);
});

const anexosDeA = () => ({ replyTo: { id: "ma", author: "a", snippet: "pergunta de A" }, contextCard: { title: "Cartão de A" }, mediaDataUrl: "data:image/png;base64,QUE=" });

/** O que a mensagem enviada para `par` levou cifrada (resposta, cartão e foto) e o que ficou gravado no aparelho. */
async function oQueSaiu(relay, par) {
  await ate(() => relay.pushed.some((p) => p.to === par));
  const noFio = dmMsg.parseDmPayload(await cryptoDm.open(relay.pushed.find((p) => p.to === par).env));
  await ate(async () => (await mensagensDe(par)) === 1);
  return { noFio, salva: (await cacheNode.getDmMessages(par)).at(-1) };
}

const semAnexo = (m, quem) => {
  assert.ok(!m.replyTo, `${quem}: sem resposta citada`);
  assert.ok(!m.contextCard, `${quem}: sem cartão de contexto`);
  assert.ok(!m.mediaDataUrl, `${quem}: sem foto`);
};

test("k) com A pendente e com rascunho de A, abrir B e enviar: a mensagem de B não leva a resposta, o cartão nem a foto de A", async () => {
  installPaineis();
  const { a, b, relay } = duasConversas();
  const ctl = seguraEntregaPara(a);
  setDraft(a, anexosDeA());
  await enviaAEsperaPendente(a, ctl);
  await showDmThread(b);
  digitaEEnvia("para B");
  const { noFio, salva } = await oQueSaiu(relay, b);
  assert.equal(noFio.text, "para B");
  semAnexo(noFio, "no fio de B");
  semAnexo(salva, "gravada em B");
  ctl.soltar();
  await ate(async () => (await mensagensDe(a)) === 1);
  assert.ok(vazio(getDraft(b)), "B nunca teve rascunho");
});

test("l) foto, resposta e cartão anexados em A sem enviar: enviar em B não leva nada, e o rascunho de A continua lá", async () => {
  installPaineis();
  const { a, b, relay } = duasConversas();
  const anexos = anexosDeA();
  setDraft(a, anexos);
  await showDmThread(b);
  digitaEEnvia("para B");
  const { noFio, salva } = await oQueSaiu(relay, b);
  semAnexo(noFio, "no fio de B");
  semAnexo(salva, "gravada em B");
  assert.equal(getDraft(a).mediaDataUrl, anexos.mediaDataUrl, "a foto de A segue no rascunho de A");
  assert.equal(getDraft(a).replyTo, anexos.replyTo);
  assert.equal(getDraft(a).contextCard, anexos.contextCard);
});

test("m) cada tela mostra só o rascunho da sua conversa: B sem barras nem cartão; A, ao voltar, com a resposta, a foto e o cartão", async () => {
  installPaineis();
  const { a, b } = duasConversas();
  setDraft(a, anexosDeA());
  await showDmThread(b);
  assert.equal(dom.byId.get("dm-reply-draft-bar").hidden, true, "B: sem barra de resposta");
  assert.equal(dom.byId.get("dm-media-draft-bar").hidden, true, "B: sem barra de foto");
  assert.doesNotMatch(dom.main.innerHTML, /dm-context-draft-bar/, "B: sem cartão de A");
  await showDmThread(a);
  assert.equal(dom.byId.get("dm-reply-draft-bar").hidden, false, "A: a barra de resposta volta");
  assert.match(dom.byId.get("dm-reply-draft-text").textContent, /pergunta de A/);
  assert.equal(dom.byId.get("dm-media-draft-bar").hidden, false, "A: a barra de foto volta");
  assert.match(dom.main.innerHTML, /dm-context-draft-bar/, "A: o cartão de A aparece");
});

test("n) o que a pessoa montou em A depois de começar o envio fica; só o que foi enviado sai do rascunho de A", async () => {
  installPaineis();
  const { a } = duasConversas();
  const ctl = seguraEntregaPara(a);
  const anexos = anexosDeA();
  setDraft(a, anexos);
  await enviaAEsperaPendente(a, ctl);
  const nova = { id: "mn", author: "a", snippet: "outra pergunta" };
  const novoCartao = { title: "Outro cartão de A" };
  setDraft(a, { replyTo: nova, contextCard: novoCartao, mediaDataUrl: "data:image/png;base64,Tk9WQQ==" });
  ctl.soltar();
  await ate(async () => (await mensagensDe(a)) === 1);
  await settle(80);
  assert.equal(getDraft(a).replyTo, nova, "a resposta nova não é apagada pelo fim do envio");
  assert.equal(getDraft(a).contextCard, novoCartao, "o cartão novo não é apagado");
  assert.equal(getDraft(a).mediaDataUrl, "data:image/png;base64,Tk9WQQ==", "a foto nova não é apagada");
  assert.notEqual(anexos.replyTo, nova);
});

test("p) cancelar a foto de A com B na tela não mexe na barra nem no rascunho de B; mudar uma parte do rascunho não apaga as outras", async () => {
  installPaineis();
  const { a, b } = duasConversas();
  setDraft(a, { replyTo: { id: "ma", author: "a", snippet: "x" } });
  setDraft(a, { mediaDataUrl: "data:image/png;base64,QUE=" });
  assert.equal(getDraft(a).replyTo?.id, "ma", "pôr a foto não apagou a resposta citada");
  await showDmThread(a);
  const cancelarFotoDeA = dom.byId.get("btn-cancel-dm-media");
  setDraft(b, { mediaDataUrl: "data:image/png;base64,QkI=" });
  await showDmThread(b);
  assert.equal(dom.byId.get("dm-media-draft-bar").hidden, false, "B mostra a foto dela");
  cancelarFotoDeA.fire("click");
  assert.equal(getDraft(a).mediaDataUrl, "", "a foto de A saiu");
  assert.equal(getDraft(a).replyTo?.id, "ma", "cancelar a foto não apagou a resposta de A");
  assert.equal(getDraft(b).mediaDataUrl, "data:image/png;base64,QkI=", "a foto de B ficou");
  assert.equal(dom.byId.get("dm-media-draft-bar").hidden, false, "a barra de B ficou");
});

test("o) o cartão que chega pelo endereço (#/dm/A?ctxTitle=…) é do rascunho de A: B não o mostra nem o envia", async () => {
  installPaineis();
  const { a, b, relay } = duasConversas();
  globalThis.location = { hash: `#/dm/${a}?ctxTitle=Anuncio%20da%20loja`, origin: "https://vox.test", pathname: "/app/", search: "" };
  await showDmThread(a);
  assert.equal(getDraft(a).contextCard?.title, "Anuncio da loja", "o cartão ficou no rascunho de A");
  assert.match(dom.main.innerHTML, /dm-context-draft-bar/);
  globalThis.location = { hash: `#/dm/${b}`, origin: "https://vox.test", pathname: "/app/", search: "" };
  await showDmThread(b);
  assert.doesNotMatch(dom.main.innerHTML, /dm-context-draft-bar/, "B não mostra o cartão de A");
  digitaEEnvia("para B");
  const { noFio, salva } = await oQueSaiu(relay, b);
  semAnexo(noFio, "no fio de B");
  semAnexo(salva, "gravada em B");
});
