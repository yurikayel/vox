/**
 * @file PM-01: a tela de Perfil (próprio, `#/u/…`, arroba, carteira e Pix) sai do boot e abre por `lazyModule` em
 * `route.js`. Continua no precache (abre sem rede depois da instalação); sem rede antes disso, mostra o aviso com "Tentar
 * de novo". Quem sai da tela enquanto o módulo ainda carrega não vê o Perfil, nem o aviso dele, por cima da tela nova.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { makeEl, installDom, settle, unrefLongTimers } from "./helpers/cov-t5-dom.mjs";
import { staticModules } from "../scripts/shell-graph.mjs";
import { readSwList, requiredAssets } from "../scripts/shell-closure-lib.mjs";
import * as router from "../client/js/app/route.js";

unrefLongTimers();

const client = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "client");
const SO_DO_PERFIL = [
  "app/screens-profile", "app/profile-identity-meta-ui", "app/profile-screen-data", "app/profile-screen-settings", "app/profile-screen-account",
  "app/profile-screen-wallet", "app/profile-screen-lookups", "app/profile-vault-sync", "app/wallet-replace-confirm", "shared/view-epoch",
].map((n) => `js/${n}.js`);

/** Vai para `hash` pelo roteador de verdade; devolve a promessa da rota. */
function irPara(hash) {
  const location = { hash, search: "" };
  globalThis.location = location;
  globalThis.window = { location, scrollY: 0, scrollTo() {}, addEventListener() {}, removeEventListener() {} };
  return router.routeImpl();
}

/** Instala o miolo da tela e troca os módulos de Perfil e de compor por dublês; devolve o miolo e o desfazer. */
function montar(carregaPerfil) {
  assert.ok(router.profileView?.useLoaderForTests, "route.js expõe profileView (lazyModule)");
  const retry = makeEl({ tagName: "BUTTON" });
  const main = makeEl({ tagName: "MAIN", id: "app-main", kids: { "[data-lazy-retry]": retry } });
  installDom({ ids: { "app-main": main } });
  const desfazer = [
    router.profileView.useLoaderForTests(carregaPerfil),
    router.composeView.useLoaderForTests(async () => ({ showComposeTopic: () => { main.innerHTML = "tela de publicar"; } })),
  ];
  return { main, retry, restore: () => desfazer.forEach((fn) => fn()) };
}

/** Módulo de Perfil de mentira que anota as chamadas. */
function perfilFalso(chamadas) {
  const anota = (nome) => (...args) => { chamadas.push([nome, ...args]); };
  return { showProfile: anota("perfil"), showHandleLookup: anota("arroba"), showWallet: anota("carteira"), showPixLookup: anota("pix") };
}

test("o boot não carrega o Perfil; o balão de nota, que é da primeira tela, continua nele", () => {
  const boot = new Set(staticModules(client, ["js/app.js"]));
  assert.deepEqual(SO_DO_PERFIL.filter((m) => boot.has(m)), [], "módulo do Perfil voltou ao boot");
  assert.ok(boot.has("js/app/profile-note-ui.js"), "a nota da Praça não pode esperar um import()");
});

test("fora do boot, o Perfil continua exigido no precache e presente nele (abre sem rede)", () => {
  const { required } = requiredAssets(client);
  const sw = new Set(readSwList(fs.readFileSync(path.join(client, "sw.js"), "utf8"), "SHELL_ASSETS"));
  for (const mod of SO_DO_PERFIL) {
    assert.ok(required.includes(`./${mod}`), `${mod}: o fechamento offline precisa exigir`);
    assert.ok(sw.has(`./${mod}`), `${mod}: está no SHELL_ASSETS`);
  }
});

test("cada rota do Perfil chega à sua tela com os mesmos argumentos", async () => {
  const chamadas = [];
  const { restore } = montar(async () => perfilFalso(chamadas));
  try {
    for (const hash of ["#/perfil?tab=saved", "#/u/vox_abc?tab=about", "#/h/ana", "#/wallet", "#/pix/chave"]) await irPara(hash);
    assert.deepEqual(chamadas, [["perfil", null, "saved"], ["perfil", "vox_abc", "about"], ["arroba", "ana"], ["carteira"], ["pix", "chave"]]);
  } finally {
    restore();
  }
});

test("sem rede na 1ª vez mostra o aviso; a falha não fica guardada e 'Tentar de novo' abre o Perfil", async () => {
  const chamadas = [];
  let tentativas = 0;
  const { main, retry, restore } = montar(async () => {
    tentativas += 1;
    if (tentativas === 1) throw new Error("Failed to fetch dynamically imported module");
    return perfilFalso(chamadas);
  });
  try {
    await irPara("#/u/vox_abc");
    assert.deepEqual(chamadas, []);
    assert.match(main.innerHTML, /data-lazy-retry="1"[^>]*>Tentar de novo</);
    await retry.fire("click");
    await settle();
    assert.deepEqual(chamadas, [["perfil", "vox_abc", "posts"]]);
  } finally {
    restore();
  }
});

for (const [caso, terminar] of [["chega", (p, modulo) => p.resolve(modulo)], ["falha", (p) => p.reject(new Error("sem rede"))]]) {
  test(`quem já foi para outra tela quando o Perfil ${caso} continua vendo a tela nova`, async () => {
    const chamadas = [];
    const carga = Promise.withResolvers();
    const { main, restore } = montar(() => carga.promise);
    try {
      const saindo = irPara("#/perfil");
      await settle();
      await irPara("#/compose/topic");
      assert.equal(main.innerHTML, "tela de publicar");
      const titulo = globalThis.document.title;
      terminar(carga, perfilFalso(chamadas));
      await saindo;
      assert.deepEqual(chamadas, [], "o Perfil não é desenhado depois da saída");
      assert.equal(main.innerHTML, "tela de publicar", "nem o aviso de falha cobre a tela nova");
      assert.equal(globalThis.document.title, titulo, "a rota de onde a pessoa saiu não troca o título, o foco nem a rolagem");
    } finally {
      restore();
    }
  });
}
