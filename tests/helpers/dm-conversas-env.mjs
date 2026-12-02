/**
 * @file Ambiente dos testes de DM com duas conversas (A e B): DOM falso com os painéis que cada montagem entrega novos,
 * relay em memória com a entrega para um par segura até `soltar()` (rede lenta), espera por condição e um adaptador do
 * rascunho que roda o mesmo teste no rascunho por conversa (`getDmDraft`/`setDmDraft`) e no objeto global antigo, para o
 * vermelho no código antigo ser por asserção e não por import. Usado por `dm-trava-por-conversa.test.js` e
 * `dm-rascunho-por-conversa.test.js`; cada arquivo chama `registraAmbienteDm()` uma vez.
 */
import { before, afterEach } from "node:test";
import assert from "node:assert/strict";
import { installFakeDom, makeEl } from "./cov-t1-dom.mjs";
import { installRelay, restoreEnv, settle } from "./cov-t1-dm-env.mjs";
import * as cacheNode from "../../client/js/cache-node.js";
import * as cryptoDm from "../../client/js/crypto-dm.js";
import * as dmMsg from "../../client/js/dm-messenger.js";
import * as gql from "../../client/js/graphql.js";
import * as localAccount from "../../client/js/identity/local-account.js";
import { showDmThread } from "../../client/js/app/screens-dm.js";
import * as draftModule from "../../client/js/app/screens-dm-draft.js";

/** O rascunho por conversa (`getDmDraft`/`setDmDraft`) ou, na implementação antiga, o objeto global. */
export const porConversa = typeof draftModule.getDmDraft === "function";
const legado = draftModule.dmDraft;

/**
 * Muda partes do rascunho da conversa com `peer` (no objeto global antigo, o rascunho é um só).
 * @param {string} peer Par da conversa.
 * @param {{replyTo?: object|null, contextCard?: object|null, mediaDataUrl?: string}} p Partes novas.
 * @returns {void}
 */
export function setDraft(peer, p) {
  if (porConversa) return draftModule.setDmDraft(peer, p);
  if ("replyTo" in p) legado.activeReplyDraft = p.replyTo;
  if ("contextCard" in p) legado.pendingContextDraft = p.contextCard;
  if ("mediaDataUrl" in p) legado.activeMediaDraft = p.mediaDataUrl;
  return undefined;
}

/**
 * Rascunho da conversa com `peer` (resposta, cartão e foto).
 * @param {string} peer Par da conversa.
 * @returns {{replyTo: object|null, contextCard: object|null, mediaDataUrl: string}}
 */
export function getDraft(peer) {
  if (porConversa) return draftModule.getDmDraft(peer);
  return { replyTo: legado.activeReplyDraft, contextCard: legado.pendingContextDraft, mediaDataUrl: legado.activeMediaDraft };
}

/** Diz se o rascunho está vazio (sem resposta, cartão nem foto). */
export const vazio = (d) => !d.replyTo && !d.contextCard && !d.mediaDataUrl;

/** DOM falso da tela (um por processo de teste). */
export const dom = installFakeDom();

/** Conta própria e chave de DM, preenchidas antes dos testes. */
export const eu = { me: "", myPub: null };
let seq = 0;

/**
 * Registra os ganchos do arquivo de teste: conta e chave antes, e limpeza do ambiente depois de cada teste.
 * @returns {void}
 */
export function registraAmbienteDm() {
  before(async () => {
    localStorage.clear();
    eu.me = (await localAccount.ensureLocalAccount()).routeId;
    eu.myPub = (await cryptoDm.ensureDmKeys()).publicJwk;
  });
  afterEach(() => {
    delete dom.document.activeElement;
    restoreEnv();
    dom.reset();
    if (!porConversa) setDraft("", { replyTo: null, contextCard: null, mediaDataUrl: "" });
    globalThis.location = { hash: "#/dm", origin: "https://vox.test", pathname: "/app/", search: "" };
  });
}

/** Endereço de par novo e único, com o prefixo dado. */
export const par = (prefixo) => `${prefixo}_${++seq}`;

