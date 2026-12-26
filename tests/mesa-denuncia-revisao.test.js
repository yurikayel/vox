/**
 * @file Cobertura dos ajustes de revisão da denúncia na mesa: CVV 188 e 190 no topo no passo 3, canais abertos em
 * assédio/ódio/falso, "alguém de confiança", aviso de aparelho compartilhado, `tel:` sem `target="_blank"` e limpeza da
 * fila local ao sair da mesa.
 */
import "./setup.js";
import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import * as mesa from "../client/js/dungeon/mesa-report.js";
import * as actions from "../client/js/dungeon/dungeon-safety-actions.js";
import { createDungeonSessionState } from "../client/js/dungeon/dungeon-state.js";
import { OFFICIAL_CHANNELS_PT } from "../client/js/report.js";

const PREV_SESSION = globalThis.sessionStorage;
beforeEach(() => { globalThis.sessionStorage = new localStorage.constructor(); });
afterEach(() => {
  if (PREV_SESSION === undefined) delete globalThis.sessionStorage;
  else globalThis.sessionStorage = PREV_SESSION;
});

describe("revisão da acolhida na mesa", () => {
  it("passo 3 grave inclui CVV 188 e põe o 190 no topo da lista aberta", () => {
    const html = mesa.renderMesaReportDoneHtml({ grave: true, reason: "crianca", channels: [...OFFICIAL_CHANNELS_PT] });
    assert.doesNotMatch(html, /<details/);
    assert.match(html, /href="tel:188"/);
    assert.ok(html.indexOf('href="tel:190"') < html.indexOf('href="tel:100"'));
    assert.ok(html.indexOf('href="tel:190"') < html.indexOf("safernet.org.br"));
  });

  for (const reason of ["assedio", "odio", "falso"]) {
    it(`passo 3 (${reason}) mantém os canais abertos com 190 no topo e CVV 188`, () => {
      const html = mesa.renderMesaReportDoneHtml({ grave: false, reason, channels: [] });
      assert.doesNotMatch(html, /<details/);
      assert.match(html, /href="tel:188"/);
      assert.ok(html.indexOf('href="tel:190"') < html.indexOf('href="tel:100"'));
    });
  }

  it("substitui 'adulto de confiança' por 'alguém de confiança' em todos os passos", () => {
    const form = mesa.renderMesaReportFormHtml({ canLeave: true });
    const care = mesa.renderMesaReportCareHtml({ reason: "crianca", canLeave: true });
    const done = mesa.renderMesaReportDoneHtml({ grave: true, reason: "crianca", channels: [...OFFICIAL_CHANNELS_PT], canLeave: true });
    for (const h of [form, care, done]) assert.doesNotMatch(h, /adulto de confiança/i);
    assert.match(care, /alguém de confiança/);
    assert.match(done, /alguém de confiança/);
  });

  it("passos 2 e 3 avisam sobre aparelho compartilhado com atalho para ajuda urgente", () => {
    const care = mesa.renderMesaReportCareHtml({ reason: "outro" });
    const done = mesa.renderMesaReportDoneHtml({ grave: false, reason: "outro", channels: [] });
    for (const h of [care, done]) {
      assert.match(h, /Quem usa este aparelho pode ver o que você guardar\./);
      assert.match(h, /href="#\/ajuda-urgente"/);
    }
  });

  it("links tel: não emitem target=_blank nem rel=noopener; links https mantêm ambos", () => {
    const html = mesa.renderMesaReportCareHtml({ reason: "intimo" });
    assert.match(html, /<a href="tel:190">/);
    assert.match(html, /<a href="tel:188">/);
    assert.doesNotMatch(html, /href="tel:\d+"[^>]*target="_blank"/);
    assert.match(html, /<a href="https:\/\/new\.safernet\.org\.br\/denuncie" target="_blank" rel="noopener noreferrer">/);
  });

  it("passo 2 põe o 190 no topo também quando os canais estão recolhidos", () => {
    const html = mesa.renderMesaReportCareHtml({ reason: "spam" });
    assert.match(html, /<details/);
    assert.ok(html.indexOf('href="tel:190"') < html.indexOf("safernet.org.br"));
  });
});

describe("safetyLeaveTable limpa vox-vtt-fila", () => {
  it("remove vox-vtt-fila do sessionStorage ao sair como jogador", () => {
    const state = Object.assign(createDungeonSessionState(), { joinMode: "p2p_player", campaignId: "m1", syncPeer: { close() {} } });
    sessionStorage.setItem("vox-vtt-fila", '{"m1":[]}');
    actions.safetyLeaveTable(state, () => {});
    assert.equal(sessionStorage.getItem("vox-vtt-fila"), null);
  });

  it("não falha quando sessionStorage.removeItem lança erro", () => {
    const state = Object.assign(createDungeonSessionState(), { joinMode: "p2p_player", campaignId: "m1", syncPeer: { close() {} } });
    Object.defineProperty(globalThis, "sessionStorage", {
      configurable: true,
      value: { removeItem() { throw new Error("SecurityError"); } },
    });
    assert.doesNotThrow(() => actions.safetyLeaveTable(state, () => {}));
  });
});
