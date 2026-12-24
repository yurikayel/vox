/**
 * @file Foco em modais e folhas (WCAG 2.1.2 e 2.4.3): Tab e Shift+Tab circulam dentro do diálogo, o foco entra ao abrir
 * e volta ao gatilho ao fechar. Cobre a denúncia da mesa, a confirmação de voto, o aviso de permanência e a folha do QR.
 * Modelo de portão: `tests/a11y-wcag-aa.test.js`.
 */
import "./setup.js";
import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { installFakeDoc } from "./helpers/a11y-fake-dom.mjs";
import * as mesa from "../client/js/dungeon/mesa-report.js";
import { createFocusTrap } from "../client/js/render/focus-trap.js";
import { confirmGovernanceVote } from "../client/js/app/vote-confirm.js";
import * as permanence from "../client/js/permanence-notice.js";
import * as qr from "../client/js/qr-url.js";

let env;
let doc;
let opener;

beforeEach(() => {
  // Import por namespace: na base (sem os injetores) o teste falha por asserção, não por import ausente.
  mesa.setMesaReportFocusTrap?.(createFocusTrap); // o app injeta a fábrica na partida (as camadas base e labs não importam render)
  permanence.setPermanenceFocusTrap?.(createFocusTrap);
  qr.setQrSheetFocusTrap?.(createFocusTrap);
  env = installFakeDoc();
  doc = env.doc;
  opener = doc.createElement("button");
  opener.id = "opener";
  doc.body.appendChild(opener);
  opener.focus();
});
afterEach(() => env.restore());

/** Espera a promessa só um ciclo: na base (sem o preso) o Esc não resolve e o teste falha por asserção, em vez de pendurar. @param {Promise<*>} p Promessa. @returns {Promise<*>} */
const settle = (p) => Promise.race([p, new Promise((r) => setImmediate(() => r("aberto")))]);

/** @param {string} sel Seletor dentro do documento. @returns {object} Nó. */
const $ = (sel) => doc.body.querySelector(sel);

describe("denúncia da mesa", () => {
  it("Tab no último controle volta ao primeiro; Shift+Tab no primeiro vai ao último", () => {
    mesa.openMesaReport({ tableId: "t1" }, { doc, returnFocus: opener });
    const cancel = $('[data-dungeon="safety-report-close"]');
    const first = $("input[checked]"); // o grupo de radios é uma parada só, e o marcado a representa
    cancel.focus();
    const e = doc.press("Tab");
    assert.equal(e.defaultPrevented, true);
    assert.ok(doc.activeElement === first);
    const back = doc.press("Tab", { shiftKey: true });
    assert.equal(back.defaultPrevented, true);
    assert.ok(doc.activeElement === cancel);
  });

  it("Tab com o foco fora do diálogo puxa o foco para dentro", () => {
    mesa.openMesaReport({ tableId: "t1" }, { doc, returnFocus: opener });
    opener.focus();
    doc.press("Tab");
    assert.ok($("#mesa-report-container").contains(doc.activeElement));
  });

  it("Esc fecha e devolve o foco ao botão que abriu", () => {
    mesa.openMesaReport({ tableId: "t1" }, { doc, returnFocus: opener });
    doc.press("Escape");
    assert.equal($("#mesa-report-container").innerHTML, "");
    assert.ok(doc.activeElement === opener);
  });
});

describe("confirmação de voto", () => {
  const proposal = { title: "Pauta", body: "Texto" };

  it("Tab circula só entre os controles da etapa visível", async () => {
    const pending = confirmGovernanceVote(proposal, "yes");
    const next = $("[data-vote-next]");
    const cancel = $("[data-vote-cancel]");
    assert.ok(doc.activeElement === next);
    doc.press("Tab");
    assert.ok(doc.activeElement === cancel);
    doc.press("Tab", { shiftKey: true });
    assert.ok(doc.activeElement === next, "Shift+Tab no primeiro vai ao último da etapa visível");
    cancel.focus();
    doc.press("Escape");
    assert.equal(await settle(pending), false);
  });

  it("ao fechar devolve o foco ao gatilho", async () => {
    const pending = confirmGovernanceVote(proposal, "yes");
    doc.press("Escape");
    assert.equal(await settle(pending), false);
    assert.ok(doc.activeElement === opener);
  });
});

describe("aviso de permanência", () => {
  it("o foco entra no diálogo, na saída segura (só malha)", async () => {
    const pending = permanence.askPermanenceChoice(doc);
    assert.ok(doc.activeElement === $("#btn-permanence-mesh"));
    doc.press("Escape");
    assert.equal((await settle(pending)).choice, "mesh");
  });

  it("Tab não escapa do diálogo e o foco volta ao gatilho ao fechar", async () => {
    const pending = permanence.askPermanenceChoice(doc);
    const remember = $("#permanence-remember");
    $("#btn-permanence-mesh").focus();
    assert.equal(doc.press("Tab").defaultPrevented, true);
    assert.ok(doc.activeElement === remember);
    doc.press("Escape");
    await settle(pending);
    assert.ok(doc.activeElement === opener);
  });
});

describe("folha do QR", () => {
  it("abre com o foco no botão Fechar, prende o Tab e devolve o foco ao fechar", () => {
    qr.openQrUrlSheet("https://vox.test/#/t/abc123");
    const close = $("[data-qr-url-close]");
    assert.ok(doc.activeElement === close);
    assert.equal(doc.press("Tab").defaultPrevented, true);
    assert.ok(doc.activeElement === close);
    qr.closeQrUrlSheet();
    assert.ok(doc.activeElement === opener);
  });

  it("Esc fecha e devolve o foco ao gatilho", () => {
    qr.attachQrUrlHandlers();
    qr.openQrUrlSheet("https://vox.test/#/t/abc123");
    doc.press("Escape");
    assert.ok(doc.activeElement === opener);
  });
});

