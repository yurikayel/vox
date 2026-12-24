/**
 * @file Tela do jogador no celular (375 px): quem entra pelo convite vê a ficha (nome, PV, CA, condições), os dados, a
 * crônica e de quem é a vez, fora do mapa; as ferramentas do Mestre não aparecem. A vez segue o Mestre quando ele passa
 * o turno pela rede (#955: teste de tela da iniciativa).
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { readCss, assertNoImportant, assertVarsDefined } from "./helpers/css-contrato.js";
import { createDungeonSessionState } from "../client/js/dungeon/dungeon-state.js";
import { renderTableScreen } from "../client/js/dungeon/screen-table.js";
import { renderDungeonChrome } from "../client/js/dungeon/dungeon-chrome.js";
import { hydrateStateFromCampaign } from "../client/js/dungeon/dungeon-sync-bridge.js";
import { buildMobileLine } from "../client/js/dungeon/hud-status-model.js";
import { createDefaultScene } from "../client/js/dungeon/vtt-scene-schema.js";
import { createCampaign } from "../client/js/dungeon/vtt-schema.js";
import { createMemoryVttBackend, createVttStore } from "../client/js/dungeon/vtt-store.js";
import { generateRoomKey, generateVttKeypair } from "../client/js/dungeon/vtt-sync-codec.js";
import { createInMemorySyncHub, createVttSyncPeer } from "../client/js/dungeon/vtt-sync.js";
import { projectInitiativeForPlayer } from "../client/js/dungeon/vtt-tactics-reducer.js";
import { createInitiativeState } from "../client/js/dungeon/vtt-tactics-schema.js";
import { settlePeers } from "./helpers/wait-until.js";

const tok = (tokenId, name, layer, owner, extra = {}) => ({ tokenId, ownerRouteId: owner, name, initials: name.slice(0, 2), color: "#78d6cf", floorZ: 0, x: 1, y: 1, sizeCells: 1, layer, hpVisible: "status", hpCurrent: 10, hpMax: 10, ...extra });

/** Jogador local com a própria ficha ligada a um token caído, combate ativo e três linhas na crônica. */
function playerState(turnIndex) {
  const state = createDungeonSessionState({ viewerRole: "player", campaignId: "", syncPeer: null });
  const scene = createDefaultScene("local");
  scene.tokens = [
    tok("t-kael", "Kael", "player", "gm"),
    tok("t-lyra", "Lyra", "player", "local", { sheetId: state.sheet.character_id, conditions: ["Caído"] }),
    tok("t-npc", "Espreitador", "gm", "gm"),
  ];
  state.scene = scene;
  state.initiative = { active: true, round: 2, turnIndex, entries: [
    { tokenId: "t-npc", name: "Espreitador", roll: 20, tieBreak: 0, hidden: true },
    { tokenId: "t-kael", name: "Kael", roll: 18, tieBreak: 0, hidden: false },
    { tokenId: "t-lyra", name: "Lyra", roll: 12, tieBreak: 0, hidden: false },
  ] };
  state.chronicle = [{ id: "c1", speaker: "Kael", badge: "Ação", text: "abriu a porta", visibility: "public" }];
  return state;
}

const vez = (html) => html.match(/<p class="sv-vez[^"]*"[^>]*data-dungeon-zone="mesaVez"[^>]*>[\s\S]*?<\/p>/)?.[0] || "";

