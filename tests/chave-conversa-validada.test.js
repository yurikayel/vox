/**
 * @file Chave de conversa: só entra no aparelho a chave pública P-256 válida, e a da conta `vx_` vem da malha.
 *
 * A chave de conversa de uma conta `vx_` só vale com a prova assinada que chega pela malha; o gateway não é
 * consultado para ela. A resposta de gateway precisa ser uma chave pública P-256 (sem parte privada, com coordenadas
 * do tamanho certo) para ser usada e guardada.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import * as gql from "../client/js/graphql.js";
import { __resetGatewayConfigForTests } from "../client/js/graphql-gateway.js";

/**
 * Troca o `fetch` por um gateway que responde a chave dada na tag `Dm-Pub`.
 * @param {object} dmPub chave que o gateway devolve.
 * @returns {() => void} desfaz a troca.
 */
function gatewayResponde(dmPub) {
  const original = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const body = String(url).includes("gateways.json")
      ? { gateways: [{ label: "gw", graphql: "https://gw.example/graphql" }] }
      : { data: { transactions: { edges: [{ node: { id: "t", tags: [{ name: "Dm-Pub", value: JSON.stringify(dmPub) }] } }] } } };
    return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
  };
  return () => {
    globalThis.fetch = original;
  };
}

test("conta vx_ não recebe chave de conversa vinda de gateway", async () => {
  localStorage.clear();
  __resetGatewayConfigForTests();
  const desfaz = gatewayResponde({ kty: "EC", crv: "P-256", x: "A".repeat(43), y: "B".repeat(43) });
  try {
    assert.equal(await gql.fetchUserDmPub("vx_AAAAAAAAAAAAAAAAAAAA"), null);
    assert.equal(gql.getCachedUserDmPub("vx_AAAAAAAAAAAAAAAAAAAA"), null);
  } finally {
    desfaz();
  }
});

test("resposta de gateway que não é chave pública P-256 não é usada nem guardada", async () => {
  localStorage.clear();
  __resetGatewayConfigForTests();
  const desfaz = gatewayResponde({ kty: "EC", crv: "P-256", x: "curto", y: "curto" });
  try {
    assert.equal(await gql.fetchUserDmPub("ArweaveEnderecoDeTeste0000000000000000000000"), null);
  } finally {
    desfaz();
  }
});
