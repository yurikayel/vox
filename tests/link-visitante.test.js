/**
 * @file Link de votação ou de comunidade aberto por quem ainda não tem o item no aparelho: sem conta mostra o caminho
 * para entrar; com conta e item ainda não chegado mostra um aviso de espera e tenta de novo sozinho; item que não
 * existe mostra uma frase clara e o caminho de volta. Antes só aparecia "Proposta não encontrada" (ou uma comunidade
 * vazia com o código no título), o que parece quebrado e não diz o que fazer.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { installFakeDom, mount, click } from "./helpers/cov-t6-dom.mjs";
import * as css from "./helpers/css-contrato.js";

globalThis.fetch = async () => { throw new Error("offline"); };
const doc = installFakeDom();
mount(doc, '<div id="app-root"></div>');

const vote = await import("../client/js/app/screens-vote.js");
const community = await import("../client/js/app/screens-community.js");
const context = await import("../client/js/app/context.js");
const cache = await import("../client/js/cache-node.js");
const { CANTINA_STORAGE_KEY } = await import("../client/js/app/cantina-gate.js");

const main = () => doc.getElementById("app-main");
const html = () => main().innerHTML;
const text = () => main().textContent;
const entrar = () => localStorage.setItem(CANTINA_STORAGE_KEY, "true");
const sair = () => localStorage.removeItem(CANTINA_STORAGE_KEY);
const JARGAO = /gossip|sincroniz|\bsync\b|peer|n[óo]\b|hash|criptogr|ledger|offline-first|timeout|erro \d{3}/i;

/** Roda `fn` com o relógio adiantado em `ms`. */
async function comRelogioEm(ms, fn) {
  const real = Date.now;
  Date.now = () => real() + ms;
  try { return await fn(); } finally { Date.now = real; }
}

/** Roda `fn` guardando os temporizadores pedidos, para o teste disparar o de nova tentativa sem esperar. */
async function comTemporizadores(fn) {
  const real = globalThis.setTimeout;
  const pedidos = [];
  globalThis.setTimeout = (cb, ms) => { pedidos.push({ cb, ms }); return pedidos.length; };
  try { await fn(pedidos); } finally { globalThis.setTimeout = real; }
}

test("votação sem conta: diz como entrar e não mostra 'não encontrada'", async () => {
  sair();
  await vote.showProposal("c-fantasma", "p-fantasma-1");
  assert.match(text(), /entre na Vox/i);
  assert.ok(main().querySelector('[data-link-visitor="entry"]'), "botão para criar a conta");
  assert.ok(main().querySelector('[data-link-visitor="have"]'), "botão para quem já tem conta");
  assert.doesNotMatch(text(), /n[ãa]o encontrada/i);
  assert.doesNotMatch(text(), JARGAO);
});

test("votação com conta e item ainda não chegado: aviso de espera, sem 'não encontrada'", async () => {
  entrar();
  await vote.showProposal("c-fantasma", "p-fantasma-2");
  assert.match(text(), /Estamos buscando esta votação/);
  assert.match(text(), /tenta de novo sozinha/);
  assert.match(html(), /aria-busy="true"/);
  assert.doesNotMatch(text(), /n[ãa]o encontrada/i);
  assert.doesNotMatch(text(), JARGAO);
});

test("votação em espera: sozinha tenta de novo e, quando o item chega, mostra a votação", async () => {
  entrar();
  await comTemporizadores(async (pedidos) => {
    await vote.showProposal("c-chega", "p-chega");
    const retry = pedidos.find((p) => p.ms >= 1000 && p.ms <= 15000);
    assert.ok(retry, "pede uma nova tentativa em poucos segundos");
    await cache.saveLocalPost({
      id: "p-chega", type: "governance-proposal", communityId: "c-chega", title: "Reformar a quadra", body: "Pintar as linhas",
      author: "vx_autor", createdAt: Date.now() - 1000, ts: Date.now() - 1000, closesAt: Date.now() + 86400000, minQuorum: 1,
    });
    await retry.cb();
    await new Promise((r) => setImmediate(r));
  });
  assert.match(text(), /Reformar a quadra/);
});

