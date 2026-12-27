/**
 * @file A-05: depois de recuperar a conta pela frase, a casca mostra a conta (sem "Cidadão" inventado) e a rota é
 * redesenhada ao fim do 18+, sem recarregar. Módulos reais; só o DOM (mini-DOM do repo) e a rede são falsos.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { makeEl, installDom, settle, waitFor } from "./helpers/cov-t5-dom.mjs";
import { waitUntil } from "./helpers/wait-until.js";

globalThis.fetch = async () => {
  throw new TypeError("sem rede no teste");
};

const onboarding = await import("../client/js/app/onboarding.js");
const localAccount = await import("../client/js/identity/index.js");
const phrase = await import("../client/js/identity/account-phrase.js");
const ageGate = await import("../client/js/age-gate.js");
const MEMORY_KEY = "vox-central-memory-chosen-v2"; // servidor de memória escolhido
const profileDirectory = await import("../client/js/profile-directory.js");
const navigation = await import("../client/js/app/navigation.js");
const inviteArrival = await import("../client/js/invite-arrival.js");

let redraws = 0;
navigation.setRoute(async () => {
  redraws += 1;
});

/** Cria a conta, anota a frase e apaga o aparelho (com ou sem pacto e 18+ já dados). */
async function prepareWipedDevice({ pactDone, pactOnly = false, invite = false, withMemoryServer }) {
  localStorage.clear();
  globalThis.location = { hash: "#/", search: "" };
  globalThis.window.location = globalThis.location;
  await localAccount.ensureLocalAccount();
  const words = (await phrase.getAccountPhrase()).words.join(" ");
  const routeId = await localAccount.getRouteId();
  await localAccount.wipeLocalAccount();
  localStorage.clear();
  if (withMemoryServer) localStorage.setItem(MEMORY_KEY, "http://memoria.teste");
  if (pactDone) {
    localStorage.setItem("vox-pact-accepted", "true");
    ageGate.declareTier(ageGate.TIER_ADULT);
  }
  if (pactOnly) localStorage.setItem("vox-pact-accepted", "true"); // aceitou o pacto antes do aviso de 18+
  if (invite) inviteArrival.rememberInviteArrival({ inviter: "outra-pessoa", token: "A".repeat(22) });
  return { words, routeId };
}

/** Monta a entrada falsa (três etapas) com a frase digitada e captura os toasts. */
function mountEntryDom(words) {
  const steps = ["entry", "have", "pact", "confirm"].map((k) => makeEl({ dataset: { genesisStep: k }, hidden: k !== "entry" }));
  const container = makeEl({ id: "modal-container", kids: { ".genesis-panel--steps": makeEl() }, kidsAll: { "[data-genesis-step]": steps } });
  const ids = {
    "modal-container": container,
    "oauth-enrich-error": makeEl({ hidden: true }),
    "form-oauth-restore-passphrase": makeEl(),
    "btn-oauth-restore-passphrase": makeEl(),
    "oauth-restore-phrase": makeEl({ value: words }),
    "btn-pact-accept": makeEl({ dataset: {} }),
    "btn-pact-settings": makeEl(),
    "btn-genesis-continuar": makeEl(),
    ...Object.fromEntries(["genesis-confirm-title", "genesis-confirm-text", "genesis-confirm-name", "btn-genesis-confirm-yes", "btn-genesis-confirm-back"].map((id) => [id, makeEl()])),
    [ageGate.AGE_CHECKBOX_ID]: makeEl({ checked: false }),
  };
  const doc = installDom({ ids });
  const toasts = [];
  const append = doc.body.appendChild?.bind(doc.body);
  doc.body.appendChild = (child) => {
    if (String(child?.className).startsWith("vox-toast")) toasts.push({ text: child.textContent });
    return append ? append(child) : child;
  };
  return { ids, steps, container, toasts, doc };
}

/** Rede que só responde à sincronização depois de `gate.release()`, entregando o cartão de `remoteCard`. */
function slowMemoryServer(remoteCard) {
  const gate = { asked: false, release: () => {} };
  const wait = new Promise((r) => { gate.release = r; });
  globalThis.fetch = async (url) => {
    if (!String(url).endsWith("/memory/sync")) throw new TypeError("sem rede no teste");
    const first = !gate.asked;
    gate.asked = true;
    await wait; // a rede responde depois da entrada
    // só a primeira resposta traz o cartão; pedidos seguintes (a sonda do teste) voltam vazios e sem efeito
    return { ok: true, status: 200, json: async () => ({ status: "ok", upToDate: !first, revision: 1, profiles: first ? [await remoteCard()] : [] }) };
  };
  return gate;
}

