/**
 * @file Volta da conta sem aviso falso: as palavras mostram de quem é a conta antes de entrar, o pedido à malha só é
 * anunciado quando saiu, a conta sem nome recebe o do cartão público, a senha sem e-mail sugere o e-mail e o arquivo da
 * conta só sai com senha. Módulos reais; só o DOM (mini-DOM do repo), a rede e o envio do pedido são falsos.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { makeEl, installDom, settle, waitFor } from "./helpers/cov-t5-dom.mjs";

const sessionData = new Map();
globalThis.sessionStorage = {
  getItem: (k) => (sessionData.has(k) ? sessionData.get(k) : null),
  setItem: (k, v) => void sessionData.set(k, String(v)),
  removeItem: (k) => void sessionData.delete(k),
  clear: () => sessionData.clear(),
};

const onboarding = await import("../client/js/app/onboarding.js");
const email = await import("../client/js/app/onboarding-email.js");
const localAccount = await import("../client/js/identity/index.js");
const profileDirectory = await import("../client/js/profile-directory.js");
const profileCard = await import("../client/js/profile-card.js");
const meshProfile = await import("../client/js/mesh-profile.js");
const centralMemory = await import("../client/js/central-memory.js");
const identityMeta = await import("../client/js/profile-identity-meta.js");
const { submitNeedsEntry } = await import("../client/js/app/read-first.js");
const accountScreen = await import("../client/js/app/profile-screen-account.js");

const CONFIRM_IDS = ["genesis-confirm-title", "genesis-confirm-text", "genesis-confirm-name", "btn-genesis-confirm-yes", "btn-genesis-confirm-back"];
const OFFLINE = async () => {
  throw new TypeError("sem rede no teste");
};
/** Servidor de memória que responde e não tem nada. */
const EMPTY_SERVER = async (url) => {
  if (!String(url).endsWith("/memory/sync")) throw new TypeError("sem rede no teste");
  return { ok: true, status: 200, json: async () => ({ status: "ok", upToDate: true, revision: 1 }) };
};

const FOTO = "https://exemplo.test/ana.png";

/** Aparelho limpo depois de criar uma conta sem nome; devolve as palavras, a rota e o cartão público assinado dela. */
async function wipedDevice() {
  globalThis.fetch = OFFLINE;
  localStorage.clear();
  sessionStorage.clear();
  globalThis.location = { hash: "#/", search: "", reload() { this.reloads = (this.reloads || 0) + 1; } };
  globalThis.window.location = globalThis.location;
  await localAccount.ensureLocalAccount();
  const words = (await localAccount.getAccountPhrase()).words.join(" ");
  const routeId = await localAccount.getRouteId();
  const card = await profileCard.buildSignedProfileCard({ displayName: "Ana Teste", bio: "Mestra de mesa", avatarUrl: FOTO, pronouns: "ela/dela" });
  await localAccount.wipeLocalAccount();
  localStorage.clear();
  localStorage.setItem("vox-central-memory-chosen-v2", "http://memoria.teste");
  return { words, routeId, card };
}

/** Servidor de memória que entrega `server.cards` e guarda em `server.sent` os cartões da conta que recebeu. */
function memoryServer(routeId, cards = []) {
  const server = { cards, sent: [], revision: 0 };
  globalThis.fetch = async (url, opts = {}) => {
    if (!String(url).endsWith("/memory/sync")) throw new TypeError("sem rede no teste");
    server.sent.push(...(JSON.parse(opts.body).profiles || []).filter((c) => c.routeId === routeId));
    const profiles = server.cards.map((signedCard) => ({ routeId, signedCard }));
    return { ok: true, status: 200, json: async () => ({ status: "ok", revision: (server.revision += 1), posts: [], tombstones: [], profiles }) };
  };
  return server;
}

/** O que a conta ativa mostra neste aparelho. */
const localProfile = () => {
  const { bio = "", avatarUrl = "" } = localAccount.getProfileEnrichment() || {};
  return { name: localAccount.getDisplayName(), bio, avatarUrl, pronouns: identityMeta.getLocalIdentityMeta(localAccount.getCachedRouteIdSync()).pronouns };
};

