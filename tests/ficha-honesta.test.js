/**
 * @file Ficha honesta: "Ficha salva" só aparece quando a ficha foi gravada neste aparelho. Com o armazenamento cheio ou
 * bloqueado a tela diz que não salvou e o que fazer, e o que a pessoa digitou continua no formulário. Sem campanha
 * aberta, ou como jogador esperando o Mestre, o aviso diz isso. E a campanha que nunca teve convite não acusa falta da
 * chave do Mestre.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dispatchDungeonFormSubmit } from "../client/js/dungeon/dungeon-controller-actions.js";
import { wireDungeonView } from "../client/js/dungeon/dungeon-controller.js";
import {
  addCustomSheetAction,
  applySheetLevelUp,
  createAndSelectCampaign,
  mutateSheetInventory,
  openSavedCampaign,
  removeCustomSheetAction,
  updateSheetBasicInfo,
} from "../client/js/dungeon/dungeon-persistence.js";
import { createDungeonSessionState } from "../client/js/dungeon/dungeon-state.js";
import { renderSheetScreen } from "../client/js/dungeon/screen-sheet.js";
import { runHudOp } from "../client/js/dungeon/dungeon-hud-actions.js";
import { longRestSheet, shortRestSheet } from "../client/js/dungeon/dungeon-persistence-sheet-rest.js";
import { saveRestoredPackage } from "../client/js/dungeon/dungeon-restore.js";
import { importVoxchar } from "../client/js/dungeon/voxchar.js";
import { confirmVoxcharOver } from "../client/js/dungeon/voxchar-over.js";
import { resumeHostSession } from "../client/js/dungeon/vtt-host-wire.js";
import { createMemoryVttBackend, createVttStore } from "../client/js/dungeon/vtt-store.js";
import { installFakeDom } from "./helpers/cov-t6-dom.mjs";

installFakeDom();

const CHEIO = () => new DOMException("The quota has been exceeded.", "QuotaExceededError");
const BLOQUEADO = () => new DOMException("The operation is insecure.", "SecurityError");
const ABORTADO = () => new Error("Transação IndexedDB abortada.");

/** Store sobre um disco em memória que passa a recusar gravações quando `disco.erro` está definido. */
function aparelho(opts = {}) {
  const disco = { erro: null, lojas: null }; // `lojas`: só estas recusam (sem lista, todas)
  const backend = createMemoryVttBackend();
  const put = backend.put;
  backend.put = async (loja, ...args) => {
    if (disco.erro && (!disco.lojas || disco.lojas.includes(loja))) throw disco.erro();
    return put(loja, ...args);
  };
  return { disco, store: createVttStore(backend, opts) };
}

async function mesaAberta(opts) {
  const { disco, store } = aparelho(opts);
  const state = createDungeonSessionState({ viewerRole: "gm", campaignId: "", syncPeer: null });
  await createAndSelectCampaign(state, "Mesa", { store });
  return { disco, store, state };
}

const CAMPOS = { sheetName: "Kael", sheetClass: "Bardo", armorClass: "15", sheetSystem: "5e", str: "17" };
const campo = (values) => (sel) => { const m = sel.match(/name=(\w+)/); return m && m[1] in values ? { value: values[m[1]] } : null; };
const alvoDoForm = (values) => ({ dataset: { dungeon: "edit-sheet-form" }, querySelector: campo(values), querySelectorAll: () => [] });

/** Ficha montada na tela, com o disco sob controle do teste. */
async function fichaNaTela() {
  const mesa = await mesaAberta();
  const handlers = {};
  const container = {
    dataset: {}, innerHTML: "",
    addEventListener: (type, fn) => { handlers[type] = fn; },
    querySelector: () => null, querySelectorAll: () => [],
  };
  wireDungeonView(container, { screen: "ficha", state: mesa.state, store: mesa.store });
  const salva = (values) => handlers.submit({ target: alvoDoForm(values), preventDefault() {} });
  return { ...mesa, container, salva };
}

test("gravação aceita: diz 'Ficha salva' e a ficha está no disco", async () => {
  const { state, store } = await mesaAberta();
  await updateSheetBasicInfo(state, { name: "Kael" }, { store });
  assert.equal(state.campaignNotice, 'Ficha salva: "Kael".');
  const doc = await store.loadCampaign(state.campaignId);
  assert.equal(doc.sheetsById[doc.activeSheetId].attributes_lww.name, "Kael");
});