/** Cria a conta, anota a frase, apaga o aparelho e abre a entrada com a frase digitada. */
async function openRestoreWithPhrase({ pactDone = false, pactOnly = false, invite = false, remoteCard = null } = {}) {
  const { words, routeId } = await prepareWipedDevice({ pactDone, pactOnly, invite, withMemoryServer: Boolean(remoteCard) });
  const dom = mountEntryDom(words);
  redraws = 0;
  const gate = remoteCard ? slowMemoryServer(remoteCard) : { release: () => {} };
  const env = process.env.NODE_ENV;
  process.env.NODE_ENV = "development"; // `showToast` é mudo em teste
  try {
    onboarding.openOAuthEnrichModal({ withPact: true });
    await dom.ids["form-oauth-restore-passphrase"].fire("submit");
    dom.ids["btn-genesis-confirm-yes"].onclick(); // "É esta mesmo" (ou "Continuar sem conferir", com a rede lenta)
    await waitFor(() => dom.toasts.length > 0);
    await settle();
  } finally {
    process.env.NODE_ENV = env;
  }
  return { ...dom, routeId, gate };
}

test("recuperar pela frase sem nome conhecido não chama a pessoa de 'Cidadão' no aviso", async () => {
  const { toasts } = await openRestoreWithPhrase();
  const restored = toasts.find((t) => /restaurada/.test(t.text));
  assert.ok(restored, "avisa que a conta foi restaurada");
  assert.doesNotMatch(restored.text, /Cidadão/);
});

test("recuperar pela frase: o 18+ aparece e, ao aceitar, a rota é redesenhada com a conta", async () => {
  const { ids, steps, routeId } = await openRestoreWithPhrase();
  assert.equal(await localAccount.getRouteId(), routeId, "mesma conta");
  assert.equal(steps[2].hidden, false, "o passo do 18+ aparece sem recarregar");
  assert.equal(redraws, 0, "com o 18+ pendente a casca espera o aceite");
  ids[ageGate.AGE_CHECKBOX_ID].checked = true;
  await ids[ageGate.AGE_CHECKBOX_ID].fire("change");
  await ids["btn-pact-accept"].fire("click");
  await settle();
  assert.ok(redraws >= 1, "a rota foi redesenhada: barra e perfil leem a conta recuperada");
});

test("recuperar pela frase com pacto e 18+ já dados: fecha o modal e redesenha a rota na hora", async () => {
  const { container } = await openRestoreWithPhrase({ pactDone: true });
  assert.equal(container.innerHTML, "", "modal fechado");
  assert.ok(redraws >= 1, "a rota foi redesenhada sem recarregar");
});

test("a rede responde com o nome durante o 18+ pendente: não redesenha por cima do passo; redesenha ao aceitar", async () => {
  const { ids, steps, gate, routeId } = await openRestoreWithPhrase({ remoteCard: namedRemoteCard });
  assert.equal(steps[2].hidden, false, "18+ pendente");
  gate.release();
  await settle();
  assert.equal(gate.asked, true, "a sincronização pediu à rede");
  await waitFor(() => Boolean(profileDirectory.getProfileCard(routeId))); // a rede entregou o cartão
  await settle();
  assert.equal(redraws, 0, "a sincronização não redesenha enquanto o 18+ está aberto");
  assert.equal(steps[2].hidden, false, "o passo do 18+ segue no lugar");
  ids[ageGate.AGE_CHECKBOX_ID].checked = true;
  await ids[ageGate.AGE_CHECKBOX_ID].fire("change");
  await ids["btn-pact-accept"].fire("click");
  await settle();
  assert.equal(redraws, 1, "um único redesenho, ao aceitar o 18+");
});

