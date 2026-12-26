/**
 * @file Submódulo de contas do cofre, exportação/importação de soberania e wipe local.
 * @module app/profile-screen-account
 */

import * as share from "../share.js";
import * as localAccount from "../identity/index.js";
import { KIND_WRAPPED, exportAccountBundle, importAccountBundle, peekBackupKind } from "../identity/index.js";
import { isInboxBackupText, restoreInboxBackup } from "../identity/index.js";
import * as profileDirectory from "../profile-directory.js";
import { restoreKeepingData } from "../email-kit.js";
import { dropAccountData } from "../social.js";
import { dropHeldReports } from "../report-review.js";
import { dropDraftsOfGoneAccounts } from "./inline-composer-state.js";
import { clearWalletOwner, registeredWalletOwnerRoute } from "../dm-owner.js";
import { releaseWalletDms } from "../cache-node.js";
import { describeWipeOutcome, wipeLocalDevice } from "./onboarding.js";
import { bindProfileVaultSync } from "./profile-vault-sync.js";
import { invalidateProfileCache } from "./profile-screen-data.js";
import { broadcastActiveIdentityChanges } from "./profile-screen-settings.js";
import { holdRestoredCard } from "../peers-gossip-profile.js";
import { honorNotedExit } from "../central-memory-directory.js";

/**
 * Liga o formulário de criar nova conta no cofre.
 *
 * @param {boolean} isSelf É o próprio perfil.
 * @param {Function} onReload Recarrega a tela.
 */
function bindCreateVaultAccount(isSelf, onReload) {
  const formCreateVault = document.getElementById("form-create-vault-account");
  if (!formCreateVault || !isSelf) return;
  formCreateVault.addEventListener("submit", async (e) => {
    e.preventDefault();
    const name = document.getElementById("input-new-account-name")?.value.trim() || "";
    if (!name) return;
    try {
      const newAcc = await localAccount.createAdditionalAccount({ displayName: name });
      profileDirectory.setProfileCard(newAcc.routeId, { name, discoverable: true, updatedAt: Date.now() });
      broadcastActiveIdentityChanges();
      share.showToast(`Nova conta "${name}" criada e ativada!`);
      if (onReload) await onReload(newAcc.routeId, "about");
    } catch (err) {
      share.showToast(`Erro ao criar conta: ${err.message}`, "error");
    }
  });
}

/**
 * Se a conta que vai sair é a dona registrada da carteira, devolve a escondidas as conversas que ela recebeu pela carteira e
 * limpa o registro: sem isso o dono ficaria apontando para uma conta que não existe, com as conversas ocultas para sempre.
 *
 * @param {string} routeId Rota da conta que vai ser removida.
 * @returns {Promise<boolean>} `false` se não deu para devolver as conversas (a conta não deve ser removida).
 */
async function releaseWalletOwnerOf(routeId) {
  if (registeredWalletOwnerRoute() !== routeId) return true;
  try {
    await releaseWalletDms(routeId);
  } catch {
    share.showToast("Não deu para devolver as conversas da carteira. A conta não foi removida.", "error");
    return false;
  }
  clearWalletOwner();
  return true;
}

const REMOVE_ACCOUNT_QUESTION =
  "Remover esta conta deste aparelho? Os contatos, as contas bloqueadas, os posts salvos, as curtidas, a apresentação e os rascunhos de post que ela guardou aqui saem junto.";

/**
 * Liga os botões de remover conta do cofre.
 *
 * @param {string} address Rota da conta aberta.
 * @param {Function} onReload Recarrega a tela.
 */
function bindRemoveVaultAccount(address, onReload) {
  document.querySelectorAll(".btn-remove-vault-account").forEach((btn) => {
    btn.addEventListener("click", async (e) => {
      e.preventDefault();
      const targetRoute = btn.dataset.route;
      if (!targetRoute) return;
      if (confirm(REMOVE_ACCOUNT_QUESTION)) {
        if (!(await releaseWalletOwnerOf(targetRoute))) return;
        if (localAccount.removeVaultAccount(targetRoute)) {
          dropAccountData(targetRoute);
          dropHeldReports(targetRoute);
          dropDraftsOfGoneAccounts();
        }
        share.showToast("Conta removida do cofre.");
        if (onReload) onReload(address, "about");
      }
    });
  });
}

