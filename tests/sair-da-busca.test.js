/**
 * @file Sair da busca: a retirada assinada chega ao servidor (ou fica pendente), quem recebe esconde a pessoa, e nem cartão
 * antigo, nem relógio adiantado, nem post a trazem de volta. Módulos reais; só a rede é falsa.
 */
import "./setup.js";
import { entradaCompleta } from "./helpers/entrada-completa.js";
import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import { person } from "./signer.js";
import { installDom, makeEl, settle } from "./helpers/cov-t5-dom.mjs";
import * as cacheNode from "../client/js/cache-node.js";
import * as centralMemory from "../client/js/central-memory.js";
import { honorNotedExit, ownCardForPeers, ownExitStatus, upsertAuthorCard } from "../client/js/central-memory-directory.js";
import * as localAccount from "../client/js/identity/index.js";
import * as meshProfile from "../client/js/mesh-profile.js";
import * as people from "../client/js/people-index.js";
import * as profileCard from "../client/js/profile-card.js";
import * as profileDirectory from "../client/js/profile-directory.js";
import { getPeerConnectHandler } from "../client/js/webrtc-peer-state.js";
import { applyDirectoryProfileCard } from "../client/js/peers-gossip-profile.js";
import { renderGeneralPreferencesHtml } from "../client/js/render/network-participation.js";
import { renderProfileActions } from "../client/js/render/profile-settings.js";
import { bindDisplayNameAndOAuthButtons, deliverOwnExit, searchExitHtml } from "../client/js/app/profile-screen-settings.js";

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
  return { signed, delivered: await deliverOwnExit() };
}

