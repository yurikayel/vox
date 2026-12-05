/**
 * F135 — o `requestId` do aviso do cofre na malha vem da rede (`String(p.requestId)`) e entra no atributo `data-request`
 * da faixa "Foi você?": não pode fechar o atributo nem abrir marcação. Barreira dupla: o formato na entrada do aviso e
 * o escape na faixa.
 */
import test from "node:test";
import assert from "node:assert/strict";
import "./setup.js";
import * as mesh from "../client/js/vault/mesh-vault.js";
import { renderNoticeBannerHtml } from "../client/js/app/mesh-vault-ui.js";

const MALICIOSO = "x\" onmouseover=\"alert(1)\"><img src=x onerror=alert(2)>";

test("faixa do aviso — requestId malicioso não fecha o atributo nem abre marcação", () => {
  const html = renderNoticeBannerHtml({ requestId: MALICIOSO, firstSeen: Date.UTC(2026, 10, 17, 12) });
  assert.equal(html.includes("<img"), false, "sem tag solta");
  assert.equal(/data-request="[^"]*"\s+onmouseover/.test(html), false, "sem atributo novo");
  assert.match(html, /data-request="x&quot; onmouseover=&quot;alert\(1\)&quot;&gt;&lt;img src=x onerror=alert\(2\)&gt;"/);
});

test("faixa do aviso — requestId de verdade (24 hex) sai igual", () => {
  const id = "0123456789abcdef01234567";
  assert.match(renderNoticeBannerHtml({ requestId: id, firstSeen: 1 }), new RegExp(`data-request="${id}"`));
});

test("addNotice — recusa requestId fora do formato e guarda o de verdade", () => {
  localStorage.clear();
  for (const requestId of [MALICIOSO, "", "a b", "a\"b", "<b>", "x".repeat(65), 42, null]) {
    assert.equal(mesh.addNotice({ holder: "vx_h", requestId, firstSeen: 1 }), false, JSON.stringify(requestId));
  }
  assert.deepEqual(mesh.loadNotices(), []);
  assert.equal(mesh.addNotice({ holder: "vx_h", requestId: "0123456789abcdef01234567", firstSeen: 1 }), true);
});

test("loadNotices — aviso adulterado no armazenamento local é descartado", () => {
  localStorage.clear();
  localStorage.setItem(mesh.NOTICES_STORAGE, JSON.stringify([
    { holder: "vx_h", requestId: MALICIOSO, firstSeen: 1 },
    { holder: "vx_h", requestId: "abc123", firstSeen: 2 },
  ]));
  assert.deepEqual(mesh.loadNotices().map((n) => n.requestId), ["abc123"]);
});
