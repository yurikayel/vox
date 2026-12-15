/**
 * @file Só uma rota de conta válida vira chave no mapa de chaves de conversa provadas.
 */
import "./setup.js";
import test, { afterEach } from "node:test";
import assert from "node:assert/strict";
import { rememberProvenDmPub } from "../client/js/dm-pub-proof.js";

const KEY = { kty: "EC", crv: "P-256", x: "x", y: "y", proof: { sig: "s" } };

afterEach(() => localStorage.clear());

test("nomes de propriedade do objeto e textos que não são rota não entram no mapa", () => {
  for (const addr of ["__proto__", "constructor", "prototype", "toString", "vx_curto", "", null]) {
    rememberProvenDmPub(addr, KEY);
  }
  assert.equal(localStorage.getItem("vox-proven-dm-pubs"), null);
  assert.equal({}.kty, undefined);
});

test("uma rota de conta válida é guardada com a prova", () => {
  const rota = "vx_" + "a".repeat(20);
  rememberProvenDmPub(rota, KEY);
  const map = JSON.parse(localStorage.getItem("vox-proven-dm-pubs") || "{}");
  assert.deepEqual(Object.keys(map), [rota]);
  assert.equal(map[rota].x, "x");
});
