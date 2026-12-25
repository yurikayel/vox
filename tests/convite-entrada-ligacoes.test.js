/**
 * @file Ligações do convite de mesa com a entrada: `entryHold()` nos três estados e `showDungeonScreen` entregando-o à mesa
 * (sem isso o convite voltaria a conectar antes do nome e da idade).
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { entryHold } from "../client/js/app/onboarding.js";
import { showDungeonScreen } from "../client/js/app/screens-labs.js";
import { getDungeonSession } from "../client/js/dungeon/dungeon-state.js";
import { generateRoomKey } from "../client/js/dungeon/vtt-sync-codec.js";
import { renderOAuthEnrich } from "../client/js/render/genesis-entry.js";
import * as ageGate from "../client/js/age-gate.js";
import { drainMicrotasks, waitUntil } from "./helpers/wait-until.js";

/** Aparelho local (a faixa 13-17 só liga em host local) com a entrada no estado pedido. */
function aparelho({ cantina = false, pacto = false, faixa = "", nome = "Ana" } = {}) {
  globalThis.localStorage.clear();
  globalThis.__VOX_TEST_MINORS__ = true;
  globalThis.location = { hostname: "127.0.0.1", hash: "" };
  if (nome) globalThis.localStorage.setItem("vox-display-name", nome);
  if (cantina) globalThis.localStorage.setItem("vox-cantina-v1", "true");
  if (pacto) globalThis.localStorage.setItem("vox-pact-accepted", "true");
  if (faixa) ageGate.declareTier(faixa, { minorsEnabled: true });
}

test("entryHold: entrada por fazer, idade que barra e entrada completa", () => {
  aparelho();
  assert.equal(entryHold(), "entrada", "nada feito");
  aparelho({ cantina: true, pacto: true });
  assert.equal(entryHold(), "entrada", "pacto sem a idade confirmada");
  aparelho({ cantina: true, pacto: true, faixa: "13-17" });
  assert.equal(entryHold(), "idade", "adolescente sem responsável: entrou, mas não escreve");
  aparelho({ cantina: true, pacto: true, faixa: "18+" });
  assert.equal(entryHold(), "", "entrada completa");
  aparelho({ cantina: true, pacto: true, faixa: "18+", nome: "" });
  assert.equal(entryHold(), "nome", "idade confirmada, mas sem nome escolhido (usou Pular)");
  aparelho({ cantina: true, pacto: true, faixa: "18+", nome: "   " });
  assert.equal(entryHold(), "nome", "nome só com espaços não vale");
});

class Channel {
  static opened = 0;
  constructor() { Channel.opened += 1; }
  set onmessage(_fn) {}
  postMessage() {}
  close() {}
}

/** Abre a Mesa pelo convite como o roteador faz (`showDungeonScreen`) e devolve a sessão. */
async function abrirConvitePelaTela() {
  Channel.opened = 0;
  globalThis.BroadcastChannel = Channel;
  const host = { dataset: {}, innerHTML: "", ownerDocument: { querySelector: () => null }, addEventListener() {}, querySelector: () => null };
  const raiz = { innerHTML: "", querySelector: (sel) => (sel === "#dungeon-host" ? host : null) };
  const docAnterior = globalThis.document;
  globalThis.document = { getElementById: (id) => (id === "app-root" ? raiz : null) };
  globalThis.location.hash = `#/dungeon/entrar/convite-ligacao?gm=vx_gm#k=${generateRoomKey()}`;
  try {
    await showDungeonScreen({ screen: "mesa", tableId: "convite-ligacao", joinP2p: true });
    await drainMicrotasks();
  } finally {
    globalThis.document = docAnterior;
  }
  return getDungeonSession();
}

test("showDungeonScreen entrega entryHold: sem a entrada completa a mesa não conecta", async () => {
  aparelho();
  const state = await abrirConvitePelaTela();
  await waitUntil(() => state.campaignNotice, 1000);
  assert.match(state.campaignNotice, /conclua primeiro a sua entrada/);
  assert.equal(Channel.opened, 0, "nenhum canal da mesa aberto");
});

test("showDungeonScreen com a entrada completa: o mesmo convite conecta", async () => {
  aparelho({ cantina: true, pacto: true, faixa: "18+" });
  const state = await abrirConvitePelaTela();
  await waitUntil(() => Channel.opened > 0, 1000);
  assert.ok(Channel.opened > 0);
  state.syncPeer?.close?.();
});

test("entrada por convite de mesa não oferece o \"Pular, escolho o nome depois\"; fora do convite ele segue igual", () => {
  const cont = { innerHTML: "", querySelector: () => null, querySelectorAll: () => [] };
  renderOAuthEnrich(cont, { requireName: true });
  assert.ok(!cont.innerHTML.includes("btn-oauth-skip"), "sem o pular no convite");
  assert.ok(cont.innerHTML.includes("btn-oauth-save-name"), "o nome continua pedido");
  renderOAuthEnrich(cont, {});
  assert.ok(cont.innerHTML.includes("btn-oauth-skip"), "fora do convite, igual");
});

test("sem nome escolhido, a mesa não conecta e o aviso pede só o nome", async () => {
  aparelho({ cantina: true, pacto: true, faixa: "18+", nome: "" });
  const state = await abrirConvitePelaTela();
  await waitUntil(() => state.campaignNotice, 1000);
  assert.match(state.campaignNotice, /escolha primeiro o seu nome/);
  assert.equal(Channel.opened, 0);
});

test("antes da idade o cartão e o anúncio não levam o nome; completa a entrada, sincronizam", async () => {
  const { syncMeshProfileCard } = await import("../client/js/mesh-profile.js");
  const { pactComplete } = await import("../client/js/central-memory-directory.js");
  aparelho({ cantina: true, pacto: true, nome: "Ana" });
  assert.equal(pactComplete(), false);
  assert.equal(await syncMeshProfileCard(), null, "pacto sem idade: nada sai");
  aparelho({ cantina: true, pacto: true, faixa: "18+", nome: "Ana" });
  assert.equal(pactComplete(), true);
});

test("conta que só não tem nome vê um pedido só de nome, sem criar conta nem seguir sem conta", () => {
  const cont = { innerHTML: "", querySelector: () => null, querySelectorAll: () => [] };
  renderOAuthEnrich(cont, { requireName: true, nameOnly: true });
  assert.match(cont.innerHTML, /Salvar e entrar na mesa/);
  assert.ok(cont.innerHTML.includes("form-oauth-custom-name") && cont.innerHTML.includes("oauth-custom-name-input"), "o campo do nome");
  assert.doesNotMatch(cont.innerHTML, /Criar conta|Já tenho conta|Continuar sem conta|nasce neste aparelho/);
});
