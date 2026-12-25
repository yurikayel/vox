/**
 * @file Telas sem internet ou com o servidor mudo. Sobre, avisos da comunidade e novo aviso mostram o cartão com "Tentar de
 * novo" (antes: tela em branco, e a falha ficava guardada). A comunidade abre com o que há no aparelho, sem esperar o
 * servidor, e recebe o que ele mandar depois.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { installFakeDom, mount, click } from "./helpers/cov-t6-dom.mjs";
import { contaNova } from "./helpers/conta-entrou.js";
import { waitUntil } from "./helpers/wait-until.js";
import { edge } from "./helpers/cov-t7-gateway-fetch.mjs";

const doc = installFakeDom();
globalThis.Event = class { constructor(type) { this.type = type; } }; // o DOM falso preenche `target`, que no Event do Node é só leitura
mount(doc, '<div id="app-root"></div>');

/** Servidor de teste: `mudo` nunca responde; `libera()` responde com os posts dados. */
const servidor = { espera: [], posts: null };
const json = (data) => ({ ok: true, status: 200, headers: { get: () => "application/json" }, json: async () => data, text: async () => JSON.stringify(data) });
const resposta = (query) => json({ data: { transactions: { edges: /ListTopics/.test(query) ? servidor.posts : [] } } });
globalThis.fetch = async (url, init) => {
  if (String(url).includes("gateways.json")) return json({ gateways: [{ label: "teste", graphql: "https://servidor.example/graphql" }] });
  const { query } = JSON.parse(init.body);
  if (servidor.posts) return resposta(query);
  return new Promise((resolve) => { servidor.espera.push(() => resolve(resposta(query))); });
};
function libera(posts) {
  servidor.posts = posts;
  for (const responde of servidor.espera.splice(0)) responde();
}
function emudece() {
  servidor.posts = null;
  servidor.espera = [];
}

const rotas = await import("../client/js/app/route.js");
const comunidade = await import("../client/js/app/screens-community.js");
const dados = await import("../client/js/app/community-data.js");
const cache = await import("../client/js/cache-node.js");
rotas.wireRoute();
const main = () => doc.getElementById("app-main");

/** Vai para o endereço e aplica a rota. */
async function abre(hash) {
  globalThis.location.hash = hash;
  await rotas.routeImpl();
}

/** `true` se a promessa assenta sem o servidor responder. */
const semEsperar = async (promessa) => {
  let pronta = false;
  promessa.then(() => { pronta = true; });
  return waitUntil(() => pronta, 3000);
};

/** Repete a leitura que a resposta do servidor dispara: quando estas terminam, a que já estava em curso terminou. */
async function assenta() {
  for (let volta = 0; volta < 5; volta += 1) await dados.loadCommunityMetaAndTopics("horta", "vx_eu");
}

/** Espera o texto aparecer no miolo da tela; falha se não aparecer. */
async function aparece(texto) {
  assert.ok(await waitUntil(() => texto.test(main().textContent), 3000), `${texto} não apareceu; na tela: ${main().textContent.slice(0, 200)}`);
}

for (const [nome, hash, tela, modulo] of [
  ["Sobre", "#/sobre", "aboutView", { renderAboutPage: () => "<h2>Sobre a Vox</h2>" }],
  ["avisos da comunidade", "#/c/vox/avisos", "avisoView", { showAvisos: () => { main().innerHTML = "<h2>Avisos abertos</h2>"; } }],
  ["novo aviso", "#/compose/aviso?c=vox", "avisoView", { showComposeAviso: () => { main().innerHTML = "<h2>Novo aviso aberto</h2>"; } }],
]) {
  test(`${nome} sem internet: cartão com "Tentar de novo", e o botão abre a tela quando a internet volta`, async () => {
    await contaNova();
    assert.ok(rotas[tela], `route.js exporta ${tela} (lazyModule)`);
    let falhas = 1;
    const restaura = rotas[tela].useLoaderForTests(async () => {
      if (falhas-- > 0) throw new TypeError("Failed to fetch dynamically imported module");
      return modulo;
    });
    try {
      await abre(hash);
      assert.match(main().textContent, /precisa de conexão na primeira vez/);
      click(main().querySelector("[data-lazy-retry]"));
      await aparece(/Sobre a Vox|aberto/);
    } finally {
      restaura();
    }
  });
}

