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

/** @param {string} sel Seletor dentro do documento. @returns {object} Nó. */
const $ = (sel) => doc.body.querySelector(sel);

describe("denúncia da mesa", () => {
  it("Tab no último controle volta ao primeiro; Shift+Tab no primeiro vai ao último", () => {
    mesa.openMesaReport({ tableId: "t1" }, { doc, returnFocus: opener });
    const cancel = $('[data-dungeon="safety-report-close"]');
    const first = $("input");
    cancel.focus();
    const e = doc.press("Tab");
    assert.equal(e.defaultPrevented, true);
    assert.equal(doc.activeElement, first);
    const back = doc.press("Tab", { shiftKey: true });
    assert.equal(back.defaultPrevented, true);
    assert.equal(doc.activeElement, cancel);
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
    assert.equal(doc.activeElement, opener);
  });
});

describe("confirmação de voto", () => {
  const proposal = { title: "Pauta", body: "Texto" };

  it("Tab circula só entre os controles da etapa visível", async () => {
    const pending = confirmGovernanceVote(proposal, "yes");
    const next = $("[data-vote-next]");
    const cancel = $("[data-vote-cancel]");
    assert.equal(doc.activeElement, next);
    doc.press("Tab");
    assert.equal(doc.activeElement, cancel);
    doc.press("Tab", { shiftKey: true });
    assert.equal(doc.activeElement, next, "Shift+Tab no primeiro vai ao último da etapa visível");
    cancel.focus();
    doc.press("Escape");
    assert.equal(await pending, false);
  });

  it("ao fechar devolve o foco ao gatilho", async () => {
    const pending = confirmGovernanceVote(proposal, "yes");
    doc.press("Escape");
    assert.equal(await pending, false);
    assert.equal(doc.activeElement, opener);
  });
});

describe("aviso de permanência", () => {
  it("o foco entra no diálogo, na saída segura (só malha)", async () => {
    const pending = permanence.askPermanenceChoice(doc);
    assert.equal(doc.activeElement, $("#btn-permanence-mesh"));
    doc.press("Escape");
    assert.equal((await pending).choice, "mesh");
  });

  it("Tab não escapa do diálogo e o foco volta ao gatilho ao fechar", async () => {
    const pending = permanence.askPermanenceChoice(doc);
    const remember = $("#permanence-remember");
    $("#btn-permanence-mesh").focus();
    assert.equal(doc.press("Tab").defaultPrevented, true);
    assert.equal(doc.activeElement, remember);
    doc.press("Escape");
    await pending;
    assert.equal(doc.activeElement, opener);
  });
});

describe("folha do QR", () => {
  it("abre com o foco no botão Fechar, prende o Tab e devolve o foco ao fechar", () => {
    qr.openQrUrlSheet("https://vox.test/#/t/abc123");
    const close = $("[data-qr-url-close]");
    assert.equal(doc.activeElement, close);
    assert.equal(doc.press("Tab").defaultPrevented, true);
    assert.equal(doc.activeElement, close);
    qr.closeQrUrlSheet();
    assert.equal(doc.activeElement, opener);
  });

  it("Esc fecha e devolve o foco ao gatilho", () => {
    qr.attachQrUrlHandlers();
    qr.openQrUrlSheet("https://vox.test/#/t/abc123");
    doc.press("Escape");
    assert.equal(doc.activeElement, opener);
  });
});
