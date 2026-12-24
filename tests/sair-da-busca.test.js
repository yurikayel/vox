/**
 * @file Sair da busca: a retirada assinada chega ao servidor (ou fica pendente), quem recebe esconde a pessoa, e nem cartão
 * antigo, nem relógio adiantado, nem post a trazem de volta. Módulos reais; só a rede é falsa.
 */
import "./setup.js";
import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import { person } from "./signer.js";
import { installDom, makeEl, settle } from "./helpers/cov-t5-dom.mjs";
import * as cacheNode from "../client/js/cache-node.js";
import * as centralMemory from "../client/js/central-memory.js";
import { ownExitStatus, upsertAuthorCard } from "../client/js/central-memory-directory.js";
import * as localAccount from "../client/js/identity/index.js";
import * as meshProfile from "../client/js/mesh-profile.js";
import * as people from "../client/js/people-index.js";
import * as profileCard from "../client/js/profile-card.js";
import * as profileDirectory from "../client/js/profile-directory.js";
import { applyDirectoryProfileCard } from "../client/js/peers-gossip-profile.js";
import { renderGeneralPreferencesHtml } from "../client/js/render/network-participation.js";
import { renderProfileActions } from "../client/js/render/profile-settings.js";
import { bindDisplayNameAndOAuthButtons } from "../client/js/app/profile-screen-settings.js";

const DAY_MS = 864e5;
const entry = (card) => ({ routeId: card.routeId, editedAt: card.editedAt, signedCard: card });
const mine = () => localAccount.getCachedRouteIdSync();

/** Servidor de memória falso: guarda a última entrada de cada conta (ou recusa) e devolve tudo. */
function memoryServer({ refuses = () => false } = {}) {
  const server = { profiles: new Map(), got: [], online: true };
  globalThis.fetch = async (url, opts = {}) => {
    if (!server.online || !String(url).endsWith("/memory/sync")) throw new TypeError("sem rede no teste");
    for (const p of JSON.parse(opts.body).profiles || []) {
      server.got.push(p);
      if (!refuses(p)) server.profiles.set(p.routeId, p);
    }
    return { ok: true, status: 200, json: async () => ({ status: "ok", revision: 1, posts: [], tombstones: [], profiles: [...server.profiles.values()] }) };
  };
  return server;
}

/** Sincroniza duas vezes: a primeira pode ser uma que já estava em curso. */
async function sync() {
  await centralMemory.joinOrStartSync();
  return centralMemory.joinOrStartSync();
}

/** Desliga a busca como a tela faz e tenta entregar a retirada. */
async function leave() {
  localAccount.setMeshDiscoverable(false);
  const signed = await meshProfile.syncMeshProfileCard();
  return { signed, delivered: await meshProfile.deliverOwnExit() };
}

beforeEach(async () => {
  globalThis.fetch = async () => { throw new TypeError("sem rede no teste"); };
  await localAccount.wipeLocalAccount();
  localStorage.clear();
  localStorage.setItem("vox-central-memory-chosen-v2", "http://memoria.teste");
  centralMemory.resetCentralMemoryCursor();
  await localAccount.ensureLocalAccount();
  localAccount.setDisplayName("Ana Teste");
});

test("a retirada vai ao servidor com a data no topo e sem nome, e só então a pessoa está fora", async () => {
  const server = memoryServer();
  const card = await meshProfile.syncMeshProfileCard();
  await sync();
  assert.equal(server.profiles.get(mine()).editedAt, card.editedAt, "o cartão normal também leva a data");
  const { signed, delivered } = await leave();
  const kept = server.profiles.get(mine());
  assert.equal(kept.signedCard.discoverable, false);
  assert.equal(kept.editedAt, signed.editedAt);
  assert.doesNotMatch(JSON.stringify(kept), /Ana Teste/);
  assert.equal(delivered, true);
  assert.equal(ownExitStatus(), "left");
});

test("sem internet fica pendente, sobrevive ao recarregar e é reenviada quando a rede volta", async () => {
  const server = memoryServer();
  await meshProfile.syncMeshProfileCard();
  await sync();
  server.online = false;
  const { signed, delivered } = await leave();
  assert.equal(delivered, false);
  assert.equal(ownExitStatus(), "pending");
  server.online = true;
  await sync();
  assert.equal(server.profiles.get(mine()).signedCard.sig, signed.sig, "a mesma retirada, sem assinar outra");
  assert.equal(ownExitStatus(), "left");
});