/** Cada montagem entrega campo, histórico, formulário, botão e barras de rascunho novos e vazios (como a tela de verdade). */
export function installPaineis() {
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
      dom.byId.set("btn-cancel-dm-reply", makeEl("btn-cancel-dm-reply"));
      dom.byId.set("btn-clear-dm-context", makeEl("btn-clear-dm-context"));
    },
  });
  delete dom.document.activeElement;
}

/** Dois pares com chave de DM conhecida e relay em memória. */
export function duasConversas() {
  const a = par("vx_trava_a");
  const b = par("vx_trava_b");
  gql.cacheUserDmPub(a, eu.myPub);
  gql.cacheUserDmPub(b, eu.myPub);
  return { a, b, relay: installRelay(eu.me) };
}

/**
 * Segura só a entrega para `alvo` até `soltar()`; as outras passam. Registra o destino de cada entrega que chegou ao relay.
 * @param {string} alvo Par cuja entrega fica pendente.
 * @returns {{chegou: string[], soltar: () => void}} Destinos que já chegaram e a chave que libera a entrega segura.
 */
export function seguraEntregaPara(alvo) {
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

/** Quantas entregas para `par` já chegaram ao relay. */
export const entregas = (ctl, par_) => ctl.chegou.filter((p) => p === par_).length;

/**
 * Espera `cond()` ficar verdadeira (até 3 s), em vez de um tempo fixo que a carga da suíte pode estourar.
 * @param {() => boolean | Promise<boolean>} cond Condição esperada.
 * @returns {Promise<void>}
 */
export async function ate(cond) {
  const limite = Date.now() + 3000;
  while (!(await cond()) && Date.now() < limite) await settle(10);
}

/** Campo de texto da conversa na tela. */
export const campo = () => dom.byId.get("dm-message-input");
/** Botão Enviar da conversa na tela. */
export const botao = () => dom.byId.get("btn-send-dm");

/** Digita `texto` no campo da conversa na tela e envia o formulário dela. */
export function digitaEEnvia(texto) {
  campo().value = texto;
  dom.byId.get("form-send-dm").fire("submit");
}

/**
 * Abre a conversa com `par_` como o app faz: a rota passa a ser a dela (`#/dm/<par>`, mantendo a consulta se o teste já a pôs) e só então a tela é montada. A tela só
 * desenha a conversa se a rota ainda for a dela (F52), então o ambiente falso tem de fixar a rota antes.
 * @param {string} par_ Par da conversa.
 * @returns {Promise<void>}
 */
export async function abreConversa(par_) {
  const rota = `#/dm/${encodeURIComponent(par_)}`;
  const atual = String(globalThis.location?.hash || "");
  if (atual !== rota && !atual.startsWith(`${rota}?`)) globalThis.location = { ...globalThis.location, hash: rota };
  await showDmThread(par_);
}

/** Abre A, envia "para A" e espera a entrega de A ficar pendente no relay. */
export async function enviaAEsperaPendente(a, ctl) {
  await abreConversa(a);
  digitaEEnvia("para A");
  await ate(() => entregas(ctl, a) === 1);
  assert.equal(entregas(ctl, a), 1, "o envio para A saiu e está pendente");
}

/** Quantas mensagens a conversa com `par` tem gravadas no aparelho. */
export const mensagensDe = async (par_) => (await cacheNode.getDmMessages(par_)).length;

/**
 * O que a mensagem enviada para `par` levou cifrada (resposta, cartão e foto) e o que ficou gravado no aparelho.
 * @param {{pushed: {to: string, env: object}[]}} relay Relay em memória.
 * @param {string} par_ Par que recebeu.
 * @returns {Promise<{noFio: object, salva: object}>}
 */
export async function oQueSaiu(relay, par_) {
  await ate(() => relay.pushed.some((p) => p.to === par_));
  const noFio = dmMsg.parseDmPayload(await cryptoDm.open(relay.pushed.find((p) => p.to === par_).env));
  await ate(async () => (await mensagensDe(par_)) === 1);
  return { noFio, salva: (await cacheNode.getDmMessages(par_)).at(-1) };
}
