/**
 * @file Convite da mesa por QR: com "Jogadores em outros celulares" marcado, o Escudo do Mestre mostra o QR do link e a
 * instrução logo abaixo; o link lido do QR é o mesmo que o "Copiar link" põe na área de transferência; sem a marca, ou
 * para o jogador, não há QR. O QR sai do aparelho (sem serviço externo) e nada dele vai para o armazenamento.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { MESA_CONVITE_QR_DICA, renderDmScreen } from "../client/js/dungeon/screen-dm.js";
import { buildFullInviteUrl, copyInviteLinkToClipboard } from "../client/js/dungeon/dungeon-dom-focus.js";
import { buildRoomInviteHref, generateRoomKey } from "../client/js/dungeon/vtt-sync-codec.js";
import { decodeQrModules } from "../client/js/qr-url.js";

const ORIGEM = { origin: "https://exemplo.org", pathname: "/vox/" };

/** Estado mínimo do Mestre com convite gerado. */
function mestre({ rede = true, tableId = "mesa-celulares" } = {}) {
  const inviteHref = buildRoomInviteHref({ tableId, gmRouteId: "vx_0123456789abcdef0123", roomKey: generateRoomKey(), rede });
  return { viewerRole: "gm", mesaRede: rede, inviteHref, scene: { tokens: [] }, notes: [] };
}

/** Lê o QR desenhado no HTML de volta para a matriz de módulos (descontando a margem de 4 módulos). */
function modulesFromHtml(html) {
  const svg = html.match(/<svg[^>]*viewBox="0 0 (\d+) \d+" shape-rendering="crispEdges">[\s\S]*?<\/svg>/);
  assert.ok(svg, "o painel do convite tem o QR");
  const size = Number(svg[1]) - 8;
  const modules = Array.from({ length: size }, () => new Array(size).fill(false));
  for (const m of svg[0].matchAll(/<rect x="(\d+)" y="(\d+)" width="1" height="1"\/>/g)) modules[Number(m[2]) - 4][Number(m[1]) - 4] = true;
  return modules;
}

/** Roda `fn` com `location` e `navigator.clipboard` falsos; devolve o que foi copiado. */
async function withBrowser(fn) {
  const saved = { location: globalThis.location, navigator: Object.getOwnPropertyDescriptor(globalThis, "navigator") };
  const copied = [];
  globalThis.location = ORIGEM;
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: { clipboard: { writeText: async (t) => { copied.push(t); } } } });
  try {
    await fn();
  } finally {
    globalThis.location = saved.location;
    if (saved.navigator) Object.defineProperty(globalThis, "navigator", saved.navigator);
    else delete globalThis.navigator;
  }
  return copied;
}

test("o link lido do QR é igual ao link copiado", async () => {
  const state = mestre();
  let lido = "";
  const copied = await withBrowser(async () => {
    lido = decodeQrModules(modulesFromHtml(renderDmScreen(state)));
    assert.equal(await copyInviteLinkToClipboard(state), true);
  });
  assert.equal(copied.length, 1);
  assert.equal(lido, copied[0]);
  assert.match(lido, /^https:\/\/exemplo\.org\/vox\/#\/dungeon\/entrar\/mesa-celulares\?gm=vx_0123456789abcdef0123#k=[A-Za-z0-9_-]+&r=1$/);
});

test("o QR cabe com o maior nome de mesa aceito", async () => {
  const state = mestre({ tableId: `m${"a".repeat(63)}` });
  await withBrowser(async () => {
    assert.equal(decodeQrModules(modulesFromHtml(renderDmScreen(state))), buildFullInviteUrl(state.inviteHref));
  });
});

test("abaixo do QR vem a instrução, e o Copiar link continua", () => {
  const html = renderDmScreen(mestre());
  assert.equal(MESA_CONVITE_QR_DICA, "Todos no mesmo Wi-Fi funciona melhor. Na primeira vez do dia pode levar até 1 minuto.");
  const qr = html.indexOf("crispEdges");
  assert.ok(qr > 0 && html.indexOf(MESA_CONVITE_QR_DICA) > html.indexOf("</svg>", qr), "a instrução fica abaixo do QR");
  assert.match(html, /data-dungeon="copy-invite">Copiar link</);
  assert.match(html, /role="img" aria-label="QR do convite/);
});

test("sem a marca de outros celulares, sem convite ou na tela do jogador, não há QR", () => {
  assert.doesNotMatch(renderDmScreen(mestre({ rede: false })), /crispEdges|sv-mesa-convite-qr/);
  assert.doesNotMatch(renderDmScreen({ ...mestre(), inviteHref: "" }), /sv-mesa-convite-qr/);
  assert.doesNotMatch(renderDmScreen({ ...mestre(), joinMode: "p2p_player" }), /sv-mesa-convite-qr/);
});

test("desenhar o QR não grava nada no aparelho", () => {
  const writes = [];
  const saved = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { setItem: (k) => writes.push(k), getItem: () => null, removeItem: () => {} } });
  try {
    renderDmScreen(mestre());
  } finally {
    if (saved) Object.defineProperty(globalThis, "localStorage", saved);
    else delete globalThis.localStorage;
  }
  assert.deepEqual(writes, []);
});