/** Cartão remoto mais novo que o da entrada, com nome (a rede "entrega o nome" depois). */
async function namedRemoteCard() {
  for (const t = Date.now(); Date.now() - t < 5; ); // cartão mais novo que o da entrada
  localAccount.setDisplayName("Ana Teste");
  const profileCard = await import("../client/js/profile-card.js");
  const signed = await profileCard.buildSignedProfileCard();
  return { routeId: signed.routeId, ts: signed.ts, signedCard: signed };
}

/** Aceita o 18+ pelo botão do passo final. */
async function acceptAge(ids) {
  ids[ageGate.AGE_CHECKBOX_ID].checked = true;
  await ids[ageGate.AGE_CHECKBOX_ID].fire("change");
  await ids["btn-pact-accept"].fire("click");
  await settle();
}

/** Libera a rede e espera a sincronização terminar (um novo pedido só roda quando a anterior acabou). */
async function deliverRemoteCard(gate, routeId) {
  gate.release();
  await waitFor(() => Boolean(profileDirectory.getProfileCard(routeId)));
  const centralMemory = await import("../client/js/central-memory.js");
  // a sonda só roda quando a sincronização anterior terminou (`skipped` enquanto ela está em curso); teto generoso, sem tempo fixo
  const finished = await waitUntil(async () => !(await centralMemory.syncWithCentralMemory()).skipped, 30_000);
  assert.ok(finished, "a sincronização terminou");
  await settle();
}

test("quem já tinha o pacto e só faltava o 18+: ao aceitar, a rota é redesenhada uma vez", async () => {
  const { ids, steps } = await openRestoreWithPhrase({ pactOnly: true });
  assert.equal(steps[2].hidden, false, "falta só o 18+");
  assert.equal(redraws, 0, "espera o aceite");
  await acceptAge(ids);
  assert.equal(redraws, 1, "um único redesenho ao confirmar o 18+");
});

test("a rede entrega o nome depois da entrada completa: a tela é redesenhada de novo", async () => {
  const { gate, routeId } = await openRestoreWithPhrase({ pactDone: true, remoteCard: namedRemoteCard });
  const before = redraws;
  assert.ok(before >= 1, "a entrada já redesenhou ao fechar");
  await deliverRemoteCard(gate, routeId);
  assert.equal(redraws, before + 1, "o nome tardio redesenha a tela");
});

test("o nome tardio não redesenha por cima de um campo com texto digitado", async () => {
  const { gate, routeId, doc } = await openRestoreWithPhrase({ pactDone: true, remoteCard: namedRemoteCard });
  const before = redraws;
  const draft = makeEl({ tagName: "TEXTAREA", value: "meu rascunho" });
  doc.querySelectorAll = () => [draft];
  await deliverRemoteCard(gate, routeId);
  assert.equal(redraws, before, "a tela segue como está: o rascunho não se perde");
});

test("sair sem conta zera o pedido de redesenho: um aceite posterior não redesenha", async () => {
  const { ids } = await openRestoreWithPhrase();
  await ids["btn-genesis-continuar"].fire("click");
  await acceptAge(ids);
  assert.equal(redraws, 0, "o pedido da recuperação não vale depois de sair");
});

test("cair na tela de quem convidou zera o pedido: o aceite seguinte não redesenha", async () => {
  const { ids } = await openRestoreWithPhrase({ invite: true });
  await acceptAge(ids);
  assert.equal(redraws, 0, "o convite leva a pessoa a outra tela, sem redesenhar");
  await ids["btn-pact-accept"].fire("click");
  await settle();
  assert.equal(redraws, 0, "o pedido não ficou ligado");
});

test("recuperar pela frase sem nome e aceitar o 18+: a conta recuperada é anunciada e o nome que chega depois é adotado", async () => {
  const { ids, gate, routeId } = await openRestoreWithPhrase({ pactOnly: true, remoteCard: namedRemoteCard });
  assert.equal(localAccount.getDisplayName(), "", "a pessoa seguiu sem nome");
  await acceptAge(ids);
  const before = redraws;
  await deliverRemoteCard(gate, routeId);
  assert.equal(await localAccount.getRouteId(), routeId, "a conta anunciada é a recuperada");
  assert.equal(localAccount.getDisplayName(), "Ana Teste", "o nome do cartão público foi adotado");
  assert.ok(redraws > before, "a tela foi redesenhada com o nome que chegou depois do aceite");
});
