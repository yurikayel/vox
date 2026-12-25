/**
 * @file Submódulo de configurações e ações sociais do perfil (Pix, GitHub, README, moderação, OAuth).
 * @module app/profile-screen-settings
 */

import * as mod from "../moderation.js";
import * as share from "../share.js";
import { openQrUrlSheet } from "../qr-url.js";
import * as localAccount from "../identity/index.js";
import * as social from "../social.js";
import * as pixKeyHelper from "../pix-key.js";
import { escapeHtml } from "../shared/html.js";
import * as meshProfile from "../mesh-profile.js";
import * as centralMemory from "../central-memory.js";
import { setOwnCardHeld } from "../profile-directory.js";
import { SEARCH_EXIT_EVENT, ownExitStatus } from "../central-memory-directory.js";
import { openOAuthEnrichModal } from "./onboarding.js";
import { syncIdentity } from "./screens-network.js";
import * as voxels from "../voxels.js";
import { invalidateProfileCache } from "./profile-screen-data.js";

/**
 * Propaga alterações da identidade ativa na rede e malha local.
 *
 * @returns {void}
 */
export function broadcastActiveIdentityChanges() {
  void syncIdentity();
  void meshProfile.syncMeshProfileCard();
  void centralMemory.syncWithCentralMemory();
}

/**
 * Salva ou remove a chave Pix do perfil, validando o formato.
 *
 * @param {string} rawVal Valor digitado (vazio remove).
 * @param {HTMLElement|null} feedback Elemento da mensagem de erro.
 * @param {string} address Rota do perfil.
 * @param {string} activeTab Aba ativa.
 * @param {Function} onReload Recarrega a tela.
 */
function handlePixFormSubmit(rawVal, feedback, address, activeTab, onReload) {
  if (!rawVal) {
    invalidateProfileCache();
    localAccount.clearPixKey();
    share.showToast("Chave Pix removida do perfil.");
    if (onReload) onReload(address, activeTab);
    return;
  }
  const { ok, type, normalized, errorPt } = pixKeyHelper.validatePixKey(rawVal);
  if (!ok) {
    if (feedback) feedback.innerHTML = `<span style="color:var(--danger);">${escapeHtml(errorPt)}</span>`;
    return;
  }
  invalidateProfileCache();
  localAccount.setPixKey({ normalized, type, masked: pixKeyHelper.maskForDisplay(normalized, type) });
  share.showToast("Chave Pix salva no seu perfil local!");
  if (onReload) onReload(address, activeTab);
}

/**
 * Associa eventos de formulário e exclusão de chave Pix.
 *
 * @param {string} address Endereço alvo.
 * @param {string} activeTab Aba ativa.
 * @param {boolean} isSelf Se é a própria conta.
 * @param {(addr?: string, tab?: string) => void} [onReload] Callback de recarga.
 * @returns {void}
 */
export function bindPixButtons(address, activeTab, isSelf, onReload) {
  const formPixKey = document.getElementById("form-pix-key");
  if (formPixKey && isSelf) {
    formPixKey.addEventListener("submit", (e) => {
      e.preventDefault();
      const rawVal = document.getElementById("input-pix-key")?.value.trim() || "";
      const feedback = document.getElementById("pix-feedback");
      handlePixFormSubmit(rawVal, feedback, address, activeTab, onReload);
    });
  }

  const btnClearPix = document.getElementById("btn-clear-pix");
  if (btnClearPix && isSelf) {
    btnClearPix.addEventListener("click", () => {
      invalidateProfileCache();
      localAccount.clearPixKey();
      share.showToast("Chave Pix removida.");
      if (onReload) onReload(address, activeTab);
    });
  }
}

/**
 * Associa eventos de formulário e remoção de handle GitHub.
 *
 * @param {string} address Endereço alvo.
 * @param {string} activeTab Aba ativa.
 * @param {boolean} isSelf Se é a própria conta.
 * @param {(addr?: string, tab?: string) => void} [onReload] Callback de recarga.
 * @returns {void}
 */
export function bindGithubButtons(address, activeTab, isSelf, onReload) {
  const formGithub = document.getElementById("form-github-handle");
  if (formGithub && isSelf) {
    formGithub.addEventListener("submit", (e) => {
      e.preventDefault();
      const val = document.getElementById("input-github-handle")?.value.trim() || "";
      invalidateProfileCache();
      social.setLocalGithubHandle(val);
      share.showToast(val ? "Perfil do GitHub salvo!" : "GitHub removido.");
      if (onReload) onReload(address, activeTab);
    });
  }

  const btnClearGithub = document.getElementById("btn-clear-github");
  if (btnClearGithub && isSelf) {
    btnClearGithub.addEventListener("click", () => {
      invalidateProfileCache();
      social.setLocalGithubHandle("");
      share.showToast("GitHub removido.");
      if (onReload) onReload(address, activeTab);
    });
  }
}

