/**
 * @file Fumaça pós-deploy (`scripts/smoke-pos-deploy.mjs`): CACHE_NAME, checagem do PWA e do relay com fetch falso, e
 * as falhas que o smoke precisa pegar (SW antigo no ar, 404, relay fora, JSON quebrado), mais a repetição.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { cacheNameOf, joinUrl, checkPages, checkRelay, retry, parseArgs } from "../scripts/smoke-pos-deploy.mjs";

const resp = (status, body) => ({ ok: status >= 200 && status < 300, status, text: async () => body, json: async () => JSON.parse(body) });
const fakeFetch = (routes) => async (url) => routes[new URL(url).pathname] ?? resp(404, "");

test("smoke: cacheNameOf lê o CACHE_NAME e devolve null sem ele", () => {
  assert.equal(cacheNameOf('const CACHE_NAME = "vox-pwa-v7.1";'), "vox-pwa-v7.1");
  assert.equal(cacheNameOf("nada"), null);
  assert.equal(cacheNameOf(undefined), null);
});

test("smoke: joinUrl não duplica barras", () => {
  assert.equal(joinUrl("https://x.io/vox/", "/sw.js"), "https://x.io/vox/sw.js");
  assert.equal(joinUrl("https://x.io/vox", "sw.js"), "https://x.io/vox/sw.js");
});

test("smoke: PWA com o SW do commit passa", async () => {
  const f = fakeFetch({ "/vox/index.html": resp(200, "<html></html>"), "/vox/sw.js": resp(200, 'const CACHE_NAME = "v1";') });
  assert.deepEqual(await checkPages("https://x.io/vox", "v1", f), []);
});

test("smoke: PWA com SW antigo no ar reprova (o vermelho que o gate precisa dar)", async () => {
  const f = fakeFetch({ "/vox/index.html": resp(200, "<html></html>"), "/vox/sw.js": resp(200, 'const CACHE_NAME = "v0";') });
  const problems = await checkPages("https://x.io/vox", "v1", f);
  assert.equal(problems.length, 1);
  assert.match(problems[0], /v0.*v1/);
});

test("smoke: index 404 e sw 404 reprovam", async () => {
  assert.deepEqual(await checkPages("https://x.io/vox", "v1", fakeFetch({})), ["index.html respondeu 404", "sw.js respondeu 404"]);
  const naoHtml = fakeFetch({ "/vox/index.html": resp(200, "oi"), "/vox/sw.js": resp(200, 'const CACHE_NAME = "v1";') });
  assert.deepEqual(await checkPages("https://x.io/vox", "v1", naoHtml), ["index.html não parece HTML"]);
});

test("smoke: relay ok passa; fora do ar, status errado e JSON quebrado reprovam", async () => {
  const ok = fakeFetch({ "/health": resp(200, '{"status":"ok","app":"vox-relay"}') });
  assert.deepEqual(await checkRelay("https://r.io", ok), []);
  assert.deepEqual(await checkRelay("https://r.io", fakeFetch({})), ["/health respondeu 404"]);
  const ruim = fakeFetch({ "/health": resp(200, '{"status":"erro","app":"outro"}') });
  assert.equal((await checkRelay("https://r.io", ruim)).length, 2);
  assert.deepEqual(await checkRelay("https://r.io", fakeFetch({ "/health": resp(200, "<html>") })), ["/health não devolveu JSON"]);
});

test("smoke: retry passa na segunda tentativa e devolve os problemas quando esgota", async () => {
  let n = 0;
  assert.deepEqual(await retry(async () => (++n < 2 ? ["ainda não"] : []), 3, 0), []);
  assert.equal(n, 2);
  assert.deepEqual(await retry(async () => ["sempre"], 2, 0), ["sempre"]);
  assert.match((await retry(async () => { throw new Error("rede"); }, 1, 0))[0], /rede/);
});

test("smoke: parseArgs lê pares --chave valor", () => {
  assert.deepEqual(parseArgs(["--pages", "u", "--relay", "r"]), { pages: "u", relay: "r" });
});
