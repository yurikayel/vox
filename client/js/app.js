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
import { attachExplodeLazyTrigger, attachQrUrlLazyTrigger, attachReportLazyTrigger } from "./app/lazy-module.js";
import { showToast } from "./share.js";
import { setPermanenceFocusTrap } from "./permanence-notice.js";
import { createFocusTrap } from "./render/focus-trap.js";
import { attachQuarantineHandlers } from "./app/context.js";
import { syncIdentity } from "./app/screens-network.js";
import { startDmOutbox } from "./app/dm-wire.js";
import { startVaultMigration } from "./vault/index.js";
import { startKeysAtRest } from "./identity/index.js";
import { showDueInboxBackup } from "./app/inbox-backup-ui.js";
import { startAccountExitBanner } from "./app/account-exit-banner.js";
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
wireChannelModeLazy();
installEntryGuards();
initColorMode(document, { onApply: () => applySkyTheme(document) });
initSkyTheme();
wireRoute();
setupHashchangeListener();
initDmListeners();
startDmOutbox();
void import("./app/vox-link-flow.js").then((m) => m.startVoxLinks()).catch(() => {});
initGossipListeners();
watchFrameCards(document);
void startVaultMigration().catch(() => {});
initSocialInteractions();
initPostMediaLightbox();
wirePostMoreMenuLazy();
attachProfileNoteHandlers();
wirePhotoTagLazy();
attachExplodeLazyTrigger(document, (texto) => showToast(texto, "error"));
attachQrUrlLazyTrigger(document, (texto) => showToast(texto, "error"));
setPermanenceFocusTrap(createFocusTrap);
attachQuarantineHandlers();
syncIdentity();
const loadChannelMode = () => import("./app/community-channel-flow.js").then((m) => {
  m.attachChannelHandlers(document);
  return m;
});

function wireChannelModeLazy() {
  let state = null;
  document.addEventListener("click", (e) => {
    const btn = e.target?.closest?.(".btn-channel-mode");
    if (!btn || e.channelModeRepetido || state === true) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    state ??= loadChannelMode().then(
      () => {
        state = true;
        if (btn.isConnected === false) return;
        const retry = new MouseEvent("click", { bubbles: true, cancelable: true, shiftKey: e.shiftKey, altKey: e.altKey });
        retry.channelModeRepetido = true;
        btn.dispatchEvent(retry);
      },
      () => {
        state = null;
        if (globalThis.voxUpdate?.ready) globalThis.voxUpdate.showBlocked();
        else showToast("Não foi possível mudar quem publica agora. Confira a conexão e tente de novo.", "error");
      },
    );
  }, true);
}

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

const loadPhotoTagUi = () => import("./app/photo-tag-ui.js").then((m) => {
  m.attachPhotoTagUi();
  return m;
});

function showPhotoTagLoadError() {
  if (globalThis.voxUpdate?.ready) globalThis.voxUpdate.showBlocked();
  else showToast("Não foi possível carregar a marcação de fotos agora. Confira a conexão e tente de novo.", "error");
}

function replayPhotoTagHold(current) {
  if (current.target?.isConnected === false || typeof PointerEvent !== "function") return;
  const retry = new PointerEvent("pointerdown", { bubbles: true, clientX: current.x, clientY: current.y, button: 0 });
  retry.photoTagRepetido = true;
  current.target.dispatchEvent(retry);
}

function bindPhotoTagHold(isLoaded, ensure) {
  let hold = null;
  const cancel = () => { hold = null; };
  document.addEventListener("pointerup", cancel, { passive: true });
  document.addEventListener("pointercancel", cancel, { passive: true });
  document.addEventListener("pointermove", (e) => {
    if (hold && (Math.abs(e.clientX - hold.x) > 10 || Math.abs(e.clientY - hold.y) > 10)) cancel();
  }, { passive: true });
  document.addEventListener("pointerdown", (e) => {
    if (isLoaded() || e.photoTagRepetido || (e.button && e.button !== 0)) return;
    const hero = e.target?.closest?.(".post-media-hero");
    if (!hero || e.target?.closest?.(".btn-photo-tag-vis, .btn-post-more-menu")) return;
    if (!hero.closest?.(".post")?.dataset?.id) return;
    const current = { target: e.target, x: e.clientX, y: e.clientY };
    hold = current;
    void ensure().then((ok) => {
      if (ok && hold === current) { hold = null; replayPhotoTagHold(current); }
    });
  }, { passive: true });
}

function wirePhotoTagLazy() {
  let state = null;
  const ensure = () => {
    if (state === true) return Promise.resolve(true);
    state ??= loadPhotoTagUi().then(() => { state = true; return true; }, () => { state = null; return false; });
    return state;
  };
  document.addEventListener("click", (e) => {
    const btn = e.target?.closest?.(".btn-photo-tag-vis, .btn-photo-tag");
    if (!btn || e.photoTagRepetido || state === true) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    void ensure().then((ok) => {
      if (!ok) { showPhotoTagLoadError(); return; }
      if (btn.isConnected === false) return;
      const retry = new MouseEvent("click", { bubbles: true, cancelable: true, shiftKey: e.shiftKey, altKey: e.altKey });
      retry.photoTagRepetido = true;
      btn.dispatchEvent(retry);
    });
  }, true);
  bindPhotoTagHold(() => state === true, ensure);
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
  void import("./app/mesh-vault-ui.js").then((m) => m.startMeshVault({ hasAccount: hasFullEntry })).catch(() => {});
});
