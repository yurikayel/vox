/**
 * @file O Esc fecha os diálogos de Pix e de Denunciar e o foco volta ao botão que os abriu (WCAG 2.1.2 e 2.4.3). O
 * Denunciar abre pelo item do menu ⋯ (`.btn-report-post` dentro de um `<details>` que fecha antes de o diálogo abrir),
 * então o foco volta ao `summary` do menu, não ao item escondido nem ao body. Com texto digitado nos detalhes, o Esc
 * pergunta antes de descartar (a regra do assistente de ficha); com a pergunta aberta, o Esc não faz nada. Pix não tem
 * texto a proteger e fecha direto. Um modal sem tratador de Esc não fecha (nem quebra) com Esc. DOM de mentira com
 * captura de teclado no documento, como o preso de foco usa.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { installFakeDom, mount, click, captureToasts } from "./helpers/cov-t6-dom.mjs";
import { waitUntil } from "./helpers/wait-until.js";

const doc = installFakeDom();
captureToasts(doc);
globalThis.fetch = async () => { throw new Error("offline"); };

const zap = await import("../client/js/app/zap-modal.js");
const flow = await import("../client/js/app/report-flow.js");
const { engageModalHost, modalHost, clearModalHost } = await import("../client/js/render/modal-host.js");
const cache = await import("../client/js/cache-node.js");

await cache.saveLocalPost({ id: "p-esc", type: "topic", communityId: "", title: "p-esc", author: "vx_autor", ts: 1 });
flow.attachReportHandlers(doc);

let seq = 0;
const zapHost = () => doc.getElementById("zap-modal-container");
const reportHost = () => doc.getElementById("report-modal-container");

/** Aperta Esc onde está o foco e devolve o evento. */
const esc = () => (doc.activeElement ?? doc.body).dispatchEvent({ type: "keydown", key: "Escape" });

/** Botão que abre o Pix, com o foco, como o do post. */
function botaoQueAbre() {
  const b = mount(doc, `<button id="abre-${++seq}">Pix</button>`);
  b.focus();
  return b;
}

const abreZap = () => zap.openZapModal({ pixKey: "autor@vox.org", authorName: "Ana", title: "Texto" });

/** Abre o Denunciar pelo item do menu ⋯ (um `<details>` real que fecha antes de abrir), com o foco no item. */
function abreDenuncia() {
  const id = `mais-${++seq}`;
  const menu = mount(doc, `<details open><summary id="${id}">⋯</summary><button class="btn-report-post" data-id="p-esc" data-author="vx_autor"></button></details>`);
  menu.querySelector(".btn-report-post").focus();
  click(menu.querySelector(".btn-report-post"));
  assert.equal(menu.hasAttribute("open"), false, "o menu fechou antes de o diálogo abrir");
  return { summary: doc.getElementById(id), host: reportHost() };
}

test("Pix: Esc fecha o diálogo e o foco volta ao botão que o abriu", () => {
  const abre = botaoQueAbre();
  abreZap();
  assert.match(zapHost().innerHTML, /zap-modal-overlay/);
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
  assert.ok(doc.getElementById("zap-modal-title"), "o título que nomeia existe");
  esc();
});

test("Pix: Esc dentro do campo de valor livre também fecha (nada digitado é salvo ou enviado)", () => {
  const abre = botaoQueAbre();
  abreZap();
  doc.getElementById("zap-custom-input").focus();
  esc();
  assert.equal(zapHost().innerHTML, "");
  assert.equal(doc.activeElement, abre);
});

test("Pix: Copiar fecha o diálogo e o foco volta ao botão que o abriu", async () => {
  const abre = botaoQueAbre();
  abreZap();
  click(doc.getElementById("btn-copy-zap-payload"));
  await waitUntil(() => zapHost().innerHTML === "", 3000);
  assert.equal(doc.activeElement, abre, "copiar também devolve o foco");
});