for (const [caso, erro, motivo] of [
  ["cheio", CHEIO, /armazenamento deste aparelho está cheio.*Libere espaço/],
  ["bloqueado", BLOQUEADO, /navegador não deixou gravar.*janela anônima/],
  ["interrompido sem motivo", ABORTADO, /navegador não deixou gravar/],
]) {
  test(`armazenamento ${caso}: a tela diz que não salvou, o que fazer, e guarda o que foi digitado`, async () => {
    const { state, disco, container, salva } = await fichaNaTela();
    disco.erro = erro;
    await salva(CAMPOS);
    assert.match(state.campaignNotice, /^A ficha não foi salva\./);
    assert.match(state.campaignNotice, motivo);
    assert.match(state.campaignNotice, /Salvar Ficha/);
    assert.equal(/IndexedDB|quota|insecure/i.test(state.campaignNotice), false, "sem texto técnico");
    assert.equal(state.noticeError, true, "é erro: fica na tela até a pessoa fechar");
    assert.equal(container.innerHTML.includes("Ficha salva"), false);
    assert.match(container.innerHTML, /name="sheetName"[^>]*value="Kael"/);
    assert.match(container.innerHTML, /name="sheetClass"[^>]*value="Bardo"/);
    assert.match(container.innerHTML, /name="str"[^>]*value="17"/);
    assert.match(container.innerHTML, /data-dungeon-details="sheet-edit" open/, "o painel continua aberto");
    assert.notEqual(state.sheet.attributes_lww.name, "Kael", "a ficha em si não mudou");
  });
}

test("depois da falha, salvar de novo com o disco livre grava e limpa o rascunho", async () => {
  const { state, store, disco, salva } = await fichaNaTela();
  disco.erro = CHEIO;
  await salva(CAMPOS);
  disco.erro = null;
  await salva(CAMPOS);
  assert.equal(state.campaignNotice, 'Ficha salva: "Kael".');
  assert.equal(state.noticeError, false);
  assert.equal(state.sheetEditDraft, null);
  const doc = await store.loadCampaign(state.campaignId);
  assert.equal(doc.sheetsById[doc.activeSheetId].attributes_lww.name, "Kael");
});

test("o que ficou digitado não aparece na ficha de outra campanha nem em outra ficha", async () => {
  const { state, store, disco, salva } = await fichaNaTela();
  const primeira = state.campaignId;
  await createAndSelectCampaign(state, "Outra", { store });
  const outra = state.campaignId;
  await openSavedCampaign(state, primeira, store);
  disco.erro = CHEIO;
  await salva(CAMPOS);
  disco.erro = null;
  const nova = { ...state, sheet: { ...state.sheet, character_id: "nova-ficha" } };
  assert.equal(renderSheetScreen(nova).includes('value="Kael"'), false, "outra ficha da mesma campanha");
  await openSavedCampaign(state, outra, store);
  assert.equal(renderSheetScreen(state).includes('value="Kael"'), false, "outra campanha");
});

test("falha que chega depois de trocar de campanha não leva o rascunho para a outra", async () => {
  const { state, store } = await mesaAberta();
  const lento = Object.assign(Object.create(store), {
    appendOp: async () => { await createAndSelectCampaign(state, "Outra", { store }); throw CHEIO(); },
  });
  await assert.rejects(updateSheetBasicInfo(state, { name: "Kael" }, { store: lento }), /não foi salva/);
  assert.equal(state.sheetEditDraft, null);
});

test("recusa da mesa mantém o motivo dela, e o que foi digitado fica", async () => {
  const { state, store } = await mesaAberta();
  const recusa = Object.assign(Object.create(store), { appendOp: async () => ({ duplicate: true }) });
  await assert.rejects(updateSheetBasicInfo(state, { name: "Kael" }, { store: recusa }), /Esta ação não foi aplicada/);
  assert.equal(state.sheetEditDraft.name, "Kael");
});

test("sem campanha aberta: a mudança vale na tela e o aviso não diz que salvou", async () => {
  const state = createDungeonSessionState({ viewerRole: "gm", campaignId: "", syncPeer: null });
  await dispatchDungeonFormSubmit("edit-sheet-form", state, alvoDoForm(CAMPOS), { settle: (p) => p, viewOpts: { store: aparelho().store } });
  assert.equal(state.sheet.attributes_lww.name, "Kael");
  assert.doesNotMatch(state.campaignNotice, /Ficha salva/);
  assert.match(state.campaignNotice, /só nesta tela.*crie uma campanha/);
});

test("jogador na mesa do Mestre: o aviso diz que falta o Mestre aceitar", async () => {
  const state = createDungeonSessionState({ viewerRole: "player", campaignId: "camp-x", joinMode: "p2p_player" });
  state.syncPeer = { dispatchOp: async (op) => op };
  await updateSheetBasicInfo(state, { name: "Kael" }, { store: aparelho().store });
  assert.equal(state.campaignNotice, 'Quando o Mestre aceitar, a ficha "Kael" muda.');
  await applySheetLevelUp(state, aparelho().store, "libre");
  assert.equal(state.campaignNotice, `Quando o Mestre aceitar, o nível ${(Number(state.sheet.attributes_lww.level) || 1) + 1} vale.`);
});