/** "Já tenho conta" aberto num DOM falso, com os campos dados. */
function openHave(values = {}) {
  const steps = ["entry", "have", "confirm", "pact"].map((k) => makeEl({ dataset: { genesisStep: k }, hidden: k !== "have" }));
  const container = makeEl({ id: "modal-container", kids: { ".genesis-panel--steps": makeEl() }, kidsAll: { "[data-genesis-step]": steps } });
  const ids = { "modal-container": container, "oauth-enrich-error": makeEl({ hidden: true }), "oauth-mesh-status": makeEl() };
  const fields = ["form-oauth-restore-passphrase", "btn-oauth-restore-passphrase", "oauth-restore-email-input", "oauth-sovereign-passphrase-input", "oauth-restore-kit-text", "oauth-restore-phrase"];
  for (const id of [...CONFIRM_IDS, ...fields]) ids[id] = makeEl({ value: values[id] || "" });
  installDom({ ids });
  onboarding.openOAuthEnrichModal({ withPact: true });
  return { ids, error: ids["oauth-enrich-error"], shown: () => steps.find((s) => !s.hidden)?.dataset.genesisStep };
}

const submit = (dom) => dom.ids["form-oauth-restore-passphrase"].fire("submit");
const text = (dom) => dom.ids["genesis-confirm-text"].textContent;
const answered = (dom) => waitFor(() => text(dom) && !/Conferindo/.test(text(dom)));

test("palavras de uma conta que ninguém conhece: pergunta antes de entrar e 'Voltar e corrigir' não deixa rastro", async () => {
  const { words } = await wipedDevice();
  globalThis.fetch = EMPTY_SERVER;
  const dom = openHave({ "oauth-restore-phrase": words });
  await submit(dom);
  assert.equal(dom.shown(), "confirm", "a confirmação vem antes de entrar");
  assert.equal(localAccount.getCachedRouteIdSync() || "", "", "nenhuma chave entrou no aparelho");
  await answered(dom);
  assert.match(text(dom), /Ainda não achamos nada desta conta\. Confira as palavras/);
  dom.ids["btn-genesis-confirm-back"].onclick();
  assert.equal(dom.shown(), "have", "volta às palavras");
  dom.ids["btn-genesis-confirm-yes"].onclick();
  await settle();
  assert.equal(localAccount.getCachedRouteIdSync() || "", "", "o botão da vez anterior não vale mais");
});

test("palavras de uma conta conhecida: mostra o nome e, no sim, entra já com ele", async () => {
  const { words, routeId } = await wipedDevice();
  profileDirectory.setProfileCard(routeId, { name: "Ana Teste" }, { fromNetwork: true });
  const dom = openHave({ "oauth-restore-phrase": words });
  await submit(dom);
  await waitFor(() => dom.shown() !== "confirm" || /Ana/.test(text(dom)));
  assert.match(text(dom), /Esta conta é de Ana Teste/);
  assert.equal(dom.ids["genesis-confirm-name"].hidden, true, "não pergunta o que já sabe");
  dom.ids["btn-genesis-confirm-yes"].onclick();
  await waitFor(() => dom.shown() === "pact");
  assert.equal(await localAccount.getRouteId(), routeId);
  assert.equal(localAccount.getDisplayName(), "Ana Teste");
});

test("sem rede: diz que não dá para conferir, e o nome digitado vale", async () => {
  const { words, routeId } = await wipedDevice();
  const dom = openHave({ "oauth-restore-phrase": words });
  await submit(dom);
  await answered(dom);
  assert.match(text(dom), /não dá para conferir agora/);
  assert.doesNotMatch(text(dom), /não achamos/);
  assert.equal(dom.ids["genesis-confirm-name"].hidden, false);
  dom.ids["genesis-confirm-name"].value = "Ana Digitada";
  dom.ids["btn-genesis-confirm-yes"].onclick();
  await waitFor(() => dom.shown() === "pact");
  assert.equal(await localAccount.getRouteId(), routeId);
  assert.equal(localAccount.getDisplayName(), "Ana Digitada");
});

