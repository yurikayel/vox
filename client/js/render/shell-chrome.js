/**
 * @file Cromo da shell: marca Vox, barra superior (busca, atalhos, identidade), selos de rede e da carteira
 * e o botão de tema claro/escuro.
 *
 * @module render/shell-chrome
 */
import * as mock from "../mock.js";
import * as localAccount from "../identity/index.js";
import {
  colorModeLabel,
  colorModeToggleHint,
  cycleColorMode,
  readColorMode,
  writeColorMode,
  applyColorModeToRoot,
  readPostsColoridos,
  writePostsColoridos,
  applyPostsColoridosToRoot,
} from "../color-mode.js";
import { applySkyTheme } from "../sky-theme.js";
import { escapeHtml, pintarPostsNaTela, renderAvatarHtml } from "./util.js";
import { ICONS, DM_BADGE_HTML } from "./shell-nav.js";

/** Marca oficial (versão B) no tema escuro, em cores. */
export const BRAND_MARK_SRC = "icons/marca-vox-cores.png";
/** A mesma marca no tema claro, em preto. */
export const BRAND_MARK_LIGHT_SRC = "icons/marca-vox-preto.png";

/** Marca guardada no aparelho (`SHELL_ASSETS`): entra se a imagem do tema não carregar, por exemplo sem internet. */
const BRAND_MARK_FALLBACK_SRC = "icons/logo-mark.png";

/**
 * Arquivo da marca de cada tema. A troca na tela é do CSS (`.agora-marca-escuro` e `.agora-marca-claro`).
 * @param {boolean} dark Tema escuro.
 * @returns {string} Caminho relativo da imagem.
 */
export function brandMarkSrcForColorScheme(dark) {
  return dark ? BRAND_MARK_SRC : BRAND_MARK_LIGHT_SRC;
}

/**
 * Por que o aparelho está sem conexão, em texto fixo para o `title` do selo.
 * @param {object|null} rtcStatus Pares RTC, flag `isOnline` e `signalingDown`.
 * @returns {string} Motivo, ou vazio se há conexão.
 */
function lostConnectionTitle(rtcStatus) {
  if (rtcStatus?.isOnline === false || globalThis.navigator?.onLine === false) return "Dispositivo sem conexão à internet";
  return rtcStatus?.signalingDown && !rtcStatus.remotePeersConnected ? "Sem conexão com outros aparelhos agora" : "";
}

/**
 * Chip de estado da rede no rodapé da sidebar (com aparelhos ligados, sem nenhum, offline ou somente leitura).
 * @param {object|null} metrics Métricas locais do nó (ex.: blobs entregues).
 * @param {object|null} rtcStatus Pares RTC, flag `isOnline` e `signalingDown` (sem par nenhum, conta como sem conexão).
 * @param {object|null} settings Preferências de participação (`enabled`).
 * @returns {string} HTML do link para `#/settings/network`.
 */
export function renderNetworkChip(metrics, rtcStatus, settings) {
  const isEnabled = settings?.enabled !== false;
  if (!isEnabled) {
    return `<a class="network-chip paused" href="#/settings/network" title="Modo somente leitura · Toque para configurar" aria-label="Rede em modo somente leitura"><span class="chip-dot"></span><span>Só leitura</span></a>`;
  }
  const lost = lostConnectionTitle(rtcStatus);
  if (lost) {
    return `<a class="network-chip offline" href="#/settings/network" title="${lost}" aria-label="Rede offline"><span class="chip-dot"></span><span>Offline</span></a>`;
  }
  const rtcCount = rtcStatus?.remotePeersConnected || 0;
  if (!rtcCount) {
    const idle = metrics?.blobsServed > 0 ? `${metrics.blobsServed} entregues` : "Sem aparelhos";
    return `<a class="network-chip waiting" href="#/settings/network" title="Nenhum outro aparelho ligado a este agora" aria-label="Rede sem outros aparelhos ligados agora"><span class="chip-dot"></span><span>${escapeHtml(idle)}</span></a>`;
  }
  const text = `${rtcCount} ${rtcCount === 1 ? "aparelho" : "aparelhos"}`;
  return `<a class="network-chip active" href="#/settings/network" title="Sua rede está ajudando outros aparelhos" aria-label="Status da rede: ${escapeHtml(text)}"><span class="chip-dot"></span><span>${escapeHtml(text)}</span></a>`;
}