test("subir de nível, mochila e ação com o disco cheio: dizem que não salvou", async () => {
  const { state, store, disco } = await mesaAberta();
  const nivel = state.sheet.attributes_lww.level;
  disco.erro = CHEIO;
  state.levelUpOpen = true;
  const falhou = /A ficha não foi salva\. O armazenamento deste aparelho está cheio/;
  await assert.rejects(applySheetLevelUp(state, store, "libre"), falhou);
  assert.equal(state.levelUpOpen, true, "o assistente continua aberto para tentar de novo");
  assert.equal(state.sheet.attributes_lww.level, nivel);
  await assert.rejects(mutateSheetInventory(state, "add", { label: "Corda" }, store), falhou);
  await assert.rejects(addCustomSheetAction(state, { label: "Arco", roll: "1d20" }, { store }), falhou);
});

test("campanha que nunca teve convite: abrir não acusa falta da chave do Mestre", async () => {
  const { state, store } = await mesaAberta();
  assert.equal(state.campaignDoc.gmRouteId, "local");
  const antes = state.campaignNotice;
  assert.equal(await resumeHostSession(state, { store }), "none");
  assert.equal(state.campaignNotice, antes);
  assert.equal(state.noticeError, false);
});

test("campanha que já não está no aparelho: o motivo é esse, não o navegador", async () => {
  const { state, store } = await mesaAberta();
  await store.deleteCampaign(state.campaignId);
  await assert.rejects(updateSheetBasicInfo(state, { name: "Kael" }, { store }), /não foi salva\. Campanha não encontrada.*Acampamento/);
});

test("campanha com convite gravado e sem a chave: o aviso continua", async () => {
  const { state, store } = await mesaAberta();
  state.campaignDoc.gmRouteId = "rota-do-mestre";
  await resumeHostSession(state, { store });
  assert.match(state.campaignNotice, /chave do Mestre desta mesa não está neste aparelho/);
});

test("o aviso de erro cresce com o texto: o botão Fechar nunca fica cortado", () => {
  const css = readFileSync(new URL("../client/css/sv-ficha.css", import.meta.url), "utf8");
  assert.match(css, /\.dungeon-notice-erro \{[^}]*max-height: none;/);
});

const arquivoLyra = () => ({ bytes: new TextEncoder().encode(JSON.stringify({
  kind: "voxchar", format: 1, system: { id: "5e", version: 1 },
  sheet: { attributes_lww: { name: "Lyra", class_name: "Ladina", level: 3, armor_class: 14, abilities: { str: 10 } }, inventory_orset: {}, sheet_meta: { notes_public: "" } },
})) });

/** Ficha com um rascunho guardado por uma gravação que falhou. */
async function comRascunho() {
  const tela = await fichaNaTela();
  tela.disco.erro = CHEIO;
  await tela.salva(CAMPOS);
  tela.disco.erro = null;
  assert.equal(tela.state.sheetEditDraft.name, "Kael", "há rascunho");
  return tela;
}

test("importar por cima descarta o rascunho: o formulário mostra o que veio do arquivo", async () => {
  const { state, store } = await comRascunho();
  state.voxcharOver = { armed: true, pending: null };
  assert.equal((await importVoxchar(state, arquivoLyra(), { store })).ok, true);
  assert.equal(state.sheetEditDraft.name, "Kael", "só escolher o arquivo ainda não descarta");
  state.sheetEditIssues = [{ field: "sheetName", message: "antigo" }];
  assert.equal((await confirmVoxcharOver(state, { store })).ok, true);
  assert.equal(state.sheetEditDraft, null);
  assert.deepEqual(state.sheetEditIssues, []);
  assert.match(renderSheetScreen(state), /name="sheetName"[^>]*value="Lyra"/);
});

test("importar por cima que não gravou guarda o rascunho e diz que não salvou", async () => {
  const { state, store, disco } = await comRascunho();
  state.voxcharOver = { armed: true, pending: null };
  await importVoxchar(state, arquivoLyra(), { store });
  disco.erro = CHEIO;
  await assert.rejects(confirmVoxcharOver(state, { store }), /A ficha não foi salva\. O armazenamento/);
  assert.equal(state.sheetEditDraft.name, "Kael");
});

