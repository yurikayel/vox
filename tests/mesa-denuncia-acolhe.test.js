/**
 * @file A denúncia da mesa acolhe antes de pedir detalhes (componente 61): sair fica a um toque em todos os passos, o
 * caso grave mostra ajuda antes do campo de texto, a tela só diz "guardado" quando gravou, e nada sai pela rede.
 */
import "./setup.js";
import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { installFakeDoc } from "./helpers/a11y-fake-dom.mjs";
import * as mesa from "../client/js/dungeon/mesa-report.js";
import * as actions from "../client/js/dungeon/dungeon-safety-actions.js";
import { createDungeonSessionState } from "../client/js/dungeon/dungeon-state.js";
import { resetSessionForAccountChange } from "../client/js/dungeon/dungeon-restore.js";
import { createFocusTrap } from "../client/js/render/focus-trap.js";
import { listReports, REPORT_REASONS, REPORTS_STORAGE_KEY } from "../client/js/report.js";

const LEAVE = '[data-dungeon="safety-report-leave"]';
const CLOSE = '[data-dungeon="safety-report-close"]';
const BACK = '[data-dungeon="safety-report-back"]';
let env;
let doc;
let opener;
let left;

beforeEach(() => {
  globalThis.sessionStorage = new localStorage.constructor();
  localStorage.removeItem(REPORTS_STORAGE_KEY);
  mesa.setMesaReportFocusTrap(createFocusTrap);
  env = installFakeDoc();
  doc = env.doc;
  opener = doc.createElement("button");
  doc.body.appendChild(opener);
  opener.focus();
  left = 0;
});
afterEach(() => { env.restore(); delete globalThis.sessionStorage; });

const $ = (sel) => doc.body.querySelector(sel);
const html = () => $("#mesa-report-container").innerHTML;
const open = (ctx = {}) => mesa.openMesaReport({ tableId: "t1", onLeave: () => { left += 1; }, ...ctx }, { doc, returnFocus: opener });
const submit = () => $("form").emit("submit", { preventDefault() {} });
const pick = (id) => {
  for (const r of doc.body.querySelectorAll('input[name="mesa-report-reason"]')) {
    delete r.attrs.checked;
    r.value = r.getAttribute("value");
    if (r.value === id) r.setAttribute("checked", "");
  }
};
const goTo = (reason) => { open(); pick(reason); submit(); };

describe("sair vem antes de explicar", () => {
  it("o primeiro passo mostra Sair da mesa antes dos motivos e não pede texto", () => {
    open();
    assert.ok($(LEAVE), "há um botão para sair");
    assert.ok(html().indexOf("safety-report-leave") < html().indexOf("mesa-report-reason"));
    assert.equal($("textarea"), null);
  });

  for (const [nome, chega] of [["primeiro passo", () => open()], ["caso grave", () => goTo("crianca")], ["motivo comum", () => goTo("spam")], ["guardado", () => { goTo("spam"); submit(); }]]) {
    it(`${nome}: um toque sai da mesa, fecha a janela e não guarda nada a mais`, () => {
      chega();
      const antes = listReports().length;
      $(LEAVE).emit("click", {});
      assert.equal(left, 1);
      assert.equal(html(), "");
      assert.equal(listReports().length, antes);
      assert.ok(doc.activeElement !== opener, "o foco é da tela nova, não do botão da mesa que ficou para trás");
    });
  }

  it("sem ação de sair, não há botão que não faz nada", () => {
    open({ onLeave: undefined });
    assert.ok($("form"));
    assert.equal($(LEAVE), null);
  });
});