/** Malha falsa: `sent` diz se o pedido sai; conta os envios e guarda o pedido como a real. */
function fakeMesh(sent) {
  const mesh = { requests: 0, pending: null };
  email.setMeshOpsForTest({
    vault: { meshVaultAddress: async (pass, mail) => `${mail}|${pass}`, loadMeshPending: () => mesh.pending },
    flow: {
      requestFromMesh: async (mail, pass) => {
        mesh.requests += 1;
        mesh.pending = { address: `${mail}|${pass}` };
        return { ok: true, viaRelay: sent() };
      },
    },
    ops: { collect: async () => ({ ok: false, reason: "waiting" }), restore: async () => ({ ok: false }), cancel: () => { mesh.pending = null; } },
  });
  return mesh;
}

test("pedido à malha que não saiu: não diz que pediu, e tocar em Entrar de novo reenvia", async () => {
  await wipedDevice();
  const dom = openHave();
  let online = false;
  const mesh = fakeMesh(() => online);
  const creds = { email: "ana@teste.local", pass: "senha de teste bem longa" };
  try {
    await email.startMeshRestore(creds, () => {});
    assert.equal(dom.ids["oauth-mesh-status"].textContent, "", "nada de 'pedimos'");
    assert.match(dom.error.textContent, /não conseguimos pedir à sua rede/);
    assert.equal(email.readGenesisResume(), null, "a recarga não retoma uma espera que não existe");
    online = true;
    await email.startMeshRestore(creds, () => {});
    assert.equal(mesh.requests, 2, "reenviou");
    assert.match(dom.ids["oauth-mesh-status"].textContent, /Se errou algum deles, corrija/, "quem errou a senha fica sabendo");
    assert.equal(dom.error.hidden, true);
    await email.startMeshRestore(creds, () => {});
    assert.equal(mesh.requests, 2, "pedido que saiu não é refeito: a espera não recomeça");
  } finally {
    email.stopMeshPoll();
    email.setMeshOpsForTest(null);
  }
});

test("senha sem e-mail e nada achado: sugere preencher o e-mail usado na cópia", async () => {
  await wipedDevice();
  const dom = openHave({ "oauth-sovereign-passphrase-input": "senha de teste bem longa" });
  email.handleRestoreFailure({ notFound: true, reason: "Nenhum cofre encontrado." }, { email: "", pass: "x" }, () => {});
  assert.match(dom.error.textContent, /Se você usou um e-mail ao guardar a cópia/);
  email.handleRestoreFailure({ notFound: true, noServer: true }, { email: "", pass: "x" }, () => {});
  assert.match(dom.error.textContent, /Nenhum servidor respondeu.*Se você usou um e-mail/);
});

/** Conta de volta neste aparelho, sem nome (as chaves não o trazem). */
async function namelessAccount() {
  const { words, routeId } = await wipedDevice();
  await localAccount.restoreFromPhrase(words);
  assert.equal(localAccount.getDisplayName(), "", "a conta volta sem nome");
  return routeId;
}

test("nome tardio: a conta ativa sem nome adota o do cartão público dela, e um nome escolhido não é trocado", async () => {
  const routeId = await namelessAccount();
  const ui = await import("../client/js/app/onboarding-oauth-ui.js");
  assert.equal(typeof ui.adoptOwnCardName, "function", "há quem adote o nome tardio");
  assert.equal(ui.adoptOwnCardName(), false, "sem cartão não inventa nome");
  profileDirectory.setProfileCard(routeId, { name: "Ana Teste" }, { fromNetwork: true });
  assert.equal(ui.adoptOwnCardName(), true);
  assert.equal(localAccount.getDisplayName(), "Ana Teste");
  localAccount.setDisplayName("Outro Nome");
  assert.equal(ui.adoptOwnCardName(), false);
  assert.equal(localAccount.getDisplayName(), "Outro Nome");
});