test("restaurar a cópia da mesma campanha descarta o rascunho", async () => {
  const { state, store } = await comRascunho();
  const campaign = await store.loadCampaign(state.campaignId);
  await saveRestoredPackage(state, { campaign, blobs: new Map() }, store, "voxrpg-zip", { overwrite: true });
  assert.equal(state.sheetEditDraft, null);
});

test("'Descartar o que digitei' aparece só com rascunho, volta aos valores da ficha e leva o foco ao Salvar", async () => {
  const { state } = await comRascunho();
  assert.match(renderSheetScreen(state), /data-hud-op="sheet-edit-discard"[^>]*>Descartar o que digitei</);
  await runHudOp(state, { dataset: { hudOp: "sheet-edit-discard" } });
  const html = renderSheetScreen(state);
  assert.equal(html.includes("sheet-edit-discard"), false);
  assert.equal(html.includes('value="Kael"'), false);
  assert.equal(state.hudPanelFocus, "[data-edit-save]");
});

for (const [caso, lojas] of [["snapshot", ["snapshots"]], ["linha da campanha", ["campaigns"]]]) {
  test(`op gravada e só a gravação de ${caso} falha: é sucesso, e o item entra uma vez`, async () => {
    const { state, store, disco } = await mesaAberta({ snapshotInterval: 1 });
    const cordas = (s) => s.inventoryItems.filter((i) => i.label === "Corda").length;
    Object.assign(disco, { erro: CHEIO, lojas });
    await mutateSheetInventory(state, "add", { label: "Corda" }, store);
    assert.equal(state.campaignNotice, 'Item "Corda" adicionado à mochila.');
    assert.equal(cordas(state.sheet), 1);
    disco.erro = null;
    await openSavedCampaign(state, state.campaignId, store);
    assert.equal(cordas(state.sheet), 1, "está no aparelho, uma vez só");
    await mutateSheetInventory(state, "add", { label: "Tocha" }, store);
    await openSavedCampaign(state, state.campaignId, store);
    assert.equal(cordas(state.sheet), 1, "o snapshot seguinte não repete a op");
  });
}

/** As ações da ficha que avisam, com o texto de quando gravou. */
const ACOES = [
  ["incluir na mochila", (s, store) => mutateSheetInventory(s, "add", { label: "Corda" }, store), 'Item "Corda" adicionado à mochila.', 'o item "Corda" entra na mochila.'],
  ["mudar a mochila", (s, store) => mutateSheetInventory(s, "set_qty", { itemId: s.sheet.inventoryItems[0]?.id, qty: 3 }, store), "Mochila atualizada.", "a mochila muda."],
  ["incluir ação", (s, store) => addCustomSheetAction(s, { label: "Arco", roll: "1d20" }, { store }), 'Ação "Arco" adicionada à ficha.', 'a ação "Arco" entra na ficha.'],
  ["descanso longo", (s, store) => longRestSheet(s, { store }), "Descanso longo concluído.", "o descanso longo vale."],
  ["descanso curto", (s, store) => shortRestSheet(s, { store }), "Descanso curto concluído.", "o descanso curto vale."],
];
const SO_NA_TELA = " Vale só nesta tela: para guardar, crie uma campanha no Acampamento.";

for (const [nome, faz, gravou, espera] of ACOES) {
  test(`${nome}: o aviso separa gravado, esperando o Mestre e só nesta tela`, async () => {
    const { state, store } = await mesaAberta();
    await mutateSheetInventory(state, "add", { label: "Odre" }, store);
    await faz(state, store);
    assert.equal(state.campaignNotice, gravou);

    const solta = createDungeonSessionState({ viewerRole: "gm", campaignId: "", syncPeer: null });
    await faz(solta, store);
    assert.equal(solta.campaignNotice, gravou + SO_NA_TELA);

    const jogador = createDungeonSessionState({ viewerRole: "player", campaignId: "camp-x", joinMode: "p2p_player" });
    jogador.syncPeer = { dispatchOp: async (op) => op };
    await faz(jogador, store);
    assert.equal(jogador.campaignNotice, `Quando o Mestre aceitar, ${espera}`);
  });
}

test("remover ação e subir de nível sem campanha: valem só nesta tela", async () => {
  const state = createDungeonSessionState({ viewerRole: "gm", campaignId: "", syncPeer: null });
  const { store } = aparelho();
  await addCustomSheetAction(state, { label: "Arco", roll: "1d20" }, { store });
  const { id } = state.sheet.sheet_meta.clickable_actions.find((a) => a.label === "Arco");
  await removeCustomSheetAction(state, id, { store });
  assert.equal(state.campaignNotice, `Ação "Arco" removida.${SO_NA_TELA}`);
  await applySheetLevelUp(state, store, "libre");
  assert.match(state.campaignNotice, /^Nível \d+ alcançado .*Vale só nesta tela/);
});
