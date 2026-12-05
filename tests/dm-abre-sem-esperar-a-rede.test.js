/**
 * @file A conversa de DM aparece com o que o aparelho já tem, sem esperar o relay: antes, o shell ficava vazio até a
 * caixa de entrada responder (até ~4 s por relay em rede lenta). A caixa de entrada é puxada depois; se trouxe mensagem
 * nova, a conversa é montada de novo sem a pessoa perder texto, foco nem rolagem, e só se ela ainda está nessa conversa.
 * Sem rede: o relay em memória com a resposta da caixa de entrada presa até `soltar()`.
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
import { showDmThread as montaConversa } from "../client/js/app/screens-dm.js";
import { isDmThreadOnScreen } from "../client/js/app/dm-thread-view.js";
import { newPeerRoute, sealAsPeer } from "./helpers/dm-auth.js";

/** Abre a conversa com a rota dela na barra: a montagem só desenha se a rota ainda é a conversa com o par. */
function showDmThread(par) {
  location.hash = `#/dm/${encodeURIComponent(par)}`;
  return montaConversa(par);
}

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
  globalThis.location = { hash: "#/dm", origin: "https://vox.test", pathname: "/app/", search: "" };
});

/** Espera `cond()` ficar verdadeira (até 3 s), em vez de um tempo fixo que a carga da suíte pode estourar. */
async function ate(cond) {
  const limite = Date.now() + 3000;
  while (!cond() && Date.now() < limite) await settle(10);
}

/** Conta quantas vezes a tela foi montada (cada montagem escreve o `innerHTML` do shell) e entrega campo e histórico novos. */
function contaMontagens() {
  const conta = { montagens: 0, html: "" };
  Object.defineProperty(dom.main, "innerHTML", {
    configurable: true,
    get: () => conta.html,
    set: (v) => {
      conta.html = v;
      conta.montagens += 1;
      dom.byId.set("dm-message-input", makeEl("dm-message-input"));
      dom.byId.set("dm-thread-container", Object.assign(makeEl("dm-thread-container"), { scrollTop: 0, scrollHeight: 1000, clientHeight: 200 }));
    },
  });
  dom.byId.set("dm-message-input", makeEl("dm-message-input"));
  dom.byId.set("dm-thread-container", Object.assign(makeEl("dm-thread-container"), { scrollTop: 0, scrollHeight: 1000, clientHeight: 200 }));
  return conta;
}

/**
 * Relay em memória cuja caixa de entrada só responde depois de `soltar()`, como numa rede lenta.
 * @param {object[]} [inbox] Envelopes que a caixa de entrada entrega.
 * @returns {{pedidos: number, respondidos: number, apagados: number, soltar: () => void}} Pedidos da caixa de entrada
 *   vistos, respostas entregues, mensagens apagadas do relay depois de lidas e a chave que libera a resposta.
 */
function relayLento(inbox = []) {
  installRelay(me, { inbox });
  const rapido = globalThis.fetch;
  const ctl = { pedidos: 0, respondidos: 0, apagados: 0, soltar: () => {} };
  const portao = new Promise((r) => { ctl.soltar = r; });
  globalThis.fetch = async (url, init = {}) => {
    const caixa = String(url).includes(`/inbox/${encodeURIComponent(me)}`);
    if (!init.method && caixa) {
      ctl.pedidos += 1;
      await portao;
    }
    const resposta = await rapido(url, init);
    if (!init.method && caixa) ctl.respondidos += 1;
    if (init.method === "DELETE") ctl.apagados += 1;
    return resposta;
  };
  return ctl;
}

/**
 * Espera a caixa de entrada terminar de ser lida (resposta entregue e, se havia mensagem, ela apagada do relay): o
 * sinal positivo de que o que vem depois é só a decisão de montar de novo. Os testes de "nada acontece" ainda dão
 * uma folga curta e fixa depois dele, porque não há evento para "a conversa decidiu não montar"; essa folga só pode
 * deixar passar um defeito em máquina lenta, nunca reprovar um código certo.
 */
const leituraTerminou = (relay, mensagens = 0) => ate(() => relay.pedidos > 0 && relay.respondidos === relay.pedidos && relay.apagados >= mensagens);

/** Peer com chave de DM conhecida e uma mensagem já guardada no aparelho. */
async function peerComMensagem(texto) {
  const peer = await newPeerRoute();
  ++seq;
  gql.cacheUserDmPub(peer, myPub);
  await cacheNode.saveDmMessage({ id: `abre_${seq}`, peerAddress: peer, from: peer, to: me, text: texto, status: "received", ts: 1000 + seq });
  return peer;
}

