/**
 * @file Fachada de telas de perfil, busca de handle, carteira Arweave e consulta Pix.
 * @module app/screens-profile
 */

import * as render from "../render.js";
import { normalizeProfileTab, renderProfile, renderProfileTabContent } from "../render/profile.js";
import * as localAccount from "../identity/index.js";
import { createViewEpoch } from "../shared/view-epoch.js";
import { dropUnusedTextClamps, getActiveUser, makeShellProps } from "./context.js";
import { getRouteScope, routeLeft } from "./navigation.js";
import { bindIdentityMetaForm } from "./profile-identity-meta-ui.js";
import { invalidateProfileCache as clearProfileCache, loadProfileData } from "./profile-screen-data.js";
import {
  broadcastActiveIdentityChanges,
  bindPixButtons,
  bindGithubButtons,
  bindReadmeButtons,
  bindSharingAndClipboardButtons,
  bindDisplayNameAndOAuthButtons,
  bindBlockAndMuteButtons,
  bindVoxelButtons,
} from "./profile-screen-settings.js";
import {
  bindVaultAccountButtons,
  bindSovereigntyBackup,
  bindLocalWipe,
} from "./profile-screen-account.js";
import {
  showWallet as renderWalletScreen,
  bindWalletAndDmButtons,
} from "./profile-screen-wallet.js";
import {
  showHandleLookup as renderHandleLookup,
  showPixLookup as renderPixLookup,
} from "./profile-screen-lookups.js";

/**
 * Invalida cache de perfil no aparelho.
 *
 * @returns {void}
 */
export function invalidateProfileCache() {
  clearProfileCache();
}

/**
 * Marca a aba ativa na navegação do perfil e diz qual aba vale: a pedida, ou Publicações quando a barra não tem a aba
 * pedida (aba desconhecida, Salvos em perfil alheio, Sobre ausente). O conteúdo usa a mesma aba que ficou marcada.
 *
 * @param {HTMLElement} existingLayout Raiz do perfil.
 * @param {string} activeTab Aba pedida.
 * @param {boolean} isSelf Se é o próprio perfil.
 * @returns {string} Aba que vale (`followers` fica, e marca Amizades).
 */
function updateProfileTabIndicator(existingLayout, activeTab, isSelf) {
  const wanted = normalizeProfileTab(activeTab, isSelf);
  const nav = existingLayout.querySelector(".profile-grid-tabs");
  if (!nav) return wanted;
  const tabEls = [...nav.querySelectorAll(".profile-grid-tab")];
  const inBar = (key) => tabEls.some((tabEl) => tabEl.dataset.tab === key);
  const shown = inBar(wanted === "followers" ? "following" : wanted) ? wanted : "posts";
  const target = shown === "followers" ? "following" : shown;
  tabEls.forEach((tabEl) => {
    const on = tabEl.dataset.tab === target;
    tabEl.classList.toggle("active", on);
    if (on) tabEl.setAttribute("aria-current", "page");
    else tabEl.removeAttribute("aria-current");
  });
  return shown;
}

/** Qual `showProfile` vale: duas abas clicadas em sequência são duas chamadas na mesma rota, e só a última desenha. */
const profileEpoch = createViewEpoch();

/**
 * Troca só o conteúdo da aba de um perfil que já está na tela, se esta chamada ainda vale depois de a carga voltar.
 *
 * @param {object} ctx Perfil, aba e dono da tela.
 * @param {HTMLElement} ctx.existingLayout Raiz do perfil já desenhada.
 * @param {HTMLElement} ctx.slot Conteúdo da aba.
 * @param {string} ctx.targetAddress Endereço do perfil.
 * @param {boolean} ctx.isSelf Se é o próprio perfil.
 * @param {string} ctx.user Identidade ativa.
 * @param {string} ctx.activeTab Aba pedida.
 * @param {() => boolean} ctx.stale Diz se a pessoa já saiu da rota ou pediu outra aba depois.
 * @returns {Promise<void>}
 */
async function refreshProfileTab({ existingLayout, slot, targetAddress, isSelf, user, activeTab, stale }) {
  const tab = updateProfileTabIndicator(existingLayout, activeTab, isSelf);
  const pData = await loadProfileData(targetAddress, isSelf, user, activeTab);
  if (stale()) return;
  slot.innerHTML = renderProfileTabContent(tab, pData);
  bindProfileButtons(user, targetAddress, isSelf, pData.dmPub, tab);
}

/**
 * Monta a página de perfil inteira (casco, carregando e perfil), se a chamada ainda vale depois de a carga voltar.
 *
 * @param {object} ctx Perfil, aba e dono da tela (como em {@link refreshProfileTab}, sem `existingLayout` e `slot`).
 * @returns {Promise<void>}
 */
