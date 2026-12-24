/**
 * @file PM-92 — abrir a conta em outro aparelho pelo link ou QR de sincronização.
 * O link leva só o cofre cifrado; a Senha Soberana é digitada aqui. Antes, o link levava a senha junto
 * e bastava sozinho para abrir a conta (print, conversa, histórico do navegador).
 */
import * as render from "../render.js";
import * as share from "../share.js";
import { restoreKeepingData } from "../email-kit.js";
import * as accountExit from "../identity/index.js";
import * as oauthProfile from "../oauth-profile.js";
import { CANTINA_STORAGE_KEY } from "./cantina-gate.js";
import { removeReadFirstBanner } from "./read-first.js";
import { getActiveUser, makeShellProps } from "./context.js";
import { holdRestoredCard } from "../peers-gossip-profile.js";

/** Tira o cofre (e a senha de links antigos) da barra de endereço e do histórico. */
function scrubSyncHash() {
  try {
    history.replaceState(null, "", `${location.pathname}${location.search}#/sync`);
  } catch {
    /* ignore */
  }
}

/**
 * Monta o formulário da rota `#/sync` com e-mail opcional e Senha Soberana.
 * @param {{ legacyPassphrase?: boolean, hasBundle?: boolean }} [opts]
 * @returns {string} HTML da tela de sincronização.
 */
export function renderSyncFormHtml({ legacyPassphrase = false, hasBundle = true } = {}) {
  const legacy = legacyPassphrase
    ? `<p class="compose-step-lead" role="alert">⚠️ Este link é de uma versão antiga e levava a sua senha junto. Depois de entrar, crie uma Senha Soberana nova e não reaproveite esta.</p>`
    : "";
  const lead = hasBundle
    ? "Digite a Senha Soberana que você criou no outro aparelho."
    : "Digite o e-mail (se usou) e a Senha Soberana para buscar o seu cofre.";
  return `
    <section class="card guided-card">
      <h2>Entrar com o cofre</h2>
      ${legacy}
      <p class="compose-step-lead">${lead} Ela não vai no link: quem tiver só o link não abre a sua conta.</p>
      <form id="form-sync-vault">
        <input type="email" id="sync-email" class="form-control agora-inscription" autocomplete="username" placeholder="E-mail da conta (opcional)" aria-label="E-mail da conta" />
        <input type="password" id="sync-pass" class="form-control agora-inscription" required autocomplete="current-password" placeholder="Senha Soberana" aria-label="Senha Soberana" />
        <button type="submit" class="btn btn-primary" id="btn-sync-vault">Entrar</button>
      </form>
    </section>`;
}

/**
 * Restaura a conta com a senha, o pacote do link e o e-mail opcional.
 *
 * @param {string} pass Senha soberana.
 * @param {string|null} bundle Pacote vindo do link.
 * @param {string} [email=""] E-mail do cofre.
 * @returns {Promise<object>}
 */
async function restoreWith(pass, bundle, email = "") {
  const { restoreFromPassphraseVault, decodeVaultBundleFromUrl } = await import("../vault/index.js");
  const directRecord = bundle ? decodeVaultBundleFromUrl(bundle) : null;
  const res = await restoreKeepingData(() => restoreFromPassphraseVault(pass, null, directRecord, email));
  if (res.ok) {
    try { localStorage.setItem(CANTINA_STORAGE_KEY, "true"); } catch { /* ignore */ }
    oauthProfile.skipOAuthEnrichment();
    removeReadFirstBanner();
    accountExit.markAccountExit(bundle ? "email" : "cofre", res.routeId);
    await holdRestoredCard(res.routeId); // o QR só traz o nome: sem isto, sairia um cartão sem a bio e a foto públicas
  }
  return res;
}

/**
 * Fim da restauração em `#/sync`: leva à Praça, abre o passo que ainda falta (18+) sem esperar o evento de rota e só
 * então avisa. A conta já está restaurada aqui: qualquer falha só impede o passo extra, nunca vira "não foi possível entrar".
 * @param {{ displayName?: string }} res Resultado da restauração.
 * @returns {Promise<void>}
 */
export async function finishSyncRestore(res) {
  try {
    window.location.hash = "#/";
    const { checkOAuthEnrichStep } = await import("./onboarding.js");
    checkOAuthEnrichStep();
  } catch {
    /* o roteador abre o passo do 18+ ao trocar de rota */
  }
  share.showToast(res.displayName ? `Conta sincronizada. Boas-vindas, ${res.displayName}!` : "Conta sincronizada.");
}

/**
 * Rota `#/sync?b=<cofre>`. O parâmetro `p` de links antigos é ignorado e só gera o aviso.
 * @param {{ bundle?: string, legacyPassphrase?: boolean }} [opts]
 * @returns {Promise<void>}
 */
export async function showSyncScreen({ bundle = "", legacyPassphrase = false } = {}) {
  scrubSyncHash();
  const main = render.renderShell(makeShellProps(await getActiveUser(), "profile", "Entrar com o cofre"));
  main.innerHTML = renderSyncFormHtml({ legacyPassphrase, hasBundle: Boolean(bundle) });
  main.querySelector("#form-sync-vault")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = main.querySelector("#btn-sync-vault");
    if (btn) btn.disabled = true;
    let res;
    try {
      const email = main.querySelector("#sync-email")?.value || "";
      res = await restoreWith(main.querySelector("#sync-pass")?.value || "", bundle, email);
      if (!res.ok) throw new Error(res.reason);
    } catch (err) {
      share.showToast(`Não foi possível entrar: ${err?.message || "falha desconhecida"}`, "error");
      if (btn) btn.disabled = false;
      return;
    }
    await finishSyncRestore(res);
  });
}
