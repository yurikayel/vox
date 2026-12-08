/**
 * @file Regressão: resposta GraphQL de sucesso maior que 4 KB (feed com vários posts) não pode ser cortada antes do
 * `JSON.parse`, o que fazia a Ágora mostrar "Não deu para carregar o feed agora" com os gateways no ar.
 */
import "./setup.js";
import test, { beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import * as gql from "../client/js/graphql.js";
import * as gw from "../client/js/graphql-gateway.js";
import { createGatewayFetch, edge } from "./helpers/cov-t7-gateway-fetch.mjs";

const realFetch = globalThis.fetch;
const A = "https://a.example/graphql";
const CONFIG = { gateways: [{ label: "A", graphql: A, raw: "https://a.example/raw/{txId}" }] };

beforeEach(() => gw.__resetGatewayConfigForTests());
afterEach(() => {
  globalThis.fetch = realFetch;
});

test("fetchRecentTopics lê resposta de sucesso com bem mais de 4 KB", async () => {
  const edges = Array.from({ length: 30 }, (_, i) =>
    edge(`tx${i}`, { "App-Name": "vox-brasil", Type: "topic", Title: `Post ${i} ${"x".repeat(200)}` }),
  );
  const f = createGatewayFetch({ config: CONFIG, graphql: { [A]: () => ({ json: { data: { transactions: { edges } } } }) } });
  globalThis.fetch = f.fetch;
  // Captura a exceção para que, sem a correção, o teste falhe por asserção (e não por erro lançado).
  const res = await gql.fetchRecentTopics().then(
    (r) => ({ itens: r.items.length, gateway: r.gateway }),
    (e) => ({ erro: e.cause?.message || e.message }),
  );
  assert.deepEqual(res, { itens: 30, gateway: "A" });
});

test("erro HTTP continua com a mensagem recortada em 4096", async () => {
  const f = createGatewayFetch({ config: CONFIG, graphql: { [A]: () => ({ status: 500, text: "e".repeat(9000) }) } });
  globalThis.fetch = f.fetch;
  await assert.rejects(() => gql.fetchRecentTopics(), (e) => e.kind === "gatewaysDown" && e.cause.message.length < 400);
});
