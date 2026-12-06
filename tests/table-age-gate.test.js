/** @file Gate de faixa na mesa: escrita, convite e entrada respeitam a faixa com falha fechada (MVP-26). */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { TIER_STORAGE_KEY } from "../client/js/age-gate.js";
import { tableWriteBlock, isTableActionAllowed, assertTableWrite } from "../client/js/dungeon/table-age-gate.js";
import { dispatchCampaignOp } from "../client/js/dungeon/dungeon-sync-bridge.js";
import { generateTableInvite } from "../client/js/dungeon/dungeon-scene-actions.js";
import { attachVttPlayerJoin } from "../client/js/dungeon/dungeon-vtt-join.js";

const NOW = 1_800_000_000_000;
const mem = (raw) => ({ getItem: (k) => (k === TIER_STORAGE_KEY ? raw ?? null : null), setItem() {} });
const rec = (over) => JSON.stringify({ v: 2, tier: "13-17", confirmedAt: NOW, request: null, link: null, revoked: false, ...over });
const link = (expiresAt) => ({ type: "guardian_age_link", version: 1, minorRouteId: "vx_m", guardianRouteId: "vx_g", author: "vx_g", expiresAt, nonce: "n" });
const gate = (raw, over = {}) => tableWriteBlock({ storage: mem(raw), now: NOW, minorsEnabled: true, routeId: "vx_m", ...over });

test("falha fechada: ausente, corrompido, fora do enum, expirado e revogado bloqueiam", () => {
  assert.ok(gate(null, { minorsEnabled: true }), "ausente com flag ligada");
  assert.ok(gate("{"), "corrompido");
  assert.ok(gate(JSON.stringify({ v: 2, tier: "12" })), "fora do enum");
  assert.ok(gate(rec({ link: link(NOW - 1) })), "expirado");
  assert.ok(gate(rec({ revoked: true })), "revogado");
  assert.ok(gate(rec({})), "13-17 sem vínculo");
  assert.ok(gate(rec({ link: link(NOW + 1000) }), { routeId: "vx_outra" }), "vínculo de outra conta");
});

test("libera adulto e 13-17 com vínculo válido; sem registro e sem flag vale o G1", () => {
  assert.equal(gate(JSON.stringify({ v: 2, tier: "18+" })), null);
  assert.equal(gate(rec({ link: link(NOW + 1000) })), null);
  assert.equal(tableWriteBlock({ storage: mem(null), now: NOW, minorsEnabled: false }), null);
});

test("ações de leitura passam mesmo bloqueado; as demais e as desconhecidas não", () => {
  const opts = { storage: mem(rec({})), now: NOW, minorsEnabled: true };
  for (const a of ["canvas-zoom-in", "select-token", "export-voxrpg"]) assert.equal(isTableActionAllowed(a, opts), true, a);
  for (const a of ["roll-d20", "generate-invite", "copy-invite", "tray-add", "acao-que-nao-existe"]) assert.equal(isTableActionAllowed(a, opts), false, a);
});

test("o menor bloqueado não grava operação, não gera convite e não entra na mesa", async () => {
  const opts = { storage: mem(rec({})), now: NOW, minorsEnabled: true };
  assert.throws(() => assertTableWrite(opts), /respons/i);
  await assert.rejects(dispatchCampaignOp({ localActor: "x" }, "ROLL_RECORDED", {}, { ageGate: opts }), /respons/i);
  await assert.rejects(generateTableInvite({}, { ageGate: opts }), /respons/i);
  assert.deepEqual(await attachVttPlayerJoin({}, "#/dungeon/entrar/x", { ageGate: opts }), { ok: false, error: "age_blocked" });
});

test("segurança e denúncia ficam sempre permitidas, mesmo sem vínculo; apagar a própria campanha local também", () => {
  for (const raw of [rec({}), rec({ revoked: true }), undefined]) {
    const opts = { storage: mem(raw), now: NOW, minorsEnabled: true };
    for (const a of ["safety-xcard", "safety-pause", "safety-mute", "safety-expel", "safety-report", "confirm-delete-campaign"]) assert.equal(isTableActionAllowed(a, opts), true, a);
  }
});

test("contrato: toda ação safety-* do ACTION_HANDLERS final é sempre permitida", async () => {
  const { ACTION_HANDLERS } = await import("../client/js/dungeon/dungeon-controller-actions.js");
  const opts = { storage: mem(rec({})), now: NOW, minorsEnabled: true };
  for (const name of Object.keys(ACTION_HANDLERS).filter((n) => n.startsWith("safety-"))) assert.equal(isTableActionAllowed(name, opts), true, name);
});

test("operações de segurança passam pelo dispatchCampaignOp mesmo sem vínculo; as demais continuam bloqueadas", async () => {
  const opts = { storage: mem(rec({})), now: NOW, minorsEnabled: true };
  for (const type of ["SAFETY_XCARD", "SAFETY_PAUSE_SET", "SAFETY_MUTE_SET", "SAFETY_EXPEL", "SAFETY_LINES_SET"]) {
    await assert.doesNotReject(dispatchCampaignOp({ localActor: "x" }, type, {}, { ageGate: opts }), type);
  }
  for (const type of ["ROLL_RECORDED", "TOKEN_MOVE", "CHAT_SENT"]) {
    await assert.rejects(dispatchCampaignOp({ localActor: "x" }, type, {}, { ageGate: opts }), /respons/i, type);
  }
});