/**
 * Liga o botão que mostra e esconde o formulário do leia-me.
 *
 * @param {HTMLElement} btnToggleReadme Botão de alternar.
 * @param {HTMLElement} formReadme Formulário do leia-me.
 * @param {HTMLElement|null} readmeView Texto do leia-me.
 */
function bindReadmeToggle(btnToggleReadme, formReadme, readmeView) {
  btnToggleReadme.addEventListener("click", () => {
    const isHidden = formReadme.style.display === "none";
    formReadme.style.display = isHidden ? "block" : "none";
    if (readmeView) readmeView.style.display = isHidden ? "none" : "block";
  });
}

/**
 * Associa eventos de edição e salvamento do README.md de perfil.
 *
 * @param {string} address Endereço alvo.
 * @param {string} activeTab Aba ativa.
 * @param {boolean} isSelf Se é a própria conta.
 * @param {(addr?: string, tab?: string) => void} [onReload] Callback de recarga.
 * @returns {void}
 */
export function bindReadmeButtons(address, activeTab, isSelf, onReload) {
  const btnToggleReadme = document.getElementById("btn-toggle-edit-readme");
  const formReadme = document.getElementById("form-edit-readme");
  const readmeView = document.getElementById("readme-view");
  if (btnToggleReadme && formReadme) {
    bindReadmeToggle(btnToggleReadme, formReadme, readmeView);
  }

  const btnCancelReadme = document.getElementById("btn-cancel-readme");
  if (btnCancelReadme && formReadme) {
    btnCancelReadme.addEventListener("click", () => {
      formReadme.style.display = "none";
      if (readmeView) readmeView.style.display = "block";
    });
  }

  if (formReadme && isSelf) {
    formReadme.addEventListener("submit", (e) => {
      e.preventDefault();
      const val = document.getElementById("input-profile-readme")?.value || "";
      invalidateProfileCache();
      social.setLocalReadme(val);
      share.showToast("README.md atualizado!");
      if (onReload) onReload(address, activeTab);
    });
  }
}

/**
 * Liga os botões que abrem o QR de conexão.
 *
 * @param {string} address Rota do perfil.
 */
function bindQrShareButtons(address) {
  document.querySelectorAll("[data-qr-share='connect'], #btn-qr-connect-link").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      const targetId = btn.dataset.qrId || address;
      openQrUrlSheet(share.connectShareUrl(targetId));
    });
  });
}

/**
 * Associa botões de compartilhamento, cópia de rota e links de convite.
 *
 * @param {string} address Endereço alvo.
 * @returns {void}
 */
export function bindSharingAndClipboardButtons(address) {
  const btnCopyRoute = document.getElementById("btn-copy-author-route");
  if (btnCopyRoute) {
    btnCopyRoute.addEventListener("click", (e) => {
      const routeToCopy = e.currentTarget.dataset.route || address;
      if (navigator.clipboard) {
        navigator.clipboard.writeText(routeToCopy);
        share.showToast("ID de rota copiado!");
      }
    });
  }

  const btnCopyDmLink = document.getElementById("btn-copy-my-dm-link");
  if (btnCopyDmLink) {
    btnCopyDmLink.addEventListener("click", () => {
      const link = `${window.location.origin}${window.location.pathname}#/dm/${encodeURIComponent(address)}`;
      navigator.clipboard.writeText(link);
      share.showToast("Link copiado para a área de transferência!");
    });
  }

  document.getElementById("btn-copy-connect-link")?.addEventListener("click", () => {
    void share.shareConnect({ routeId: address, displayName: localAccount.getDisplayName(), invite: true });
  });

  bindQrShareButtons(address);
}

/**
 * Liga o formulário de nome exibido.
 *
 * @param {string} address Rota do perfil.
 * @param {Function} onReload Recarrega a tela.
 */
function bindDisplayNameForm(address, onReload) {
  document.getElementById("form-display-name")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const name = document.getElementById("input-display-name")?.value.trim();
    invalidateProfileCache();
    localAccount.setDisplayName(name);
    share.showToast("Nome local atualizado!");
    broadcastActiveIdentityChanges();
    if (onReload) onReload(address);
  });
}

/**
 * Aviso do cartão segurado: procura o cartão antigo ao abrir o Perfil e liga "Publicar assim mesmo".
 *
 * @param {string} address Rota do perfil.
 */
