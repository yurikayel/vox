/**
 * @file Cartão público de quem volta: a tela `#/sync` também o segura, uma resposta com o cartão nunca vira "não existe", o
 * bloqueio local não vale para a própria conta e há saída manual sem servidor. Módulos reais; só o DOM e a rede são falsos.
 */
import "./setup.js";
import { entradaCompleta } from "./helpers/entrada-completa.js";
import test from "node:test";
import assert from "node:assert/strict";
import { makeEl, installDom, settle, waitFor } from "./helpers/cov-t5-dom.mjs";

await import("../client/js/app/onboarding.js");
const localAccount = await import("../client/js/identity/index.js");
const profileDirectory = await import("../client/js/profile-directory.js");
const profileCard = await import("../client/js/profile-card.js");
const meshProfile = await import("../client/js/mesh-profile.js");
const centralMemory = await import("../client/js/central-memory.js");
const moderation = await import("../client/js/moderation.js");
const vault = await import("../client/js/vault/index.js");
const { handleProfileCardHello } = await import("../client/js/peers-gossip.js");
const { showSyncScreen } = await import("../client/js/app/screens-sync.js");
const { withName } = await import("../client/js/app/onboarding-oauth-ui.js");
const { bindDisplayNameAndOAuthButtons } = await import("../client/js/app/profile-screen-settings.js");
const { renderProfileActions } = await import("../client/js/render/profile-settings.js");

const FOTO = "https://exemplo.test/ana.png";
const PASS = "senha de teste bem longa";
const DAY_MS = 864e5;

/** Limpa o aparelho e deixa um servidor de memória escolhido, ainda sem rede. */
async function wipe() {
  globalThis.fetch = async () => { throw new TypeError("sem rede no teste"); };
  await localAccount.wipeLocalAccount();
  localStorage.clear();
  entradaCompleta();
  localStorage.setItem("vox-central-memory-chosen-v2", "http://memoria.teste");
}

/** Conta da Ana criada em outro aparelho: palavras, rota, cartão público, retirada da busca, cartão vencido e QR. */
async function anaElsewhere() {
  globalThis.location = { hash: "#/", search: "", pathname: "/", reload() {} };
  globalThis.window.location = globalThis.location;
  await wipe();
  await localAccount.ensureLocalAccount();
  localAccount.setDisplayName("Ana Teste");
  const words = (await localAccount.getAccountPhrase()).words.join(" ");
  const fields = { displayName: "Ana Teste", bio: "Mestra de mesa", avatarUrl: FOTO };
  const card = await profileCard.buildSignedProfileCard(fields);
  const revoked = await profileCard.buildRevokeProfileCard();
  const now = Date.now;
  Date.now = () => now() - 40 * DAY_MS;
  const expired = await profileCard.buildSignedProfileCard(fields).finally(() => { Date.now = now; });
  const qr = vault.encodeVaultBundleForUrl((await vault.buildQrSyncRecord(PASS, 277)).record);
  const routeId = await localAccount.getRouteId();
  await wipe();
  return { words, card, revoked, expired, qr, routeId };
}

/** Servidor de memória que devolve as entradas dadas e guarda os cartões assinados da conta que recebeu. */
function memoryServer(routeId, entries) {
  const server = { sent: [], revision: 0 };
  globalThis.fetch = async (url, opts = {}) => {
    if (!String(url).endsWith("/memory/sync")) throw new TypeError("sem rede no teste");
    server.sent.push(...(JSON.parse(opts.body).profiles || []).filter((c) => c.routeId === routeId).map((c) => c.signedCard).filter(Boolean));
    return { ok: true, status: 200, json: async () => ({ status: "ok", revision: (server.revision += 1), posts: [], tombstones: [], profiles: entries }) };
  };
  return server;
}

/** Entrada do diretório com o cartão assinado. */
const entry = (card) => ({ routeId: card.routeId, signedCard: card });

/** Volta pelas palavras e deixa o cartão segurado. */
async function comeBack(ana) {
  await localAccount.restoreFromPhrase(ana.words);
  await withName({ ok: true, routeId: ana.routeId, displayName: "" }, "Ana Teste");
}

/** Publica e sincroniza até o servidor receber o que este aparelho manda. */
async function publishCycle() {
  const card = await meshProfile.syncMeshProfileCard();
  await settle();
  await centralMemory.joinOrStartSync();
  await centralMemory.joinOrStartSync();
  return card;
}

const kept = (card) => [card?.displayName, card?.bio, card?.avatarUrl];

test("volta pela tela #/sync com o QR, que só traz o nome: o servidor nunca recebe bio e foto vazias", async () => {
  const ana = await anaElsewhere();
  const server = memoryServer(ana.routeId, [entry(ana.card)]);
  const form = makeEl();
  const main = makeEl({ id: "app-main", kids: { "#form-sync-vault": form, "#sync-pass": makeEl({ value: PASS }), "#sync-email": makeEl(), "#btn-sync-vault": makeEl() } });
  installDom({ ids: { "app-main": main, "modal-container": makeEl({ id: "modal-container" }) } });
  await showSyncScreen({ bundle: ana.qr });
  await form.fire("submit");
  await settle();
  assert.equal(localAccount.getCachedRouteIdSync(), ana.routeId);
  assert.deepEqual(kept(await publishCycle()), ["Ana Teste", "Mestra de mesa", FOTO]);
  assert.deepEqual(server.sent.filter((c) => !c.bio || !c.avatarUrl), []);
});

