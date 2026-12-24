/**
 * @file PM-01: as telas de compor (`#/compose/*`) saem do boot. Elas já abriam por `import()` em `route.js`, mas os
 * ouvintes globais (`init-network-sync.js`, `init-social-actions.js`) importavam a mesma fachada de forma estática só
 * para usar os comentários do cartão, e o `import()` não poupava nada. Os comentários seguem no boot (o clique em
 * "Comentar" não espera rede); as telas de compor continuam no precache e, sem rede na 1ª vez, mostram o aviso.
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

unrefLongTimers();

const client = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "client");
const ler = (rel) => fs.readFileSync(path.join(client, rel), "utf8");
const SO_DE_COMPOR = ["screens-compose", "compose-community", "compose-topic", "compose-listing", "compose-proposal", "compose-community-kit", "compose-poll"].map((n) => `js/app/${n}.js`);

test("o boot não carrega as telas de compor, e os comentários do cartão continuam nele", () => {
  const boot = new Set(staticModules(client, ["js/app.js"]));
  assert.deepEqual(SO_DE_COMPOR.filter((m) => boot.has(m)), [], "módulo de compor voltou ao boot: importe só o que o cartão usa");
  assert.ok(boot.has("js/app/compose-inline-replies.js"), "comentar no cartão não pode esperar um import()");
});

test("fora do boot, as telas de compor continuam exigidas no precache e presentes nele (abrem sem rede)", () => {
  const { required } = requiredAssets(client);
  const sw = new Set(readSwList(ler("sw.js"), "SHELL_ASSETS"));
  for (const mod of SO_DE_COMPOR) {
    assert.ok(required.includes(`./${mod}`), `${mod}: o fechamento offline precisa exigir`);
    assert.ok(sw.has(`./${mod}`), `${mod}: está no SHELL_ASSETS`);
  }
});

test("os ouvintes globais só importam de forma estática a Praça, a fachada de rede e o ouvinte de mensagens", () => {
  const telas = (rel) => importSpecifiers(ler(rel), { dynamic: false }).filter((s) => /\/(screens-|community-topic-screen)/.test(s));
  assert.deepEqual(telas("js/app/init-social-actions.js"), []);
  assert.deepEqual(telas("js/app/init-network-sync.js"), ["./screens-home.js", "./screens-network.js"], "a Praça é a primeira tela e screens-network.js já é fachada fina; as outras vão por import()");
  assert.deepEqual(telas("js/app/init.js"), ["./screens-dm.js"], "o ouvinte de mensagens precisa estar ligado desde o início");
});

test("compor: sem rede na 1ª vez mostra o aviso; a falha não fica guardada e 'Tentar de novo' abre a tela", async () => {
  const { composeView } = await import("../client/js/app/route.js");
  assert.ok(composeView?.useLoaderForTests, "route.js expõe composeView (lazyModule)");
  const retry = makeEl({ tagName: "BUTTON" });
  const main = makeEl({ tagName: "MAIN", id: "app-main", kids: { "[data-lazy-retry]": retry } });
  installDom({ ids: { "app-main": main } });
  const abertas = [];
  let tentativas = 0;
  const restore = composeView.useLoaderForTests(async () => {
    tentativas += 1;
    if (tentativas === 1) throw new Error("Failed to fetch dynamically imported module");
    return { showComposeTopic: (comunidade) => abertas.push(comunidade) };
  });
  try {
    await composeView.open((view) => view.showComposeTopic("praca"));
    assert.deepEqual(abertas, []);
    assert.match(main.innerHTML, /data-lazy-retry="1"[^>]*>Tentar de novo</);
    await retry.fire("click");
    await settle();
    assert.deepEqual(abertas, ["praca"]);
  } finally {
    restore();
  }
});

test("redesenho por rede: a tela aberta é redesenhada; se a pessoa já saiu dela, não", async () => {
  const { redrawOpenScreen } = await import("../client/js/app/init-network-sync.js");
  assert.equal(typeof redrawOpenScreen, "function", "init-network-sync.js exporta redrawOpenScreen");
  const desenhos = [];
  const carrega = async () => (cur) => desenhos.push(cur.id);
  globalThis.location = { hash: "#/c/praca" };
  await redrawOpenScreen({ name: "community", id: "praca" }, carrega);
  assert.deepEqual(desenhos, ["praca"]);
  const saindo = redrawOpenScreen({ name: "community", id: "praca" }, carrega);
  globalThis.location.hash = "#/people";
  await saindo;
  assert.deepEqual(desenhos, ["praca"], "a tela de onde a pessoa saiu não cobre a nova");
  await assert.doesNotReject(redrawOpenScreen({ name: "community", id: "praca" }, async () => { throw new Error("sem rede"); }));
});
