/**
 * @file Vitrine de boas-vindas da Praça: aparece para visitante, some ao dispensar (e fica dispensada), não aparece com
 * conta nem fora de "Para você", cada porta chama o fluxo existente e nada bloqueia a leitura.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { bindVitrine, prepareHomeVitrine } from "../client/js/app/home-vitrine.js";
import { readFileSync } from "node:fs";
import { renderFeed } from "../client/js/render/feed-chrome.js";
import { closeOAuthEnrich, renderOAuthEnrich, renderVitrineCenaHtml, showGenesisStep } from "../client/js/render/genesis-entry.js";
import {
  VITRINE_DISPENSADA_KEY,
  VITRINE_ID,
  dispensarVitrine,
  isVitrineDispensada,
  renderVitrineEntradaHtml,
} from "../client/js/render/vitrine-entrada.js";

/** Armazenamento mínimo; `broken` simula navegador que recusa gravar (cheio, modo privado). */
function makeStorage({ broken = false } = {}) {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => {
      if (broken) throw new Error("cheio");
      map.set(k, String(v));
    },
  };
}

/** Documento falso com o cartão e a barra de feeds. */
function makeDoc() {
  const state = { card: true, focused: 0, clickHandler: null };
  const card = { addEventListener: (t, fn) => { if (t === "click") state.clickHandler = fn; }, remove: () => { state.card = false; } };
  const doc = {
    getElementById: (id) => (id === VITRINE_ID && state.card ? card : null),
    querySelector: () => ({ focus: () => state.focused++ }),
  };
  return { doc, state };
}

const click = (state, action) => state.clickHandler({ target: { closest: () => ({ dataset: { vitrine: action } }) } });