test("votação que não chega depois de um tempo: frase clara, tentar de novo e caminho de volta", async () => {
  entrar();
  await vote.showProposal("c-sumiu", "p-sumiu");
  await comRelogioEm(60000, () => vote.showProposal("c-sumiu", "p-sumiu"));
  assert.match(text(), /Não achamos esta votação/);
  assert.match(text(), /link pode estar errado/);
  assert.ok(main().querySelector('[data-link-visitor="retry"]'), "botão de tentar de novo");
  assert.ok(main().querySelector('a[href="#/c/c-sumiu?tab=governance"]'), "volta para a comunidade");
  assert.doesNotMatch(text(), JARGAO);
});

test("comunidade desconhecida sem conta: caminho para entrar, não uma página vazia com o código", async () => {
  sair();
  await community.showCommunity("comunidade-fantasma");
  assert.ok(main().querySelector('[data-link-visitor="entry"]'));
  assert.match(text(), /Para abrir esta comunidade, entre na Vox/);
});

test("comunidade desconhecida com conta: espera e depois diz que não achou, com volta para a lista", async () => {
  entrar();
  await community.showCommunity("comunidade-fantasma-2");
  assert.match(text(), /Estamos buscando esta comunidade/);
  await comRelogioEm(60000, () => community.showCommunity("comunidade-fantasma-2"));
  assert.match(text(), /Não achamos esta comunidade/);
  assert.ok(main().querySelector('a[href="#/communities"]'), "volta para a lista de comunidades");
  assert.ok(main().querySelector('[data-link-visitor="retry"]'));
});

test("tentar de novo recomeça a espera e refaz a tela", async () => {
  entrar();
  const chamadas = [];
  mount(doc, '<div id="caixa"></div>');
  const caixa = doc.getElementById("caixa");
  const opcoes = { what: "votação", key: "teste-retry", backHref: "#/", backLabel: "Voltar", probe: async () => false, onArrived: () => {}, openEntryAt: async () => true };
  context.showLinkVisitorState(caixa, opcoes);
  await comRelogioEm(60000, async () => {
    context.showLinkVisitorState(caixa, { ...opcoes, onArrived: () => chamadas.push("chegou"), probe: async () => true });
    click(caixa.querySelector('[data-link-visitor="retry"]'));
    await new Promise((r) => setImmediate(r));
  });
  assert.deepEqual(chamadas, ["chegou"]);
});

test("os botões de entrada abrem a entrada na porta certa", async () => {
  sair();
  mount(doc, '<div id="caixa-entrada"></div>');
  const caixa = doc.getElementById("caixa-entrada");
  const portas = [];
  context.showLinkVisitorState(caixa, {
    what: "comunidade", key: "teste-entrada", backHref: "#/", backLabel: "Voltar", probe: async () => false, onArrived: () => {},
    openEntryAt: async (porta) => { portas.push(porta); return true; },
  });
  click(caixa.querySelector('[data-link-visitor="entry"]'));
  click(caixa.querySelector('[data-link-visitor="have"]'));
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(portas, ["entry", "have"]);
});

