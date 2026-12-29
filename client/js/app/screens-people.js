/** @file People search and connect preview. */

import * as render from "../render.js";
import * as share from "../share.js";
import * as contacts from "../contacts.js";
import * as contactNotify from "../contact-notify.js";
import * as centralMemory from "../central-memory.js";
import * as peopleIndex from "../people-index.js";
import * as profileDirectory from "../profile-directory.js";
import * as localAccount from "../identity/index.js";
import { getActiveUser, makeShellProps } from "./context.js";
import { CONTACT_NOT_SAVED, addContactAndNotify, listPendingAddedYouNotices } from "./contact-notify-flow.js";
import { pollInboxMessages } from "./screens-dm.js";
import { rememberInviteArrival } from "../invite-arrival.js";
import { hasPassedCantinaGate } from "./cantina-gate.js";

/**
 * Atualiza a seção de quem adicionou a pessoa; some quando há busca.
 *
 * @param {string} [rawQuery=""] Busca atual.
 */
function refreshAddedYouSection(rawQuery = "") {
  const box = document.getElementById("people-added-you-container");
  if (!box) return;
  const q = String(rawQuery || "").trim();
  box.innerHTML = q ? "" : render.renderAddedYouSection(listPendingAddedYouNotices());
}

/**
 * Atualiza os resultados da tela de pessoas conforme a busca.
 *
 * @param {string} rawQuery Busca atual.
 */
async function updatePeopleResultsContainer(rawQuery) {
  const container = document.getElementById("people-results-container");
  if (!container) return;
  const q = String(rawQuery || "").trim();
  refreshAddedYouSection(q);
  const sections = q ? null : await peopleIndex.buildPeopleSections();
  const results = q ? await peopleIndex.searchPeople(q) : [];
  container.innerHTML = render.resolvePeopleSearchBody(sections, results, q);
}

let watchingContactAdded = false;
/**
 * Liga uma única vez o aviso ao vivo de contato adicionado.
 */
function ensureContactAddedLiveListener() {
  if (watchingContactAdded || typeof document === "undefined") return;
  watchingContactAdded = true;
  document.addEventListener("vox:contact-added-received", () => {
    const q = document.getElementById("people-search-input")?.value || "";
    refreshAddedYouSection(q);
  });
}

/**
 * Adiciona o contato e diz na tela se deu certo.
 *
 * @param {string} id Rota da pessoa.
 * @param {string} [label=""] Nome de exibição.
 * @returns {boolean} `true` se o contato foi salvo.
 */
export function addContactFromScreen(id, label = "") {
  const ok = addContactAndNotify(id, label);
  if (ok) share.showToast("Contato adicionado.");
  else share.showToast(CONTACT_NOT_SAVED, "error");
  return ok;
}

/**
 * Liga os botões de retribuir e dispensar de quem adicionou a pessoa.
 */
function bindPeopleAddedYouActions() {
  const box = document.getElementById("people-added-you-container");
  box?.addEventListener("click", (e) => {
    const back = e.target.closest(".btn-added-you-back");
    const dismiss = e.target.closest(".btn-added-you-dismiss");
    const id = (back || dismiss)?.dataset.route;
    if (!id) return;
    if (back && !addContactFromScreen(id, back.dataset.label || "")) return;
    contactNotify.dismissIncomingContactNotice(id);
    void updatePeopleResultsContainer(document.getElementById("people-search-input")?.value || "");
  });
}

/**
 * Monta busca e listagem de pessoas (`#/people`).
 *
 * @param {string} [initialQuery=""] Consulta inicial da URL.
 * @returns {Promise<void>}
 */
export async function showPeople(initialQuery = "") {
  const user = await getActiveUser();
  const main = render.renderShell(makeShellProps(user, "people", "Pessoas"));
  const q = initialQuery || "";
  const hasQ = Boolean(q.trim());
  const sections = hasQ ? null : await peopleIndex.buildPeopleSections();
  const results = hasQ ? await peopleIndex.searchPeople(q) : [];
  const addedBy = hasQ ? [] : listPendingAddedYouNotices();
  const inviteLink = user ? share.inviteShareUrl(user) : "";
  render.renderPeopleSearch(main, { sections, results, query: q, addedBy, routeId: user, inviteLink });
  void import("./natural-mod-flow.js").then((m) => m.mountMyLinks(main)).catch(() => {});

  bindPeopleAddedYouActions();
  document.getElementById("btn-people-share-connect")?.addEventListener("click", () => {
    if (!user) return;
    void share.shareConnect({ routeId: user, displayName: localAccount.getDisplayName(), invite: true });
  });
  ensureContactAddedLiveListener();
  const searchInput = document.getElementById("people-search-input");
  searchInput?.addEventListener("input", () => void updatePeopleResultsContainer(searchInput.value));

  document.getElementById("form-people-search")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const next = searchInput?.value.trim() || "";
    const target = peopleIndex.parseConnectTarget(next);
    location.hash = target ? `#/connect/${encodeURIComponent(target)}` : (next ? `#/people?q=${encodeURIComponent(next)}` : "#/people");
  });

  void pollInboxMessages(user).then((n) => n > 0 && refreshAddedYouSection(searchInput?.value || q));
  void centralMemory.syncWithCentralMemory({
    onHydrated: () => void updatePeopleResultsContainer(searchInput?.value || q),
  });
}

async function mountInviteCardLazy(main, invite) {
  let mod;
  try {
    mod = await import("./vox-link-flow.js");
  } catch {
    if (globalThis.voxUpdate?.ready) globalThis.voxUpdate.showBlocked();
    else share.showToast("Não foi possível carregar o convite agora. Confira a conexão e tente de novo.", "error");
    return;
  }
  await mod.mountInviteCard(main, invite);
}

/**
 * Pré-visualização de conexão com uma rota ou convite (`#/connect/...`).
 *
 * @param {string} routeId Rota ou alvo de conexão.
 * @param {string} [invite=""] Token de convite quando presente na URL.
 * @returns {Promise<void>}
 */
export async function showConnect(routeId, invite = "") {
  const user = await getActiveUser();
  const main = render.renderShell(makeShellProps(user, "people", "Conectar"));
  const profile = await profileDirectory.resolveProfile(routeId);
  render.renderConnectPreview(main, profile, routeId, { isContact: contacts.hasContact(routeId) });
  // Quem ainda não entrou: a entrada diz quem chamou e, no fim, traz de volta a esta tela.
  if (invite && !hasPassedCantinaGate()) rememberInviteArrival({ inviter: routeId, token: invite, name: profile?.name });
  if (invite) await mountInviteCardLazy(main, { inviter: routeId, token: invite, name: profile.name });

  document.getElementById("btn-connect-add")?.addEventListener("click", (e) => {
    const id = e.currentTarget.dataset.route || routeId;
    if (addContactFromScreen(id, profile.name || "")) showConnect(id, invite);
  });

  document.getElementById("btn-connect-share")?.addEventListener("click", () => {
    void share.shareConnect({ routeId, displayName: profile.name });
  });
}