async function drawProfileScreen({ targetAddress, isSelf, user, activeTab, stale }) {
  // O título "Perfil" põe a engrenagem no topo, que é de quem usa o aparelho: no perfil de outra pessoa vale o topo de tela de dentro.
  const main = render.renderShell(makeShellProps(user, "profile", isSelf ? "Perfil" : "Perfil de outra pessoa"));
  render.renderLoading(main);
  const pData = await loadProfileData(targetAddress, isSelf, user, activeTab);
  if (stale()) return;
  main.innerHTML = "";
  renderProfile(main, targetAddress, pData.memberships, isSelf, pData);
  bindProfileButtons(user, targetAddress, isSelf, pData.dmPub, activeTab);
}

/**
 * Monta página de perfil. O escopo da rota é capturado antes do 1º `await` e, junto com a época das chamadas de perfil,
 * conferido depois de cada espera: quem já foi para outra rota, ou clicou em outra aba depois, não tem o desenho antigo
 * por cima.
 *
 * @param {string} address Endereço ou rota do perfil a exibir.
 * @param {string} [activeTab="posts"] Identificador da aba ativa.
 * @returns {Promise<void>}
 */
export async function showProfile(address, activeTab = "posts") {
  const scope = getRouteScope();
  const valid = profileEpoch.next();
  const stale = () => !valid() || routeLeft(scope);
  const user = await getActiveUser();
  if (stale()) return;
  const targetAddress = address || user;
  const isSelf = targetAddress === user || targetAddress === (await localAccount.getRouteId());
  if (stale()) return;
  const existingLayout = document.querySelector(`.profile-grid-layout[data-profile-address="${targetAddress}"]`);
  const slot = existingLayout?.querySelector("#profile-tab-content");
  const ctx = { targetAddress, isSelf, user, activeTab, stale };
  if (existingLayout && slot) return refreshProfileTab({ ...ctx, existingLayout, slot });
  return drawProfileScreen(ctx);
}

/**
 * Liga botões da página de perfil.
 *
 * @param {string} user Endereço da identidade ativa.
 * @param {string} address Endereço do perfil visualizado.
 * @param {boolean} isSelf Indica se é a própria conta do usuário.
 * @param {unknown} dmPub Chave JWK pública para DM.
 * @param {string} [activeTab="posts"] Aba ativa.
 * @returns {void}
 */
export function bindProfileButtons(user, address, isSelf, dmPub, activeTab = "posts") {
  dropUnusedTextClamps();
  /**
   * Recarrega o perfil na rota e aba dadas (ou nas atuais).
   *
   * @param {string} addr Rota do perfil.
   * @param {string} tab Aba.
   */
  const refresh = (addr, tab) => {
    void showProfile(addr || address, tab || activeTab);
  };
  bindPixButtons(address, activeTab, isSelf, refresh);
  bindGithubButtons(address, activeTab, isSelf, refresh);
  bindReadmeButtons(address, activeTab, isSelf, refresh);
  bindSharingAndClipboardButtons(address);
  bindDisplayNameAndOAuthButtons(address, activeTab, refresh);
  bindIdentityMetaForm({
    address,
    activeTab,
    isSelf,
    onAfterSave: (addr, tab) => {
      invalidateProfileCache();
      broadcastActiveIdentityChanges();
      showProfile(addr, tab);
    },
  });
  bindVaultAccountButtons(address, isSelf, refresh);
  bindWalletAndDmButtons(address, isSelf, dmPub, user, refresh);
  bindSovereigntyBackup(isSelf, activeTab, refresh);
  bindLocalWipe(isSelf);
  bindBlockAndMuteButtons(address, activeTab, isSelf, refresh);
  bindVoxelButtons(address, activeTab, isSelf);
  const mount = isSelf && document.getElementById("guardian-mount");
  if (mount) void mountGuardian(mount);
}

/**
 * Monta a seção de vínculo com o responsável (só existe com menores ligados).
 *
 * @param {HTMLElement} mount Contêiner no perfil.
 * @returns {Promise<void>}
 */
async function mountGuardian(mount) {
  const m = await import("../age-guardian.js");
  await m.mountGuardianSection(mount, { sign: localAccount.signPayload, verify: localAccount.verifyPayload, routeId: await localAccount.getRouteId() });
}

/**
 * Busca perfil por handle.
 *
 * @param {unknown} rawSlug Slug ou handle a ser consultado.
 * @returns {Promise<void>}
 */
export async function showHandleLookup(rawSlug) {
  await renderHandleLookup(rawSlug);
}

/**
 * Monta tela da carteira.
 *
 * @returns {Promise<void>}
 */
export async function showWallet() {
  await renderWalletScreen();
}

/**
 * Consulta chave Pix no perfil.
 *
 * @param {unknown} query Chave Pix a ser consultada.
 * @returns {Promise<void>}
 */
export async function showPixLookup(query) {
  await renderPixLookup(query);
}