test("375 px, visão de jogador: ficha, dados, crônica e vez fora do mapa; nada do Mestre", () => {
  const html = renderTableScreen(playerState(1));
  const stageEnd = html.indexOf('id="sv-map-hint"');
  const status = html.slice(html.indexOf('data-dungeon-zone="mapHudStatus"'));
  assert.match(status, /data-hud-mobile-line>Lyra, A Espada da Vila · Vida \d+\/\d+ · CA \d+ · caído</i, "ficha na linha do celular: nome, PV, CA e condição");
  const g = html.slice(html.indexOf('data-dungeon-details="mesa-gaveta"'));
  assert.match(g, /data-dungeon="roll-d20"/, "dados");
  assert.match(g, /aria-label="Últimas linhas da crônica"[\s\S]*abriu a porta/, "crônica");
  assert.match(vez(html), /Vez de Kael/, "de quem é a vez");
  for (const zone of ['data-dungeon-zone="mesaVez"', 'data-dungeon-zone="mapHudStatus"', 'data-dungeon-details="mesa-gaveta"']) {
    const at = html.indexOf(zone);
    assert.ok(at > 0 && (at < html.indexOf("<canvas") || at > stageEnd), `${zone} fica fora do palco do mapa`);
    assert.ok(at < html.indexOf("dungeon-token-roster"), `${zone} vem antes da lista de tokens`);
  }
  for (const gmOnly of ["toggle-fog", "reset-fog", "fog-reveal", "dungeon-token-layer", "toggle-token-layer", "add-token-form", "upload-map", "roll-initiative", "next-turn", "note-form", "Espreitador"]) {
    assert.ok(!html.includes(gmOnly), `jogador não vê ${gmOnly}`);
  }
  const chrome = renderDungeonChrome({ activeTab: "mesa", viewerRole: "player", bodyHtml: html });
  assert.doesNotMatch(chrome, /#\/dungeon\/mestre\//, "sem o Escudo do Mestre na navegação");
  assert.match(chrome, /data-dungeon-ui-mode="player_session"/);
});

test("a vez do jogador ganha destaque; o Mestre segue com o rastreador e sem a faixa", () => {
  const mine = vez(renderTableScreen(playerState(2)));
  assert.match(mine, /class="sv-vez is-minha-vez"/);
  assert.match(mine, /Sua vez!/);
  assert.match(mine, /Rodada 2/);
  const gm = renderTableScreen({ ...playerState(1), viewerRole: "gm" });
  assert.equal(vez(gm), "");
  assert.match(gm, /data-dungeon="next-turn"/);
});

test("sem combate não há faixa de vez", () => {
  const state = playerState(0);
  state.initiative = { active: false, round: 1, turnIndex: 0, entries: [] };
  assert.equal(vez(renderTableScreen(state)), "");
});

test("linha do celular leva as condições, com +N quando passam do limite", () => {
  assert.equal(buildMobileLine({ name: "A", hp: "1/2", ac: 12, conditions: { shown: [{ label: "Caído" }, { label: "Cego" }], more: 1 } }), "A · Vida 1/2 · CA 12 · Caído · Cego · +1");
});

test("#955 na tela: o jogador vê a vez mudar quando o Mestre passa o turno pela rede", async () => {
  const gm = await generateVttKeypair();
  const p1 = await generateVttKeypair();
  const roomKey = generateRoomKey();
  const gmStore = createVttStore(createMemoryVttBackend());
  const p1Store = createVttStore(createMemoryVttBackend());
  const camp = createCampaign({ id: "mesa-vez", name: "Mesa", gmRouteId: gm.routeId });
  camp.scenesById["sc-cripta"].tokens = [tok("t-lyra", "Lyra", "player", p1.routeId), tok("t-kael", "Kael", "player", gm.routeId), tok("t-npc", "Espreitador", "gm", gm.routeId)];
  await gmStore.saveCampaign(camp);
  const hub = createInMemorySyncHub();
  const gmPeer = createVttSyncPeer({ role: "gm", campaignId: "mesa-vez", keypair: gm, store: gmStore, transport: hub.connect(gm.routeId), roomKey });
  const p1Peer = createVttSyncPeer({ role: "player", campaignId: "mesa-vez", keypair: p1, store: p1Store, transport: hub.connect(p1.routeId), roomKey, gmRouteId: gm.routeId });
  p1Peer.join();
  await settlePeers(gmPeer, p1Peer);
  for (const [tokenId, name, roll, hidden] of [["t-lyra", "Lyra", 12, false], ["t-kael", "Kael", 18, false], ["t-npc", "Espreitador", 20, true]]) {
    await gmPeer.dispatchOp({ type: "INITIATIVE_SET_ENTRY", payload: { entry: { tokenId, name, roll, tieBreak: 0, hidden } } });
  }
  await settlePeers(gmPeer, p1Peer);
  const state = createDungeonSessionState({ viewerRole: "player", joinMode: "p2p_player", vttKeypair: p1, campaignId: "", syncPeer: null });
  const screen = async () => renderTableScreen(hydrateStateFromCampaign(state, await p1Store.loadCampaign("mesa-vez")));
  const before = vez(await screen());
  assert.match(before, /Vez do Mestre/, "na vez do NPC oculto a faixa não aponta outro combatente");
  assert.doesNotMatch(before, /is-minha-vez/);

  // O turno do Mestre começa no NPC oculto; o primeiro "Próximo Turno" chega em Kael, o segundo na Lyra.
  await gmPeer.dispatchOp({ type: "INITIATIVE_NEXT", payload: {} });
  await settlePeers(gmPeer, p1Peer);
  assert.match(vez(await screen()), /Vez de Kael/);
  await gmPeer.dispatchOp({ type: "INITIATIVE_NEXT", payload: {} });
  await settlePeers(gmPeer, p1Peer);
  const after = await screen();
  assert.match(vez(after), /class="sv-vez is-minha-vez"[\s\S]*Sua vez!/, "a vez passou para a Lyra, do jogador");
  assert.doesNotMatch(after, /Espreitador/, "o NPC oculto não aparece");
  gmPeer.close();
  p1Peer.close();
});

test("folha da faixa de vez: sem !important, variáveis do tema e mapa mais baixo só no celular do jogador", () => {
  const css = readCss("sv-mesa-cartas.css");
  assertNoImportant(css);
  assertVarsDefined(css, "sv-mesa-cartas.css");
  assert.match(css, /\.sv-vez\.is-minha-vez \{[^}]*background: var\(--sa-primary\)/);
  assert.match(css, /@media \(max-width: 40em\) \{\s*\.dungeon-sanctum\[data-dungeon-ui-mode="player_session"\] \.sv-stage \.dungeon-vtt-canvas \{[^}]*height:/);
});

test("NPC oculto na vez e o token do jogador primeiro entre os visíveis: faixa neutra, sem 'Sua vez!' nem TURNO", () => {
  const state = playerState(0);
  state.initiative.entries[1].roll = 12;
  state.initiative.entries[2].roll = 18;
  const html = renderTableScreen(state);
  assert.match(vez(html), /<strong>Vez do Mestre<\/strong>/);
  assert.doesNotMatch(vez(html), /is-minha-vez|Sua vez!/);
  assert.doesNotMatch(html, /◀ TURNO/, "o rastreador não marca a vez em ninguém visível");
  assert.doesNotMatch(html, /Espreitador/, "o NPC oculto segue sem aparecer");
  state.initiative.turnIndex = 1;
  assert.match(vez(renderTableScreen(state)), /class="sv-vez is-minha-vez"[\s\S]*Sua vez!/, "quando a vez passa para a Lyra, a faixa muda");
});

test("em rede, jogador sem ficha própria não vê 'Sua vez!' na vez do token do Mestre ligado à ficha ativa", async () => {
  const gm = await generateVttKeypair();
  const p1 = await generateVttKeypair();
  const roomKey = generateRoomKey();
  const gmStore = createVttStore(createMemoryVttBackend());
  const p1Store = createVttStore(createMemoryVttBackend());
  const camp = createCampaign({ id: "mesa-reserva", name: "Mesa", gmRouteId: gm.routeId });
  camp.scenesById["sc-cripta"].tokens = [tok("t-kael", "Kael", "player", gm.routeId, { sheetId: camp.activeSheetId }), tok("t-lyra", "Lyra", "player", p1.routeId)];
  await gmStore.saveCampaign(camp);
  const hub = createInMemorySyncHub();
  const gmPeer = createVttSyncPeer({ role: "gm", campaignId: "mesa-reserva", keypair: gm, store: gmStore, transport: hub.connect(gm.routeId), roomKey });
  const p1Peer = createVttSyncPeer({ role: "player", campaignId: "mesa-reserva", keypair: p1, store: p1Store, transport: hub.connect(p1.routeId), roomKey, gmRouteId: gm.routeId });
  p1Peer.join();
  await settlePeers(gmPeer, p1Peer);
  for (const [tokenId, name, roll] of [["t-kael", "Kael", 18], ["t-lyra", "Lyra", 12]]) {
    await gmPeer.dispatchOp({ type: "INITIATIVE_SET_ENTRY", payload: { entry: { tokenId, name, roll, tieBreak: 0, hidden: false } } });
  }
  await settlePeers(gmPeer, p1Peer);
  const base = createDungeonSessionState({ viewerRole: "player", joinMode: "p2p_player", vttKeypair: p1, campaignId: "", syncPeer: null });
  const state = hydrateStateFromCampaign(base, await p1Store.loadCampaign("mesa-reserva"));
  assert.equal(state.sheet.character_id, camp.activeSheetId, "pré-condição: o jogador usa a ficha ativa como reserva");
  const banner = vez(renderTableScreen(state));
  assert.match(banner, /Vez de Kael/);
  assert.doesNotMatch(banner, /is-minha-vez|Sua vez!/);
  gmPeer.close();
  p1Peer.close();
});

test("projeção do jogador: vez de combatente oculto vira turnIndex -1 e sobrevive à normalização da rede", () => {
  const state = playerState(0);
  const projected = projectInitiativeForPlayer(createInitiativeState(state.initiative), { [state.scene.sceneId]: state.scene });
  assert.deepEqual(projected.entries.map((e) => e.name), ["Kael", "Lyra"]);
  assert.equal(projected.turnIndex, -1);
  assert.equal(createInitiativeState(projected).turnIndex, -1, "o jogador recebe -1 e a normalização não o troca por 0");
  assert.equal(createInitiativeState({ ...projected, turnIndex: -7 }).turnIndex, 0, "outros negativos seguem indo para 0");
  assert.equal(projectInitiativeForPlayer(createInitiativeState({ ...state.initiative, turnIndex: 2 }), { [state.scene.sceneId]: state.scene }).turnIndex, 1);
});
