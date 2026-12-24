/**
 * @file Rotas de tela sob demanda (`lazyModule` em `route.js`): sem o módulo, o aviso com "Tentar de novo" aparece de
 * qualquer ponto de partida (link direto e Mesa não têm `#app-main`); o módulo carrega antes da transição de tela, que
 * congela a página enquanto espera; e a tela de onde a pessoa já saiu não se desenha, nem avisa, por cima da nova.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { makeEl, installDom, settle, unrefLongTimers } from "./helpers/cov-t5-dom.mjs";
import * as router from "../client/js/app/route.js";

unrefLongTimers();
router.wireRoute();

const semRede = async () => { throw new Error("Failed to fetch dynamically imported module"); };

/** Vai para `hash` pelo roteador de verdade; devolve a promessa da rota. */
function irPara(hash) {
  const location = { hash, search: "" };
  globalThis.location = location;
  globalThis.window = { location, scrollY: 0, scrollTo() {}, addEventListener() {}, removeEventListener() {} };
  return router.routeImpl();
}

/** Documento em que `#app-main` só existe depois que a casca é desenhada em `#app-root`, como no navegador. */
function domSemCasca(conteudoDaRaiz) {
  const retry = makeEl({ tagName: "BUTTON" });
  const main = makeEl({ tagName: "MAIN", id: "app-main", kids: { "[data-lazy-retry]": retry } });
  const root = makeEl({ id: "app-root", innerHTML: conteudoDaRaiz });
  const doc = installDom({ ids: { "app-main": main, "app-root": root } });
  const porId = doc.getElementById;
  doc.getElementById = (id) => (id === "app-main" && !root.innerHTML.includes('id="app-main"') ? null : porId(id));
  return { main, root, retry };
}

/** Documento com a casca já na tela. */
function domComCasca() {
  const main = makeEl({ tagName: "MAIN", id: "app-main" });
  installDom({ ids: { "app-main": main } });
  return main;
}

for (const [partida, raiz] of [["link direto", ""], ["Mesa", '<div class="dungeon-sanctum"><main id="dungeon-main"></main></div>']]) {
  for (const hash of ["#/perfil", "#/u/vox_abc", "#/h/ana"]) {
    test(`sem o módulo, ${hash} vindo de ${partida} mostra o aviso, e 'Tentar de novo' abre a tela`, async () => {
      const { main, root, retry } = domSemCasca(raiz);
      let falhar = true;
      const abertas = [];
      const abre = () => { abertas.push(hash); };
      const restore = router.profileView.useLoaderForTests(async () => (falhar ? semRede() : { showProfile: abre, showHandleLookup: abre }));
      try {
        const fim = await irPara(hash).then(() => "abriu", (erro) => `lançou: ${erro.message}`);
        assert.equal(fim, "abriu");
        assert.ok(root.innerHTML.includes('id="app-main"'), "a casca do app foi desenhada");
        assert.ok(!root.innerHTML.includes("dungeon-main"), "a pessoa não fica presa na Mesa");
        assert.match(main.innerHTML, /data-lazy-retry="1"[^>]*>Tentar de novo</);
        falhar = false;
        await retry.fire("click");
        await settle();
        assert.deepEqual(abertas, [hash]);
      } finally {
        restore();
      }
    });
  }
}

test("quem sai enquanto a casca do aviso é montada não a vê por cima da tela nova", async () => {
  const { root } = domSemCasca("");
  const { lazyModule } = await import("../client/js/app/lazy-module.js");
  let saiu = false;
  const abrindo = lazyModule(semRede).open(() => {}, () => { const antes = saiu; saiu = true; return antes; });
  await abrindo;
  assert.equal(root.innerHTML, "");
});

test("a transição de tela só começa com o módulo carregado (ela congela a página enquanto espera)", async () => {
  domComCasca();
  const ordem = [];
  globalThis.document.startViewTransition = (cb) => {
    ordem.push("transição");
    return { updateCallbackDone: Promise.resolve(cb()) };
  };
  const matchMedia = globalThis.matchMedia;
  globalThis.matchMedia = () => ({ matches: false });
  const carga = Promise.withResolvers();
  const restore = router.profileView.useLoaderForTests(() => carga.promise);
  try {
    const indo = irPara("#/perfil");
    await settle();
    assert.deepEqual(ordem, [], "esperando o módulo, nenhuma transição em curso");
    carga.resolve({ showProfile: () => { ordem.push("perfil"); } });
    await indo;
    assert.deepEqual(ordem, ["transição", "perfil"]);
  } finally {
    globalThis.matchMedia = matchMedia;
    restore();
  }
});

const TELAS = [
  ["#/voxpedia", "voxpediaView", "showVoxpedia"],
  ["#/ajuda/teste", "ajudaTesteView", "showAjudaTeste"],
  ["#/compose/topic", "composeView", "showComposeTopic"],
  ["#/compose/community", "composeView", "showComposeCommunity"],
];
for (const [hash, view, fn] of TELAS) {
  for (const caso of ["chega", "falha"]) {
    test(`${hash}: se o módulo ${caso} depois da saída, a tela nova fica como está`, async () => {
      const main = domComCasca();
      const carga = Promise.withResolvers();
      const desfazer = [
        router[view].useLoaderForTests(() => carga.promise),
        router.profileView.useLoaderForTests(async () => ({ showProfile: () => { main.innerHTML = "tela nova"; } })),
      ];
      try {
        const saindo = irPara(hash);
        await settle();
        await irPara("#/perfil");
        const titulo = globalThis.document.title;
        if (caso === "chega") carga.resolve({ [fn]: () => { main.innerHTML = "tela abandonada"; } });
        else carga.reject(new Error("sem rede"));
        await saindo;
        assert.equal(main.innerHTML, "tela nova");
        assert.equal(globalThis.document.title, titulo);
      } finally {
        desfazer.forEach((voltar) => voltar());
      }
    });
  }
}