test("servidor que responde mas não guarda a retirada não conta como recebida", async () => {
  memoryServer({ refuses: (p) => p.signedCard?.discoverable === false });
  assert.equal((await leave()).delivered, false);
  assert.equal(ownExitStatus(), "pending");
});

test("relógio adiantado: a retirada assinada depois do acerto ainda é mais nova que o cartão", async () => {
  memoryServer();
  const now = Date.now;
  Date.now = () => now() + 3 * DAY_MS;
  const card = await meshProfile.syncMeshProfileCard().finally(() => { Date.now = now; });
  const { signed } = await leave();
  assert.ok(signed.editedAt > card.editedAt);
  localAccount.setMeshDiscoverable(true);
  assert.ok((await meshProfile.syncMeshProfileCard()).editedAt > signed.editedAt, "e a volta, mais nova que a retirada");
});

test("cartão mais novo de outro aparelho no servidor: a retirada pendente passa à frente dele", async () => {
  const server = memoryServer({ refuses: (p) => p.editedAt < Date.now() + DAY_MS });
  const ahead = await profileCard.buildSignedProfileCard({ after: Date.now() + 2 * DAY_MS });
  server.profiles.set(mine(), entry(ahead));
  assert.equal((await leave()).delivered, true);
  assert.equal(server.profiles.get(mine()).signedCard.discoverable, false);
});

test("quem voltou à busca publica cartão mais novo e deixa de mandar a retirada", async () => {
  const server = memoryServer();
  const { signed } = await leave();
  localAccount.setMeshDiscoverable(true);
  const back = await meshProfile.syncMeshProfileCard();
  await sync();
  assert.ok(back.editedAt > signed.editedAt);
  assert.equal(server.profiles.get(mine()).signedCard.sig, back.sig);
  assert.equal(ownExitStatus(), "");
});

test("quem já tinha saído num app antigo tem a retirada enviada sem tocar em nada", async () => {
  const server = memoryServer();
  localAccount.setMeshDiscoverable(false);
  await sync();
  assert.equal(server.profiles.get(mine())?.signedCard.discoverable, false);
});

test("a retirada feita em outro aparelho da mesma conta desliga a busca neste", async () => {
  const server = memoryServer();
  const card = await meshProfile.syncMeshProfileCard();
  server.profiles.set(mine(), entry(await profileCard.buildRevokeProfileCard({ after: card.editedAt })));
  const real = server.profiles.get(mine());
  assert.equal(await applyDirectoryProfileCard(real), true);
  assert.equal(localAccount.getMeshDiscoverable(), false);
  await sync();
  assert.equal(ownExitStatus(), "left");
});

test("cartão que outro aparelho da conta publicou depois não é desfeito sozinho, e a tela fica sabendo", async () => {
  const server = memoryServer();
  const { signed } = await leave();
  const back = await profileCard.buildSignedProfileCard({ after: signed.editedAt });
  server.profiles.set(mine(), entry(back));
  await applyDirectoryProfileCard(entry(back));
  await sync();
  assert.equal(server.profiles.get(mine()).signedCard.sig, back.sig);
  assert.equal(ownExitStatus(), "elsewhere");
  assert.equal((await leave()).delivered, true, "sair de novo passa à frente");
});

/** Outra pessoa, com cartão visível, retirada e volta, em datas crescentes. */
async function bia() {
  const who = await person();
  const make = (discoverable, editedAt) => who.sign({
    id: `pc_${who.routeId}`, type: "profile-card", routeId: who.routeId, author: who.routeId, displayName: discoverable ? "Bia Souza" : "",
    avatarUrl: "", bio: "", discoverable, editedAt,
  });
  const at = Date.now();
  return { routeId: who.routeId, card: await make(true, at - 3000), exit: await make(false, at - 2000), back: await make(true, at - 1000), oldExit: await make(false, at - 40 * DAY_MS) };
}