test("Pix: fechar pelo botão ✕ e pelo clique fora também devolvem o foco", () => {
  const abre = botaoQueAbre();
  abreZap();
  click(doc.querySelector(".btn-close-zap"));
  assert.equal(zapHost().innerHTML, "");
  assert.equal(doc.activeElement, abre, "botão ✕");
  abreZap();
  const overlay = doc.getElementById("zap-modal-overlay");
  overlay.dispatchEvent({ type: "click", target: overlay });
  assert.equal(zapHost().innerHTML, "");
  assert.equal(doc.activeElement, abre, "clique fora");
});

test("Pix: depois de fechado, o Esc não faz mais nada e o foco não se mexe", () => {
  botaoQueAbre();
  abreZap();
  esc();
  const outro = botaoQueAbre();
  esc();
  assert.equal(doc.activeElement, outro);
});

test("Denunciar pelo menu ⋯, sem texto: Esc fecha e o foco volta ao ⋯, não ao item escondido nem ao body", () => {
  const { summary, host } = abreDenuncia();
  const ev = esc();
  assert.equal(host.innerHTML, "", "Esc fechou");
  assert.equal(doc.activeElement, summary);
  assert.equal(ev.defaultPrevented, true);
});

test("Denunciar: com texto nos detalhes, Esc pergunta e não perde o que foi digitado", () => {
  const { summary, host } = abreDenuncia();
  const detalhe = doc.getElementById("report-detail");
  detalhe.value = "motivo escrito com cuidado";
  detalhe.focus();
  const ev = esc();
  assert.equal(ev.defaultPrevented, true);
  assert.notEqual(host.innerHTML, "", "não fechou");
  assert.equal(doc.querySelectorAll("#report-discard-confirm").length, 1, "a pergunta apareceu");
  assert.equal(doc.getElementById("report-discard-confirm").getAttribute("role"), "alertdialog");
  assert.equal(doc.getElementById("report-detail").value, "motivo escrito com cuidado", "o texto segue lá");
  assert.equal(doc.activeElement.id, "btn-report-keep", "o foco vai ao botão seguro");
  esc();
  assert.equal(doc.querySelectorAll("#report-discard-confirm").length, 1, "com a pergunta aberta o Esc não faz nada");
  assert.notEqual(host.innerHTML, "");
  assert.notEqual(doc.activeElement, summary);
  click(doc.getElementById("btn-report-discard"));
});

test("Denunciar: Continuar escrevendo tira a pergunta e devolve o foco ao campo, com o texto", () => {
  abreDenuncia();
  doc.getElementById("report-detail").value = "rascunho";
  esc();
  assert.ok(doc.getElementById("btn-report-keep"), "a pergunta de descartar apareceu");
  click(doc.getElementById("btn-report-keep"));
  assert.equal(doc.getElementById("report-discard-confirm"), null);
  assert.equal(doc.activeElement.id, "report-detail");
  assert.equal(doc.getElementById("report-detail").value, "rascunho");
  esc();
  assert.equal(doc.querySelectorAll("#report-discard-confirm").length, 1, "o Esc volta a perguntar");
  click(doc.getElementById("btn-report-discard"));
});

test("Denunciar: Descartar fecha o diálogo e o foco volta ao ⋯ do menu", () => {
  const { summary, host } = abreDenuncia();
  doc.getElementById("report-detail").value = "rascunho";
  esc();
  assert.ok(doc.getElementById("btn-report-discard"), "a pergunta de descartar apareceu");
  click(doc.getElementById("btn-report-discard"));
  assert.equal(host.innerHTML, "");
  assert.equal(doc.activeElement, summary);
});

test("Denunciar: Cancelar devolve o foco ao ⋯ do menu", () => {
  const { summary, host } = abreDenuncia();
  click(doc.getElementById("btn-report-cancel"));
  assert.equal(host.innerHTML, "");
  assert.equal(doc.activeElement, summary);
});