test("exportar o arquivo da conta sem senha: não baixa nada, explica e leva ao campo", async () => {
  await wipedDevice();
  await localAccount.ensureLocalAccount();
  const downloads = [];
  globalThis.URL.createObjectURL = (b) => { downloads.push(b); return "blob:x"; };
  globalThis.URL.revokeObjectURL = () => {};
  const btn = makeEl();
  const pass = makeEl({ value: "   " });
  installDom({ ids: { "btn-export-account": btn, "input-sovereignty-passphrase": pass } });
  accountScreen.bindSovereigntyBackup(true, "about", undefined);
  await btn.fire("click");
  assert.equal(downloads.length, 0, "nada sai em claro");
  assert.equal(pass.focused, 1);
});

test("volta com cartão público: traz bio, foto e pronomes junto do nome, e nunca publica campos vazios", async () => {
  const { words, routeId, card } = await wipedDevice();
  const server = memoryServer(routeId, [card]);
  const dom = openHave({ "oauth-restore-phrase": words });
  await submit(dom);
  await waitFor(() => /Ana Teste/.test(text(dom)));
  dom.ids["btn-genesis-confirm-yes"].onclick();
  await waitFor(() => dom.shown() === "pact");
  await settle();
  await centralMemory.joinOrStartSync();
  await centralMemory.syncWithCentralMemory();
  assert.deepEqual(localProfile(), { name: "Ana Teste", bio: "Mestra de mesa", avatarUrl: FOTO, pronouns: "ela/dela" });
  assert.deepEqual(server.sent.filter((c) => !c.bio || !c.avatarUrl), [], "nenhum cartão vazio saiu");
  const published = await meshProfile.syncMeshProfileCard();
  assert.deepEqual([published.bio, published.avatarUrl, published.pronouns], ["Mestra de mesa", FOTO, "ela/dela"]);
});

/** Conta que voltou sem rede e com o nome digitado: o cartão dela fica segurado. */
async function heldAccount() {
  const device = await wipedDevice();
  await localAccount.restoreFromPhrase(device.words);
  const { withName } = await import("../client/js/app/onboarding-oauth-ui.js");
  await withName({ ok: true, routeId: device.routeId, displayName: "" }, "Ana Digitada");
  assert.equal(profileDirectory.isOwnCardHeld(device.routeId), true);
  return device;
}

/** Último cartão assinado desta conta que o servidor recebeu. */
const lastSigned = (server) => server.sent.map((c) => c.signedCard).filter(Boolean).at(-1);

test("volta sem rede: nada é publicado por cima; o cartão que chega depois completa o perfil e libera", async () => {
  const { routeId, card } = await heldAccount();
  assert.equal(await meshProfile.syncMeshProfileCard(), null, "a malha espera");
  const server = memoryServer(routeId, [card]);
  await centralMemory.syncWithCentralMemory();
  assert.deepEqual(server.sent, [], "nenhum cartão desta conta saiu antes da resposta");
  assert.deepEqual(localProfile(), { name: "Ana Digitada", bio: "Mestra de mesa", avatarUrl: FOTO, pronouns: "ela/dela" }, "o nome digitado fica");
  assert.equal((await meshProfile.syncMeshProfileCard()).bio, "Mestra de mesa", "publica de novo, completo");
});

test("quem nunca teve cartão: o servidor respondeu que não há nada, e o cartão novo sai sozinho", async () => {
  const { routeId } = await heldAccount();
  const server = memoryServer(routeId);
  await centralMemory.syncWithCentralMemory();
  assert.equal(profileDirectory.isOwnCardHeld(routeId), false, "não fica segurado sem prazo");
  assert.ok(await waitFor(() => profileDirectory.getProfileCard(routeId)?.signedCard));
  await centralMemory.syncWithCentralMemory();
  assert.equal(lastSigned(server)?.displayName, "Ana Digitada");
});

test("resposta que não conferiu a conta (só 'nada mudou') não solta o cartão", async () => {
  const { routeId } = await heldAccount();
  globalThis.fetch = EMPTY_SERVER;
  await centralMemory.syncWithCentralMemory();
  assert.equal(profileDirectory.isOwnCardHeld(routeId), true);
});