test("quem tinha o cartão o remove, e o antigo não volta nem depois de recarregar o app", async () => {
  const b = await bia();
  await applyDirectoryProfileCard(entry(b.card));
  assert.equal(profileDirectory.listDiscoverableProfileCards().length, 1);
  assert.equal(await applyDirectoryProfileCard(entry(b.exit)), true);
  assert.equal(profileDirectory.getProfileCard(b.routeId), null);
  const reloaded = await import("../client/js/peers-gossip-profile.js?recarregado");
  assert.equal(await reloaded.applyDirectoryProfileCard(entry(b.card)), false);
  assert.equal(await reloaded.applyDirectoryProfileCard(entry(b.back)), true, "a volta, mais nova, entra");
  assert.equal(profileDirectory.hasLeftSearch(b.routeId), false);
});

test("retirada com mais de 30 dias ainda vale para quem a recebe", async () => {
  const b = await bia();
  await applyDirectoryProfileCard(entry(b.oldExit));
  assert.equal(profileDirectory.hasLeftSearch(b.routeId), true);
});

test("quem saiu some da busca mesmo com posts, que continuam no feed com o nome", async () => {
  const b = await bia();
  const post = { id: "tx_bia_1", type: "topic", author: b.routeId, authorDisplay: "Bia Souza", authorAvatar: "https://exemplo.test/b.png", title: "Oi", ts: Date.now() };
  await cacheNode.saveLocalPost(post);
  upsertAuthorCard(post);
  const names = async () => (await people.searchPeople("Bia")).map((p) => p.routeId);
  assert.deepEqual(await names(), [b.routeId]);
  await applyDirectoryProfileCard(entry(b.exit));
  upsertAuthorCard(post);
  assert.deepEqual(await names(), []);
  assert.equal((await people.buildPeopleIndex()).some((p) => p.routeId === b.routeId), false);
  assert.equal(profileDirectory.listDiscoverableProfileCards().some((c) => c.routeId === b.routeId), false);
  assert.ok((await cacheNode.getAllLocalPosts()).some((p) => p.id === post.id));
  assert.equal(profileDirectory.getAuthorDisplaySync(b.routeId), "Bia Souza");
  const byKey = await people.searchPeople(b.routeId);
  assert.equal(byKey.some((p) => /Bia/.test(p.name) || p.avatarUrl), false, "pela chave completa, só a chave");
});

const actions = (over) => renderProfileActions({ address: mine(), isCurrentWallet: true, meshDiscoverable: false, ...over });

test("o Perfil diz a verdade: vem ligado, há servidor, e só fala que saiu depois de confirmado", () => {
  for (const html of [actions({ meshDiscoverable: true }), renderGeneralPreferencesHtml({}, true, "")]) {
    assert.match(html, /Vem ligado/);
    assert.match(html, /servidor da comunidade/);
    assert.doesNotMatch(html, /assinado (opt-in|\(opt-in\))|nem servidor central|via gossip/i);
  }
  assert.doesNotMatch(actions({ meshDiscoverable: true }), /profile-search-exit/);
  assert.match(actions({ exitStatus: "pending" }), /ainda não chegou ao servidor/);
  assert.doesNotMatch(actions({ exitStatus: "pending" }), /Você está fora da busca/);
  assert.match(actions({ exitStatus: "left" }), /Você está fora da busca/);
  assert.match(actions({ exitStatus: "elsewhere" }), /Outro aparelho seu.*btn-leave-search-again/s);
});

test("Perfil aberto com a saída pendente: o aviso muda sozinho quando o servidor confirma", async () => {
  const server = memoryServer();
  await meshProfile.syncMeshProfileCard();
  server.online = false;
  await leave();
  const events = new EventTarget();
  globalThis.addEventListener = events.addEventListener.bind(events);
  globalThis.dispatchEvent = events.dispatchEvent.bind(events);
  const note = makeEl();
  note.dataset.state = "pending";
  installDom({ ids: { "profile-search-exit": note, "profile-search-exit-text": note } });
  bindDisplayNameAndOAuthButtons(mine(), "about", () => {});
  await settle();
  assert.equal(note.dataset.state, "pending");
  server.online = true;
  await sync();
  await settle();
  assert.equal(note.dataset.state, "left");
  assert.match(note.textContent, /Você está fora da busca/);
});
