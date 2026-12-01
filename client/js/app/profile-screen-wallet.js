/**
 * @file Submódulo de carteira Arweave, chave DM e registro de handle on-chain.
 * @module app/profile-screen-wallet
 */

import * as render from "../render.js";
import * as wallet from "../wallet.js";
import * as upload from "../upload.js";
import * as share from "../share.js";
import * as handles from "../handles.js";
import * as featureFlags from "../feature-flags.js";
import { getActiveUser, makeShellProps } from "./context.js";
import { getRouteScope, routeLeft } from "./navigation.js";
import { parseRoute } from "./route-parse.js";
import { syncIdentity } from "./screens-network.js";
import { generateWalletAsking, importWalletAsking } from "./wallet-replace-confirm.js";
import { listVaultAccountsSync } from "../identity/index.js";
import { markWalletOwnerNotSure, resolveWalletOwner, setWalletOwner } from "../dm-owner.js";
import { escapeHtml } from "../shared/html.js";

/**
 * Valida se upload Arweave está habilitado e se existe carteira configurada.
 *
 * @param {string} missingWalletMsg Mensagem de erro caso a carteira não exista.
 * @returns {boolean} True se a carteira e o upload estiverem disponíveis.
 */
export function requireArweaveUpload(missingWalletMsg) {
  if (!featureFlags.isFeatureEnabled("arweaveUpload")) {
    share.showToast(featureFlags.disabledMessage("arweaveUpload"), "error");
    return false;
  }
  if (!wallet.hasWallet()) {
    share.showToast(missingWalletMsg, "error");
    return false;
  }
  return true;
}

/**
 * Liga o botão de anunciar a chave de mensagens na cadeia.
 *
 * @param {boolean} isSelf É o próprio perfil.
 * @param {object|null} dmPub Chave pública de mensagens.
 */
function bindPublishDmPubButton(isSelf, dmPub) {
  const btnPub = document.getElementById("btn-publish-dmpub");
  if (!btnPub || !isSelf || !dmPub) return;
  btnPub.addEventListener("click", async () => {
    if (!requireArweaveUpload("Conecte uma carteira Arweave para anunciar on-chain.")) return;
    btnPub.disabled = true;
    btnPub.textContent = "Anunciando on-chain…";
    try {
      const pubStr = JSON.stringify(dmPub);
      const tags = upload.buildTags("profile-key", { "Dm-Pub": pubStr });
      await upload.postData({ type: "profile-key", dmPub: pubStr }, tags);
      share.showToast("Chave pública anunciada com sucesso!");
      btnPub.textContent = "✓ Anunciada";
    } catch (err) {
      share.showToast(`Erro ao anunciar: ${err.message}`, "error");
      btnPub.disabled = false;
      btnPub.textContent = "🌐 Publicar Chave on-chain";
    }
  });
}

/**
 * Grava o handle na Permaweb, guarda o mapeamento e recarrega a tela.
 *
 * @param {string} slug Handle reivindicado.
 * @param {string} user Rota de quem reivindica.
 * @param {Function} onReload Recarrega a tela.
 */
async function executeClaimHandle(slug, user, onReload) {
  const tags = upload.buildTags("handle", { Handle: slug, "Owner-Addr": user });
  await upload.postData({ handle: slug, owner: user }, tags);
  handles.cacheHandleMapping(slug, user);
  share.showToast(`Handle @${slug} gravado com sucesso!`);
  if (onReload) onReload(user);
}

/**
 * Liga o formulário de reivindicar handle.
 *
 * @param {boolean} isSelf É o próprio perfil.
 * @param {string} user Rota de quem reivindica.
 * @param {Function} onReload Recarrega a tela.
 */
function bindClaimHandleButton(isSelf, user, onReload) {
  const formClaim = document.getElementById("form-claim-handle");
  if (!formClaim || !isSelf) return;
  formClaim.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!requireArweaveUpload("Conecte uma carteira Arweave para reivindicar handle on-chain.")) return;
    const raw = document.getElementById("input-handle-slug")?.value.trim();
    const check = handles.validateSlug(raw);
    if (!check.valid) {
      share.showToast(check.error, "error");
      return;
    }
    const btn = document.getElementById("btn-submit-handle");
    btn.disabled = true;
    btn.textContent = "Gravando handle…";
    try {
      await executeClaimHandle(check.slug, user, onReload);
    } catch (err) {
      share.showToast(`Erro ao gravar handle: ${err.message}`, "error");
      btn.disabled = false;
      btn.textContent = "Salvar @handle";
    }
  });
}

