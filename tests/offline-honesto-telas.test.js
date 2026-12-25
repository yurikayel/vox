/**
 * @file Telas sem internet ou com o servidor mudo. Sobre, avisos da comunidade e novo aviso mostram o cartão com "Tentar de
 * novo" (antes: tela em branco, e a falha ficava guardada). A comunidade abre com o que há no aparelho, sem esperar o
 * servidor, e recebe o que ele mandar depois.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { FakeElement, installFakeDom, mount, click } from "./helpers/cov-t6-dom.mjs";
import { contaNova } from "./helpers/conta-entrou.js";
import { waitUntil } from "./helpers/wait-until.js";
import { edge } from "./helpers/cov-t7-gateway-fetch.mjs";
import { unrefLongTimers } from "./helpers/cov-t5-dom.mjs";

unrefLongTimers();
const repete = globalThis.setInterval;
globalThis.setInterval = (...args) => { // o ciclo da memória central não segura o fim do teste
  const relogio = repete(...args);
  relogio.unref?.();
  return relogio;
};

const doc = installFakeDom();
globalThis.Event = class { constructor(type) { this.type = type; } }; // o DOM falso preenche `target`, que no Event do Node é só leitura
mount(doc, '<div id="app-root"></div>');

/** Servidor de teste: `mudo` nunca responde; `libera()` responde com os posts dados. */
const servidor = { espera: [], posts: null, moderacao: [], comunidades: [], adesoes: [], fora: false };
const json = (data) => ({ ok: true, status: 200, headers: { get: () => "application/json" }, json: async () => data, text: async () => JSON.stringify(data) });
const LISTAS = [[/ListTopics/, "posts"], [/ListModActions/, "moderacao"], [/ListCommunities/, "comunidades"], [/membership/i, "adesoes"]];
const resposta = (query) => json({ data: { transactions: { edges: servidor[LISTAS.find(([nome]) => nome.test(query))?.[1]] || [] } } });
globalThis.fetch = async (url, init) => {
  if (String(url).includes("gateways.json")) return json({ gateways: [{ label: "teste", graphql: "https://servidor.example/graphql" }] });
  if (servidor.fora) throw new TypeError("Failed to fetch");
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
const moderacao = await import("../client/js/moderation.js");
const sincronia = await import("../client/js/app/init-network-sync.js");
const escrita = await import("../client/js/render/feed-comments.js");
rotas.wireRoute();
sincronia.bindGossipSubscriptions();
Object.defineProperty(FakeElement.prototype, "defaultValue", { get() { return this.getAttribute("value") ?? ""; } });
Object.defineProperty(FakeElement.prototype, "defaultChecked", { get() { return this.hasAttribute("checked"); } });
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
  await assentaCom("horta");
}
async function assentaCom(id) {
  for (let volta = 0; volta < 5; volta += 1) await dados.loadCommunityMetaAndTopics(id, "vx_eu");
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

/** Abre a comunidade com o servidor mudo, numa aba. */
async function abreMuda(id, aba = "posts") {
  emudece();
  globalThis.location.hash = `#/c/${id}?tab=${aba}`;
  await comunidade.showCommunity(id, aba);
}
const topico = (id, titulo, comunidadeId = "horta") => edge(id, { Title: titulo, "Community-Id": comunidadeId });

test("trocar de publicações para governança abre a aba, com o servidor mudo e com ele respondendo", async () => {
  await abreMuda("horta");
  globalThis.location.hash = "#/c/horta?tab=governance";
  await comunidade.showCommunity("horta", "governance");
  const painel = () => main().querySelector("#comm-panel-governance");
  assert.ok(painel() && !painel().hasAttribute("hidden"), "a aba pedida aparece");
  libera([topico("delonge", "Mutirão de longe")]);
  await assenta();
  assert.ok(!painel().hasAttribute("hidden"), "e continua depois da resposta");
});

for (const [estado, comFoco] of [["com o foco no campo", true], ["com o texto escrito e o foco fora", false]]) {
  test(`resposta do servidor com a convocação em escrita, ${estado}: o campo fica, e a novidade entra depois do envio`, async () => {
    await abreMuda("horta", "governance");
    const lugar = main().querySelector("#comm-panel-governance");
    lugar.insertAdjacentHTML("beforeend", '<form data-assembly-form="publish"><input id="assembly-title"></form>');
    const campo = main().querySelector("#assembly-title");
    campo.value = "Reunião da quadra";
    if (comFoco) campo.focus();
    else doc.activeElement = doc.body;
    libera([topico("delonge", "Mutirão de longe"), topico(`novo-${comFoco}`, `Chegou agora ${comFoco}`)]);
    await assenta();
    assert.ok(main().querySelector("#assembly-title") === campo, "o campo em uso não é trocado");
    assert.equal(campo.value, "Reunião da quadra");
    campo.value = "";
    doc.activeElement = doc.body;
    escrita.writingMayEnd();
    assert.ok(await waitUntil(() => !main().querySelector("#assembly-title"), 3000), "a tela se atualiza quando a pessoa termina");
  });
}

test("o texto da assembleia não prende a troca de aba", async () => {
  await abreMuda("horta", "governance");
  main().querySelector("#comm-panel-governance").insertAdjacentHTML("beforeend", '<form data-assembly-form="publish"><input id="assembly-title"></form>');
  main().querySelector("#assembly-title").value = "em escrita";
  globalThis.location.hash = "#/c/horta";
  await comunidade.showCommunity("horta", "posts");
  assert.ok(!main().querySelector("#comm-panel-posts").hasAttribute("hidden"));
});

test("o servidor respondeu e depois caiu: publicações, moderação e adesão ficam como estavam", async () => {
  await contaNova();
  const eu = await (await import("../client/js/identity/index.js")).getRouteId();
  await cache.saveLocalPost({ id: "c_quadra", type: "community", communityId: "quadra", title: "Quadra", author: "vx_dona", ts: 1 });
  servidor.comunidades = [edge("tx-quadra", { "Community-Id": "quadra", Title: "Quadra" }, "vx_dona")];
  servidor.moderacao = [edge("m1", { Action: "hide", Target: "ruim", "Community-Id": "quadra" }, "vx_dona")];
  servidor.adesoes = [edge("a1", { "Community-Id": "quadra" }, eu)];
  const posts = [topico("bom", "Post bom", "quadra"), topico("ruim", "Post oculto", "quadra")];
  await abreMuda("quadra");
  libera(posts);
  await aparece(/Post bom/);
  assert.equal(await comunidade.checkCommunityMembership("quadra", eu), true);
  servidor.fora = true;
  try {
    const depois = await dados.loadCommunityMetaAndTopics("quadra", eu);
    assert.deepEqual(depois.filteredTopics.map((t) => t.id), ["bom"], "a consulta que falha não esvazia nem desoculta");
    assert.equal(await comunidade.checkCommunityMembership("quadra", eu), true, "a adesão que só o servidor tem continua valendo");
    await comunidade.showCommunity("quadra", "posts");
    await assentaCom("quadra");
    assert.match(main().textContent, /Post bom/);
    assert.doesNotMatch(main().textContent, /Post oculto/);
  } finally {
    servidor.fora = false;
    Object.assign(servidor, { moderacao: [], comunidades: [], adesoes: [] });
  }
});

test("moderação guardada: noutra visita, o post ocultado só no servidor não aparece enquanto ele não responde", async () => {
  const guardadas = JSON.parse(localStorage.getItem("vox-community-answers-v1") || "[]");
  assert.ok(guardadas.some(([chave]) => chave.includes("modActions") && chave.includes("quadra")), "a moderação recebida ficou no aparelho");
  const outraVisita = await import("../client/js/graphql.js?outra-visita");
  assert.deepEqual((await outraVisita.fetchModActions("quadra", { localOnly: true })).map((a) => [a.action, a.target, a.owner]), [["hide", "ruim", "vx_dona"]]);
  assert.equal((await outraVisita.fetchCommunities({ localOnly: true })).items[0].id, "quadra", "com quem pode moderar");
});

test("conta bloqueada: o que ela publicou não aparece na comunidade, do aparelho ou do servidor", async (t) => {
  t.after(() => moderacao.unblockUser("vx_bloqueada"));
  await cache.saveLocalPost(post("dela-aqui", { author: "vx_bloqueada", title: "Dela, guardado aqui" }));
  await abreMuda("horta");
  assert.match(main().textContent, /Dela, guardado aqui/);
  moderacao.blockUser("vx_bloqueada");
  await abreMuda("horta");
  assert.doesNotMatch(main().textContent, /Dela, guardado aqui/);
  libera([edge("dela-la", { Title: "Dela, no servidor", "Community-Id": "horta" }, "vx_bloqueada"), topico("vizinha", "Da vizinha")]);
  await aparece(/Da vizinha/);
  assert.doesNotMatch(main().textContent, /Dela/);
});

const campoDaConvocacao = '<form data-assembly-form="publish"><input id="assembly-title"></form>';

test("troca de conta na mesma página: o texto da conta nova também segura o redesenho", async () => {
  const contas = await import("../client/js/identity/index.js");
  await cache.saveLocalPost({ id: "c_largo", type: "community", communityId: "largo", title: "Largo", author: "vx_dona", ts: 1 });
  await abreMuda("largo", "governance");
  const pagina = main().querySelector(".community-vox-page");
  await contas.createAdditionalAccount({ displayName: "Outra" });
  await comunidade.showCommunity("largo", "governance");
  assert.ok(main().querySelector(".community-vox-page") === pagina, "as duas contas têm o mesmo papel: a página é a mesma");
  assert.equal(pagina.voxAccount, await contas.getRouteId(), "o que se escreve agora é da conta nova");
  main().querySelector("#comm-panel-governance").insertAdjacentHTML("beforeend", campoDaConvocacao);
  const campo = main().querySelector("#assembly-title");
  campo.value = "Da conta nova";
  campo.focus();
  await comunidade.showCommunity("largo", "governance");
  assert.ok(main().querySelector("#assembly-title") === campo, "o campo em uso não é trocado");
  campo.value = "";
  doc.activeElement = doc.body;
});

/** Põe no aparelho uma comunidade sem cadastro, com um post à vista e outro com ação de ocultar assinada por `autor`. */
async function comunidadeSemCadastro(id, autor) {
  await cache.saveLocalPost(post(`${id}-bom`, { communityId: id }));
  await cache.saveLocalPost(post(`${id}-ruim`, { communityId: id }));
  await cache.saveLocalPost({ id: `${id}-m`, type: "mod-action", communityId: id, action: "hide", target: `${id}-ruim`, author: autor, ts: 5 });
}
const naTela = () => main().querySelectorAll(".community-topic-row").map((linha) => linha.dataset.id ?? linha.getAttribute("data-id"));

test("dono desconhecido e ocultação no aparelho: o post espera o servidor decidir, e o resto aparece", async (t) => {
  t.after(() => Object.assign(servidor, { comunidades: [], fora: false }));
  await comunidadeSemCadastro("beco", "vx_dona");
  await abreMuda("beco");
  assert.deepEqual(naTela(), ["beco-bom"], "servidor mudo: só o resto");
  servidor.fora = true;
  await assentaCom("beco");
  assert.deepEqual((await dados.loadCommunityMetaAndTopics("beco", "vx_eu")).filteredTopics.map((p) => p.id), ["beco-bom"], "sem servidor algum: o resto aparece, e o post continua à espera");
  servidor.fora = false;
  servidor.comunidades = [edge("tx-beco", { "Community-Id": "beco", Title: "Beco" }, "vx_dona")];
  libera([]);
  assert.deepEqual((await dados.loadCommunityMetaAndTopics("beco", "vx_eu")).filteredTopics.map((p) => p.id), ["beco-bom"], "o dono ocultou: some de vez");
  assert.deepEqual((await dados.loadCommunityMetaAndTopics("beco", "vx_eu", { localOnly: true })).meta.owner, "vx_dona", "o dono recebido fica no aparelho");
});

test("dono desconhecido: se o servidor diz que quem ocultou não modera, o post aparece", async (t) => {
  t.after(() => { servidor.comunidades = []; });
  await comunidadeSemCadastro("viela", "vx_estranha");
  await abreMuda("viela");
  assert.deepEqual(naTela(), ["viela-bom"]);
  servidor.comunidades = [edge("tx-viela", { "Community-Id": "viela", Title: "Viela" }, "vx_dona")];
  libera([]);
  await aparece(/viela-ruim/);
});

test("dono desconhecido: ocultação já desfeita pela mesma pessoa não segura o post", async () => {
  await comunidadeSemCadastro("patio", "vx_dona");
  await cache.saveLocalPost({ id: "patio-m2", type: "mod-action", communityId: "patio", action: "unhide", target: "patio-ruim", author: "vx_dona", ts: 6 });
  await abreMuda("patio");
  assert.equal(naTela().length, 2);
});

test("resposta do servidor com a lista aberta mais adiante: as linhas abertas continuam abertas", async () => {
  await cache.saveLocalPost({ id: "c_avenida", type: "community", communityId: "avenida", title: "Avenida", author: "vx_dona", ts: 1 });
  for (let i = 0; i < 50; i += 1) await cache.saveLocalPost(post(`av-${i}`, { communityId: "avenida", ts: 1000 + i }));
  await abreMuda("avenida");
  assert.equal(naTela().length, 20);
  click(main().querySelector(".btn-load-more-topics"));
  assert.equal(naTela().length, 40);
  libera([topico("av-longe", "Chegou de longe", "avenida")]);
  assert.ok(await waitUntil(() => main().querySelector(".community-vox-page").textContent.includes("(11 restantes)"), 3000), "a novidade entrou");
  assert.equal(naTela().length, 40);
});

for (const [nome, id] of [["fórum oficial", "vox"], ["comunidade de demonstração", "demo-feira-local"]]) {
  test(`${nome}: ocultar e banir assinados por conta estranha não valem, com o servidor mudo ou fora`, async (t) => {
    t.after(() => { servidor.fora = false; });
    await comunidadeSemCadastro(id, "vx_estranha");
    await cache.saveLocalPost(post(`${id}-banida`, { communityId: id, author: "vx_vizinha", owner: "vx_vizinha" }));
    await cache.saveLocalPost({ id: `${id}-b`, type: "mod-action", communityId: id, action: "ban", target: "vx_vizinha", author: "vx_estranha", ts: 6 });
    libera([]); // o servidor responde, e a lista dele não traz a comunidade
    await dados.loadCommunityMetaAndTopics(id, "vx_eu");
    const confere = async (quando, options) => {
      const { meta, filteredTopics } = await dados.loadCommunityMetaAndTopics(id, "vx_eu", options);
      const vistos = filteredTopics.map((p) => p.id);
      for (const visto of [`${id}-bom`, `${id}-ruim`, `${id}-banida`]) assert.ok(vistos.includes(visto), `${visto} aparece ${quando}`);
      assert.ok(meta.owner, `o dono fixo fica ${quando}`);
    };
    await confere("com o servidor mudo", { localOnly: true });
    servidor.fora = true;
    await confere("sem servidor", {});
    servidor.fora = false;
    await cache.saveLocalPost({ id: `${id}-dono`, type: "mod-action", communityId: id, action: "hide", target: `${id}-ruim`, author: id === "vox" ? "vx_voxbrasil_welcome" : "vx_vox_welcome", ts: 9 });
    const { filteredTopics } = await dados.loadCommunityMetaAndTopics(id, "vx_eu", { localOnly: true });
    assert.ok(!filteredTopics.some((p) => p.id === `${id}-ruim`), "o que o dono fixo oculta sai");
  });
}
