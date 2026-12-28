/**
 * @file PM-01: a página da comunidade (`#/c/:id`, `app/screens-community.js` e os 5 módulos que só ela puxa)
 * sai do grafo estático de boot e abre por `lazyModule` em `route.js`. Os 6 módulos seguem no `SHELL_ASSETS`
 * (precache offline) e são exigidos pelo fechamento F95 (`OFFLINE_LAZY_ROOTS`).
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { makeEl, installDom, settle, unrefLongTimers } from "./helpers/cov-t5-dom.mjs";
import { importSpecifiers } from "../scripts/layers-lib.mjs";
import { staticModules } from "../scripts/shell-graph.mjs";
import { readSwList, requiredAssets } from "../scripts/shell-closure-lib.mjs";
import * as router from "../client/js/app/route.js";

unrefLongTimers();

const client = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "client");
const ler = (rel) => fs.readFileSync(path.join(client, rel), "utf8");
const SO_DA_COMUNIDADE = [
  "js/app/screens-community.js",
  "js/app/community-controls.js",
  "js/app/community-data.js",
  "js/app/community-listing-handlers.js",
  "js/community-mirror.js",
  "js/community-seed-checklist.js",
];

function irPara(hash) {
  const location = { hash, search: "" };
  globalThis.location = location;
  globalThis.window = { location, scrollY: 0, scrollTo() {}, addEventListener() {}, removeEventListener() {} };
  return router.routeImpl();
}

function montar(carregaComunidade) {
  assert.ok(router.communityView?.useLoaderForTests, "route.js expõe communityView (lazyModule)");
  const retry = makeEl({ tagName: "BUTTON" });
  const main = makeEl({ tagName: "MAIN", id: "app-main", kids: { "[data-lazy-retry]": retry } });
  installDom({ ids: { "app-main": main } });
  const desfazer = [
    router.communityView.useLoaderForTests(carregaComunidade),
    router.composeView.useLoaderForTests(async () => ({ showComposeTopic: () => { main.innerHTML = "tela de publicar"; } })),
  ];
  return { main, retry, restore: () => desfazer.forEach((fn) => fn()) };
}

test("o grafo estático de app.js não inclui screens-community nem os 5 módulos que só ela puxa", () => {
  const boot = staticModules(client, ["js/app.js"]);
  assert.deepEqual(
    SO_DA_COMUNIDADE.filter((m) => boot.has(m)),
    [],
    "módulo da página da comunidade voltou ao boot estático",
  );
  assert.ok(boot.has("js/app/community-metadata.js"), "a Praça segue usando metadados direto de community-metadata.js");
});

test("fora do boot, os 6 módulos da comunidade seguem exigidos no precache e presentes no SHELL_ASSETS", () => {
  const { required } = requiredAssets(client);
  const sw = new Set(readSwList(ler("sw.js"), "SHELL_ASSETS"));
  const { required: soComunidade } = requiredAssets(client, { lazyRoots: ["./js/app/screens-community.js"] });
  for (const mod of SO_DA_COMUNIDADE) {
    assert.ok(required.includes(`./${mod}`), `${mod}: o fechamento offline precisa exigir`);
    assert.ok(soComunidade.includes(`./${mod}`), `${mod}: vem junto com screens-community.js`);
    assert.ok(sw.has(`./${mod}`), `${mod}: está no SHELL_ASSETS`);
  }
});

test("route.js e screens-home.js não importam screens-community.js estaticamente", () => {
  const routeSrc = ler("js/app/route.js");
  const homeSrc = ler("js/app/screens-home.js");
  assert.deepEqual(
    importSpecifiers(routeSrc, { dynamic: false }).filter((s) => s.includes("screens-community.js")),
    [],
    "route.js não deve importar screens-community.js estaticamente",
  );
  assert.deepEqual(
    importSpecifiers(homeSrc, { dynamic: false }).filter((s) => s.includes("screens-community.js")),
    [],
    "screens-home.js deve importar metadados de community-metadata.js, não de screens-community.js",
  );
  assert.deepEqual(
    importSpecifiers(routeSrc, { static: false }).filter((s) => s.includes("screens-community.js")),
    ["./screens-community.js"],
    "route.js deve carregar screens-community.js por import()",
  );
});

test("rota #/c/:id chega a showCommunity com id e aba; falha mostra aviso e 'Tentar de novo' abre", async () => {
  const chamadas = [];
  let falhar = true;
  const { main, retry, restore } = montar(async () => {
    if (falhar) throw new Error("sem rede");
    return { showCommunity: (id, tab) => { chamadas.push([id, tab]); } };
  });
  try {
    await irPara("#/c/praca?tab=members");
    assert.deepEqual(chamadas, []);
    assert.match(main.innerHTML, /data-lazy-retry="1"[^>]*>Tentar de novo</);
    falhar = false;
    await retry.fire("click");
    await settle();
    assert.deepEqual(chamadas, [["praca", "members"]]);
  } finally {
    restore();
  }
});

for (const [caso, terminar] of [["chega", (p, mod) => p.resolve(mod)], ["falha", (p) => p.reject(new Error("sem rede"))]]) {
  test(`quem já saiu da rota quando a comunidade ${caso} continua vendo a tela nova`, async () => {
    const chamadas = [];
    const carga = Promise.withResolvers();
    const { main, restore } = montar(() => carga.promise);
    try {
      const saindo = irPara("#/c/praca");
      await settle();
      await irPara("#/compose/topic");
      assert.equal(main.innerHTML, "tela de publicar");
      const titulo = globalThis.document.title;
      terminar(carga, { showCommunity: (...args) => { chamadas.push(args); } });
      await saindo;
      assert.deepEqual(chamadas, [], "a comunidade não é desenhada depois da saída");
      assert.equal(main.innerHTML, "tela de publicar", "nem o aviso de falha cobre a tela nova");
      assert.equal(globalThis.document.title, titulo, "a rota abandonada não troca título, foco nem rolagem");
    } finally {
      restore();
    }
  });
}