test("conta bloqueada antes neste aparelho: a dona volta e recupera o próprio cartão", async () => {
  const ana = await anaElsewhere();
  const server = memoryServer(ana.routeId, [entry(ana.card)]);
  moderation.blockUser(ana.routeId);
  assert.equal(moderation.shouldDropGossip(ana.routeId), true);
  await comeBack(ana);
  assert.deepEqual(kept(await publishCycle()), ["Ana Teste", "Mestra de mesa", FOTO]);
  assert.deepEqual(server.sent.filter((c) => !c.bio), []);
});

test("cartão de par, com a conta bloqueada antes: vale para a dona e segue barrado para os outros", async () => {
  const ana = await anaElsewhere();
  moderation.blockUser(ana.routeId);
  await localAccount.ensureLocalAccount();
  await handleProfileCardHello(ana.card);
  assert.equal(profileDirectory.getProfileCard(ana.routeId), null, "bloqueio de outra pessoa continua valendo");
  await comeBack(ana);
  await handleProfileCardHello(ana.card);
  assert.equal(localAccount.getProfileEnrichment()?.bio, "Mestra de mesa");
});

test("quem tinha saído da busca volta fora dela: nenhum cartão visível é publicado", async () => {
  const ana = await anaElsewhere();
  const server = memoryServer(ana.routeId, [entry(ana.revoked)]);
  await comeBack(ana);
  await publishCycle();
  assert.equal(localAccount.getMeshDiscoverable(), false);
  assert.equal(profileDirectory.isOwnCardHeld(ana.routeId), false);
  assert.deepEqual(server.sent.filter((c) => c.discoverable), []);
});

test("cartão vencido da própria pessoa ainda devolve bio e foto", async () => {
  const ana = await anaElsewhere();
  memoryServer(ana.routeId, [entry(ana.expired)]);
  await comeBack(ana);
  assert.deepEqual(kept(await publishCycle()), ["Ana Teste", "Mestra de mesa", FOTO]);
});

test("o servidor traz um cartão desta conta que não confere: não conclui que ele não existe", async () => {
  const ana = await anaElsewhere();
  const server = memoryServer(ana.routeId, [entry({ ...ana.card, bio: "texto trocado" })]);
  await comeBack(ana);
  assert.equal(await publishCycle(), null);
  assert.equal(profileDirectory.isOwnCardHeld(ana.routeId), true);
  assert.deepEqual(server.sent, []);
});

test("sem servidor, 'Publicar assim mesmo' no Perfil solta e publica; o aviso diz o que se perde", async () => {
  const ana = await anaElsewhere();
  await comeBack(ana);
  const html = renderProfileActions({ address: ana.routeId, isCurrentWallet: true, meshDiscoverable: true, cardHeld: true });
  assert.match(html, /id="btn-publish-held-card"[^>]*>Publicar assim mesmo</);
  assert.match(html, /bio e a foto antigas podem ser trocadas/);
  const btn = makeEl();
  let removed = 0;
  installDom({ ids: { "profile-card-held": makeEl({ remove: () => { removed += 1; } }), "btn-publish-held-card": btn } });
  bindDisplayNameAndOAuthButtons(ana.routeId, "about");
  await settle();
  assert.equal(removed, 0, "sem resposta o aviso fica");
  await btn.fire("click");
  assert.ok(await waitFor(() => profileDirectory.getProfileCard(ana.routeId)?.signedCard));
  assert.equal(profileDirectory.isOwnCardHeld(ana.routeId), false);
  await settle();
  assert.equal(removed, 1);
});

test("marcar 'Aparecer na busca' vale mais que a retirada antiga que o servidor ainda guarda", async () => {
  const ana = await anaElsewhere();
  await comeBack(ana);
  memoryServer(ana.routeId, [entry(ana.revoked)]);
  const box = makeEl({ checked: true });
  installDom({ ids: { "profile-mesh-discoverable": box } });
  bindDisplayNameAndOAuthButtons(ana.routeId, "about");
  await box.fire("change", { target: { checked: true } });
  assert.ok(await waitFor(() => profileDirectory.getProfileCard(ana.routeId)?.signedCard?.discoverable));
  assert.equal(localAccount.getMeshDiscoverable(), true);
});

test("o Perfil redesenhado mostra a escolha nova: visibilidade desmarcada e cartão já solto", async () => {
  const { loadProfileData, invalidateProfileCache } = await import("../client/js/app/profile-screen-data.js");
  const ana = await anaElsewhere();
  await comeBack(ana);
  invalidateProfileCache();
  const load = () => loadProfileData(ana.routeId, true, ana.routeId, "about");
  const before = await load();
  assert.deepEqual([before.meshDiscoverable, before.cardHeld], [true, true]);
  const box = makeEl();
  const btn = makeEl();
  installDom({ ids: { "profile-card-held": makeEl(), "btn-publish-held-card": btn, "profile-mesh-discoverable": box } });
  let reloads = 0;
  bindDisplayNameAndOAuthButtons(ana.routeId, "about", () => { reloads += 1; });
  await btn.fire("click");
  assert.equal((await load()).cardHeld, false);
  await box.fire("change", { target: { checked: false } });
  assert.ok(await waitFor(() => reloads > 0));
  assert.equal((await load()).meshDiscoverable, false);
});

test("o aviso do cartão segurado chega à aba Sobre do Perfil inteiro", async () => {
  const { renderProfile } = await import("../client/js/render/profile-tabs.js");
  const main = makeEl();
  const opts = { posts: [], activeTab: "about", meshDiscoverable: true };
  renderProfile(main, "vx_teste_cartao01", [], true, { ...opts, cardHeld: true });
  assert.match(main.innerHTML, /id="btn-publish-held-card"/);
  renderProfile(main, "vx_teste_cartao01", [], true, { ...opts, cardHeld: false });
  assert.doesNotMatch(main.innerHTML, /id="btn-publish-held-card"/);
});
