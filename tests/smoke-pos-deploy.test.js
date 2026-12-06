/**
 * @file Fumaça pós-deploy (`scripts/smoke-pos-deploy.mjs`): CACHE_NAME e SHELL_ASSETS, checagem do PWA e do relay com
 * fetch falso, e as falhas que o smoke precisa pegar (SW antigo no ar, SW de mesmo nome com lista de precache
 * diferente, 404, relay fora, JSON quebrado), mais a repetição.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { cacheNameOf, shellAssetsOf, swFingerprint, joinUrl, checkPages, checkRelay, retry, parseArgs } from "../scripts/smoke-pos-deploy.mjs";

const resp = (status, body) => ({ ok: status >= 200 && status < 300, status, text: async () => body, json: async () => JSON.parse(body) });
const fakeFetch = (routes) => async (url) => routes[new URL(url).pathname] ?? resp(404, "");
const swText = (name, assets) => `const CACHE_NAME = "${name}";\nconst SHELL_ASSETS = [\n${assets.map((a) => `  "${a}",`).join("\n")}\n];\n`;
const V1 = swText("v1", ["./", "./js/app.js"]);
const pages = (sw) => fakeFetch({ "/vox/index.html": resp(200, "<html></html>"), "/vox/sw.js": resp(200, sw) });

test("smoke: cacheNameOf lê o CACHE_NAME e devolve null sem ele", () => {
  assert.equal(cacheNameOf('const CACHE_NAME = "vox-pwa-v7.1";'), "vox-pwa-v7.1");
  assert.equal(cacheNameOf("nada"), null);
  assert.equal(cacheNameOf(undefined), null);
});

test("smoke: joinUrl não duplica barras", () => {
  assert.equal(joinUrl("https://x.io/vox/", "/sw.js"), "https://x.io/vox/sw.js");
  assert.equal(joinUrl("https://x.io/vox", "sw.js"), "https://x.io/vox/sw.js");
});

test("smoke: shellAssetsOf lê a lista na ordem e devolve null sem ela", () => {
  assert.deepEqual(shellAssetsOf(V1), ["./", "./js/app.js"]);
  assert.equal(shellAssetsOf('const CACHE_NAME = "v1";'), null);
  assert.equal(shellAssetsOf(undefined), null);
});

test("smoke: swFingerprint muda com o nome, com um arquivo a mais e com a ordem", () => {
  const base = swFingerprint(V1);
  assert.deepEqual({ cacheName: base.cacheName, assetCount: base.assetCount }, { cacheName: "v1", assetCount: 2 });
  assert.match(base.assetHash, /^[0-9a-f]{12}$/);
  assert.deepEqual(swFingerprint(V1.replace(/\n/g, "\r\n")), base);
  assert.notEqual(swFingerprint(swText("v1", ["./", "./js/app.js", "./js/novo.js"])).assetHash, base.assetHash);
  assert.notEqual(swFingerprint(swText("v1", ["./js/app.js", "./"])).assetHash, base.assetHash);
  assert.deepEqual(swFingerprint("nada"), { cacheName: null, assetCount: null, assetHash: null });
});

test("smoke: PWA com o SW do commit passa", async () => {
  assert.deepEqual(await checkPages("https://x.io/vox", swFingerprint(V1), pages(V1)), []);
});

test("smoke: PWA com SW antigo no ar reprova (o vermelho que o gate precisa dar)", async () => {
  const problems = await checkPages("https://x.io/vox", swFingerprint(V1), pages(swText("v0", ["./", "./js/app.js"])));
  assert.equal(problems.length, 1);
  assert.match(problems[0], /v0.*v1/);
});

test("smoke: SW no ar com o mesmo CACHE_NAME e lista de precache diferente reprova", async () => {
  const antigo = swText("v1", ["./"]);
  const problems = await checkPages("https://x.io/vox", swFingerprint(V1), pages(antigo));
  assert.equal(problems.length, 1);
  assert.match(problems[0], /SHELL_ASSETS/);
  assert.match(problems[0], /1 arquivo\(s\).*2 arquivo\(s\)/);
  const mesmaContagem = await checkPages("https://x.io/vox", swFingerprint(V1), pages(swText("v1", ["./", "./js/outro.js"])));
  assert.match(mesmaContagem[0], /SHELL_ASSETS/);
  const semLista = await checkPages("https://x.io/vox", swFingerprint(V1), pages('const CACHE_NAME = "v1";'));
  assert.match(semLista[0], /SHELL_ASSETS.*ausente/);
});

test("smoke: index 404 e sw 404 reprovam", async () => {
  assert.deepEqual(await checkPages("https://x.io/vox", swFingerprint(V1), fakeFetch({})), ["index.html respondeu 404", "sw.js respondeu 404"]);
  const fp = swFingerprint(V1);
  const naoHtml = fakeFetch({ "/vox/index.html": resp(200, "oi"), "/vox/sw.js": resp(200, V1) });
  assert.deepEqual(await checkPages("https://x.io/vox", fp, naoHtml), ["index.html não parece HTML"]);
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
