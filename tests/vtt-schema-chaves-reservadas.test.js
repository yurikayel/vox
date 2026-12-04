/**
 * @file Mapas de campanha vindos de arquivo não aceitam chaves reservadas nem ids inválidos (`__proto__` não vira protótipo).
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { createCampaign } from "../client/js/dungeon/vtt-schema.js";

test("createCampaign: notas e fichas com id __proto__ não alteram o protótipo nem entram no mapa", () => {
  const evil = JSON.parse('{"__proto__":{"id":"__proto__","title":"x","polluted":true},"ok-note":{"id":"ok-note","title":"y"},"constructor":{"id":"constructor"}}');
  const sheets = JSON.parse('{"a":{"character_id":"__proto__","name":"X"},"b":{"character_id":"lyra-2","name":"Y"},"c":{"character_id":"../x","name":"Z"}}');
  const c = createCampaign({ id: "camp-1", notesById: evil, sheetsById: sheets });
  assert.equal(Object.getPrototypeOf(c.notesById), Object.prototype);
  assert.equal(c.notesById.polluted, undefined);
  assert.ok(Object.keys(c.notesById).includes("ok-note"));
  assert.ok(Object.keys(c.notesById).every((k) => !["__proto__", "constructor", "prototype"].includes(k)));
  assert.equal(Object.getPrototypeOf(c.sheetsById), Object.prototype);
  assert.deepEqual(Object.keys(c.sheetsById), ["lyra-2"]);
});

test("createCampaign: pedidos de teste com chave reservada são descartados", () => {
  const checks = JSON.parse('{"__proto__":{"requestId":"p"},"req-1":{"requestId":"req-1"}}');
  const c = createCampaign({ id: "camp-2", checkRequestsById: checks });
  assert.equal(Object.getPrototypeOf(c.checkRequestsById), Object.prototype);
  assert.deepEqual(Object.keys(c.checkRequestsById), ["req-1"]);
});