const noRelay = (peer, texto) => sealAsPeer(myPub, texto, { from: peer, to: me });

test("a conversa aparece com o que o aparelho tem antes de a caixa de entrada responder", async () => {
  const conta = contaMontagens();
  const peer = await peerComMensagem("mensagem-ja-no-aparelho");
  const relay = relayLento();
  const pronto = showDmThread(peer);
  await ate(() => /mensagem-ja-no-aparelho/.test(conta.html));
  assert.match(conta.html, /mensagem-ja-no-aparelho/, "a conversa está na tela com o relay ainda mudo");
  await ate(() => relay.pedidos > 0);
  assert.equal(relay.pedidos, 1, "e a caixa de entrada foi pedida (em segundo plano)");
  const resolveu = await Promise.race([pronto.then(() => true), settle(300).then(() => false)]);
  assert.equal(resolveu, true, "quem chamou não fica esperando o relay: showDmThread termina com a conversa desenhada");
  relay.soltar();
});

test("a mensagem que chega pelo relay aparece depois, e o texto digitado fica", async () => {
  const conta = contaMontagens();
  const peer = await peerComMensagem("mensagem-ja-no-aparelho");
  const relay = relayLento([await noRelay(peer, "chegou-pelo-relay")]);
  const pronto = showDmThread(peer);
  await ate(() => /mensagem-ja-no-aparelho/.test(conta.html));
  dom.byId.get("dm-message-input").value = "rascunho pela metade";
  const antes = conta.montagens;
  relay.soltar();
  await ate(() => /chegou-pelo-relay/.test(conta.html));
  await pronto;
  assert.match(conta.html, /chegou-pelo-relay/, "a mensagem nova entrou na conversa");
  assert.ok(conta.montagens > antes, "a conversa foi montada de novo");
  assert.equal(dom.byId.get("dm-message-input").value, "rascunho pela metade", "o texto digitado não se perdeu");
  const ultima = (await cacheNode.getDmMessages(peer)).at(-1);
  assert.ok(dmMsg.getLastReadTs(peer) >= ultima.ts, "a mensagem que acabou de entrar não fica como não lida");
  await leituraTerminou(relay, 1);
  await settle(60);
  assert.equal(relay.pedidos, 1, "a montagem de novo não pede a caixa de entrada outra vez");
});

test("sem mensagem nova a conversa não é montada de novo", async () => {
  const conta = contaMontagens();
  const peer = await peerComMensagem("mensagem-ja-no-aparelho");
  const relay = relayLento();
  const pronto = showDmThread(peer);
  await ate(() => relay.pedidos === 1);
  relay.soltar();
  await pronto;
  await leituraTerminou(relay);
  await settle(60);
  assert.equal(conta.montagens, 1, "uma montagem só: nada chegou");
});

test("quem já saiu da conversa não a vê montada de novo por cima da tela nova", async () => {
  const conta = contaMontagens();
  const peerA = await peerComMensagem("texto-do-A");
  const peerB = await peerComMensagem("texto-do-B");
  const relay = relayLento([await noRelay(peerA, "chegou-no-A")]);
  const emA = showDmThread(peerA);
  await ate(() => /texto-do-A/.test(conta.html));
  const emB = showDmThread(peerB);
  await ate(() => /texto-do-B/.test(conta.html));
  relay.soltar();
  await Promise.all([emA, emB]);
  await leituraTerminou(relay, 1);
  await settle(120);
  assert.match(conta.html, /texto-do-B/, "a tela é a da conversa aberta por último");
  assert.doesNotMatch(conta.html, /texto-do-A/, "a resposta atrasada do relay não traz a conversa antiga de volta");
  assert.equal(isDmThreadOnScreen(peerB), true, "a conversa na tela segue sendo a de B: a resposta atrasada de A não a troca por A");
  assert.equal(isDmThreadOnScreen(peerA), false, "A não volta a ser a conversa montada por causa da resposta atrasada da caixa de entrada");
});

test("a conversa que sumiu da tela também não é montada de novo", async () => {
  const conta = contaMontagens();
  const peer = await peerComMensagem("mensagem-ja-no-aparelho");
  const relay = relayLento([await noRelay(peer, "chegou-depois")]);
  const pronto = showDmThread(peer);
  await ate(() => /mensagem-ja-no-aparelho/.test(conta.html));
  dom.byId.delete("dm-thread-container");
  const antes = conta.montagens;
  relay.soltar();
  await pronto;
  await leituraTerminou(relay, 1);
  await settle(120);
  assert.equal(conta.montagens, antes, "a pessoa foi para outra tela: nada é montado por cima");
});