test("Denunciar: Fechar da etapa 'Denúncia registrada' devolve o foco ao ⋯ do menu", async () => {
  const { summary, host } = abreDenuncia();
  const form = doc.getElementById("form-report");
  form.querySelectorAll('input[name="report-reason"]')[0].checked = true;
  form.dispatchEvent({ type: "submit", target: form });
  await waitUntil(() => /Denúncia registrada/.test(host.textContent), 6000);
  click(doc.getElementById("btn-report-close"));
  assert.equal(host.innerHTML, "");
  assert.equal(doc.activeElement, summary);
});

test("Denunciar: só espaços nos detalhes não contam como texto, o Esc fecha direto", () => {
  const { summary, host } = abreDenuncia();
  doc.getElementById("report-detail").value = "   ";
  esc();
  assert.equal(host.innerHTML, "");
  assert.equal(doc.activeElement, summary);
});

test("Denunciar: na etapa 'Denúncia registrada' o Esc fecha e o foco volta ao ⋯ do menu", async () => {
  const { summary, host } = abreDenuncia();
  const form = doc.getElementById("form-report");
  form.querySelectorAll('input[name="report-reason"]')[0].checked = true;
  form.dispatchEvent({ type: "submit", target: form });
  await waitUntil(() => /Denúncia registrada/.test(host.textContent), 6000);
  assert.ok(host.contains(doc.activeElement), "o foco segue dentro do diálogo");
  esc();
  assert.equal(host.innerHTML, "");
  assert.equal(doc.activeElement, summary);
});

test("modal sem tratador de Esc: o Esc não fecha nem quebra, e o tratador de outro diálogo não fica para trás", () => {
  const abre = botaoQueAbre();
  const host = modalHost("reportar-sem-esc-test");
  host.innerHTML = `<div role="dialog"><button id="so-um">ok</button></div>`;
  engageModalHost(host);
  const ev = esc();
  assert.notEqual(host.innerHTML, "", "sem tratador o Esc não fecha");
  assert.equal(ev.defaultPrevented, false);
  click(doc.getElementById("so-um"));
  host.innerHTML = "";
  abre.focus();
  abreDenuncia();
  click(doc.getElementById("btn-report-cancel"));
  const reuso = reportHost();
  reuso.innerHTML = `<div role="dialog"><button id="outro-btn">ok</button></div>`;
  engageModalHost(reuso);
  esc();
  assert.notEqual(reuso.innerHTML, "", "o tratador do Denunciar não vale para o diálogo seguinte do mesmo contêiner");
});

test("Denunciar: Esc durante o envio fecha; a etapa 'Denúncia registrada' que reaparece também fecha com Esc", async () => {
  clearModalHost("report-modal-container");
  const { host } = abreDenuncia();
  const form = doc.getElementById("form-report");
  form.querySelectorAll('input[name="report-reason"]')[0].checked = true;
  form.dispatchEvent({ type: "submit", target: form });
  esc();
  assert.equal(host.innerHTML, "", "Esc fechou o formulário com o envio em andamento");
  await waitUntil(() => /Denúncia registrada/.test(host.textContent), 6000);
  const ev = esc();
  assert.equal(ev.defaultPrevented, true, "o Esc é tratado na etapa que reapareceu");
  assert.equal(host.innerHTML, "", "e fecha");
});

test("Denunciar: o alertdialog de descartar é descrito pelo parágrafo do texto, para o leitor ler a mensagem", () => {
  clearModalHost("report-modal-container");
  abreDenuncia();
  doc.getElementById("report-detail").value = "rascunho";
  esc();
  const dlg = doc.getElementById("report-discard-confirm");
  const alvo = doc.getElementById(dlg.getAttribute("aria-describedby"));
  assert.ok(alvo, "aria-describedby aponta para um elemento existente");
  assert.equal(alvo.tagName.toLowerCase(), "p");
  assert.match(alvo.textContent, /O que foi digitado será perdido/);
  assert.ok(dlg.contains(alvo), "o texto descrito está dentro do alertdialog");
  click(doc.getElementById("btn-report-discard"));
});
