/**
 * @file MVP-29 / E1 — anti-grooming na mesa: faixa 13–17 só entra por convite direto, não recebe chat de desconhecido, vê o aviso.
 * Todos os testes usam `minorsEnabled: true` por parâmetro; a chave `MINORS_ENABLED` do build continua `false`.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { MINORS_ENABLED, TIER_STORAGE_KEY } from "../client/js/age-gate.js";
import { minorTableGate, filterChatForViewer, renderTeenNoticeHtml } from "../client/js/dungeon/mesa-e1-menor.js";
import { attachVttPlayerJoin } from "../client/js/dungeon/dungeon-vtt-join.js";
import { renderSafetyBar } from "../client/js/dungeon/screen-table-safety.js";
import { OFFICIAL_CHANNELS_PT } from "../client/js/report.js";

const NOW = 1_800_000_000_000;
const store = (rec) => ({ getItem: (k) => (k === TIER_STORAGE_KEY && rec ? JSON.stringify(rec) : null), setItem() {}, removeItem() {} });
const vinculado = store({ v: 2, tier: "13-17", at: NOW, link: { expiresAt: NOW + 1e9, guardianRouteId: "g" } });
const semResp = store({ v: 2, tier: "13-17", at: NOW });
const adulto = store({ v: 2, tier: "18+", at: NOW });
const opts = (storage) => ({ storage, now: NOW, minorsEnabled: true });

test("o build continua com menores desligados", () => {
  assert.equal(MINORS_ENABLED, false);
});

test("E1: faixa 13–17 vinculada só entra em mesa por convite direto", () => {
  assert.equal(minorTableGate({ via: "invite", ...opts(vinculado) }).allowed, true);
  const g = minorTableGate({ via: "public", ...opts(vinculado) });
  assert.equal(g.allowed, false);
  assert.equal(g.reason, "convite_direto");
});

test("E1: faixa 13–17 sem responsável vinculado não entra nem por convite", () => {
  const g = minorTableGate({ via: "invite", ...opts(semResp) });
  assert.equal(g.allowed, false);
  assert.equal(g.reason, "sem_responsavel");
});

test("E1: adulto entra por qualquer via", () => {
  assert.equal(minorTableGate({ via: "public", ...opts(adulto) }).allowed, true);
});

test("E1: a entrada P2P recusa o adolescente sem vínculo antes de abrir qualquer canal", async () => {
  const state = {};
  const r = await attachVttPlayerJoin(state, "#/dungeon/entrar/mesa-x?gm=route_gm#k=abc", { age: opts(semResp) });
  assert.deepEqual([r.ok, r.error], [false, "menor_sem_responsavel"]);
  assert.equal(state.syncPeer, undefined);
});

test("E1: adolescente não recebe a fala de desconhecido; vê Mestre, a si e contatos conhecidos", () => {
  const entries = [{ id: "1", author: "gm", text: "a" }, { id: "2", author: "eu", text: "b" }, { id: "3", author: "amigo", text: "c" }, { id: "4", author: "estranho", text: "d" }];
  const ctx = { restrictions: { strangerDm: false }, gmRouteId: "gm", selfRouteId: "eu", knownRoutes: ["amigo"] };
  assert.deepEqual(filterChatForViewer(entries, ctx).map((e) => e.id), ["1", "2", "3"]);
  assert.equal(filterChatForViewer(entries, { ...ctx, restrictions: { strangerDm: true } }).length, 4);
});

test("E1: não há promessa de voz: a mesa não tem voz e o módulo não exporta regra de voz solta", async () => {
  const m = await import("../client/js/dungeon/mesa-e1-menor.js");
  assert.equal(m.voiceAllowed, undefined);
});

test("E1: o aviso ao adolescente diz como denunciar, sair do vínculo e traz os links oficiais", () => {
  const html = renderTeenNoticeHtml();
  assert.match(html, /role="region"/);
  assert.match(html, /denunci/i);
  assert.match(html, /Sair do vínculo/);
  assert.match(html, /Ninguém pode obrigar você/);
  assert.doesNotMatch(html, /ninguém é avisado|faixa|chave própria/i);
  for (const c of OFFICIAL_CHANNELS_PT) assert.ok(html.includes(c.href.replace(/&/g, "&amp;")), c.href);
});

test("E1: a barra da mesa mostra o aviso só para a faixa 13–17", () => {
  const state = { viewerRole: "player", campaignDoc: { safety: {} } };
  assert.match(renderSafetyBar(state, { adolescente: true }), /Sair do vínculo/);
  assert.doesNotMatch(renderSafetyBar(state, { adolescente: false }), /Sair do vínculo/);
});

test("E1: denunciar não revela a faixa ao denunciado (nenhum campo de faixa no registro)", async () => {
  const { fileMesaReport } = await import("../client/js/dungeon/mesa-report.js");
  const saved = [];
  fileMesaReport({ tableId: "t", targetRoute: "estranho", reason: "assedio" }, { save: (r) => saved.push(r), deliver() {} });
  assert.deepEqual(Object.keys(saved[0]).sort(), ["authorRoute", "communityId", "detail", "id", "postId", "reason", "ts"]);
});
