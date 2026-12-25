/**
 * @file Recarregar a ficha: o endereço que a v7.181 deixou na barra abre a ficha que a pessoa via, e não a de exemplo; e a
 * marca da sala aberta na aba só vale para recarregar a aba que conduz aquela campanha.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { parseRoute } from "../client/js/app/route-parse.js";
import { ACTION_HANDLERS } from "../client/js/dungeon/dungeon-controller-actions.js";
import { renderDungeonView, wireDungeonView } from "../client/js/dungeon/dungeon-controller.js";
import { createDungeonSessionState } from "../client/js/dungeon/dungeon-state.js";
import { hostTabCampaign, hydrateStateFromCampaign } from "../client/js/dungeon/dungeon-sync-bridge.js";
import { finishQuick } from "../client/js/dungeon/sheet-wizard.js";
import { createCampaign, ensureSheetMeta } from "../client/js/dungeon/vtt-schema.js";
import { createMemoryVttBackend, createVttStore } from "../client/js/dungeon/vtt-store.js";
import { duasCampanhasComAHospedada } from "./helpers/mesa-duas-campanhas.js";
import { waitUntil } from "./helpers/wait-until.js";

/** Disco gravado pelo código da v7.181: campanha nova, Nina criada nela, e o endereço que ficou na barra. */
const V7181 = JSON.parse(fs.readFileSync(new URL("./fixtures/mesa-v7181-nina.json", import.meta.url), "utf8"));
const titulo = (html) => /<h1[^>]*>([^<]*)<\/h1>/.exec(html)?.[1];
const novaSessao = () => createDungeonSessionState({ campaignId: "", syncPeer: null });

/** Aba nova: memória vazia (ou copiada de outra, como faz "Duplicar aba"). */
function novaAba(copia) {
  const dados = new Map(copia);
  globalThis.sessionStorage = { getItem: (k) => dados.get(k) ?? null, setItem: (k, v) => { dados.set(k, String(v)); }, removeItem: (k) => { dados.delete(k); } };
  return dados;
}

async function discoDaV7181() {
  const backend = createMemoryVttBackend();
  for (const [tabela, linhas] of Object.entries(V7181.tabelas)) for (const linha of linhas) await backend.put(tabela, linha);
  return createVttStore(backend);
}

/** Página carregada no endereço: `tipo` é o da navegação (`reload`, `navigate` ou `back_forward`). */
async function carrega(t, hash, opts, tipo = "reload") {
  const guarda = { location: globalThis.location, history: globalThis.history };
  globalThis.location = { hash, pathname: "/", search: "" };
  globalThis.history = { state: null, replaceState: (_s, _t, url) => { globalThis.location.hash = url.slice(url.indexOf("#")); } };
  t.mock.method(globalThis.performance, "getEntriesByType", (nome) => (nome === "navigation" ? [{ type: tipo }] : []));
  const state = novaSessao();
  const host = { dataset: {}, isConnected: true, addEventListener() {}, querySelector: () => null, querySelectorAll: () => [], ownerDocument: { querySelector: () => null } };
  const tela = { ...parseRoute(), state, ...opts };
  host.innerHTML = renderDungeonView(tela);
  const sai = wireDungeonView(host, tela);
  assert.ok(await waitUntil(() => state.campaignDoc && (tela.screen !== "ficha" || titulo(host.innerHTML) === state.sheet.name), 1500), "a tela assentou");
  const barra = globalThis.location.hash;
  sai();
  state.syncPeer?.close?.();
  Object.assign(globalThis, guarda);
  return { state, barra, h1: titulo(host.innerHTML) };
}

const historico = (doc, nome) => Object.values(doc.sheetsById).find((s) => s.attributes_lww.name === nome).delta_ledger.length;

test("recarregar já atualizado no endereço que a v7.181 deixou: abre Nina, e a mudança grava nela", async (t) => {
  assert.equal(V7181.endereco, "#/dungeon/ficha/lyra", "a v7.181 deixava o id da ficha de exemplo");
  localStorage.clear();
  novaAba();
  const store = await discoDaV7181();
  const { state, barra, h1 } = await carrega(t, V7181.endereco, { store });
  assert.equal(h1, "Nina");
  assert.equal(barra, `#/dungeon/ficha/${encodeURIComponent(state.sheet.character_id)}`, "o endereço passa a ser o dela");
  await ACTION_HANDLERS["hp-minus"](state, null, null, { store });
  const doc = await store.loadCampaign(state.campaignId);
  assert.equal(historico(doc, "Nina"), 1);
  assert.equal(doc.sheetsById.lyra.delta_ledger.length, 0, "nada caiu na de exemplo");
});

