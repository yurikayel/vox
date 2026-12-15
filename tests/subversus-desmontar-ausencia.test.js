/**
 * @file Quem vai à Praça no meio da sessão avisa a mesa antes de fechar o par. O Mestre manda `HOST_AWAY`: o jogador
 * vê o Mestre ausente (`mestre_ausente`) e o que ele fizer na ausência fica guardado e segue para o Mestre depois do
 * `HOST_BACK` e do snapshot da volta. O jogador manda `PLAYER_BYE`: o Mestre tira ele da contagem de conectados.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { leaveDungeonArea, resumeDungeonSync } from "../client/js/dungeon/dungeon-lifecycle.js";
import { persistD20RollIfActive } from "../client/js/dungeon/dungeon-persistence.js";
import { createDungeonSessionState } from "../client/js/dungeon/dungeon-state.js";
import { attachVttPlayerJoin } from "../client/js/dungeon/dungeon-vtt-join.js";
import { createMemoryVttBackend, createVttStore } from "../client/js/dungeon/vtt-store.js";
import { renderVttConnection } from "../client/js/dungeon/vtt-rede-escolha.js";
import { mesaDoMestre } from "./helpers/mesa-do-mestre.js";
import { waitUntil } from "./helpers/wait-until.js";

/** Totais das rolagens no log do Mestre, na ordem em que entraram. */
async function rolagensNoMestre(opts, id) {
  return ((await opts.store.loadCampaign(id))?.rolls || []).map((r) => r.total);
}

/** Mesa do Mestre com um jogador que já recebeu o estado (`ao_vivo`). */
async function mesaComJogador() {
  const mesa = await mesaDoMestre();
  const player = createDungeonSessionState({ campaignId: "", syncPeer: null });
  const res = await attachVttPlayerJoin(player, mesa.href, { network: mesa.opts.network });
  assert.equal(res.ok, true);
  assert.ok(await waitUntil(() => player.syncStatus === "ao_vivo"), "o jogador recebeu o estado do Mestre");
  return { ...mesa, player };
}

/** Espera o log do Mestre ter exatamente estas rolagens. */
async function esperaRolagens(opts, id, esperado) {
  const ok = await waitUntil(async () => (await rolagensNoMestre(opts, id)).join() === esperado.join());
  assert.deepEqual(ok ? esperado : await rolagensNoMestre(opts, id), esperado);
}

test("Mestre na Praça: o jogador vê o Mestre ausente e a rolagem feita na ausência chega ao log na volta", async () => {
  const { opts, gm, id, player } = await mesaComJogador();
  await persistD20RollIfActive(player, 11);
  await esperaRolagens(opts, id, [11]);
  leaveDungeonArea(gm);
  assert.ok(await waitUntil(() => player.syncStatus === "mestre_ausente"), `o jogador vê o Mestre ausente (status: ${player.syncStatus})`);
  assert.match(player.campaignNotice, /Mestre saiu/);
  await persistD20RollIfActive(player, 12); // rolagem com o Mestre fora
  await resumeDungeonSync(gm, opts);
  assert.ok(await waitUntil(() => player.syncStatus === "ao_vivo"), "na volta do Mestre o jogador fica ao vivo de novo");
  await esperaRolagens(opts, id, [11, 12]);
  await persistD20RollIfActive(player, 13);
  await esperaRolagens(opts, id, [11, 12, 13]);
  player.syncPeer.close();
  gm.syncPeer.close();
});

/** Store do jogador cuja gravação de op espera o teste soltar: segura a op do Mestre na fila do par. */
function storeComPortao() {
  let soltar;
  const aberto = new Promise((resolve) => { soltar = resolve; });
  const base = createVttStore(createMemoryVttBackend());
  return { soltar, store: { ...base, appendOp: async (...args) => { await aberto; return base.appendOp(...args); } } };
}

const ROLAGEM_DO_MESTRE = { speaker: "Mestre", rollResult: { formula: "1d20", resolvedFormula: "1d20", label: "Mestre", visibility: "public", rolls: [{ sides: 20, value: 5, kept: true, exploded: false }], total: 5, crits: 0, fumbles: 0 } };

test("op do Mestre tratada depois do aviso de saída não tira o jogador do estado de Mestre ausente", async () => {
  const { opts, gm, href } = await mesaDoMestre();
  const { soltar, store } = storeComPortao();
  const player = createDungeonSessionState({ campaignId: "", syncPeer: null });
  await attachVttPlayerJoin(player, href, { network: opts.network, store });
  assert.ok(await waitUntil(() => player.syncStatus === "ao_vivo"));
  await gm.syncPeer.dispatchOp({ type: "ROLL_RECORDED", payload: ROLAGEM_DO_MESTRE }); // a op fica presa no store do jogador
  leaveDungeonArea(gm);
  assert.equal(player.syncStatus, "mestre_ausente");
  soltar();
  assert.ok(await waitUntil(() => player.rolls?.some((r) => r.total === 5)), "a op do Mestre foi tratada");
  assert.equal(player.syncStatus, "mestre_ausente", "o Mestre continua fora");
  player.syncPeer.close();
});

test("jogador que vai à Praça com ações guardadas as entrega quando volta e o Mestre está na mesa", async () => {
  const { opts, gm, id, player } = await mesaComJogador();
  leaveDungeonArea(gm);
  assert.ok(await waitUntil(() => player.syncStatus === "mestre_ausente"));
  await persistD20RollIfActive(player, 7);
  leaveDungeonArea(player); // o jogador também sai, com a rolagem guardada
  await resumeDungeonSync(gm, opts);
  await resumeDungeonSync(player, { network: opts.network });
  await esperaRolagens(opts, id, [7]);
  player.syncPeer.close();
  gm.syncPeer.close();
});

test("jogador que vai à Praça sai da contagem de conectados do Mestre; na volta entra de novo", async () => {
  const { opts, gm, player } = await mesaComJogador();
  assert.ok(await waitUntil(() => gm.connectedPeersCount === 1), "o Mestre conta o jogador");
  leaveDungeonArea(player);
  assert.ok(await waitUntil(() => gm.connectedPeersCount === 0), `o Mestre deixa de contar quem saiu (conta: ${gm.connectedPeersCount})`);
  await resumeDungeonSync(player, { network: opts.network });
  assert.ok(await waitUntil(() => gm.connectedPeersCount === 1), "quem voltou conta de novo");
  player.syncPeer.close();
  gm.syncPeer.close();
});

test("faixa de conexão do jogador diz que o Mestre saiu, mesmo com a rede ligada", () => {
  const conn = { transport: "rede", status: "open" };
  const html = renderVttConnection({ joinMode: "p2p_player", syncStatus: "mestre_ausente", vttConnection: conn });
  assert.match(html, /role="status"[^>]*>O Mestre saiu da mesa/);
  assert.doesNotMatch(renderVttConnection({ joinMode: "p2p_player", syncStatus: "ao_vivo", vttConnection: conn }), /Mestre saiu/);
});