function bindHeldCardNote(address) {
  const note = document.getElementById("profile-card-held");
  if (!note) return;
  void meshProfile.syncMeshProfileCard().then((card) => card && note.remove(), () => {});
  document.getElementById("btn-publish-held-card")?.addEventListener("click", () => {
    setOwnCardHeld(address, false); // soltar já publica
    invalidateProfileCache();
    note.remove();
    share.showToast(localAccount.getDisplayName() ? "Cartão publicado." : "Salve um nome para o seu cartão aparecer.");
  });
}

/**
 * Grava a escolha de aparecer na busca e publica. A procura do cartão antigo pode trazer uma retirada anterior: vale a
 * escolha feita agora.
 *
 * @param {boolean} on Aparecer na busca.
 * @returns {Promise<object|null>} Cartão publicado, ou `null` se ele segue segurado.
 */
async function publishWithVisibility(on) {
  invalidateProfileCache(); // sem isto o Perfil redesenha com a escolha antiga
  localAccount.setMeshDiscoverable(on);
  const card = await meshProfile.syncMeshProfileCard();
  if (localAccount.getMeshDiscoverable() === on) return card;
  localAccount.setMeshDiscoverable(on);
  return meshProfile.syncMeshProfileCard();
}

/** O que o Perfil diz de quem desligou a busca, por situação (`ownExitStatus`). */
const SEARCH_EXIT_TEXT = Object.freeze({
  pending: "Sua saída da busca está pendente: ela ainda não chegou ao servidor da comunidade. Até chegar, outras pessoas podem ver seu nome, foto e bio. A Vox tenta de novo sozinha.",
  left: "Você está fora da busca. Quem já tinha seu cartão deixa de vê-lo quando se conectar.",
  elsewhere: "Outro aparelho seu publicou seu cartão, e você aparece na busca.",
});

/**
 * Aviso de quem desligou a busca. Mora aqui, e não em `render/`, para não pesar na abertura do app.
 *
 * @param {string} status `pending`, `left`, `elsewhere` ou vazio (na busca).
 * @returns {string} HTML, ou vazio.
 */
export function searchExitHtml(status) {
  if (!SEARCH_EXIT_TEXT[status]) return "";
  const again = `<button type="button" class="btn btn-sm" id="btn-leave-search-again" style="margin-top:0.5rem;">Sair da busca de novo</button>`;
  return `<p class="desc" style="margin:0.75rem 0 0;">${SEARCH_EXIT_TEXT[status]}</p>${status === "elsewhere" ? again : ""}`;
}

/** Mostra no Perfil a situação de agora. */
function paintSearchExit() {
  const note = document.getElementById("profile-search-exit");
  if (note) note.innerHTML = searchExitHtml(ownExitStatus());
}

/**
 * Entrega a retirada da busca a um servidor agora. Até três idas: a sincronização em curso pode ter saído sem ela, e o
 * servidor pode ter um cartão mais novo, que pede outra assinatura. Sem rede, o ciclo normal tenta de novo.
 * @returns {Promise<boolean>} `true` se um servidor confirmou que a pessoa saiu.
 */
export async function deliverOwnExit() {
  for (let i = 0; i < 3 && ownExitStatus() === "pending"; i += 1) {
    const res = await centralMemory.joinOrStartSync().catch(() => null);
    if (!res?.ok) break;
  }
  return ownExitStatus() === "left";
}

/**
 * Aviso de quem saiu da busca: tenta entregar a retirada ao abrir o Perfil, muda sozinho quando um servidor confirma e
 * liga "Sair da busca de novo".
 *
 * @param {string} address Rota do perfil.
 * @param {string} activeTab Aba ativa.
 * @param {Function} [onReload] Recarrega a tela.
 */
function bindSearchExitNote(address, activeTab, onReload) {
  paintSearchExit();
  if (ownExitStatus() === "pending") {
    globalThis.addEventListener?.(SEARCH_EXIT_EVENT, paintSearchExit, { once: true });
    void deliverOwnExit();
  }
  document.getElementById("btn-leave-search-again")?.addEventListener("click", () => {
    void publishWithVisibility(false).then(() => onReload?.(address, activeTab));
  });
}

/**
 * Associa formulário de nome de exibição, alternador de malha e modal de OAuth.
 *
 * @param {string} address Endereço alvo.
 * @param {string} activeTab Aba ativa.
 * @param {(addr?: string, tab?: string) => void} [onReload] Callback de recarga.
 * @returns {void}
 */