test("segurado, o pedido ao servidor é completo: não repete a revisão já vista", async () => {
  const { routeId } = await wipedDevice();
  memoryServer(routeId);
  await centralMemory.syncWithCentralMemory();
  await localAccount.ensureLocalAccount();
  profileDirectory.setOwnCardHeld(localAccount.getCachedRouteIdSync(), true);
  let asked = null;
  globalThis.fetch = async (_url, opts) => { asked = JSON.parse(opts.body); throw new TypeError("sem rede no teste"); };
  await centralMemory.syncWithCentralMemory();
  assert.deepEqual([asked.clientRevision, asked.since], [0, 0]);
});

test("salvar pronomes ou nota com servidor respondendo solta o cartão", async () => {
  const { broadcastActiveIdentityChanges } = await import("../client/js/app/profile-screen-settings.js");
  const pronouns = await heldAccount();
  memoryServer(pronouns.routeId);
  identityMeta.setLocalIdentityMeta(pronouns.routeId, { pronouns: "elu/delu" });
  broadcastActiveIdentityChanges();
  assert.ok(await waitFor(() => profileDirectory.getProfileCard(pronouns.routeId)?.signedCard?.pronouns === "elu/delu"));
  const note = await heldAccount();
  memoryServer(note.routeId);
  (await import("../client/js/profile-note.js")).setNote(note.routeId, "volto já");
  assert.equal((await meshProfile.syncMeshProfileCard())?.note, "volto já", "a nota chama só a publicação do cartão");
});

/** Salva o nome pelo formulário do Perfil. */
async function saveName(routeId, value) {
  const form = makeEl();
  installDom({ ids: { "form-display-name": form, "input-display-name": makeEl({ value }) } });
  (await import("../client/js/app/profile-screen-settings.js")).bindDisplayNameAndOAuthButtons(routeId, "about");
  await form.fire("submit");
  await settle();
  await centralMemory.joinOrStartSync();
}

test("editar o nome sem internet mantém o cartão segurado; na volta da rede sai o nome novo com a bio e a foto antigas", async () => {
  const { routeId, card } = await heldAccount();
  await saveName(routeId, "Ana Nova");
  assert.equal(profileDirectory.isOwnCardHeld(routeId), true, "a busca falhou: nada de soltar");
  const server = memoryServer(routeId, [card]);
  await centralMemory.syncWithCentralMemory();
  assert.ok(await waitFor(() => profileDirectory.getProfileCard(routeId)?.signedCard?.displayName === "Ana Nova"));
  await centralMemory.syncWithCentralMemory();
  const sent = lastSigned(server);
  assert.deepEqual([sent.displayName, sent.bio, sent.avatarUrl], ["Ana Nova", "Mestra de mesa", FOTO]);
  assert.deepEqual(server.sent.filter((c) => !c.bio || !c.avatarUrl), []);
});

test("volta pelo arquivo, que só traz o nome: bio e foto vêm do cartão público, na entrada e no Perfil", async () => {
  const { finishWithName } = await import("../client/js/app/onboarding-oauth-ui.js");
  /** Importa o arquivo da conta num aparelho limpo pelo caminho dado e devolve o servidor. */
  const comeBack = async (enter) => {
    const { words, routeId, card } = await wipedDevice();
    await localAccount.restoreFromPhrase(words);
    localAccount.setDisplayName("Ana Teste");
    const file = await localAccount.exportAccountBundle("senha de teste bem longa");
    await localAccount.wipeLocalAccount();
    localStorage.clear();
    localStorage.setItem("vox-central-memory-chosen-v2", "http://memoria.teste");
    const server = memoryServer(routeId, [card]);
    await enter(typeof file === "string" ? file : JSON.stringify(file));
    await centralMemory.syncWithCentralMemory();
    await centralMemory.syncWithCentralMemory();
    assert.equal(localAccount.getCachedRouteIdSync(), routeId);
    assert.deepEqual([localProfile().bio, localProfile().avatarUrl], ["Mestra de mesa", FOTO]);
    assert.deepEqual(server.sent.filter((c) => !c.bio || !c.avatarUrl), [], "nenhum cartão vazio saiu");
  };
  await comeBack(async (file) => {
    const acc = await localAccount.importAccountBundle(file, "senha de teste bem longa", { asFile: true });
    installDom({ ids: { "genesis-confirm-text": makeEl() } });
    await finishWithName(makeEl(), { ok: true, routeId: acc.routeId, displayName: "Ana Teste" }, () => {});
  });
  await comeBack(async (file) => {
    const input = makeEl({ files: [{ text: async () => file }] });
    installDom({ ids: { "file-import-account": input, "input-sovereignty-passphrase": makeEl({ value: "senha de teste bem longa" }) } });
    accountScreen.bindSovereigntyBackup(true, "about", undefined);
    await input.fire("change");
    assert.ok(await waitFor(() => localAccount.getCachedRouteIdSync()));
    await settle();
  });
});

