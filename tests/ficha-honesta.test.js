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
  updateSheetBasicInfo,
} from "../client/js/dungeon/dungeon-persistence.js";
import { createDungeonSessionState } from "../client/js/dungeon/dungeon-state.js";
import { renderSheetScreen } from "../client/js/dungeon/screen-sheet.js";
import { resumeHostSession } from "../client/js/dungeon/vtt-host-wire.js";
import { createMemoryVttBackend, createVttStore } from "../client/js/dungeon/vtt-store.js";
import { installFakeDom } from "./helpers/cov-t6-dom.mjs";

installFakeDom();

const CHEIO = () => new DOMException("The quota has been exceeded.", "QuotaExceededError");
const BLOQUEADO = () => new DOMException("The operation is insecure.", "SecurityError");
const ABORTADO = () => new Error("Transação IndexedDB abortada.");

/** Store sobre um disco em memória que passa a recusar gravações quando `disco.erro` está definido. */
function aparelho() {
  const disco = { erro: null };
  const backend = createMemoryVttBackend();
  const put = backend.put;
  backend.put = async (...args) => { if (disco.erro) throw disco.erro(); return put(...args); };
  return { disco, store: createVttStore(backend) };
}

async function mesaAberta() {
  const { disco, store } = aparelho();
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
  assert.equal(state.campaignNotice, 'A ficha "Kael" muda quando o Mestre aceitar.');
  await applySheetLevelUp(state, aparelho().store, "libre");
  assert.equal(state.campaignNotice, "O nível 2 vale quando o Mestre aceitar.".replace("2", String((Number(state.sheet.attributes_lww.level) || 1) + 1)));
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