describe("acolher antes de pedir detalhes", () => {
  for (const id of ["assedio", "odio", "falso", "intimo", "crianca", "violencia"]) {
    it(`${id}: ajuda, saída e canais vêm antes do campo de texto, e nada foi guardado ainda`, () => {
      goTo(id);
      const h = html();
      const campo = h.indexOf("<textarea");
      assert.ok(campo > 0);
      for (const trecho of ["você não tem culpa", "safety-report-leave", 'href="tel:100"', 'href="tel:188"', "safernet.org.br"]) {
        assert.ok(h.indexOf(trecho) >= 0 && h.indexOf(trecho) < campo, trecho);
      }
      assert.equal($("details"), null, "os canais já estão abertos");
      assert.equal(listReports().length, 0);
    });
  }

  it("motivo comum: acolhe, diz que escrever é opcional e deixa os canais a um toque", () => {
    goTo("outro");
    const h = html();
    assert.ok(h.indexOf("não fez nada de errado") > 0 && h.indexOf("não fez nada de errado") < h.indexOf("<textarea"));
    assert.match(h, /opcional/);
    assert.ok($("details"));
  });

  it("todo motivo de report.js chega ao segundo passo e guarda sem texto", () => {
    for (const { id } of REPORT_REASONS) {
      goTo(id);
      submit();
      assert.ok($("#mesa-report-done"), id);
      assert.equal(listReports()[0].reason, id);
      assert.equal(listReports()[0].detail, "");
      doc.press("Escape");
    }
  });

  it("trocar o motivo mantém o motivo marcado e o que foi escrito", () => {
    goTo("crianca");
    $("textarea").value = 'a "b" <i>';
    $(BACK).emit("click", {});
    assert.equal($("input[checked]").getAttribute("value"), "crianca");
    pick("spam");
    submit();
    assert.match(html(), /a &quot;b&quot; &lt;i&gt;<\/textarea>/);
  });
});

describe("a tela diz só o que aconteceu", () => {
  it("nenhum passo diz que alguém recebeu, foi avisado ou vai responder", () => {
    const telas = [];
    for (const id of ["spam", "crianca"]) {
      open(); telas.push(html());
      pick(id); submit(); telas.push(html());
      submit(); telas.push(html());
      doc.press("Escape");
    }
    for (const h of telas) {
      assert.doesNotMatch(h, /foi avisad|avisamos|recebemos|foi enviada|enviamos|vamos (analisar|responder|cuidar)|entraremos em contato|nossa equipe|moderação/i);
      assert.match(h, /só n(este|o seu) aparelho/i);
    }
  });

  it("armazenamento cheio ou bloqueado: não diz que guardou, mantém o texto e avisa uma vez", () => {
    goTo("spam");
    $("textarea").value = "conto";
    const original = localStorage.setItem;
    localStorage.setItem = () => { throw new Error("QuotaExceededError"); };
    try {
      submit();
      submit();
    } finally {
      localStorage.setItem = original;
    }
    assert.equal($("#mesa-report-done"), null);
    assert.equal($("textarea").value ?? "", "conto");
    assert.equal(doc.body.querySelectorAll('[role="alert"]').length, 1);
  });

  it("nada sai pela rede nem por outra aba, do abrir ao guardar", () => {
    const saidas = [];
    const nomes = ["fetch", "WebSocket", "BroadcastChannel", "XMLHttpRequest"];
    const antes = Object.fromEntries(nomes.map((n) => [n, Object.getOwnPropertyDescriptor(globalThis, n)]));
    for (const n of nomes) Object.defineProperty(globalThis, n, { configurable: true, writable: true, value: function espia() { saidas.push(n); } });
    try {
      for (const id of ["assedio", "crianca"]) { goTo(id); $("textarea").value = "segredo"; submit(); doc.press("Escape"); }
    } finally {
      for (const n of nomes) { if (antes[n]) Object.defineProperty(globalThis, n, antes[n]); else delete globalThis[n]; }
    }
    assert.deepEqual(saidas, []);
    assert.equal(listReports().length, 2);
  });
});

