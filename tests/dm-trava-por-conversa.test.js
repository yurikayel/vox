/**
 * @file A trava de envio da DM é por conversa. Enquanto uma mensagem para A é cifrada e entregue (rede lenta), a pessoa
 * pode abrir B e enviar para B; o segundo envio na mesma conversa A continua barrado (mesmo com a conversa montada de novo,
 * com o botão desabilitado); o fim do envio de A não desenha A por cima de B nem mexe no botão de B; e, se a pessoa saiu
 * das conversas, o fim do envio não a puxa de volta. O rascunho por conversa tem o arquivo próprio
 * `dm-rascunho-por-conversa.test.js`. Sem rede: relay em memória com a entrega para A segura até `soltar()`.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { installRelay, settle } from "./helpers/cov-t1-dm-env.mjs";
import * as gql from "../client/js/graphql.js";
import { showDmThread as montaConversa } from "../client/js/app/screens-dm.js";

/** Abre a conversa com a rota dela na barra: a montagem só desenha se a rota ainda é a conversa com o par. */
function showDmThread(par) {
  location.hash = `#/dm/${encodeURIComponent(par)}`;
  return montaConversa(par);
}
import {
  ate, botao, campo, digitaEEnvia, dom, duasConversas, entregas, enviaAEsperaPendente, eu, installPaineis, mensagensDe, par,
  registraAmbienteDm, seguraEntregaPara,
} from "./helpers/dm-conversas-env.mjs";

registraAmbienteDm();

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
  const a = par("vx_trava_falha");
  const b = par("vx_trava_ok");
  gql.cacheUserDmPub(a, { kty: "EC", crv: "P-256", x: "invalida", y: "invalida" });
  gql.cacheUserDmPub(b, eu.myPub);
  const relay = installRelay(eu.me);
  await showDmThread(a);
  digitaEEnvia("não cifra");
  await ate(() => botao().disabled === false);
  assert.equal(relay.pushed.length, 0, "a chave de A é inválida: nada saiu");
  gql.cacheUserDmPub(a, eu.myPub);
  await showDmThread(a);
  digitaEEnvia("agora vai");
  await ate(() => relay.pushed.length === 1);
  assert.equal(relay.pushed.length, 1, "a falha anterior não deixou A travada");
  await showDmThread(b);
  digitaEEnvia("para B");
  await ate(() => relay.pushed.length === 2);
  assert.equal(relay.pushed.length, 2);
});
