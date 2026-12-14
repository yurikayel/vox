/**
 * @file Sair do subVersus desmonta a Mesa: entrar pela rota `#/dungeon/mesa/...`, abrir a lente 3D e voltar à Praça
 * pelo roteador real (`routeImpl`) tem de cancelar os quadros pendentes, devolver o contexto WebGL2, fechar os bitmaps
 * decodificados e a sincronia da mesa. Trocar de tela dentro do subVersus desmonta a tela, mas mantém a sincronia.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { waitUntil } from "./helpers/wait-until.js";

/** Quadros pedidos e ainda não cancelados (o relógio falso nunca os dispara sozinho). */
const frames = { next: 0, pending: new Set() };
globalThis.requestAnimationFrame = () => { frames.next += 1; frames.pending.add(frames.next); return frames.next; };
globalThis.cancelAnimationFrame = (id) => { frames.pending.delete(id); };
/** `ResizeObserver` que avisa na hora: o canvas da Mesa pede um quadro ao ser observado. */
globalThis.ResizeObserver = class { constructor(cb) { this.cb = cb; } observe() { this.cb([]); } disconnect() {} };

/** GL falso: conta quem pediu a extensão de perder o contexto e quantas vezes ela foi usada. */
function fakeGl() {
  const lost = { count: 0 };
  const gl = new Proxy({}, {
    get: (_t, k) => (k === "getExtension" ? (name) => (name === "WEBGL_lose_context" ? { loseContext: () => { lost.count += 1; } } : null) : () => true),
  });
  return { gl, lost };
}

/** Contêiner `#dungeon-host` falso com o canvas 2D do mapa e um canvas GL para a lente. */
function fakeDungeonHost(gl) {
  const handlers = {};
  const glCanvas = { dataset: {}, style: {}, width: 800, height: 500, parentNode: null, removed: false, listeners: {}, getContext: () => gl, setAttribute() {},
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 500 }), addEventListener(k, fn) { this.listeners[k] = fn; }, removeEventListener() {}, remove() { this.removed = true; } };
  const createElement = (tag) => (tag === "div" ? { dataset: {}, style: {}, setAttribute() {}, remove() {} } : glCanvas);
  const parent = { style: {}, appendChild: (el) => { el.parentNode = parent; }, querySelector: () => null };
  const base = { id: "dungeon-vtt-canvas", width: 800, height: 500, style: {}, getContext: () => null, addEventListener() {}, removeEventListener() {}, setAttribute() {}, parentNode: parent, ownerDocument: { createElement } };
  const container = { dataset: {}, innerHTML: "", ownerDocument: base.ownerDocument, addEventListener: (t, fn) => { handlers[t] = fn; },
    querySelector: (sel) => (sel === "#dungeon-vtt-canvas" ? base : null), querySelectorAll: () => [] };
  return { container, handlers, glCanvas };
}

function plainEl(tag) {
  return { tagName: tag.toUpperCase(), id: "", innerHTML: "", style: {}, dataset: {}, children: [], setAttribute() {}, getAttribute: () => null, hasAttribute: () => false,
    appendChild(c) { this.children.push(c); return c; }, querySelector: () => null, querySelectorAll: () => [], addEventListener() {}, removeEventListener() {}, remove() {}, focus() {} };
}

/** Documento falso: cada `innerHTML` no `#app-root` monta um `#dungeon-host` novo (com o seu GL). */
function installDocument() {
  const mounts = [];
  const appRoot = plainEl("div");
  let html = "";
  Object.defineProperty(appRoot, "innerHTML", { get: () => html, set: (v) => { html = v; mounts.push(fakeDungeonHost(fakeGl().gl)); } });
  appRoot.querySelector = (sel) => (sel === "#dungeon-host" ? mounts.at(-1)?.container ?? null : null);
  const appMain = plainEl("main");
  globalThis.document = { body: plainEl("body"), head: null, createElement: plainEl, getElementById: (id) => ({ "app-root": appRoot, "app-main": appMain })[id] ?? null,
    querySelector: () => null, querySelectorAll: () => [], addEventListener() {}, removeEventListener() {} };
  return mounts;
}

