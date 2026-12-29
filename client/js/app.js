/** @file Vox client entry — boot and route wiring. */
import { initColorMode } from "./color-mode.js";
import { applySkyTheme, initSkyTheme } from "./sky-theme.js";
import * as demoSeed from "./demo-seed.js";
import { loadRemoteFlags } from "./feature-flags.js";
import { installDomDelegates } from "./app/dom-delegates.js";
import { wireRoute, setupHashchangeListener, routeImpl as route } from "./app/route.js";
import { installEntryGuards, hasFullEntry } from "./app/onboarding.js";
import { initDmListeners, initGossipListeners, initSocialInteractions } from "./app/init.js";
import { initPostMediaLightbox } from "./app/post-media-lightbox.js";
import { watchFrameCards } from "./app/frame-ui.js";
import { attachProfileNoteHandlers } from "./app/profile-note-ui.js";
import { attachPhotoTagUi } from "./app/photo-tag-ui.js";
import { attachExplodeLazyTrigger, attachQrUrlLazyTrigger, attachReportLazyTrigger } from "./app/lazy-module.js";
import { showToast } from "./share.js";
import { setPermanenceFocusTrap } from "./permanence-notice.js";
import { createFocusTrap } from "./render/focus-trap.js";
import { attachQuarantineHandlers } from "./app/context.js";
import { syncIdentity } from "./app/screens-network.js";
import { startDmOutbox } from "./app/dm-wire.js";
import { attachChannelHandlers } from "./app/community-channel-flow.js";
import { startVoxLinks } from "./app/vox-link-flow.js";
import { startVaultMigration } from "./vault/index.js";
import { startKeysAtRest } from "./identity/index.js";
import { showDueInboxBackup } from "./app/inbox-backup-ui.js";
import { startAccountExitBanner } from "./app/account-exit-banner.js";
import { startMeshVault } from "./app/mesh-vault-ui.js";
import { setNaturalHideLoader } from "./moderation.js";
import { startRehearsalBanner } from "./rehearsal-mode.js";

void startKeysAtRest().catch(() => {});
installDomDelegates(document);
startRehearsalBanner();
// PM-83: a base (moderation.js) não importa app/; o fluxo do moderador natural entra por aqui, sob demanda.
setNaturalHideLoader(async (communityId, modActions, options) => {
  const flow = await import("./app/natural-mod-flow.js");
  return flow.naturalModLabOn() ? flow.loadNaturalHideActions(communityId, modActions, null, options) : [];
});
attachReportLazyTrigger(document, (texto) => showToast(texto, "error"));
attachChannelHandlers(document);
installEntryGuards();
initColorMode(document, { onApply: () => applySkyTheme(document) });
initSkyTheme();
wireRoute();
setupHashchangeListener();
initDmListeners();
startDmOutbox();
void startVoxLinks().catch(() => {});
initGossipListeners();
watchFrameCards(document);
void startVaultMigration().catch(() => {});
initSocialInteractions();
initPostMediaLightbox();
wirePostMoreMenuLazy();
attachProfileNoteHandlers();
attachPhotoTagUi();
attachExplodeLazyTrigger(document, (texto) => showToast(texto, "error"));
attachQrUrlLazyTrigger(document, (texto) => showToast(texto, "error"));
setPermanenceFocusTrap(createFocusTrap);
attachQuarantineHandlers();
syncIdentity();
const loadStorageDurability = () => import("./app/storage-durability-flow.js");

const loadPostMoreMenu = () => import("./app/post-more-menu.js").then((m) => {
  m.attachPostMoreMenuHandlers({ hasEntered: hasFullEntry });
  return m;
});

function wirePostMoreMenuLazy() {
  let state = null;
  document.addEventListener("click", (e) => {
    const btn = e.target?.closest?.(".btn-post-more-menu");
    if (!btn || e.postMoreMenuRepetido || state === true) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    state ??= loadPostMoreMenu().then(
      () => {
        state = true;
        if (btn.isConnected === false) return;
        const retry = new MouseEvent("click", { bubbles: true, cancelable: true, shiftKey: e.shiftKey, altKey: e.altKey });
        retry.postMoreMenuRepetido = true;
        btn.dispatchEvent(retry);
      },
      () => {
        state = null;
        if (globalThis.voxUpdate?.ready) globalThis.voxUpdate.showBlocked();
        else showToast("Não foi possível abrir o menu agora. Confira a conexão e tente de novo.", "error");
      },
    );
  }, true);
}

function hasMesaTabId() {
  try { return Boolean(sessionStorage?.getItem("vox-vtt-tab")); } catch { return false; }
}

function hasMesaSweepWork() {
  try {
    if (localStorage?.getItem("vox-vtt-tab-forget")) return true;
    const seen = Number(localStorage?.getItem("vox-vtt-keys-seen"));
    return seen > 0 && Date.now() - seen > 30 * 24 * 3600 * 1000;
  } catch { return false; }
}

if (hasMesaTabId()) void loadStorageDurability().then((m) => m.holdMesaTabLock()).catch(() => {});
Promise.allSettled([loadRemoteFlags(), demoSeed.purgeMockDemoSeed()]).finally(() => {
  route();
  setTimeout(() => void showDueInboxBackup(), 3000);
  if (hasFullEntry()) void loadStorageDurability().then((m) => m.startStorageDurability({ hasAccount: hasFullEntry })).catch(() => {});
  if (hasMesaSweepWork()) void loadStorageDurability().then((m) => m.sweepForgottenMesaTabs()).catch(() => {});
  void startAccountExitBanner({ hasAccount: hasFullEntry }).catch(() => {});
  startMeshVault({ hasAccount: hasFullEntry });
});