test("recarregar antes de a campanha ser lida não prende na Lyra", async (t) => {
  localStorage.clear();
  novaAba();
  const store = await discoDaV7181();
  const guarda = { location: globalThis.location, history: globalThis.history };
  const barra = { hash: V7181.endereco, pathname: "/", search: "" };
  globalThis.location = barra;
  globalThis.history = { state: null, replaceState: (_s, _t, url) => { barra.hash = url.slice(url.indexOf("#")); } };
  renderDungeonView({ ...parseRoute(), state: novaSessao(), store }); // só o primeiro desenho, sem ler o disco
  Object.assign(globalThis, guarda);
  assert.equal((await carrega(t, barra.hash, { store })).h1, "Nina");
});

test("outra aba da v7.181, recarregada depois, também abre Nina", async (t) => {
  localStorage.clear();
  const store = await discoDaV7181();
  for (const _aba of [1, 2]) {
    novaAba();
    assert.equal((await carrega(t, V7181.endereco, { store })).h1, "Nina");
  }
});

test("na versão nova o endereço da Lyra continua abrindo a Lyra: ao recarregar e num link em aba nova", async (t) => {
  localStorage.clear();
  novaAba();
  const store = await discoDaV7181();
  await carrega(t, "#/dungeon", { store }); // a versão nova já abriu nesta aba
  assert.equal((await carrega(t, "#/dungeon/ficha/lyra", { store })).h1, "Lyra, A Espada da Vila");
  novaAba();
  assert.equal((await carrega(t, "#/dungeon/ficha/lyra", { store }, "navigate")).h1, "Lyra, A Espada da Vila");
});

test("endereço da Lyra numa campanha sem Lyra não abre outra campanha", async (t) => {
  localStorage.clear();
  novaAba();
  const store = await discoDaV7181();
  await carrega(t, "#/dungeon/ficha", { store });
  const kael = ensureSheetMeta({ character_id: "kael", name: "Kael" });
  await store.saveCampaign(createCampaign({ id: "camp-sem-lyra", name: "Sem Lyra", activeSheetId: "kael", sheetsById: { kael }, updatedAt: Date.now() + 60_000 }));
  const { state, h1 } = await carrega(t, "#/dungeon/ficha/lyra", { store });
  assert.equal(state.campaignId, "camp-sem-lyra");
  assert.equal(h1, "Kael");
});

/** A hospedada nesta aba; Nina criada em B, que fica a mais recente. */
async function salaEmA() {
  localStorage.clear();
  const aba = novaAba();
  const mesa = await duasCampanhasComAHospedada();
  mesa.state.syncPeer?.close?.();
  const outra = novaSessao();
  hydrateStateFromCampaign(outra, await mesa.store.loadCampaign(mesa.b));
  await finishQuick(outra, "Nina", { store: mesa.store, systemId: "5e" });
  return { ...mesa, aba, fichaDeB: `#/dungeon/ficha/${encodeURIComponent(outra.sheet.character_id)}` };
}

test("abrir outra campanha pela rota esquece a sala antiga: recarregar na ficha dela não volta à anterior", async (t) => {
  const { opts, a, b, fichaDeB } = await salaEmA();
  assert.equal(hostTabCampaign([{ id: a }]), a, "a aba conduzia A");
  await carrega(t, `#/dungeon/mestre/${b}`, opts);
  assert.equal(hostTabCampaign([{ id: a }]), "", "a marca de A saiu");
  assert.equal((await carrega(t, fichaDeB, opts)).state.campaignId, b);
});

test("aba duplicada: a marca copiada não vale, e o endereço decide", async (t) => {
  const { opts, b, aba, fichaDeB } = await salaEmA();
  novaAba(aba);
  assert.equal((await carrega(t, fichaDeB, opts, "back_forward")).state.campaignId, b);
  assert.equal((await carrega(t, fichaDeB, opts)).state.campaignId, b, "nem ao recarregar a cópia");
});