/**
 * Liga os botões de gerar carteira e de desconectar.
 *
 * @param {string} address Rota do perfil.
 * @param {Function} onReload Recarrega a tela.
 */
function bindWalletGenerateAndDisconnect(address, onReload) {
  const btnGenWallet = document.getElementById("btn-generate-wallet");
  if (btnGenWallet) {
    btnGenWallet.addEventListener("click", async () => {
      try {
        const started = () => { btnGenWallet.disabled = true; btnGenWallet.textContent = "Gerando carteira…"; };
        if (!(await generateWalletAsking(started))) return;
        await syncIdentity();
        share.showToast("Carteira Arweave gerada com sucesso!");
        if (onReload) onReload(address);
      } catch (err) {
        share.showToast(`Erro: ${err.message}`, "error");
        btnGenWallet.disabled = false;
        btnGenWallet.textContent = "⚡ Gerar Carteira Arweave";
      }
    });
  }

  const btnDiscWallet = document.getElementById("btn-disconnect-wallet");
  if (btnDiscWallet) {
    btnDiscWallet.addEventListener("click", () => {
      if (confirm("Desconectar carteira Arweave deste navegador?")) {
        wallet.removeWallet();
        share.showToast("Carteira desconectada.");
        if (onReload) onReload(address);
      }
    });
  }
}

/**
 * Associa eventos dos botões de carteira e chave pública DM.
 *
 * @param {string} address Endereço alvo.
 * @param {boolean} isSelf Indica se é a própria conta.
 * @param {unknown} dmPub Chave JWK pública para DM.
 * @param {string} user Endereço da conta ativa.
 * @param {(addr?: string) => void} [onReload] Callback para recarregar o perfil.
 * @returns {void}
 */
export function bindWalletAndDmButtons(address, isSelf, dmPub, user, onReload) {
  bindWalletGenerateAndDisconnect(address, onReload);

  const btnCopy = document.getElementById("btn-copy-dmpub");
  if (btnCopy && dmPub) {
    btnCopy.addEventListener("click", () => {
      navigator.clipboard.writeText(JSON.stringify(dmPub));
      share.showToast("Chave pública Dm-Pub copiada!");
    });
  }

  bindPublishDmPubButton(isSelf, dmPub);
  bindClaimHandleButton(isSelf, user, onReload);
}

/**
 * Liga o botão de gerar carteira Arweave.
 *
 * @param {Function} onReload Recarrega a tela.
 */
function bindWalletGenerateAction(onReload) {
  const btnGen = document.getElementById("btn-generate-wallet");
  if (!btnGen) return;
  btnGen.addEventListener("click", async () => {
    try {
      const started = () => { btnGen.disabled = true; btnGen.textContent = "Gerando par de chaves Arweave…"; };
      if (!(await generateWalletAsking(started))) return;
      await syncIdentity();
      share.showToast("Carteira criada com sucesso!");
      if (onReload) onReload();
    } catch (err) {
      share.showToast(`Erro ao gerar: ${err.message}`, "error");
      btnGen.disabled = false;
      btnGen.textContent = "⚡ Gerar Nova Carteira";
    }
  });
}

/**
 * Importa a chave colada no formulário. O aviso diz o que de fato aconteceu: "JSON inválido" só quando o JSON é inválido; se a
 * chave foi guardada e só a sincronização da identidade falhou, diz que a carteira foi importada. Com uma carteira já no
 * aparelho, a troca só acontece depois do "sim" na confirmação.
 *
 * @param {Function} onReload Recarrega a tela.
 * @returns {Promise<void>}
 */
async function importWalletFromForm(onReload) {
  const input = document.getElementById("wallet-jwk-input")?.value.trim();
  let jwk;
  try {
    jwk = JSON.parse(input);
    if (!wallet.isRsaPrivateJwk(jwk)) throw new Error("JWK inválido");
  } catch {
    share.showToast("JSON JWK inválido. Verifique o formato.", "error");
    return;
  }
  try {
    if (!(await importWalletAsking(jwk))) return;
  } catch {
    share.showToast("Não deu para guardar a carteira neste aparelho. Nada foi trocado.", "error");
    return;
  }
  // A chave já está guardada: uma falha daqui em diante não pode dizer que o JSON é inválido.
  try {
    await syncIdentity();
    share.showToast("Carteira importada e salva localmente!");
  } catch {
    share.showToast("Carteira importada e salva neste aparelho, mas a identidade não sincronizou. Tente de novo mais tarde.", "error");
  }
  if (onReload) onReload();
}