const USER_ICON_SVG = `<svg class="badge-svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>`;

/**
 * Selo da carteira no rodapé, com estado vazio quando não há.
 *
 * @param {string} walletAddress
 * @returns {string}
 */
export function renderWalletBadge(walletAddress) {
  if (!walletAddress) {
    return `<a class="wallet-badge account-access" href="#/perfil" aria-label="Abrir perfil">${USER_ICON_SVG}<span class="wallet-badge-label">Perfil</span></a>`;
  }
  const display = mock.getAuthorDisplay(walletAddress) || "Conta";
  const shortName = display.split(/\s+/)[0] || display;
  const tip = `${display} · ID ${walletAddress}`;
  return `<a class="wallet-badge account-access connected" href="#/perfil" title="${escapeHtml(tip)}" aria-label="Perfil de ${escapeHtml(display)}">${USER_ICON_SVG}<span class="wallet-badge-label">${escapeHtml(shortName)}</span></a>`;
}

/**
 * Símbolo da Vox no topo, que leva à Ágora: sempre imagem, uma por tema (a escondida não é baixada, por `loading="lazy"`).
 *
 * @returns {string}
 */
export function renderAgoraWordmark() {
  /** Imagem de um tema. */
  const img = (tema, src) => `<img class="agora-marca-${tema}" src="${src}" width="38" height="38" alt="" loading="lazy" decoding="async" />`;
  return `<a href="#/" class="agora-wordmark" aria-label="Vox, ir para a Ágora">${img("escuro", BRAND_MARK_SRC)}${img("claro", BRAND_MARK_LIGHT_SRC)}</a>`;
}

/**
 * Troca a marca que não carregou pela que já está guardada no aparelho, uma vez por imagem. Chamar logo depois de
 * montar a shell, antes de o navegador avisar a falha.
 */
export function attachBrandFallback() {
  for (const tema of ["escuro", "claro"]) {
    const img = document.querySelector(`.agora-marca-${tema}`);
    img?.addEventListener("error", () => { img.src = BRAND_MARK_FALLBACK_SRC; }, { once: true });
  }
}

/**
 * Resumo da identidade (nome, avatar e endereço) para o cabeçalho.
 *
 * @param {string} walletAddress
 * @returns {object}
 */
export function readIdentitySummary(walletAddress) {
  const enrichment = localAccount.getProfileEnrichment?.() || {};
  const displayName = localAccount.getDisplayName?.() || enrichment.displayName || (walletAddress ? mock.getAuthorDisplay(walletAddress) : "") || "";
  return {
    address: walletAddress || "",
    displayName: displayName || (walletAddress ? "Sua conta" : "Visitante"),
    avatarUrl: enrichment.avatarUrl || "",
  };
}

/**
 * Botão da identidade na barra superior.
 *
 * @param {object} identity
 * @param {string} chipText
 * @returns {string}
 */
function renderIdentityChip(identity, chipText) {
  const avatar = identity.address
    ? renderAvatarHtml(identity.address, identity.displayName, "agora-topbar-avatar", identity.avatarUrl)
    : `<span class="avatar agora-topbar-avatar">${ICONS.profile}</span>`;
  return `<button type="button" class="agora-identity-chip" id="agora-identity-toggle" aria-haspopup="dialog" aria-controls="agora-identity-drawer" aria-expanded="false" aria-label="Identidade e rede · ${escapeHtml(chipText)}">
      <span class="agora-identity-text">
        <span class="agora-identity-name">${escapeHtml(identity.displayName)}</span>
      </span>
      ${avatar}
    </button>`;
}

/**
 * Classe e rótulo do estado da malha a partir do selo de rede.
 *
 * @param {string} chipHtml
 * @returns {object}
 */
function meshChipState(chipHtml) {
  if (chipHtml.includes("network-chip offline")) return { cls: "is-offline", label: "Offline" };
  if (chipHtml.includes("network-chip paused")) return { cls: "is-paused", label: "Só leitura" };
  if (chipHtml.includes("network-chip waiting")) return { cls: "is-waiting", label: "Sem aparelhos" };
  return { cls: "is-active", label: "Rede ligada" };
}

