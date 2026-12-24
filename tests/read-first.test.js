import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import * as rf from "../client/js/app/read-first.js";
import { shouldShowCantinaGate } from "../client/js/app/cantina-gate.js";

function fakeDoc() {
  const listeners = { click: [], submit: [] };
  return {
    listeners,
    addEventListener(type, fn, capture) {
      listeners[type].push({ fn, capture });
    },
  };
}

function fire(doc, type, target) {
  let prevented = false;
  let stopped = false;
  const ev = { target, preventDefault: () => { prevented = true; }, stopImmediatePropagation: () => { stopped = true; } };
  for (const { fn } of doc.listeners[type]) fn(ev);
  return { prevented, stopped };
}

const el = (matches) => ({ closest: (sel) => (matches(sel) ? {} : null) });

test("read-first - PM-54: clique que escreve abre a entrada e é bloqueado; leitura passa", () => {
  rf.__resetReadFirstGuardsForTests();
  const doc = fakeDoc();
  let opened = 0;
  let entered = false;
  rf.installReadFirstGuards({ doc, hasEntered: () => entered, openEntry: () => opened++ });
  assert.ok(doc.listeners.click[0].capture, "precisa ser em captura para vir antes dos handlers do app");

  const like = el((sel) => sel.includes(".btn-like"));
  assert.deepEqual(fire(doc, "click", like), { prevented: true, stopped: true });
  assert.equal(opened, 1);

  const readLink = el(() => false);
  assert.deepEqual(fire(doc, "click", readLink), { prevented: false, stopped: false });

  entered = true;
  assert.deepEqual(fire(doc, "click", like), { prevented: false, stopped: false });
  assert.equal(opened, 1);
});

test("read-first - envio de formulário: resposta pede entrada; busca e denúncia não", () => {
  rf.__resetReadFirstGuardsForTests();
  const doc = fakeDoc();
  let opened = 0;
  rf.installReadFirstGuards({ doc, hasEntered: () => false, openEntry: () => opened++ });
  assert.equal(fire(doc, "submit", { id: "form-compose-reply" }).prevented, true);
  assert.equal(fire(doc, "submit", { id: "" }).prevented, true);
  assert.equal(fire(doc, "submit", { id: "agora-search-form" }).prevented, false);
  assert.equal(fire(doc, "submit", { id: "form-report" }).prevented, false);
  assert.equal(opened, 2);
});

test("read-first - a entrada fecha a folha aberta, que ficaria por cima dela", () => {
  rf.__resetReadFirstGuardsForTests();
  const doc = fakeDoc();
  const ordem = [];
  rf.installReadFirstGuards({ doc, hasEntered: () => false, openEntry: () => ordem.push("entrada") });
  const sair = { closest: (sel) => (sel === "dialog[open]" ? { close: () => ordem.push("fecha") } : sel === rf.WRITE_CLICK_SELECTOR ? {} : null) };
  assert.equal(fire(doc, "click", sair).stopped, true);
  assert.deepEqual(ordem, ["fecha", "entrada"]);
});

test("read-first - rotas de leitura e faixa", () => {
  assert.equal(rf.isReadFirstRoute("topic"), true);
  assert.equal(rf.isReadFirstRoute("home"), true, "a home abre para leitura: a entrada vem na primeira ação que escreve");
  assert.equal(rf.isReadFirstRoute("dm-thread"), false);
  const html = rf.renderReadFirstBannerHtml();
  assert.ok(html.includes("btn-read-first-enter"));
  assert.ok(html.includes("Não pede CPF"));
});

test("read-first - fluxo de entrada (#modal-container) e apontamento não pedem entrada; o resto pede", () => {
  const inside = (id) => ({ id, closest: (sel) => (sel === "#modal-container" ? {} : null) });
  const outside = (id) => ({ id, closest: () => null });
  assert.equal(rf.submitNeedsEntry(inside("form-oauth-custom-name")), false, "onboarding não pode travar a si mesmo");
  assert.equal(rf.submitNeedsEntry(outside("form-feedback")), false);
  assert.equal(rf.submitNeedsEntry(outside("form-sync-vault")), false, "#/sync em aparelho novo deve permitir envio da senha");
  assert.equal(rf.submitNeedsEntry(outside("form-compose-topic")), true);
});

test("read-first - a denúncia da mesa fica no aparelho e não pede entrada; os outros formulários da mesa pedem", () => {
  const mesa = (kind) => ({ id: "", dataset: { dungeon: kind }, closest: () => null });
  assert.equal(rf.submitNeedsEntry(mesa("safety-report-form")), false, "quem está sem vínculo precisa conseguir denunciar");
  assert.equal(rf.submitNeedsEntry(mesa("safety-lines-form")), true);
  assert.equal(rf.submitNeedsEntry(mesa("create-campaign-form")), true);
});

test("read-first - visitante abre Saúde da rede sem a janela de criar conta", () => {
  const visitante = { getItem: () => null };
  assert.equal(rf.isReadFirstRoute("status"), true, "a tela só lê contadores deste aparelho");
  assert.equal(shouldShowCantinaGate("status", visitante), false);
  assert.equal(shouldShowCantinaGate("network-settings", visitante), true, "Preferências de rede continua pedindo a entrada");
});