describe("foco", () => {
  it("o foco entra pelo título em cada passo, e Shift+Tab nele não sai da janela", () => {
    open();
    assert.equal(doc.activeElement.id, "mesa-report-title");
    pick("crianca");
    submit();
    const titulo = doc.activeElement;
    assert.equal(titulo.id, "mesa-report-title");
    let segurou = false;
    titulo.emit("keydown", { key: "Tab", shiftKey: true, preventDefault() { segurou = true; } });
    assert.equal(segurou, true);
    assert.ok(doc.activeElement === $(CLOSE));
  });

  it("o Tab circula: do último botão volta a Sair da mesa", () => {
    open();
    $(CLOSE).focus();
    assert.equal(doc.press("Tab").defaultPrevented, true);
    assert.ok(doc.activeElement === $(LEAVE));
  });

  it("Esc fecha em qualquer passo e devolve o foco ao gatilho", () => {
    for (const chega of [() => goTo("crianca"), () => { goTo("spam"); submit(); }]) {
      chega();
      doc.press("Escape");
      assert.equal(html(), "");
      assert.ok(doc.activeElement === opener);
    }
  });
});

describe("Sair da mesa fecha a sala", () => {
  const sala = (extra) => {
    const log = [];
    const state = Object.assign(createDungeonSessionState(), {
      campaignId: "mesa-x", campaignDoc: { id: "mesa-x" }, roomKey: "k", persistenceReady: true, _roomEpoch: 4,
      syncPeer: { close: () => log.push("fechou"), dispatchOp: () => log.push("op") },
      chronicle: [{ text: "fala da mesa" }], ...extra,
    });
    return { state, log, go: (h) => log.push(h) };
  };

  it("jogador: fecha a conexão sem mandar nada, esquece a mesa e volta ao Acampamento", () => {
    const { state, log, go } = sala({ joinMode: "p2p_player", viewerRole: "player" });
    sessionStorage.setItem("vox-vtt-convite", "x");
    actions.safetyLeaveTable(state, go);
    assert.deepEqual(log, ["fechou", "#/dungeon"]);
    assert.equal(state.syncPeer ?? null, null);
    assert.equal(sessionStorage.getItem("vox-vtt-convite"), null, "recarregar não volta à mesa");
    assert.equal(state.campaignId, "");
    assert.equal(state.campaignDoc, null);
    assert.equal(state.roomKey ?? "", "");
    assert.doesNotMatch(JSON.stringify(state.chronicle), /fala da mesa/);
    assert.ok(state._roomEpoch > 4, "uma entrada em andamento não traz a mesa de volta");
    assert.match(state.campaignNotice, /Você saiu da mesa/);
  });

  it("Mestre: fecha a sala e a campanha continua guardada, sem reabrir sozinha", () => {
    const { state, log, go } = sala({ campaigns: [{ id: "mesa-x" }] });
    actions.safetyLeaveTable(state, go);
    assert.deepEqual(log, ["fechou", "#/dungeon"]);
    assert.equal(state.campaignId, "");
    assert.equal(state.persistenceReady, true, "o Acampamento não abre a última campanha por conta própria");
    assert.equal(state.campaigns.length, 1);
  });
});

describe("os avisos seguem anunciados depois de trocar a sessão no lugar", () => {
  const saidas = [
    ["jogador sai da mesa", (state) => actions.safetyLeaveTable(state, () => {}), "Você saiu da mesa."],
    ["Mestre sai da mesa", (state) => { state.joinMode = undefined; actions.safetyLeaveTable(state, () => {}); }, "Você saiu da mesa."],
    ["troca de conta", (state) => resetSessionForAccountChange(state), ""],
  ];
  for (const [nome, sai, aviso] of saidas) {
    it(`${nome}: o aviso fica pendente para o leitor de tela, e sucesso depois de erro não aparece como erro`, () => {
      const state = Object.assign(createDungeonSessionState(), { joinMode: "p2p_player" });
      state.campaignNotice = "Aviso antigo";
      state.noticeError = true;
      sai(state);
      assert.equal(state.noticePending, aviso);
      assert.equal(Boolean(state.noticeError), false);
      state.campaignNotice = "Falhou";
      state.noticeError = true;
      state.campaignNotice = "Salvo";
      assert.equal(state.noticePending, "Salvo");
      assert.equal(state.noticeError, false);
      assert.equal(state.campaignNotice, "Salvo");
    });
  }
});
