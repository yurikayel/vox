/**
 * @file Ficha na mesa de outra pessoa: o jogador abre inteiras só as dele; a alheia chega com nome e CA e abre como resumo,
 * sem botão que grave, também quando o Mestre e o jogador estão em versões diferentes.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { createCharacterSheetDoc } from "../client/js/rpg-sheet-and-lore.js";
import { renderDungeonView } from "../client/js/dungeon/dungeon-controller.js";
import { createDungeonSessionState } from "../client/js/dungeon/dungeon-state.js";
import { hydrateStateFromCampaign } from "../client/js/dungeon/dungeon-sync-bridge.js";
import { sheetToMarkdown } from "../client/js/dungeon/obsidian-bridge.js";
import { tokenHp } from "../client/js/dungeon/token-ficha.js";
import { ensureSheetMeta } from "../client/js/dungeon/vtt-schema.js";
import { projectSheetsForPlayer } from "../client/js/dungeon/vtt-sheet-projection.js";

const titulo = (html) => /<h1[^>]*>([^<]*)<\/h1>/.exec(html)?.[1];
const abre = (state, charId) => renderDungeonView({ screen: "ficha", charId, state });

/** Jogador na mesa de outra pessoa: "Lia" é dele; de Lyra ele só recebe nome e CA. */
function jogador(sheets = {}) {
  const state = createDungeonSessionState({ campaignId: "m1", syncPeer: null });
  Object.assign(state, { joinMode: "p2p_player", viewerRole: "player", vttKeypair: { routeId: "eu" }, persistenceReady: true });
  const ficha = (id, name, extra = {}) => ({ character_id: id, campaign_id: "m1", attributes_lww: { name, armor_class: 15 }, ...extra });
  const completa = { schema_version: 1, owner_pubkey_p256: "eu", pools_base: { hp_max: 10 }, delta_ledger: [] };
  return hydrateStateFromCampaign(state, {
    id: "m1", name: "Mesa", activeSheetId: "lyra", scenesById: {}, notesById: {}, rolls: [], chronicle: [],
    sheetsById: { lyra: ficha("lyra", "Lyra"), ...(sheets.semPropria ? {} : { lia: ficha("lia", "Lia", completa), leo: ficha("leo", "Leo", completa) }) },
  });
}

test("jogador com duas fichas próprias abre cada uma pelo endereço", () => {
  const state = jogador();
  assert.equal(titulo(abre(state, "leo")), "Leo");
  assert.equal(state.sheet.character_id, "leo");
  assert.equal(titulo(abre(state, "lia")), "Lia");
});

test("jogador no endereço da ficha de outra pessoa vê só o resumo, sem botão que grave", () => {
  const state = jogador();
  const html = abre(state, "lyra");
  assert.equal(titulo(html), "Lyra");
  assert.match(html, /CA 15/);
  assert.match(html, /de outra pessoa da mesa/);
  assert.doesNotMatch(html, /data-dungeon="(hp-minus|hp-plus|level-up-open|edit-sheet-form|add-action-form|roll-ability)"/);
  assert.equal(state.sheet.character_id, "lia", "o que ele fizer no Mapa continua na ficha dele");
});

/** Ficha de Nina como o jogador `eu` a recebe: alheia, com o token à vista. */
function ninaProjetada() {
  const nina = ensureSheetMeta({ character_id: "nina", name: "Nina", armor_class: 17 });
  const cena = { floors: [], tokens: [{ tokenId: "t", sheetId: "nina", layer: "player", x: 1, y: 1 }] };
  return projectSheetsForPlayer({ sheetsById: { nina }, scenesById: { c: cena }, activeSceneId: "c" }, "eu").sheetsById.nina;
}

test("jogador na versão anterior: a ficha alheia ainda vira uma ficha completa, com nome e CA certos", () => {
  const recebida = ninaProjetada();
  assert.equal(recebida.schema_version, undefined, "com a versão, o aparelho antigo não completa a ficha e a exportação dele falha");
  const antiga = createCharacterSheetDoc(recebida); // o que a v7.181 faz com ficha sem `schema_version`
  assert.deepEqual([antiga.attributes_lww.name, antiga.attributes_lww.armor_class], ["Nina", 17]);
  assert.ok(antiga.pools_base.hp_max > 0, "o campo que a exportação antiga lê");
});

test("a ficha alheia chega ao jogador com o nome e a CA dela, sem Vida inventada", () => {
  const recebida = ensureSheetMeta(ensureSheetMeta(ninaProjetada())); // cada op que chega normaliza de novo
  assert.deepEqual([recebida.attributes_lww.name, recebida.attributes_lww.armor_class], ["Nina", 17]);
  assert.equal(recebida.pools_base, undefined, "a Vida dela vem do token, se o Mestre deixar");
  const md = sheetToMarkdown(recebida);
  assert.match(md, /# Nina/);
  assert.doesNotMatch(md, /hp_max/, "a exportação do jogador não inventa a Vida que ele não recebeu");
  assert.doesNotMatch(md, /undefined/);
  assert.deepEqual(tokenHp({ hpCurrent: 7, hpMax: 9 }, recebida), { hpCurrent: 7, hpMax: 9 }, "no mapa vale a Vida do token");
});

test("jogador sem ficha própria não recebe os botões da ficha do Mestre", () => {
  const html = renderDungeonView({ screen: "ficha", state: jogador({ semPropria: true }) });
  assert.equal(titulo(html), "Lyra");
  assert.doesNotMatch(html, /data-dungeon="hp-minus"/);
  assert.match(html, /data-dungeon="wizard-open"/, "criar a própria continua à mão");
});

test("jogador no endereço de ficha que ele não recebe: nada dela aparece", () => {
  const html = abre(jogador(), "vilao-secreto");
  assert.equal(titulo(html), "Lia");
  assert.ok(!html.includes("vilao-secreto"));
});

test("na mesa de outra pessoa, o cabeçalho diz que a ficha está guardada com o Mestre", () => {
  assert.match(renderDungeonView({ screen: "ficha", state: jogador() }), /Ficha guardada na mesa do Mestre/);
});
