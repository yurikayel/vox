/**
 * @file O Esc fecha os diálogos de Pix e de Denunciar e o foco volta ao botão que os abriu (WCAG 2.1.2 e 2.4.3). No
 * Denunciar, com texto digitado nos detalhes, o Esc pergunta antes de descartar (a regra do assistente de ficha); com a
 * pergunta aberta, o Esc não faz nada. Pix não tem texto a proteger e fecha direto. DOM de mentira com captura de teclado
 * no documento, como o preso de foco usa.
 */
import "./setup.js";
import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import { FakeElement, installFakeDom } from "./helpers/cov-t6-dom.mjs";
import { waitUntil } from "./helpers/wait-until.js";

globalThis.fetch = async () => { throw new Error("offline"); };
const zap = await import("../client/js/app/zap-modal.js");
const flow = await import("../client/js/app/report-flow.js");

let doc;
beforeEach(() => { doc = installFakeDom(); });

/** Botão que abre o diálogo, com o foco, como o ⋯ ou o botão Pix de um post. */
function botaoQueAbre() {
  const b = doc.createElement("button");
  b.id = "abre";
  doc.body.appendChild(b);
  b.focus();
  return b;
}

/** Aperta Esc onde está o foco. */
const esc = () => doc.activeElement.dispatchEvent({ type: "keydown", key: "Escape" });
const zapHost = () => doc.getElementById("zap-modal-container");
const reportHost = () => doc.getElementById("report-modal-container");
const abreZap = () => zap.openZapModal({ pixKey: "autor@vox.org", authorName: "Ana", title: "Texto" });
const abreReport = () => flow.openReportFlow({ postId: "p-esc", authorRoute: "vx_autor", communityId: "" });

test("Pix: o foco entra no diálogo, Esc o fecha e o foco volta ao botão que o abriu", () => {
  const abre = botaoQueAbre();
  abreZap();
  assert.match(zapHost().innerHTML, /zap-modal-overlay/);
  assert.equal(doc.activeElement.id, "zap-modal-title", "o foco entrou no título do diálogo");
  const ev = esc();
  assert.equal(zapHost().innerHTML, "", "Esc fechou");
  assert.equal(doc.activeElement, abre, "o foco voltou ao botão que abriu");
  assert.equal(ev.defaultPrevented, true);
});

test("Pix: o diálogo declara role=dialog, aria-modal e o título que o nomeia", () => {
  botaoQueAbre();
  abreZap();
  const overlay = doc.getElementById("zap-modal-overlay");
  assert.equal(overlay.getAttribute("role"), "dialog");
  assert.equal(overlay.getAttribute("aria-modal"), "true");
  assert.equal(overlay.getAttribute("aria-labelledby"), "zap-modal-title");
  assert.equal(doc.getElementById("zap-modal-title").getAttribute("tabindex"), "-1");
});

test("Pix: Esc dentro do campo de valor livre também fecha (nada digitado é salvo ou enviado)", () => {
  const abre = botaoQueAbre();
  abreZap();
  doc.getElementById("zap-custom-input").focus();
  esc();
  assert.equal(zapHost().innerHTML, "");
  assert.equal(doc.activeElement, abre);
});

test("Pix: fechar pelo botão ✕ e pelo clique fora também devolvem o foco", () => {
  const abre = botaoQueAbre();
  abreZap();
  doc.querySelector(".btn-close-zap").click();
  assert.equal(zapHost().innerHTML, "");
  assert.equal(doc.activeElement, abre, "botão ✕");
  abreZap();
  doc.getElementById("zap-modal-overlay").dispatchEvent({ type: "click", target: doc.getElementById("zap-modal-overlay") });
  assert.equal(zapHost().innerHTML, "");
  assert.equal(doc.activeElement, abre, "clique fora");
});

test("Pix: depois de fechado, o Esc não faz mais nada e o foco não se mexe", () => {
  botaoQueAbre();
  abreZap();
  esc();
  const outro = doc.createElement("button");
  doc.body.appendChild(outro);
  outro.focus();
  esc();
  assert.equal(doc.activeElement, outro);
});