/**
 * Liga os botões de trocar e de remover conta do cofre.
 *
 * @param {string} address Rota da conta aberta.
 * @param {Function} onReload Recarrega a tela.
 */
function bindSwitchAndRemoveVaultAccounts(address, onReload) {
  document.querySelectorAll(".btn-switch-vault-account").forEach((btn) => {
    btn.addEventListener("click", async (e) => {
      e.preventDefault();
      const targetRoute = btn.dataset.route;
      if (!targetRoute) return;
      try {
        const ok = await localAccount.switchActiveAccount(targetRoute);
        if (ok) {
          honorNotedExit();
          invalidateProfileCache();
          broadcastActiveIdentityChanges();
          share.showToast("Identidade alternada com sucesso!");
          if (onReload) await onReload(targetRoute, "about");
        } else {
          share.showToast("Falha ao alternar conta.", "error");
        }
      } catch (err) {
        share.showToast(`Erro ao alternar: ${err.message}`, "error");
      }
    });
  });

  bindRemoveVaultAccount(address, onReload);
}

/**
 * Associa eventos de criação, alternância e remoção de contas do cofre local.
 *
 * @param {string} address Endereço ativo.
 * @param {boolean} isSelf Se é a própria conta.
 * @param {(addr?: string, tab?: string) => Promise<void>|void} [onReload] Callback de recarga.
 * @returns {void}
 */
export function bindVaultAccountButtons(address, isSelf, onReload) {
  bindCreateVaultAccount(isSelf, onReload);
  bindSwitchAndRemoveVaultAccounts(address, onReload);
}

/**
 * Lê a senha digitada para exportar ou importar a conta.
 *
 * @returns {string}
 */
function readSovereigntyPassphrase() {
  return document.getElementById("input-sovereignty-passphrase")?.value || "";
}

/**
 * Baixa o arquivo `.voxid` da conta.
 *
 * @param {string} jsonStr Conteúdo do arquivo.
 * @param {string} routeId Rota da conta, usada no nome do arquivo.
 */
function downloadSovereigntyFile(jsonStr, routeId) {
  share.downloadBlob(new Blob([jsonStr], { type: "application/json" }), `vox-soberania-${routeId || "identity"}.voxid`);
}

/**
 * Resolve a senha da importação, pedindo ao usuário quando o arquivo é cifrado e o campo está vazio.
 *
 * @param {string} text Conteúdo do arquivo.
 * @param {string} fieldValue Senha digitada no campo.
 * @returns {Promise<string>}
 */
async function resolveImportPassphrase(text, fieldValue) {
  if (peekBackupKind(text) !== KIND_WRAPPED) return fieldValue;
  if (String(fieldValue || "").trim()) return fieldValue;
  return window.prompt("Este .voxid está cifrado. Senha:") || "";
}

/**
 * Liga o botão de exportar a conta soberana. Só exporta com senha: sem ela o arquivo sairia com as chaves em claro.
 */
function bindSovereigntyExport() {
  const btn = document.getElementById("btn-export-account");
  if (!btn) return;
  btn.addEventListener("click", async () => {
    const pass = readSovereigntyPassphrase();
    if (!pass.trim()) {
      share.showToast("Digite uma senha no campo Senha Soberana antes de exportar. Sem ela, quem achasse o arquivo entraria na sua conta.", "error");
      document.getElementById("input-sovereignty-passphrase")?.focus();
      return;
    }
    try {
      const jsonStr = await exportAccountBundle(pass, { asFile: true });
      downloadSovereigntyFile(jsonStr, JSON.parse(jsonStr).routeId);
      share.showToast("Arquivo de soberania exportado — guarde offline.");
    } catch (err) {
      share.showToast(`Erro ao exportar backup: ${err.message}`, "error");
    }
  });
}

/**
 * Restaura a conta a partir de um arquivo `.voxid`.
 *
 * @param {File} file Arquivo escolhido.
 * @param {string} activeTab Aba ativa.
 * @param {Function} onReload Recarrega a tela.
 */