test("vitrine - o cartão tem uma frase, as 3 portas e o atalho, sem emoji nem rede externa", () => {
  const html = renderVitrineEntradaHtml();
  for (const label of ["Criar conta", "Já tenho conta", "Continuar sem conta"]) assert.ok(html.includes(label), label);
  assert.match(html, /aria-labelledby="vitrine-entrada-titulo"/);
  assert.match(html, /href="#\/dungeon"/);
  assert.doesNotMatch(html, /https?:\/\//);
  assert.doesNotMatch(html, /\p{Extended_Pictographic}/u);
  assert.match(html, /A Vox é/, "a Vox no feminino");
  assert.match(html, /<summary>O que isso significa\?<\/summary>/);
});

test("vitrine - aparece para visitante na aba Para você", async () => {
  const v = await prepareHomeVitrine({ activeFeed: "for-you", storage: makeStorage(), hooks: { hasEntered: () => false, openEntryAt: () => true } });
  assert.ok(v?.html.includes(VITRINE_ID));
});

test("vitrine - não aparece com conta, em outra aba nem depois de dispensada; falha vira sem cartão", async () => {
  const hooks = (entered) => ({ hasEntered: () => entered, openEntryAt: () => true });
  assert.equal(await prepareHomeVitrine({ storage: makeStorage(), hooks: hooks(true) }), null, "com conta");
  assert.equal(await prepareHomeVitrine({ activeFeed: "civic", storage: makeStorage(), hooks: hooks(false) }), null, "outra aba");
  const dispensada = makeStorage();
  dispensarVitrine(dispensada);
  assert.equal(await prepareHomeVitrine({ storage: dispensada, hooks: hooks(false) }), null, "dispensada");
  const quebrado = { hasEntered() { throw new Error("falhou"); }, openEntryAt: () => true };
  assert.equal(await prepareHomeVitrine({ storage: makeStorage(), hooks: quebrado }), null, "falha");
});

test("vitrine - Continuar sem conta só dispensa: grava a marca, tira o cartão, devolve o foco e não abre entrada", () => {
  const storage = makeStorage();
  const { doc, state } = makeDoc();
  let opened = 0;
  bindVitrine(doc, { storage, openEntryAt: () => Boolean(++opened) });
  click(state, "continuar");
  assert.equal(opened, 0);
  assert.equal(state.card, false);
  assert.equal(state.focused, 1);
  assert.equal(storage.getItem(VITRINE_DISPENSADA_KEY), "1");
  assert.equal(isVitrineDispensada(storage), true);
});

test("vitrine - sem poder gravar, o cartão ainda some da tela e nada quebra", () => {
  const storage = makeStorage({ broken: true });
  const { doc, state } = makeDoc();
  bindVitrine(doc, { storage, openEntryAt: () => true });
  click(state, "continuar");
  assert.equal(state.card, false);
  assert.equal(isVitrineDispensada(storage), false);
});

test("vitrine - Criar conta e Já tenho conta abrem a entrada existente na porta certa; sem o painel, #/sync", () => {
  const hadLocation = Object.hasOwn(globalThis, "location");
  const realLocation = globalThis.location;
  globalThis.location = { hash: "" };
  try {
    const steps = [];
    const { doc, state } = makeDoc();
    let abre = true;
    bindVitrine(doc, { storage: makeStorage(), openEntryAt: (step) => { steps.push(step); return abre; } });
    click(state, "criar");
    click(state, "tenho");
    assert.deepEqual(steps, ["entry", "have"]);
    assert.equal(globalThis.location.hash, "", "com o painel aberto não muda de rota");
    assert.equal(state.card, true, "abrir a entrada não dispensa o cartão");
    abre = false;
    click(state, "tenho");
    assert.equal(globalThis.location.hash, "#/sync");
  } finally {
    if (hadLocation) globalThis.location = realLocation;
    else delete globalThis.location;
  }
});

test("vitrine - a cena é só CSS, escondida do leitor de tela, e a animação respeita prefers-reduced-motion", () => {
  const cena = renderVitrineCenaHtml();
  assert.match(cena, /aria-hidden="true"/);
  assert.doesNotMatch(cena, /<img|url\(|src=/);
  assert.equal((cena.match(/vitrine-cena__sol /g) || []).length, 2, "dois sóis");
  const sheet = readFileSync(new URL("../client/css/style.css", import.meta.url), "utf8");
  const css = sheet.slice(sheet.indexOf("/* Cena da vitrine"), sheet.indexOf("Sistema de UI compartilhado"));
  assert.ok(css.includes(".vitrine-cena__sol--menor") && css.includes("@keyframes vitrine-sol-brilho"), "a cena está em style.css");
  assert.doesNotMatch(css, /url\(|@import|@font-face/, "sem imagem nem fonte externa");
  const semMedia = css.replace(/@media \(prefers-reduced-motion: no-preference\) \{[\s\S]*?\n\}\n/g, "");
  assert.doesNotMatch(semMedia, /animation:\s*vitrine-/, "a animação dos sóis só existe dentro de prefers-reduced-motion: no-preference");
});

test("entrada - as 3 portas ficam acima do formulário, marcam o passo aberto e somem no pacto", () => {
  const c = { innerHTML: "" };
  renderOAuthEnrich(c);
  const html = c.innerHTML;
  assert.ok(html.indexOf("genesis-portas") < html.indexOf('data-genesis-step="entry"'), "portas antes dos passos");
  for (const label of ["Criar conta", "Já tenho conta", "Continuar sem conta"]) assert.ok(html.includes(`>${label}</button>`), label);
  assert.match(html, /id="btn-genesis-continuar"/);
  assert.equal((html.match(/data-genesis-go="have"/g) || []).length, 1, "uma só porta para Já tenho conta");
  assert.ok(html.includes("vitrine-cena"), "a cena abre o cabeçalho");
  assert.match(html, /<p class="genesis-brand-name">Vox<\/p>/, "marca sem slogan no cabeçalho");

  const btn = (go) => ({ dataset: { genesisGo: go }, attrs: {}, setAttribute(k, v) { this.attrs[k] = v; } });
  const doors = [btn("entry"), btn("have")];
  const portas = { hidden: false, querySelectorAll: () => doors };
  const root = { querySelectorAll: () => ["entry", "have", "pact"].map((k) => ({ dataset: { genesisStep: k }, hidden: false, querySelector: () => null })), querySelector: () => portas };
  showGenesisStep(root, "have");
  assert.deepEqual(doors.map((d) => d.attrs["aria-pressed"]), ["false", "true"]);
  assert.equal(portas.hidden, false);
  showGenesisStep(root, "pact");
  assert.equal(portas.hidden, true, "no pacto a escolha já foi feita");
});

test("entrada - Esc no passo inicial sai sem conta (Continuar sem conta), sem pular para o pacto", () => {
  const prevDoc = globalThis.document;
  const keyListeners = [];
  globalThis.document = { activeElement: null, addEventListener: (t, fn) => { if (t === "keydown") keyListeners.push(fn); }, removeEventListener() {} };
  try {
    const clicks = [];
    const container = {
      innerHTML: "",
      contains: () => false,
      querySelectorAll: () => [],
      querySelector: (sel) => (sel.startsWith("#btn-") ? { click: () => clicks.push(sel) } : null),
    };
    renderOAuthEnrich(container);
    assert.equal(keyListeners.length, 1, "Esc tratado pela entrada");
    keyListeners[0]({ key: "Escape", preventDefault() {} });
    assert.deepEqual(clicks, ["#btn-genesis-continuar"]);
    closeOAuthEnrich(container);
  } finally {
    globalThis.document = prevDoc;
  }
});

test("vitrine - a Praça desenha o cartão no topo, antes de tudo, e sem ele quando não vem", () => {
  const main = { innerHTML: "" };
  renderFeed(main, [], { activeFeed: "for-you", vitrineHtml: renderVitrineEntradaHtml() });
  assert.ok(main.innerHTML.indexOf(VITRINE_ID) > 0);
  assert.ok(main.innerHTML.indexOf(VITRINE_ID) < main.innerHTML.indexOf("feed-composer-section"), "antes do compositor");
  const sem = { innerHTML: "" };
  renderFeed(sem, [], { activeFeed: "for-you" });
  assert.ok(!sem.innerHTML.includes(VITRINE_ID));
});

test("vitrine - não bloqueia: leitura e link direto não passam por ela (rotas read-first intactas)", async () => {
  const { isReadFirstRoute } = await import("../client/js/app/read-first.js");
  for (const r of ["home", "topic", "community", "proposal", "sync"]) assert.ok(isReadFirstRoute(r), r);
  assert.doesNotMatch(renderVitrineEntradaHtml(), /modal|overlay|aria-modal/);
});