/**
 * Selo "Rede ligada / Sem aparelhos / Offline / Só leitura" da tela de configurações da rede. Saiu da barra do topo
 * (pedido do mantenedor): o estado da malha é assunto de configuração, não de toda tela.
 * @param {string} chipHtml Saída de {@link renderNetworkChip}; o selo segue o mesmo estado.
 * @returns {string} HTML do link para `#/status` (Saúde da rede), com o detalhe (ex.: "2 aparelhos") no `title`.
 */
export function renderMeshStatusChip(chipHtml) {
  const mesh = meshChipState(chipHtml);
  return `<a href="#/status" class="agora-mesh-chip ${mesh.cls}" title="${escapeHtml(networkChipText(chipHtml))}"><span class="agora-presence-dot" aria-hidden="true"></span><span>${escapeHtml(mesh.label)}</span></a>`;
}

/**
 * Acerta os selos de rede que já estão na tela: a gaveta dos Ajustes é montada com a tela, e a conexão muda depois.
 * Muda o selo no lugar, para não tirar o foco de quem está nele.
 * @param {string} chipHtml Saída de {@link renderNetworkChip} com o estado de agora.
 * @returns {void}
 */
export function refreshNetworkChips(chipHtml) {
  for (const [selector, html] of [[".network-chip", chipHtml], [".agora-mesh-chip", renderMeshStatusChip(chipHtml)]]) {
    const holder = document.createElement("div");
    holder.innerHTML = html;
    const next = holder.querySelector(selector);
    document.querySelectorAll(selector).forEach((chip) => {
      for (const name of ["class", "title", "aria-label"]) if (next.hasAttribute(name)) chip.setAttribute(name, next.getAttribute(name));
      chip.innerHTML = next.innerHTML;
    });
  }
}

/** Abas com título no topo: o título da tela (as de dentro têm outro e ficam com o símbolo) e o que o + abre em cada uma. */
const TOPO_ABAS = {
  vote: { titulo: "Vote", mais: "Propor votação", href: "#/compose/proposal?c=vox" },
  communities: { titulo: "Comunidades", mais: "Criar comunidade", href: "#/compose/community" },
  profile: { titulo: "Perfil" },
};
const TOPO_PADRAO = { titulo: "", mais: "Escrever um post", href: "#/compose/topic" };

/**
 * Última ação do topo no celular: o + da aba ou, no Perfil, a engrenagem que abre a gaveta de identidade.
 *
 * @param {object} aba Item de `TOPO_ABAS` ou o padrão.
 * @param {string} activeTab
 * @returns {string}
 */
function renderTopBarAction(aba, activeTab) {
  if (activeTab === "compose") return "";
  if (!aba.href) {
    return `<button type="button" class="agora-topbar-icon agora-topbar-icon--mobile" id="agora-ajustes-toggle" aria-haspopup="dialog" aria-controls="agora-identity-drawer" aria-expanded="false" aria-label="Ajustes">${ICONS.gear}</button>`;
  }
  return `<a href="${aba.href}" class="agora-topbar-icon agora-topbar-icon--mobile" data-requires-entry aria-label="${aba.mais}">${ICONS.plus}</a>`;
}

/**
 * Barra do topo: busca à esquerda, símbolo ou título no centro da tela e, à direita, Mensagens e + (celular) ou a
 * identidade (computador, onde Mensagens e a publicação ficam na barra lateral).
 *
 * @param {object} identity
 * @param {string} chipText
 * @param {{activeTab?: string, title?: string}} [tela={}] Aba e título da tela montada.
 * @returns {string}
 */
export function renderTopBar(identity, chipText, { activeTab = "home", title = "" } = {}) {
  const daAba = TOPO_ABAS[activeTab];
  const aba = daAba?.titulo === title ? daAba : TOPO_PADRAO;
  const centro = aba.titulo ? `<p class="agora-topbar-title">${aba.titulo}</p>` : renderAgoraWordmark();
  return `
    <header class="agora-topbar${aba.titulo ? " agora-topbar--titulo" : ""}" role="banner">
      <div class="agora-topbar-busca">
        <a href="#/people" class="agora-topbar-icon agora-topbar-lupa" aria-label="Buscar pessoas">${ICONS.search}</a>
        <form class="agora-search" role="search" id="agora-search-form" action="#/people">
          <span class="agora-search-icon">${ICONS.search}</span>
          <input type="search" name="q" id="agora-search-input" placeholder="Buscar pessoas" aria-label="Buscar pessoas" autocomplete="off" />
        </form>
      </div>
      ${centro}
      <div class="agora-topbar-tools">
        <a href="#/dm" class="agora-topbar-icon agora-topbar-icon--mobile" aria-label="Mensagens">${ICONS.dmTop}${DM_BADGE_HTML}</a>
        ${renderTopBarAction(aba, activeTab)}
        ${renderIdentityChip(identity, chipText)}
      </div>
    </header>`;
}