test("Pix: o observador de conteúdo do host não refaz o preso e tira o foco de dentro", () => {
  const Antigo = globalThis.MutationObserver;
  const observadores = [];
  globalThis.MutationObserver = class { constructor(fn) { this.fn = fn; observadores.push(this); } observe() {} };
  Object.defineProperty(FakeElement.prototype, "childNodes", { get() { return this.children; }, configurable: true });
  try {
    const abre = botaoQueAbre();
    abreZap();
    observadores.forEach((o) => o.fn([]));
    assert.equal(doc.activeElement.id, "zap-modal-title", "o foco continua dentro do diálogo");
    esc();
    assert.equal(doc.activeElement, abre, "e o Esc ainda devolve ao botão que abriu");
  } finally {
    globalThis.MutationObserver = Antigo;
    delete FakeElement.prototype.childNodes;
  }
});

test("Denunciar: sem texto digitado, o foco entra no título, Esc fecha e o foco volta ao botão que abriu", () => {
  const abre = botaoQueAbre();
  abreReport();
  assert.equal(doc.activeElement.id, "report-title");
  esc();
  assert.equal(reportHost().innerHTML, "");
  assert.equal(doc.activeElement, abre);
});

test("Denunciar: com texto nos detalhes, Esc pergunta e não perde o que foi digitado", () => {
  const abre = botaoQueAbre();
  abreReport();
  const detalhe = doc.getElementById("report-detail");
  detalhe.value = "motivo escrito com cuidado";
  detalhe.focus();
  const ev = esc();
  assert.equal(ev.defaultPrevented, true);
  assert.notEqual(reportHost().innerHTML, "", "não fechou");
  assert.equal(doc.querySelectorAll("#report-discard-confirm").length, 1, "a pergunta apareceu");
  assert.equal(doc.getElementById("report-discard-confirm").getAttribute("role"), "alertdialog");
  assert.equal(doc.getElementById("report-detail").value, "motivo escrito com cuidado", "o texto segue lá");
  assert.equal(doc.activeElement.id, "btn-report-keep", "o foco vai ao botão seguro");
  esc();
  assert.equal(doc.querySelectorAll("#report-discard-confirm").length, 1, "com a pergunta aberta o Esc não faz nada");
  assert.notEqual(reportHost().innerHTML, "");
  assert.notEqual(doc.activeElement, abre);
});

test("Denunciar: Continuar escrevendo tira a pergunta e devolve o foco ao campo, com o texto", () => {
  botaoQueAbre();
  abreReport();
  doc.getElementById("report-detail").value = "rascunho";
  esc();
  doc.getElementById("btn-report-keep").click();
  assert.equal(doc.getElementById("report-discard-confirm"), null);
  assert.equal(doc.activeElement.id, "report-detail");
  assert.equal(doc.getElementById("report-detail").value, "rascunho");
  esc();
  assert.equal(doc.querySelectorAll("#report-discard-confirm").length, 1, "o Esc volta a perguntar");
});

test("Denunciar: Descartar fecha o diálogo e o foco volta ao botão que abriu", () => {
  const abre = botaoQueAbre();
  abreReport();
  doc.getElementById("report-detail").value = "rascunho";
  esc();
  doc.getElementById("btn-report-discard").click();
  assert.equal(reportHost().innerHTML, "");
  assert.equal(doc.activeElement, abre);
});

test("Denunciar: só espaços nos detalhes não contam como texto, o Esc fecha direto", () => {
  const abre = botaoQueAbre();
  abreReport();
  doc.getElementById("report-detail").value = "   ";
  esc();
  assert.equal(reportHost().innerHTML, "");
  assert.equal(doc.activeElement, abre);
});

test("Denunciar: na etapa 'Denúncia registrada' o foco vai ao título e Esc fecha, devolvendo o foco", async () => {
  const abre = botaoQueAbre();
  abreReport();
  const form = doc.getElementById("form-report");
  form.querySelectorAll('input[name="report-reason"]')[0].checked = true;
  form.dispatchEvent({ type: "submit", target: form });
  await waitUntil(() => /Denúncia registrada/.test(reportHost().textContent), 6000);
  assert.equal(doc.activeElement.id, "report-done-title");
  esc();
  assert.equal(reportHost().innerHTML, "");
  assert.equal(doc.activeElement, abre);
});