export function bindDisplayNameAndOAuthButtons(address, activeTab, onReload) {
  bindDisplayNameForm(address, onReload);
  bindHeldCardNote(address);
  bindSearchExitNote(address, activeTab, onReload);
  document.getElementById("profile-mesh-discoverable")?.addEventListener("change", (e) => {
    const on = Boolean(e.target.checked);
    void publishWithVisibility(on).then((card) => {
      if (on) {
        void centralMemory.syncWithCentralMemory();
        share.showToast(card ? "Cartão publicado." : "Seu cartão sai quando um servidor responder.");
      }
      if (onReload) onReload(address, activeTab);
    });
  });
  document.getElementById("btn-open-oauth-modal")?.addEventListener("click", () => {
    openOAuthEnrichModal({
      mode: "import",
      onComplete: () => {
        broadcastActiveIdentityChanges();
        if (onReload) onReload(address, activeTab);
      },
    });
  });
  document.getElementById("btn-clear-oauth-enrich")?.addEventListener("click", () => {
    localAccount.clearProfileEnrichment();
    share.showToast("Nome/foto importados removidos.");
    broadcastActiveIdentityChanges();
    if (onReload) onReload(address, activeTab);
  });
}

/**
 * Liga o botão de bloquear e desbloquear a pessoa.
 *
 * @param {HTMLElement} btnToggleBlock Botão de alternar.
 * @param {string} address Rota do perfil.
 * @param {string} activeTab Aba ativa.
 * @param {Function} onReload Recarrega a tela.
 */
function bindBlockToggle(btnToggleBlock, address, activeTab, onReload) {
  btnToggleBlock.addEventListener("click", () => {
    const route = btnToggleBlock.dataset.route || address;
    if (mod.isUserBlocked(route)) {
      mod.unblockUser(route);
      share.showToast("Autor desbloqueado.");
    } else {
      mod.blockUser(route);
      share.showToast("Autor bloqueado. Posts, mensagens e reações dessa conta não chegam mais; o que ela mandar durante o bloqueio não volta ao desbloquear.");
    }
    if (onReload) onReload(address, activeTab);
  });
}

/**
 * Liga o botão de silenciar e reativar a pessoa.
 *
 * @param {HTMLElement} btnToggleMute Botão de alternar.
 * @param {string} address Rota do perfil.
 * @param {string} activeTab Aba ativa.
 * @param {Function} onReload Recarrega a tela.
 */
function bindMuteToggle(btnToggleMute, address, activeTab, onReload) {
  btnToggleMute.addEventListener("click", () => {
    const route = btnToggleMute.dataset.route || address;
    if (mod.isUserMuted(route)) {
      mod.unmuteUser(route);
      share.showToast("Autor desilenciado.");
    } else {
      mod.muteUser(route);
      share.showToast("Autor silenciado no feed.");
    }
    if (onReload) onReload(address, activeTab);
  });
}

/**
 * Associa botões de bloquear e silenciar autor.
 *
 * @param {string} address Endereço alvo.
 * @param {string} activeTab Aba ativa.
 * @param {boolean} isSelf Se é a própria conta.
 * @param {(addr?: string, tab?: string) => void} [onReload] Callback de recarga.
 * @returns {void}
 */
export function bindBlockAndMuteButtons(address, activeTab, isSelf, onReload) {
  if (isSelf) return;
  const btnToggleBlock = document.getElementById("btn-toggle-block");
  if (btnToggleBlock) bindBlockToggle(btnToggleBlock, address, activeTab, onReload);
  const btnToggleMute = document.getElementById("btn-toggle-mute");
  if (btnToggleMute) bindMuteToggle(btnToggleMute, address, activeTab, onReload);
}

/**
 * Associa exportação de passaporte cívico de Voxels.
 *
 * @param {string} address Endereço alvo.
 * @param {string} activeTab Aba ativa.
 * @param {boolean} isSelf Se é a própria conta.
 * @returns {void}
 */
export function bindVoxelButtons(address, activeTab, isSelf) {
  if (activeTab !== "voxels" || !isSelf) return;
  const btn = document.getElementById("btn-export-voxel-passport");
  if (!btn) return;
  btn.addEventListener("click", async () => {
    btn.disabled = true;
    try {
      const receipts = voxels.loadVoxelReceipts(address);
      const out = await voxels.exportSignedVoxelPassport(address, receipts, [], localAccount.signPayload);
      const blob = new Blob([JSON.stringify(out.signedPassport, null, 2)], { type: "application/json" });
      share.downloadBlob(blob, out.filename);
      share.showToast("Passaporte Cívico exportado com sucesso! Guarde seu arquivo.");
    } catch (err) {
      share.showToast(`Erro ao exportar passaporte: ${err.message}`, "error");
    } finally {
      btn.disabled = false;
    }
  });
}