const post = (id, extra = {}) => ({ id, type: "topic", communityId: "horta", title: `Título ${id}`, body: `corpo ${id}`, author: "vx_dona", ts: Date.now(), ...extra });

test("comunidade com o servidor mudo: abre com os posts do aparelho, e o que o servidor manda entra depois", async () => {
  await contaNova();
  emudece();
  await cache.saveLocalPost({ id: "c_horta", type: "community", communityId: "horta", title: "Horta da rua", author: "vx_dona", ts: 1 });
  await cache.saveLocalPost(post("daqui"));
  globalThis.location.hash = "#/c/horta";
  assert.ok(await semEsperar(comunidade.showCommunity("horta")), "não espera o servidor");
  assert.match(main().textContent, /Horta da rua/);
  assert.match(main().textContent, /daqui/);
  libera([edge("delonge", { Title: "Mutirão de longe", "Community-Id": "horta" })]);
  await aparece(/Mutirão de longe/);
  assert.match(main().textContent, /daqui/, "o que já estava na tela fica");
  emudece();
  assert.ok(await semEsperar(comunidade.showCommunity("horta", "posts")));
  assert.match(main().textContent, /Mutirão de longe/, "voltar à aba não perde o que o servidor já mandou");
});

test("resposta do servidor sem novidade: não redesenha o que a pessoa lê", async () => {
  const pagina = main().querySelector(".community-vox-page");
  const cartao = main().querySelector("#community-tab-content").children[0];
  libera([edge("delonge", { Title: "Mutirão de longe", "Community-Id": "horta" })]);
  await assenta();
  assert.ok(main().querySelector(".community-vox-page") === pagina, "o elemento na tela é o mesmo");
  assert.ok(main().querySelector("#community-tab-content").children[0] === cartao, "o elemento na tela é o mesmo");
});

test("resposta do servidor com a pessoa digitando na busca: o campo fica, e a novidade entra depois que ela sai dele", async () => {
  emudece();
  globalThis.location.hash = "#/c/horta";
  await comunidade.showCommunity("horta", "posts");
  const busca = main().querySelector("#input-comm-topic-search");
  busca.value = "novo";
  busca.focus();
  assert.ok(doc.activeElement === busca);
  libera([edge("delonge", { Title: "Mutirão de longe", "Community-Id": "horta" }), edge("novo", { Title: "Aviso novo", "Community-Id": "horta" })]);
  assert.ok(await waitUntil(() => busca.listeners.some((l) => l.type === "blur")), "a novidade espera a pessoa sair do campo");
  assert.ok(main().querySelector("#input-comm-topic-search") === busca, "o campo em uso não é trocado");
  assert.doesNotMatch(main().textContent, /Aviso novo/);
  main().focus();
  busca.dispatchEvent({ type: "blur" });
  await aparece(/Aviso novo/);
  assert.equal(main().querySelector("#input-comm-topic-search").value, "novo", "a busca digitada fica");
});

test("resposta atrasada: quem já foi para outra aba ou outra tela não vê a página voltar", async () => {
  emudece();
  await comunidade.showCommunity("horta", "posts");
  globalThis.location.hash = "#/sobre";
  main().innerHTML = "<p>outra tela</p>";
  libera([edge("atrasado", { Title: "Post atrasado", "Community-Id": "horta" })]);
  await assenta();
  assert.equal(main().textContent, "outra tela");
});

test("comunidade que só o servidor conhece: mostra a busca já e abre quando a resposta chega", async () => {
  emudece();
  globalThis.location.hash = "#/c/so-la";
  assert.ok(await semEsperar(comunidade.showCommunity("so-la")), "não espera o servidor");
  assert.match(main().textContent, /Estamos buscando esta comunidade/);
  libera([edge("de-la", { Title: "Post de lá", "Community-Id": "so-la" })]);
  await aparece(/Post de lá/);
});
