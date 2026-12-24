/**
 * @file PM-01: a votação (`#/vote` e a página da proposta) sai do boot e abre por `lazyModule` em `route.js`, com o desenho
 * da proposta junto. Continua no precache (votar sem rede funciona como antes). O módulo chega inteiro ou não chega: com a
 * tela aberta, confirmar, assinar e guardar o voto não esperam mais nenhum arquivo.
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
import * as cacheNode from "../client/js/cache-node.js";
import * as router from "../client/js/app/route.js";

unrefLongTimers();

const client = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "client");
const ler = (rel) => fs.readFileSync(path.join(client, rel), "utf8");
const SO_DA_VOTACAO = ["app/screens-vote", "app/vote-confirm", "posse-dispatch", "chat-bridge", "render/proposal"].map((n) => `js/${n}.js`);

/** Vai para `hash` pelo roteador de verdade; devolve a promessa da rota. */
function irPara(hash) {
  const location = { hash, search: "" };
  globalThis.location = location;
  globalThis.window = { location, scrollY: 0, scrollTo() {}, addEventListener() {}, removeEventListener() {} };
  return router.routeImpl();
}

/** Instala o miolo da tela e troca o carregador da votação; devolve o miolo, o botão do aviso e o desfazer. */
function montar(carrega) {
  assert.ok(router.voteView?.useLoaderForTests, "route.js expõe voteView (lazyModule)");
  const retry = makeEl({ tagName: "BUTTON" });
  const main = makeEl({ tagName: "MAIN", id: "app-main", kids: { "[data-lazy-retry]": retry } });
  installDom({ ids: { "app-main": main } });
  return { main, retry, restore: router.voteView.useLoaderForTests(carrega) };
}

test("o boot não carrega a votação nem o desenho da proposta", () => {
  const boot = new Set(staticModules(client, ["js/app.js"]));
  assert.deepEqual(SO_DA_VOTACAO.filter((m) => boot.has(m)), [], "módulo da votação voltou ao boot");
});

test("fora do boot, a votação continua exigida no precache e presente nele (votar sem rede)", () => {
  const { required } = requiredAssets(client);
  const sw = new Set(readSwList(ler("sw.js"), "SHELL_ASSETS"));
  const { required: semRaizes } = requiredAssets(client, { lazyRoots: ["./js/app/screens-vote.js"] });
  for (const mod of SO_DA_VOTACAO) {
    assert.ok(required.includes(`./${mod}`), `${mod}: o fechamento offline precisa exigir`);
    assert.ok(semRaizes.includes(`./${mod}`), `${mod}: vem junto com a tela`);
    assert.ok(sw.has(`./${mod}`), `${mod}: está no SHELL_ASSETS`);
  }
});

test("com a tela aberta, o voto não espera arquivo: só o download do pacote é por import()", () => {
  const junto = new Set(staticModules(client, ["js/app/screens-vote.js"]));
  for (const mod of ["app/vote-confirm", "governance", "identity/index", "cache-node", "peers"]) assert.ok(junto.has(`js/${mod}.js`), `${mod} chega com a tela`);
  const fixos = importSpecifiers(ler("js/app/screens-vote.js"), { dynamic: false });
  const todos = importSpecifiers(ler("js/app/screens-vote.js"), { dynamic: true });
  assert.deepEqual(todos.filter((s) => !fixos.includes(s)), ["./deliberation-export.js"]);
  assert.deepEqual(importSpecifiers(ler("js/app/vote-confirm.js"), { dynamic: true }).sort(), importSpecifiers(ler("js/app/vote-confirm.js"), { dynamic: false }).sort());
});

test("as duas rotas da votação chegam à sua tela com os mesmos argumentos", async () => {
  const chamadas = [];
  const anota = (nome) => (...args) => { chamadas.push([nome, ...args]); };
  const { restore } = montar(async () => ({ showVote: anota("painel"), showProposal: anota("proposta") }));
  try {
    await irPara("#/vote");
    await irPara("#/c/praca/proposal/p1");
    assert.deepEqual(chamadas, [["painel"], ["proposta", "praca", "p1"]]);
  } finally {
    restore();
  }
});

for (const hash of ["#/vote", "#/c/praca/proposal/p1"]) {
  test(`${hash} sem o módulo: aviso, nenhum botão de voto e nenhum voto gravado; 'Tentar de novo' abre`, async () => {
    const abertas = [];
    const abre = () => { abertas.push(hash); };
    let falhar = true;
    const { main, retry, restore } = montar(async () => {
      if (falhar) throw new Error("Failed to fetch dynamically imported module");
      return { showVote: abre, showProposal: abre };
    });
    try {
      await irPara(hash);
      assert.match(main.innerHTML, /data-lazy-retry="1"[^>]*>Tentar de novo</);
      assert.doesNotMatch(main.innerHTML, /vote-btn/);
      assert.deepEqual(await cacheNode.getLocalPosts({ type: "governance-vote" }), []);
      falhar = false;
      await retry.fire("click");
      await settle();
      assert.deepEqual(abertas, [hash]);
    } finally {
      restore();
    }
  });
}