describe("sem a fábrica do preso de foco injetada", () => {
  it("denúncia da mesa: Esc ainda fecha e o foco volta ao gatilho", () => {
    mesa.setMesaReportFocusTrap(null);
    mesa.openMesaReport({ tableId: "t1" }, { doc, returnFocus: opener });
    assert.notEqual($("#mesa-report-container").innerHTML, "");
    doc.press("Escape");
    assert.equal($("#mesa-report-container").innerHTML, "");
    assert.ok(doc.activeElement === opener);
  });

  it("denúncia da mesa: o botão Cancelar fecha e devolve o foco, e o Esc depois não age", () => {
    mesa.setMesaReportFocusTrap(null);
    mesa.openMesaReport({ tableId: "t1" }, { doc, returnFocus: opener });
    $('[data-dungeon="safety-report-close"]').emit("click", {});
    assert.equal($("#mesa-report-container").innerHTML, "");
    assert.ok(doc.activeElement === opener);
    doc.press("Escape");
    assert.equal($("#mesa-report-container").innerHTML, "");
  });
});

describe("confirmação de voto: fechar duas vezes", () => {
  it("Esc seguido de clique em Cancelar resolve uma vez e não mexe no foco de novo", async () => {
    const pending = confirmGovernanceVote({ title: "Pauta", body: "Texto" }, "yes");
    const overlay = $(".vote-confirm-overlay");
    const cancel = $("[data-vote-cancel]");
    doc.press("Escape");
    const settled = await settle(pending);
    assert.equal(settled, false);
    opener.focus();
    overlay.emit("click", { target: cancel });
    assert.ok(doc.activeElement === opener);
  });
});

describe("denúncia da mesa com a tela redesenhada", () => {
  it("fechar devolve o foco ao botão Denunciar novo, achado por seletor", () => {
    const screen = doc.createElement("div");
    screen.id = "tela";
    doc.body.appendChild(screen);
    screen.innerHTML = '<button data-dungeon="safety-report">Denunciar</button>';
    const old = screen.querySelector("button");
    old.focus();
    mesa.openMesaReport({ tableId: "t1" }, { doc, returnFocus: old });
    screen.innerHTML = '<button data-dungeon="safety-report">Denunciar</button>'; // a ação redesenha a tela inteira
    const novo = screen.querySelector("button");
    doc.press("Escape");
    assert.ok(doc.activeElement === novo, "o foco vai ao botão que está na tela, não ao que saiu do documento");
  });
});

describe("grupo de radios é uma parada só", () => {
  it("Shift+Tab no radio marcado (1ª parada) vai ao último controle; Tab no último volta ao radio marcado", () => {
    mesa.openMesaReport({ tableId: "t1" }, { doc, returnFocus: opener });
    const marcado = $('input[name="mesa-report-reason"][checked]');
    const cancel = $('[data-dungeon="safety-report-close"]');
    marcado.focus();
    const back = doc.press("Tab", { shiftKey: true });
    assert.equal(back.defaultPrevented, true, "o navegador sairia do diálogo");
    assert.ok(doc.activeElement === cancel);
    const fwd = doc.press("Tab");
    assert.equal(fwd.defaultPrevented, true);
    assert.ok(doc.activeElement === marcado, "entra no grupo pelo radio marcado");
  });
});

describe("radio fora do marcado com o foco", () => {
  it("Shift+Tab num radio não marcado conta como a parada do grupo e fica no diálogo", () => {
    mesa.openMesaReport({ tableId: "t1" }, { doc, returnFocus: opener });
    $('input[name="mesa-report-reason"]').focus(); // o 1º radio (spam), que não está marcado
    const back = doc.press("Tab", { shiftKey: true });
    assert.equal(back.defaultPrevented, true);
    assert.ok(doc.activeElement === $('[data-dungeon="safety-report-close"]'));
  });
});

describe("trocar de rota fecha a janela como cancelamento", () => {
  let tela;
  beforeEach(() => {
    tela = doc.createElement("button");
    tela.id = "tela-nova";
    doc.body.appendChild(tela);
  });

  it("voto: Voltar cancela sem votar e não mexe no foco da tela nova", async () => {
    const pending = confirmGovernanceVote({ title: "Pauta", body: "Texto" }, "yes");
    tela.focus();
    doc.navigate();
    assert.equal($(".vote-confirm-overlay"), null);
    assert.equal(await settle(pending), false);
    assert.ok(doc.activeElement === tela);
  });

  it("denúncia da mesa: Voltar fecha e não mexe no foco da tela nova", () => {
    mesa.openMesaReport({ tableId: "t1" }, { doc, returnFocus: opener });
    tela.focus();
    doc.navigate();
    assert.equal($("#mesa-report-container").innerHTML, "");
    assert.ok(doc.activeElement === tela);
  });

  it("folha do QR: Voltar fecha e não mexe no foco da tela nova", () => {
    qr.openQrUrlSheet("https://vox.test/#/t/abc123");
    tela.focus();
    doc.navigate();
    assert.equal($("[data-qr-url-close]").closest("[hidden]") !== null, true);
    assert.ok(doc.activeElement === tela);
  });
});