test("Perfil diz quando o cartão público ainda não foi publicado", async () => {
  const { renderProfileActions } = await import("../client/js/render/profile-settings.js");
  const base = { address: "vx_teste", isCurrentWallet: true, meshDiscoverable: true };
  assert.match(renderProfileActions({ ...base, cardHeld: true }), /ainda não foi publicado/);
  assert.doesNotMatch(renderProfileActions(base), /ainda não foi publicado/);
  assert.doesNotMatch(renderProfileActions({ ...base, meshDiscoverable: false, cardHeld: true }), /ainda não foi publicado/, "quem desligou a busca não espera nada");
});

test("cartão guardado com a assinatura quebrada não é adotado e a publicação segue segurada", async () => {
  const { words, routeId, card } = await wipedDevice();
  await localAccount.restoreFromPhrase(words);
  profileDirectory.setProfileCard(routeId, { name: "Ana Teste", signedCard: { ...card, bio: "texto de outra pessoa" } }, { fromNetwork: true });
  const { withName } = await import("../client/js/app/onboarding-oauth-ui.js");
  await withName({ ok: true, routeId, displayName: "" }, "Ana Teste");
  assert.equal(localProfile().bio, "");
  assert.equal(await meshProfile.syncMeshProfileCard(), null);
});

test("quem volta pelos guardiões num aparelho novo salva o nome sem passar pela entrada", () => {
  assert.equal(submitNeedsEntry({ id: "form-guardian-recover-name" }), false);
});

test("confirmação pelo teclado: o foco vai ao título e Enter no nome confirma", async () => {
  const { words } = await wipedDevice();
  const dom = openHave({ "oauth-restore-phrase": words });
  await submit(dom);
  assert.equal(dom.ids["genesis-confirm-title"].focused, 1, "o foco não fica perdido na página");
  const key = (over) => ({ key: "Enter", prevented: false, preventDefault() { this.prevented = true; }, ...over });
  const field = dom.ids["genesis-confirm-name"];
  field.onkeydown?.(key({ key: "a" }));
  field.onkeydown?.(key({ isComposing: true }));
  assert.equal(dom.ids["btn-genesis-confirm-yes"].clicks, 0);
  field.onkeydown?.(key());
  assert.equal(dom.ids["btn-genesis-confirm-yes"].clicks, 1);
});

test("servidor com mais de 8 KB de dados: a resposta é lida inteira e o cartão público chega", async () => {
  const { routeId, card } = await heldAccount();
  const profiles = [...Array(40)].map((_, i) => ({ routeId: `vx_outra_${i}`, bio: "x".repeat(400) }));
  const body = JSON.stringify({ status: "ok", revision: 1, posts: [], tombstones: [], profiles: [...profiles, { routeId, signedCard: card }] });
  assert.ok(body.length > 8192);
  globalThis.fetch = async () => ({ ok: true, status: 200, text: async () => body });
  assert.equal((await centralMemory.syncWithCentralMemory()).ok, true);
  assert.equal(localProfile().bio, "Mestra de mesa");
});
