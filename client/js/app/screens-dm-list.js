/**
 * @file Lista de conversas de DM: busca, fixados, nova conversa, copiar o próprio link e puxar a caixa.
 *
 * @module app/screens-dm-list
 */
import * as render from "../render.js";
import * as share from "../share.js";
import * as cacheNode from "../cache-node.js";
import * as contacts from "../contacts.js";
import * as peopleIndex from "../people-index.js";
import * as dmMsg from "../dm-messenger.js";
import { renderStateCard } from "../shared/state-card.js";
import { getActiveUser, makeShellProps } from "./context.js";
import { ensureOnboardingSideEffects } from "./onboarding-side-effects.js";
import { pollInboxMessages } from "./screens-dm-inbox.js";

/** Módulo `render/dm.js` carregado sob demanda (fora do boot estático). */
let dmRenderMod = null;
async function loadDmRender() {
  if (!dmRenderMod) dmRenderMod = await import("../render/dm.js");
  return dmRenderMod;
}

/**
 * Desenha a lista de conversas e liga os controles.
 *
 * @param {HTMLElement} main Raiz da tela.
 * @param {object[]} convs Conversas.
 * @param {string} user Rota de quem vê.
 * @param {string} [searchQuery=""] Busca atual.
 */
function renderAndBindDmList(main, convs, user, searchQuery = "") {
  dmRenderMod.renderDmList(main, convs, user, {
    contactList: contacts.listContacts(),
    searchQuery,
  });
  bindDmListControls(main, convs, user);
}

/**
 * Liga os controles da lista de conversas.
 *
 * @param {HTMLElement} main Raiz da tela.
 * @param {object[]} convs Conversas.
 * @param {string} user Rota de quem vê.
 */
function bindDmListControls(main, convs, user) {
  document.getElementById("btn-copy-my-dm-link")?.addEventListener("click", () => {
    const link = `${window.location.origin}${window.location.pathname}#/dm/${encodeURIComponent(user)}`;
    navigator.clipboard.writeText(link);
    share.showToast("Link copiado! Manda para quem quiser te escrever.");
  });

  document.getElementById("form-new-dm")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const raw = document.getElementById("dm-peer-input")?.value.trim();
    const peer = peopleIndex.parseConnectTarget(raw) || raw;
    if (peer) location.hash = `#/dm/${encodeURIComponent(peer)}`;
  });

  document.getElementById("btn-pull-inbox")?.addEventListener("click", async () => {
    const pulled = await pollInboxMessages(user);
    share.showToast(pulled > 0 ? `${pulled} nova(s) mensagem(ns)!` : "Inbox verificado: sem novas mensagens.");
    showDmList();
  });

  bindDmListSearchAndPins(main, convs, user);
}

/**
 * Liga a busca e os fixados da lista de conversas.
 *
 * @param {HTMLElement} main Raiz da tela.
 * @param {object[]} convs Conversas.
 * @param {string} user Rota de quem vê.
 */
function bindDmListSearchAndPins(main, convs, user) {
  const searchInput = document.getElementById("dm-search-input");
  searchInput?.addEventListener("input", () => {
    const val = searchInput.value;
    const pos = searchInput.selectionStart ?? val.length;
    renderAndBindDmList(main, convs, user, val);
    const nextInput = document.getElementById("dm-search-input");
    if (nextInput) {
      nextInput.focus();
      nextInput.setSelectionRange(pos, pos);
    }
  });

  main.querySelectorAll(".btn-dm-pin").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      const res = dmMsg.togglePinPeer(btn.dataset.peer);
      if (res.reason === "limit" || res.limitReached) {
        share.showToast("Limite de 3 conversas fixadas atingido.", "error");
        return;
      }
      renderAndBindDmList(main, convs, user, searchInput?.value || "");
    });
  });
}

/**
 * Mostra que a conta deste aparelho não abriu, com "Tentar de novo".
 *
 * @param {HTMLElement} main Miolo da tela.
 * @param {() => unknown} retry Refaz a tela.
 * @returns {void}
 */
export function showDmAccountError(main, retry) {
  main.innerHTML = renderStateCard({
    kind: "error",
    title: "Não deu para abrir suas mensagens",
    text: "O aparelho não conseguiu ler sua conta. Tente de novo; se continuar, recarregue a página.",
    action: { label: "Tentar de novo", data: { "dm-retry": "1" } },
  });
  main.querySelector("[data-dm-retry]")?.addEventListener("click", () => retry());
}

/**
 * Monta lista de conversas DM.
 *
 * @returns {void}
 */
export async function showDmList() {
  const user = await getActiveUser();
  const main = render.renderShell(makeShellProps(user, "dm", "Mensagens"));
  if (!user) {
    return showDmAccountError(main, showDmList);
  }
  await ensureOnboardingSideEffects(user);
  await pollInboxMessages(user);
  const [convs] = await Promise.all([cacheNode.getDmConversations(), loadDmRender()]);
  renderAndBindDmList(main, convs, user, "");
}