/**
 * Liga o formulário de importar carteira e o botão de desconectar.
 *
 * @param {Function} onReload Recarrega a tela.
 */
function bindWalletImportAndDisconnect(onReload) {
  const formImport = document.getElementById("form-import-wallet");
  if (formImport) {
    formImport.addEventListener("submit", (e) => {
      e.preventDefault();
      return importWalletFromForm(onReload);
    });
  }

  const btnDisc = document.getElementById("btn-disconnect-wallet");
  if (btnDisc) {
    btnDisc.addEventListener("click", () => {
      if (confirm("Remover a carteira deste navegador? Certifique-se de ter backup.")) {
        wallet.removeWallet();
        share.showToast("Carteira removida do navegador.");
        if (onReload) onReload();
      }
    });
  }
}

/**
 * Mostra, acima da carteira, a pergunta "de qual conta é esta carteira?" (só quando o aparelho tem mais de uma conta e ainda
 * não se sabe). Responder grava a dona e devolve à pessoa as conversas escondidas que citam esta carteira; "Não sei" some a
 * pergunta nesta sessão e ela volta na próxima vez que a carteira for aberta.
 *
 * @param {HTMLElement} main Área principal da tela.
 * @param {string} address Endereço da carteira.
 * @param {Function} onReload Recarrega a tela.
 */
function showWalletOwnerQuestion(main, address, onReload) {
  const options = listVaultAccountsSync()
    .map((a) => `<option value="${escapeHtml(a.routeId)}">${escapeHtml(a.displayName || a.routeId)}</option>`)
    .join("");
  const box = document.createElement("section");
  box.id = "wallet-owner-question";
  box.className = "card";
  box.innerHTML = `<h3>De qual conta é esta carteira?</h3>
    <p>Este aparelho tem mais de uma conta. Dizer a dona devolve a ela as conversas que usam esta carteira.</p>
    <select id="wallet-owner-select">${options}</select>
    <button type="button" id="wallet-owner-save">Esta conta</button>
    <button type="button" id="wallet-owner-unsure">Não sei</button>`;
  main.prepend(box);
  document.getElementById("wallet-owner-save")?.addEventListener("click", () => {
    const routeId = document.getElementById("wallet-owner-select")?.value || "";
    if (setWalletOwner(address, routeId, "asked")) {
      share.showToast("Carteira ligada à conta.");
      if (onReload) onReload();
    }
  });
  document.getElementById("wallet-owner-unsure")?.addEventListener("click", () => {
    markWalletOwnerNotSure(address);
    box.remove();
  });
}

/**
 * Monta e renderiza tela da carteira Arweave. O escopo da rota é capturado antes do 1º `await` e conferido depois de cada
 * espera (a identidade e, principalmente, o saldo, que vai à rede): quem já foi para outra rota não tem a carteira, o casco
 * nem os botões ligados por cima da tela nova. As ações da carteira (gerar, importar, desconectar) recarregam a tela por um
 * `reload` que só roda se a pessoa ainda está na rota da carteira.
 *
 * @returns {Promise<void>}
 */
export async function showWallet() {
  const scope = getRouteScope();
  const user = await getActiveUser();
  if (routeLeft(scope)) return;
  const main = render.renderShell(makeShellProps(user, "profile", "Carteira"));

  let balance = "0.000";
  if (user) {
    try {
      balance = await wallet.getBalance(user);
    } catch {
      balance = "Indisponível";
    }
    if (routeLeft(scope)) return;
  }

  render.renderWallet(main, { address: user, balance, hasWallet: wallet.hasWallet() });
  // Gerar a chave (RSA-4096) e sincronizar a identidade levam segundos. O recarregamento confere a rota de AGORA, não a que
  // esta tela capturou: quem ficou na carteira recarrega; quem saiu não tem a tela coberta; e quem saiu e voltou (a carteira
  // nova, montada na volta, nasceu sem a chave) recarrega a tela nova, que passa a mostrá-la.
  const reload = () => { if (parseRoute().name === "wallet") void showWallet(); };
  if (user && wallet.hasWallet() && resolveWalletOwner(user).ask) showWalletOwnerQuestion(main, user, reload);
  bindWalletGenerateAction(reload);
  bindWalletImportAndDisconnect(reload);
}