/**
 * Liga o formulário de busca da barra superior.
 */
export function attachTopBarSearch() {
  const form = document.getElementById("agora-search-form");
  if (!form || form.dataset.bound === "1") return;
  form.dataset.bound = "1";
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const q = document.getElementById("agora-search-input")?.value.trim() || "";
    location.hash = q ? `#/people?q=${encodeURIComponent(q)}` : "#/people";
  });
}

/**
 * Texto visível do selo de rede.
 *
 * @param {string} chipHtml
 * @returns {string}
 */
export function networkChipText(chipHtml) {
  const m = chipHtml.match(/<span>([^<]*)<\/span><\/a>$/);
  return m ? m[1] : "Rede";
}

const THEME_ICONS = {
  auto: `<svg class="theme-mode-svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M12 2v20M2 12h20"/></svg>`,
  light: `<svg class="theme-mode-svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"/></svg>`,
  dark: `<svg class="theme-mode-svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>`,
};

/**
 * Botão de alternar tema (automático, claro, escuro).
 *
 * @param {string} mode
 * @returns {string}
 */
export function renderThemeModeToggle(mode) {
  const m = mode === "light" || mode === "dark" ? mode : "auto";
  const label = colorModeLabel(m);
  return `<button type="button" class="theme-mode-toggle" id="theme-mode-toggle" aria-label="${escapeHtml(colorModeToggleHint(m))}">
          <span class="theme-mode-icon">${THEME_ICONS[m]}</span>
          <span class="theme-mode-label">${escapeHtml(label)}</span>
        </button>`;
}

/**
 * Atualiza rótulo e estado do botão de tema.
 *
 * @param {HTMLElement} btn
 * @param {string} mode
 */
function syncThemeModeToggleUi(btn, mode) {
  const m = mode === "light" || mode === "dark" ? mode : "auto";
  btn.setAttribute("aria-label", colorModeToggleHint(m));
  const icon = btn.querySelector(".theme-mode-icon");
  const label = btn.querySelector(".theme-mode-label");
  if (icon) icon.innerHTML = THEME_ICONS[m];
  if (label) label.textContent = colorModeLabel(m);
}

/**
 * Liga o botão de tema, que gira entre os modos e guarda a escolha.
 */
export function attachThemeModeToggle() {
  const btn = document.getElementById("theme-mode-toggle");
  if (!btn || btn.dataset.bound === "1") return;
  btn.dataset.bound = "1";
  btn.addEventListener("click", () => {
    const storage = window.localStorage;
    const next = cycleColorMode(readColorMode(storage));
    writeColorMode(storage, next);
    applyColorModeToRoot(document.documentElement, next);
    applySkyTheme(document);
    syncThemeModeToggleUi(btn, next);
  });
}

/**
 * Alternador "Posts coloridos" (desligado por padrão), ao lado do botão de tema.
 *
 * @param {boolean} on Estado atual do ajuste.
 * @returns {string} HTML do botão com `aria-pressed`.
 */
export function renderPostsColoridosToggle(on) {
  return `<button type="button" class="theme-mode-toggle posts-coloridos-toggle" id="posts-coloridos-toggle" aria-pressed="${on ? "true" : "false"}">
          <span class="theme-mode-label">Posts coloridos</span>
        </button>`;
}

/**
 * Liga o alternador de posts coloridos: guarda a escolha, marca a raiz e pinta (ou limpa) os cartões já na tela. A rota
 * não é remontada: o texto em edição em `#/compose/...` e nos outros formulários fica.
 */
export function attachPostsColoridosToggle() {
  const btn = document.getElementById("posts-coloridos-toggle");
  if (!btn || btn.dataset.bound === "1") return;
  btn.dataset.bound = "1";
  btn.addEventListener("click", () => {
    const next = !readPostsColoridos(window.localStorage);
    writePostsColoridos(window.localStorage, next);
    applyPostsColoridosToRoot(document.documentElement, next);
    btn.setAttribute("aria-pressed", next ? "true" : "false");
    pintarPostsNaTela(document, next);
  });
}
