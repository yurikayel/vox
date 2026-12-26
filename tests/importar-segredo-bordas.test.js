/**
 * @file Regressões de borda da importação de `.md` com segredo do Mestre: `%%` sem par fora do início da linha
 * (com `segredo: bloco`) e frase secreta quebrada em duas linhas no meio de prosa.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { ACTION_HANDLERS } from "../client/js/dungeon/dungeon-controller-actions.js";
import { importCampaignFile } from "../client/js/dungeon/dungeon-persistence.js";
import { createDungeonSessionState } from "../client/js/dungeon/dungeon-state.js";
import { hydrateStateFromCampaign } from "../client/js/dungeon/dungeon-sync-bridge.js";
import { createCampaign, createNoteDoc } from "../client/js/dungeon/vtt-schema.js";
import { createMemoryVttBackend, createVttStore } from "../client/js/dungeon/vtt-store.js";

const GM = "vx_gm";
const BLOCO = "> [!gm] Segredo do Mestre";
const DOIS = "A chave está no poço.";
const arquivo = (corpo, extra = "") => new TextEncoder().encode(`---\ntipo: nota\nid: pista\ntitulo: Pista\n${extra}---\n${corpo}\n`);

async function mesa(gmSecretMarkdown = `O conde é vampiro.\n\n${DOIS}`) {
  const store = createVttStore(createMemoryVttBackend());
  const note = createNoteDoc({ id: "pista", title: "Pista", visibility: "shared", publicMarkdown: "Carta rasgada.", gmSecretMarkdown });
  const saved = await store.saveCampaign(createCampaign({ id: "camp-b", name: "Mesa", gmRouteId: GM, notesById: { pista: note } }));
  const state = createDungeonSessionState({ viewerRole: "gm", campaignId: saved.id, syncPeer: null });
  state.vttKeypair = { routeId: GM };
  hydrateStateFromCampaign(state, saved);
  const importa = async (bytes) => {
    const out = await importCampaignFile(state, { name: "arquivo.md", bytes }, { store });
    return state.pendingRestore ? ACTION_HANDLERS["confirm-restore"](state, { dataset: {} }, null, { store }) : out;
  };
  return { importa, nota: () => state.campaignDoc.notesById.pista };
}

test("com segredo: bloco, %% sem par fora do início da linha também esconde dali em diante e 50%% segue público", async () => {
  const casos = [
    ["Texto publico %% segredo nao fechado", /segredo nao fechado/],
    ["Antes %% segredo\nlinha 2 secreta", /segredo|linha 2 secreta/],
    ["> %% segredo nao fechado", /segredo nao fechado/],
    ["- %% segredo nao fechado", /segredo nao fechado/],
    ["- [ ] %% segredo", /segredo/],
  ];
  for (const [antes, vazamento] of casos) {
    const m = await mesa();
    await m.importa(arquivo(`${antes}\n\n${BLOCO}\n> ${DOIS}`, "segredo: bloco\nvisibilidade: shared\n"));
    assert.doesNotMatch(m.nota().publicMarkdown, vazamento, antes);
  }
  const m = await mesa();
  await m.importa(arquivo(`Desconto de 50%% na feira.\n\n${BLOCO}\n> ${DOIS}`, "segredo: bloco\nvisibilidade: shared\n"));
  assert.match(m.nota().publicMarkdown, /50%% na feira/);
});

test("frase secreta quebrada em duas linhas no meio de prosa não vaza a primeira metade", async () => {
  const m = await mesa("O conde é um vampiro\nmuito perigoso.");
  await m.importa(arquivo("Hoje chove. O conde é um vampiro\nmuito perigoso. Amanhã faz sol."));
  assert.doesNotMatch(m.nota().publicMarkdown, /conde|vampiro|perigoso/);
  assert.match(m.nota().publicMarkdown, /Hoje chove/);
  assert.match(m.nota().publicMarkdown, /Amanhã faz sol/);
});