test("a frase de recuperação e a conta nunca vão para um link da tela", async () => {
  for (const conta of [sair, entrar]) {
    conta();
    await vote.showProposal("c-links", "p-links");
    await comRelogioEm(60000, () => vote.showProposal("c-links", "p-links"));
    const hrefs = [...html().matchAll(/href="([^"]*)"/g)].map((m) => m[1]);
    assert.ok(hrefs.length > 0, "a tela tem caminho de volta");
    for (const href of hrefs) {
      assert.match(href, /^#\/[A-Za-z0-9\-._~%/?=&]*$/, `só rota interna: ${href}`);
      assert.doesNotMatch(href, /frase|senha|recuper|phrase|seed|convite|token|vx_/i, `sem dado de conta: ${href}`);
    }
  }
});

test("sv-estados.css: botão e link do cartão têm 44 px e fonte de 16 px", () => {
  const folha = css.readCss("sv-estados.css");
  css.assertMinTarget(folha, ".sv-state-action", 44);
  css.assertMinTarget(folha, ".sv-state-link", 44);
  for (const seletor of [".sv-state-action", ".sv-state-link"]) {
    assert.match(css.ruleBody(folha, seletor), /font-size:\s*(1rem|16px)\s*;/, `${seletor} com fonte de 16 px`);
  }
});

const navegacao = await import("../client/js/app/navigation.js");
const metadados = await import("../client/js/app/community-metadata.js");

/** Roda `fn` com `location.hash` valendo `hash` (o ambiente de teste não tem `location`). */
async function comEndereco(hash, fn) {
  const tinha = Object.getOwnPropertyDescriptor(globalThis, "location");
  globalThis.location = { hash };
  try { return await fn(); } finally {
    if (tinha) Object.defineProperty(globalThis, "location", tinha); else delete globalThis.location;
  }
}

/** Faz a pessoa sair da tela: troca o endereço ou descarta o escopo da rota, e põe uma tela nova no lugar. */
function sairDaTela(modo, caixa, escopo) {
  if (modo === "endereço") globalThis.location.hash = "#/settings";
  else escopo.abort();
  caixa.innerHTML = "<p>tela nova</p>";
}

/** Abre o cartão de espera numa caixa nova e devolve o que o teste precisa para provocar a saída. */
function abrirEspera(key, probe, chegou) {
  entrar();
  mount(doc, '<div id="caixa-saida"></div>');
  const caixa = doc.getElementById("caixa-saida");
  const escopo = new AbortController();
  navegacao.setRouteScope({ signal: escopo.signal });
  context.showLinkVisitorState(caixa, {
    what: "votação", key, backHref: "#/", backLabel: "Voltar", probe, onArrived: () => chegou.push("chegou"), openEntryAt: async () => true,
  });
  return { caixa, escopo };
}

for (const modo of ["endereço", "rota"]) {
  test(`saiu da tela (${modo}) enquanto esperava: o temporizador não confere nem desenha nada`, async () => {
    await comEndereco("#/v/espera", () => comTemporizadores(async (pedidos) => {
      const chegou = [];
      let conferencias = 0;
      const { caixa, escopo } = abrirEspera(`t-espera-${modo}`, async () => { conferencias += 1; return true; }, chegou);
      const retry = pedidos.find((p) => p.ms >= 1000 && p.ms <= 15000);
      assert.ok(retry, "a espera pediu uma nova tentativa");
      sairDaTela(modo, caixa, escopo);
      await retry.cb();
      assert.equal(conferencias, 0, "não conferiu o item de uma tela que a pessoa já deixou");
      assert.deepEqual(chegou, []);
      assert.equal(caixa.textContent, "tela nova");
    }));
    navegacao.setRouteScope(null);
  });

  for (const achou of [true, false]) {
    test(`saiu da tela (${modo}) durante a conferência (${achou ? "item chegou" : "não chegou"}): nada é desenhado nem reagendado`, async () => {
      await comEndereco("#/v/conferencia", () => comTemporizadores(async (pedidos) => {
        const chegou = [];
        let liberar;
        const lenta = new Promise((r) => { liberar = r; });
        const { caixa, escopo } = abrirEspera(`t-conf-${modo}-${achou}`, () => lenta, chegou);
        const retry = pedidos.find((p) => p.ms >= 1000 && p.ms <= 15000);
        const pedidosAntes = pedidos.length;
        const andamento = retry.cb(); // a conferência está no ar
        sairDaTela(modo, caixa, escopo);
        liberar(achou);
        await andamento;
        assert.deepEqual(chegou, [], "não refez a votação por cima da tela nova");
        assert.equal(caixa.textContent, "tela nova", "não redesenhou o cartão por cima da tela nova");
        assert.equal(pedidos.length, pedidosAntes, "não reagendou a espera com o endereço da tela nova");
      }));
      navegacao.setRouteScope(null);
    });
  }
}

test("tentar de novo: quem sai da tela antes da resposta não vê a tela nova trocada", async () => {
  await comEndereco("#/v/retry", async () => {
    const chegou = [];
    let liberar;
    const lenta = new Promise((r) => { liberar = r; });
    const { caixa, escopo } = abrirEspera("t-retry-saida", () => lenta, chegou);
    context.showLinkVisitorState(caixa, { what: "votação", key: "t-retry-saida", backHref: "#/", backLabel: "Voltar", probe: () => lenta, onArrived: () => chegou.push("chegou") });
    await comRelogioEm(60000, async () => {
      context.showLinkVisitorState(caixa, { what: "votação", key: "t-retry-saida", backHref: "#/", backLabel: "Voltar", probe: () => lenta, onArrived: () => chegou.push("chegou") });
      click(caixa.querySelector('[data-link-visitor="retry"]'));
      sairDaTela("rota", caixa, escopo);
      liberar(true);
      await new Promise((r) => setImmediate(r));
    });
    assert.deepEqual(chegou, []);
    assert.equal(caixa.textContent, "tela nova");
  });
  navegacao.setRouteScope(null);
});

test("quem sai e volta ao link recomeça a espera do zero; na mesma visita a espera continua", async () => {
  const visita1 = { signal: new AbortController().signal };
  const visita2 = { signal: new AbortController().signal };
  const t0 = 1_000_000;
  navegacao.setRouteScope(visita1);
  assert.equal(context.linkVisitorKind("t-visita", { entered: true, now: t0 }), "waiting");
  assert.equal(context.linkVisitorKind("t-visita", { entered: true, now: t0 + 60000 }), "missing", "na mesma visita o prazo vale");
  navegacao.setRouteScope(visita2);
  assert.equal(context.linkVisitorKind("t-visita", { entered: true, now: t0 + 61000 }), "waiting", "visita nova espera de novo");
  assert.equal(context.linkVisitorKind("t-visita", { entered: true, now: t0 + 62000 }), "waiting");
  navegacao.setRouteScope(null);
});

test("votação revisitada depois do prazo volta a mostrar a espera, não 'não achamos'", async () => {
  entrar();
  navegacao.setRouteScope({ signal: new AbortController().signal });
  await vote.showProposal("c-revisita", "p-revisita");
  await comRelogioEm(60000, () => vote.showProposal("c-revisita", "p-revisita"));
  assert.match(text(), /Não achamos esta votação/);
  navegacao.setRouteScope({ signal: new AbortController().signal });
  await comRelogioEm(61000, () => vote.showProposal("c-revisita", "p-revisita"));
  assert.match(text(), /Estamos buscando esta votação/);
  navegacao.setRouteScope(null);
});

test("comunidade desconhecida: quem saiu da rota durante a leitura não vê o cartão por cima da tela nova", async () => {
  entrar();
  const escopo = new AbortController();
  navegacao.setRouteScope({ signal: escopo.signal });
  main().innerHTML = "<p>tela nova</p>";
  const andamento = community.showCommunity("comunidade-aborta");
  escopo.abort();
  await andamento;
  assert.equal(main().textContent, "tela nova");
  navegacao.setRouteScope(null);
});

test("comunidade com cadastro neste aparelho não é 'desconhecida', mesmo sem nenhum post", async () => {
  await cache.saveLocalPost({ id: "c_c-cadastrada", type: "community", communityId: "c-cadastrada", title: "Horta", author: "vx_dona", ts: Date.now() });
  const meta = await metadados.resolveCommunityMetadata("c-cadastrada");
  assert.ok(!meta.unknown, "a comunidade cadastrada aqui é conhecida");
  assert.equal(meta.title, "Horta");
  assert.equal((await metadados.resolveCommunityMetadata("c-ninguem-conhece")).unknown, true);
});

test("comunidade só com adesão guardada e sem cadastro não cai em 'não achamos'", async () => {
  entrar();
  const base = { meta: { id: "c-so-adesao", unknown: true }, filteredTopics: [], localTopics: [] };
  assert.equal(await metadados.isUnknownCommunity("c-so-adesao", base), true, "sem nada guardado é desconhecida");
  await cache.saveLocalPost({ id: "m-so-adesao", type: "membership", communityId: "c-so-adesao", author: "vx_alguem", ts: Date.now() });
  assert.equal(await metadados.isUnknownCommunity("c-so-adesao", base), false, "com adesão guardada há o que mostrar");
  await community.showCommunity("c-so-adesao");
  assert.equal(main().querySelector("[data-link-visitor-kind]"), null, "não mostra o cartão de link sem item");
});