async function restoreSovereigntyFile(file, activeTab, onReload) {
  const text = await file.text();
  const secret = await resolveImportPassphrase(text, readSovereigntyPassphrase());
  const ok = await restoreKeepingData(() => importAccountBundle(text, secret, { asFile: true }));
  if (!ok) {
    share.showToast("Falha ao validar chaves do backup.", "error");
    return;
  }
  await holdRestoredCard(ok.routeId);
  share.showToast("Identidade restaurada com sucesso!");
  if (onReload) onReload(null, activeTab);
}

/**
 * Restaura a conta a partir de um `.voxid` ou de backups do e-mail.
 *
 * @param {File[]} files Arquivos escolhidos.
 * @param {string} activeTab Aba ativa.
 * @param {Function} onReload Recarrega a tela.
 * @returns {Promise<*>}
 */
async function restoreBackupFiles(files, activeTab, onReload) {
  const texts = await Promise.all(files.map((f) => f.text()));
  const backups = texts.filter(isInboxBackupText).length;
  if (backups === 0 && files.length === 1) return restoreSovereigntyFile(files[0], activeTab, onReload);
  if (backups !== files.length) throw new Error("Escolha um .voxid sozinho ou só backups do e-mail (.txt).");
  const secret = readSovereigntyPassphrase() || window.prompt("Senha Soberana dos backups:") || "";
  const ordered = texts.sort((a, b) => JSON.parse(a).to - JSON.parse(b).to);
  await restoreKeepingData(async () => {
    for (const text of ordered) await restoreInboxBackup(text, secret);
  });
  share.showToast(`Conta restaurada de ${ordered.length} backup(s) do e-mail.`);
  await holdRestoredCard(localAccount.getCachedRouteIdSync());
  if (onReload) onReload(null, activeTab);
}

/**
 * Liga o campo de importar conta.
 *
 * @param {string} activeTab Aba ativa.
 * @param {Function} onReload Recarrega a tela.
 */
function bindSovereigntyImport(activeTab, onReload) {
  const input = document.getElementById("file-import-account");
  if (!input) return;
  input.addEventListener("change", async () => {
    const files = [...(input.files || [])];
    if (!files.length) return;
    try {
      await restoreBackupFiles(files, activeTab, onReload);
    } catch (err) {
      share.showToast(`Erro ao importar: ${err.message}`, "error");
    }
  });
}

/**
 * Associa exportação e importação de arquivo de soberania e sincronização de cofre.
 *
 * @param {boolean} isSelf Se é a própria conta.
 * @param {string} activeTab Aba ativa.
 * @param {(addr?: string, tab?: string) => void} [onReload] Callback de recarga.
 * @returns {void}
 */
export function bindSovereigntyBackup(isSelf, activeTab, onReload) {
  if (!isSelf) return;
  bindSovereigntyExport();
  bindSovereigntyImport(activeTab, onReload);
  bindProfileVaultSync();
}

/**
 * Limpa o campo da senha soberana.
 */
function clearPassphraseField() {
  const el = document.getElementById("input-sovereignty-passphrase");
  if (el) el.value = "";
}

/**
 * Apaga os dados deste aparelho depois de confirmar e mostra o resultado.
 *
 */
async function runLocalWipe() {
  if (!localAccount.confirmLocalWipe()) return;
  clearPassphraseField();
  const outcome = await wipeLocalDevice();
  const { message, kind } = describeWipeOutcome(outcome);
  share.showToast(message, kind);
  // Sem redesenhar o perfil (pediria a identidade e recriaria a conta): com tudo apagado a aba sai para a porta de entrada.
  if (outcome.complete) localAccount.leaveAfterOwnDeviceWipe();
}

/**
 * Associa botão de limpeza/wipe dos dados locais do aparelho.
 *
 * @param {boolean} isSelf Se é a própria conta.
 * @returns {void}
 */
export function bindLocalWipe(isSelf) {
  const btn = document.getElementById("btn-wipe-local-account");
  if (!isSelf || !btn) return;
  btn.addEventListener("click", () => {
    void runLocalWipe();
  });
}