beforeEach(async () => {
  globalThis.fetch = async () => { throw new TypeError("sem rede no teste"); };
  await localAccount.wipeLocalAccount();
  localStorage.clear();
  entradaCompleta();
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

/** Ignora outra conta que aparece na busca só porque o `routeId` aleatório contém o texto procurado. */
function isOpaqueRouteIdMatch(candidate, targetRouteId, queryLower) {
  if (candidate.routeId === targetRouteId) return false;
  const visible = `${candidate.name || ""} ${candidate.handle || ""}`.toLowerCase();
  return candidate.routeId.toLowerCase().includes(queryLower) && !visible.includes(queryLower);
}

test("quem saiu some da busca mesmo com posts, que continuam no feed com o nome", async () => {
  const b = await bia();
  const post = { id: "tx_bia_1", type: "topic", author: b.routeId, authorDisplay: "Bia Souza", authorAvatar: "https://exemplo.test/b.png", title: "Oi", ts: Date.now() };
  await cacheNode.saveLocalPost(post);
  upsertAuthorCard(post);
  const names = async () => (await people.searchPeople("Bia"))
    .filter((p) => !isOpaqueRouteIdMatch(p, b.routeId, "bia"))
    .map((p) => p.routeId);
  assert.deepEqual(await names(), [b.routeId]);
  await applyDirectoryProfileCard(entry(b.exit));
  upsertAuthorCard(post);
  assert.deepEqual(await names(), []);
  assert.equal((await people.buildPeopleIndex()).some((p) => p.routeId === b.routeId), false);
  assert.equal(profileDirectory.listDiscoverableProfileCards().some((c) => c.routeId === b.routeId), false);
  assert.ok((await cacheNode.getAllLocalPosts()).some((p) => p.id === post.id));
  assert.equal(profileDirectory.getAuthorDisplaySync(b.routeId), "Bia Souza");
  const byKey = await people.searchPeople(b.routeId);
  assert.equal(byKey.length, 1, "pela chave completa, só a chave");
  assert.equal(byKey[0].routeId, b.routeId, "pela chave completa, só a chave");
  assert.equal(byKey[0].name, b.routeId.slice(0, 14), "pela chave completa, só a chave");
  assert.ok(!byKey[0].avatarUrl && !byKey[0].handle, "pela chave completa, só a chave");
});

const actions = (over) => renderProfileActions({ address: mine(), isCurrentWallet: true, meshDiscoverable: false, ...over });

test("o Perfil diz a verdade: vem ligado, há servidor, e só fala que saiu depois de confirmado", () => {
  for (const html of [actions({ meshDiscoverable: true }), renderGeneralPreferencesHtml({}, true, "")]) {
    assert.match(html, /Vem ligado/);
    assert.match(html, /servidor da comunidade/);
    assert.doesNotMatch(html, /assinado (opt-in|\(opt-in\))|nem servidor central|via gossip/i);
  }
  assert.equal(searchExitHtml(""), "", "na busca não há aviso");
  assert.match(searchExitHtml("pending"), /ainda não chegou ao servidor/);
  assert.doesNotMatch(searchExitHtml("pending"), /Você está fora da busca/);
  assert.match(searchExitHtml("left"), /Você está fora da busca/);
  assert.match(searchExitHtml("elsewhere"), /Outro aparelho seu.*btn-leave-search-again/s);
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
  installDom({ ids: { "profile-search-exit": note } });
  bindDisplayNameAndOAuthButtons(mine(), "about", () => {});
  await settle();
  assert.match(note.innerHTML, /pendente/);
  server.online = true;
  await sync();
  await settle();
  assert.match(note.innerHTML, /Você está fora da busca/);
});

/** Entrada com a data que quem ataca quiser e uma assinatura que não confere. */
const forged = (card, over = {}) => entry({ ...card, editedAt: Date.now() + 100 * DAY_MS, ...over });

/** Servidor que só olha a data, como o de verdade: guarda a falsa até chegar uma mais nova. */
function serverWithForged(fake) {
  const server = memoryServer({ refuses: (p) => p.routeId === fake.routeId && p.editedAt <= fake.editedAt });
  server.profiles.set(fake.routeId, fake);
  return server;
}

test("retirada falsa no servidor não confirma a saída: assina outra, mais nova, que passa à frente", async () => {
  memoryServer();
  const fake = forged(await profileCard.buildRevokeProfileCard());
  const server = serverWithForged(fake);
  localAccount.setMeshDiscoverable(false);
  await meshProfile.syncMeshProfileCard();
  await centralMemory.joinOrStartSync();
  assert.equal(ownExitStatus(), "pending");
  assert.equal(await localAccount.verifyPayload(profileDirectory.getSearchExit(mine()).card), true, "a guardada é a verdadeira");
  assert.equal(await deliverOwnExit(), true);
  assert.equal(await localAccount.verifyPayload(server.profiles.get(mine()).signedCard), true);
});

test("data absurda numa entrada falsa não contamina a data da conta", async () => {
  const fake = forged(await profileCard.buildRevokeProfileCard(), { editedAt: Date.now() + 4000 * DAY_MS });
  serverWithForged(fake);
  localAccount.setMeshDiscoverable(false);
  await meshProfile.syncMeshProfileCard();
  await sync();
  assert.equal(ownExitStatus(), "pending");
  assert.ok(profileDirectory.getSearchExit(mine()).at < Date.now() + DAY_MS);
});

for (const discoverable of [false, true]) {
  test(`quem está na busca repõe o próprio cartão quando o servidor traz um falso (discoverable: ${discoverable})`, async () => {
    const card = await meshProfile.syncMeshProfileCard();
    const server = serverWithForged(forged(card, { discoverable, displayName: "Falsa" }));
    await sync();
    const kept = server.profiles.get(mine()).signedCard;
    assert.equal(await localAccount.verifyPayload(kept), true);
    assert.equal(kept.displayName, "Ana Teste");
    assert.equal(kept.discoverable, true);
  });
}

test("falsa que chega depois de confirmada a saída é vencida por outra retirada", async () => {
  const server = memoryServer();
  const { signed } = await leave();
  const fake = forged(signed, { discoverable: true, displayName: "Falsa" });
  const real = globalThis.fetch;
  globalThis.fetch = async (url, opts) => {
    if (JSON.parse(opts.body).profiles.every((p) => p.routeId !== mine() || p.editedAt <= fake.editedAt)) {
      return { ok: true, status: 200, json: async () => ({ status: "ok", revision: 2, posts: [], tombstones: [], profiles: [fake] }) };
    }
    return real(url, opts);
  };
  await sync();
  await sync();
  assert.equal(server.profiles.get(mine()).signedCard.discoverable, false);
  assert.ok(server.profiles.get(mine()).editedAt > fake.editedAt);
  assert.equal(ownExitStatus(), "left");
});

/** Ana sai da busca em outro aparelho e a retirada chega a este com outra conta ativa. */
async function leftWhileOtherActive() {
  const a = mine();
  const card = await meshProfile.syncMeshProfileCard();
  const exit = await profileCard.buildRevokeProfileCard({ after: card.editedAt });
  const back = await profileCard.buildSignedProfileCard({ after: exit.editedAt });
  await localAccount.createAdditionalAccount({ displayName: "Bruno Teste" });
  assert.equal(await applyDirectoryProfileCard(entry(exit)), true);
  return { a, exit, back };
}

for (const [how, publish] of [["publicar o cartão", () => meshProfile.syncMeshProfileCard()], ["sincronizar", sync], ["conectar com um par", () => ownCardForPeers()]]) {
  test(`saída feita em outro aparelho com outra conta ativa vale ao voltar para a conta: ${how}`, async () => {
    const server = memoryServer();
    const { a } = await leftWhileOtherActive();
    await localAccount.switchActiveAccount(a);
    await publish();
    assert.equal(localAccount.getMeshDiscoverable(), false);
    await sync();
    assert.equal(server.got.some((p) => p.routeId === a && p.signedCard?.discoverable), false);
    assert.equal(server.profiles.get(a).signedCard.discoverable, false);
    assert.equal(ownExitStatus(), "left");
  });
}

test("depois disso a pessoa consegue ligar a busca de novo", async () => {
  const server = memoryServer();
  const { a } = await leftWhileOtherActive();
  await localAccount.switchActiveAccount(a);
  honorNotedExit();
  assert.equal(localAccount.getMeshDiscoverable(), false);
  localAccount.setMeshDiscoverable(true);
  await meshProfile.syncMeshProfileCard();
  await sync();
  assert.equal(localAccount.getMeshDiscoverable(), true);
  assert.equal(server.profiles.get(a).signedCard.discoverable, true);
});

test("se a conta já tinha voltado à busca em outro aparelho, trocar para ela aqui não a tira de novo", async () => {
  const server = memoryServer();
  const { a, back } = await leftWhileOtherActive();
  server.profiles.set(a, entry(back));
  const real = globalThis.fetch;
  await localAccount.switchActiveAccount(a);
  honorNotedExit();
  globalThis.fetch = async (url, opts) => { // o servidor fica com o mais novo
    const res = await real(url, opts);
    server.profiles.set(a, entry(back));
    return { ...res, json: async () => ({ ...(await res.json()), profiles: [entry(back)] }) };
  };
  await sync();
  assert.equal(ownExitStatus(), "elsewhere");
  assert.equal(profileDirectory.getSearchExit(a).card, undefined, "nenhuma retirada nova assinada");
});

test("opção já desligada e retirada anotada sem o cartão assinado: assina uma e chega ao servidor", async () => {
  const server = memoryServer();
  localAccount.setMeshDiscoverable(false);
  localStorage.setItem("vox-search-exits-v1", JSON.stringify({ [mine()]: { at: Date.now() - 1000 } }));
  await sync();
  assert.equal(server.profiles.get(mine())?.signedCard.discoverable, false);
  assert.equal(ownExitStatus(), "left");
});

test("ao conectar com um par, quem saiu manda a retirada, nunca um cartão visível", async () => {
  assert.equal((await ownCardForPeers()).discoverable, true);
  const { signed } = await leave();
  assert.equal((await ownCardForPeers()).sig, signed.sig);
  const sent = [];
  await getPeerConnectHandler()("par", (msg) => sent.push(msg));
  assert.equal(sent.find((m) => m.type === "PROFILE_CARD_HELLO").card.sig, signed.sig, "pelo caminho real da conexão");
  profileDirectory.setOwnCardHeld(mine(), true);
  assert.equal(await ownCardForPeers(), null);
});