const mounts = installDocument();
const { CANTINA_STORAGE_KEY } = await import("../client/js/app/cantina-gate.js");
const { routeImpl } = await import("../client/js/app/route.js");
const { getDungeonSession } = await import("../client/js/dungeon/dungeon-state.js");
const { sharedAvatarCache } = await import("../client/js/dungeon/canvas-token-layers.js");
const { createCampaign } = await import("../client/js/dungeon/vtt-schema.js");
const { createDefaultScene } = await import("../client/js/dungeon/vtt-scene-schema.js");

async function go(hash) {
  globalThis.location.hash = hash;
  await routeImpl();
}

/** Abre a lente 3D na Mesa montada (com uma cena de um andar), com o GL espião, e espera a lente se ligar. */
async function openDiorama(mount, gl, session) {
  assert.ok(await waitUntil(() => session.persistenceReady), "a Mesa leu o que estava gravado");
  const scene = createDefaultScene("local");
  session.campaignDoc = createCampaign({ title: "T", scenesById: { [scene.sceneId]: scene }, activeSceneId: scene.sceneId });
  mount.glCanvas.getContext = () => gl;
  const btn = { dataset: { dungeon: "diorama-mode", mode: "3d" } };
  btn.closest = () => btn;
  await mount.handlers.click({ target: btn });
  assert.ok(await waitUntil(() => mount.glCanvas.listeners.click), "a lente 3D ligou o canvas GL");
}

/** Sincronia falsa da mesa: conta os fechamentos. */
function fakePeer() {
  const peer = { closed: 0, close() { peer.closed += 1; }, dispatchOp: async () => ({}) };
  return peer;
}

/** A Praça cria a conta local na 1ª visita; entrar por ela antes evita que a troca de conta feche a sessão da Mesa. */
test.before(async () => {
  localStorage.setItem(CANTINA_STORAGE_KEY, "true");
  await go("#/");
});

test("sair do subVersus para a Praça cancela os quadros, devolve o WebGL2, fecha os bitmaps e a sincronia", async () => {
  await go("#/dungeon/mesa/vila-nova");
  const mesa = mounts.at(-1);
  assert.ok(await waitUntil(() => mesa.container.dataset.dungeonWired), "a Mesa montou");
  const session = getDungeonSession();
  const { gl, lost } = fakeGl();
  await openDiorama(mesa, gl, session);
  const peer = fakePeer();
  session.syncPeer = peer;
  let avatarClosed = false;
  sharedAvatarCache().set("retrato-teste", { close: () => { avatarClosed = true; } });
  const mesaFrames = [...frames.pending];
  assert.ok(mesaFrames.length > 0, "a Mesa tem quadro pedido (o canvas foi observado)");

  await go("#/");

  assert.deepEqual(mesaFrames.filter((id) => frames.pending.has(id)), [], "nenhum quadro da Mesa fica pendente");
  assert.equal(lost.count, 1, "o contexto WebGL2 da lente volta ao navegador");
  assert.equal(mesa.glCanvas.removed, true, "o canvas GL sai do DOM");
  assert.equal(avatarClosed, true, "os retratos decodificados são fechados");
  assert.equal(peer.closed, 1, "a sincronia da mesa fecha");
  assert.equal(session.syncPeer, null, "a sessão não segura o par fechado");
});

test("trocar de tela dentro do subVersus desmonta a tela, mas mantém a sincronia", async () => {
  await go("#/dungeon/mesa/vila-nova");
  const mesa = mounts.at(-1);
  assert.ok(await waitUntil(() => mesa.container.dataset.dungeonWired), "a Mesa montou");
  const peer = fakePeer();
  const session = getDungeonSession();
  session.syncPeer = peer;
  const mesaFrames = [...frames.pending];

  await go("#/dungeon/ficha/lyra");

  assert.deepEqual(mesaFrames.filter((id) => frames.pending.has(id)), [], "os quadros da Mesa foram cancelados");
  assert.equal(peer.closed, 0, "a sincronia segue aberta entre telas do subVersus");
  assert.equal(session.syncPeer, peer);
  await go("#/");
  assert.equal(peer.closed, 1, "fecha quando a pessoa sai do subVersus");
});
