/**
 * @file Carga sob demanda de telas raras (PM-01): `import()` que lembra só o sucesso. Depois de uma falha (sem rede, arquivo
 * ainda fora do cache), a próxima tentativa importa de novo.
 * @module app/lazy-module
 */
import { renderStateCard } from "../shared/state-card.js";
import { createFocusTrap } from "../render/focus-trap.js";
import { getRouteScope, routeLeft } from "./navigation.js";

const FAILURE_TEXT = "Esta tela precisa de conexão na primeira vez. Confira a internet e tente de novo.";
const RELOAD_TEXT = " Se continuar falhando, recarregue a página.";
/** A partir da 2ª falha seguida o aviso também oferece recarregar: o navegador guarda a falha de rede no mapa de módulos e não pede a mesma URL de novo. */
const RELOAD_AFTER_FAILURES = 2;

/** @type {(left: () => boolean) => Promise<HTMLElement|null>} */
let mountFailureShell = async () => null;

/**
 * Registra quem desenha a casca do app quando a carga falha e não há miolo de tela (link direto, vindo da Mesa). Entra por
 * registro porque `context.js`, de onde sai a casca, já importa este módulo.
 *
 * @param {(left: () => boolean) => Promise<HTMLElement|null>} fn Desenha a casca e devolve o miolo; com `left()` verdadeiro, não desenha.
 * @returns {void}
 */
export function setFailureShell(fn) {
  mountFailureShell = fn;
}

/**
 * Guarda a rota de agora e devolve a pergunta "a pessoa já saiu dela?".
 *
 * @returns {() => boolean}
 */
function leftSinceNow() {
  const scope = getRouteScope();
  return () => routeLeft(scope);
}

/** Falha depois da troca de versão (`boot-sw.js`); sem miolo nem casca, usa o aviso da página. */
function showNewVersion(update, main) {
  if (!main) return update.showBlocked();
  main.innerHTML = renderStateCard({ kind: "error", text: "Há uma versão nova da Vox. Atualize para abrir esta tela.", action: { label: "Atualizar", data: { "lazy-update": "1" } } });
  main.querySelector("[data-lazy-update]")?.addEventListener("click", () => update.request());
}

/**
 * Troca o miolo da tela por um aviso de falha com "Tentar de novo" e, da 2ª em diante, "Recarregar a página" (sem mexer na URL
 * do módulo, que quebraria o precache offline). Sem miolo, desenha a casca antes. Quem já saiu da rota não vê nada disso.
 *
 * @param {() => unknown} retry Refaz a abertura da tela quando a pessoa toca no botão.
 * @param {number} failures Quantas falhas seguidas já houve (esta inclusa).
 * @param {() => boolean} left Diz se a pessoa já saiu da rota.
 * @returns {Promise<void>}
 * @throws {Error} Quando não há miolo de tela para mostrar o aviso.
 */
async function showLoadFailure(retry, failures, left) {
  if (left()) return;
  const main = document.getElementById("app-main") ?? (await mountFailureShell(left));
  if (left()) return;
  if (globalThis.voxUpdate?.ready) return showNewVersion(globalThis.voxUpdate, main);
  if (!main) throw new Error("Tela rara sem conexão e sem lugar para mostrar o aviso.");
  const offerReload = failures >= RELOAD_AFTER_FAILURES;
  main.innerHTML = renderStateCard({
    kind: "offline",
    text: offerReload ? FAILURE_TEXT + RELOAD_TEXT : FAILURE_TEXT,
    action: { label: "Tentar de novo", data: { "lazy-retry": "1" } },
    secondaryAction: offerReload ? { label: "Recarregar a página", data: { "lazy-reload": "1" } } : null,
  });
  main.querySelector("[data-lazy-retry]")?.addEventListener("click", () => retry(), { once: true });
  main.querySelector("[data-lazy-reload]")?.addEventListener("click", () => globalThis.location.reload());
}

/**
 * Memoiza só o sucesso de um carregador: a promessa vale enquanto está em voo ou resolvida e é esquecida ao rejeitar.
 *
 * @template M
 * @param {() => () => Promise<M>} getLoader Devolve o carregador atual (trocável pelos testes).
 * @returns {{load: () => Promise<M>, forget: () => void}} `load` devolve o módulo; `forget` descarta o que está guardado.
 */
function memoizeSuccess(getLoader) {
  let pending = null;
  return {
    load() {
      if (pending) return pending;
      const attempt = Promise.resolve().then(() => getLoader()());
      pending = attempt;
      attempt.catch(() => {
        if (pending === attempt) pending = null;
      });
      return attempt;
    },
    forget() {
      pending = null;
    },
  };
}

/**
 * Cria o carregador de um módulo sob demanda: guarda a promessa enquanto ela vale (em voo ou resolvida) e a esquece
 * quando rejeita, para a próxima chamada tentar de novo.
 *
 * @template M
 * @param {() => Promise<M>} loader Faz o `import()` do módulo.
 * @returns {{
 *   load: () => Promise<M>,
 *   open: <R>(run: (mod: M) => R, left?: () => boolean) => Promise<R|void>,
 *   prepare: <R>(run: (mod: M) => R, left?: () => boolean) => Promise<() => Promise<R|void>|R|void>,
 *   useLoaderForTests: (next: () => Promise<M>) => () => void,
 * }} `load` devolve o módulo (rejeita se falhar); `open(run)` carrega e roda `run`, e na falha de carga mostra o aviso com
 * "Tentar de novo"; `prepare` só carrega e devolve
 * a função que desenha a tela ou o aviso, para quem precisa do módulo pronto antes de desenhar; `left` (padrão: a rota mudou desde a
 * chamada) evita que a tela abandonada, ou o aviso dela, cubra a nova; `useLoaderForTests` troca o `import()` por outro e devolve a função que restaura o original.
 */
export function lazyModule(loader) {
  let current = loader;
  const memo = memoizeSuccess(() => current);
  let failures = 0;
  async function prepare(run, left = leftSinceNow()) {
    try {
      const mod = await memo.load();
      failures = 0;
      return () => (left() ? undefined : run(mod));
    } catch {
      failures += 1;
      return () => showLoadFailure(() => open(run, left), failures, left);
    }
  }
  async function open(run, left = leftSinceNow()) {
    const draw = await prepare(run, left);
    return draw();
  }
  function useLoaderForTests(next) {
    const original = current;
    current = next;
    memo.forget();
    return () => {
      current = original;
      memo.forget();
    };
  }
  return { load: memo.load, open, prepare, useLoaderForTests };
}

/**
 * A folha "Espalhe esta pauta" (`explode-dispatch.js` e o que só ela puxa) sai do boot: carrega no primeiro uso, liga a
 * fábrica do preso de foco (a camada base não importa a de renderização) e os ouvintes de clique e Esc uma vez só.
 * Os módulos seguem no `SHELL_ASSETS`, então a folha abre offline depois da instalação.
 */
export const explodeDispatch = lazyModule(async () => {
  const ui = await import("../explode-ui.js");
  ui.setExplodeSheetTrapFactory((root) => createFocusTrap(root, { doc: document }));
  const dispatch = await import("../explode-dispatch.js");
  dispatch.attachExplodeHandlers();
  return dispatch;
});

/**
 * Folha de QR de links da Vox (`qr-url.js` e os 3 módulos de codificação) sai do boot: carrega no primeiro uso,
 * liga o preso de foco e os ouvintes globais uma vez só. Os módulos seguem no `SHELL_ASSETS`, então abre offline.
 */
export const qrUrlSheet = lazyModule(async () => {
  const qr = await import("../qr-url.js");
  qr.setQrSheetFocusTrap(createFocusTrap);
  qr.attachQrUrlHandlers();
  return qr;
});

/**
 * Fluxo de denúncia e revisão moderativa (`app/report-flow.js`, `report-dm.js` e `report-review-flow.js`) sai do boot:
 * carrega no primeiro clique em "Denunciar" ou nos botões da faixa de revisão e liga os ouvintes uma vez só.
 * Os módulos seguem no `SHELL_ASSETS`, então abrem offline.
 */
export const reportFlow = lazyModule(async () => {
  const flow = await import("./report-flow.js");
  flow.attachReportHandlers(document);
  return flow;
});

/** Gatilhos que abrem a folha; os mesmos que o ouvinte de `explode-events.js` trata depois de carregada. */
const EXPLODE_TRIGGERS = ".btn-share-post, #btn-share-topic, .btn-explode-post";
const QR_URL_TRIGGERS = "[data-qr-share], [data-qr-url]";
const REPORT_TRIGGERS = ".btn-report-post, .btn-review-restore, .btn-review-keep, .btn-review-leave";

/**
 * Acrescenta ao aviso da falha o botão "Recarregar a página", no padrão do "Desfazer" do aviso de publicação.
 * @param {Document} doc Documento do aviso.
 * @param {HTMLElement|undefined} toast Aviso que recebe o botão.
 * @returns {void}
 */
function addReloadButtonToToast(doc, toast) {
  if (!toast || typeof toast.appendChild !== "function") return;
  const btn = doc.createElement("button");
  btn.type = "button";
  btn.className = "vox-toast-reload";
  btn.textContent = "Recarregar a página";
  btn.style.cssText = "margin-left: 0.75rem; min-height: 24px;";
  toast.style.pointerEvents = "auto";
  toast.removeAttribute?.("aria-hidden");
  btn.addEventListener("click", () => globalThis.location.reload());
  toast.appendChild(btn);
}

/** Cliques repetidos por rodada do navegador: o normal é 1; passar disso é laço. */
const MAX_REPETICOES = 3;

/** Texto do aviso quando a falha de carga se repete (`RELOAD_AFTER_FAILURES`). */
const EXPLODE_RELOAD_TEXT = "Ainda não deu para carregar. Recarregue a página.";

/** Repete o clique uma vez após a carga sob demanda, marcado para não voltar ao ouvinte de captura. */
function replayLazyClick(gatilho, e, mark) {
  const repetido = new MouseEvent("click", { bubbles: true, cancelable: true, shiftKey: e.shiftKey, altKey: e.altKey });
  repetido[mark] = true;
  gatilho.dispatchEvent(repetido);
}

/** Trata falha na carga sob demanda de uma folha: aviso de versão nova ou toast com botão de recarregar da 2ª vez em diante. */
function handleLazyTriggerFailure(doc, avisar, state, reloadText) {
  if (globalThis.voxUpdate?.ready) return globalThis.voxUpdate.showBlocked();
  state.falhas += 1;
  if (state.falhas >= RELOAD_AFTER_FAILURES) {
    addReloadButtonToToast(doc, avisar(reloadText, { recarregar: true }));
  } else avisar(FAILURE_TEXT);
}

/**
 * Ouvinte genérico em captura para carregar uma folha sob demanda no primeiro clique e repetir o clique uma vez.
 * @param {Document} doc Documento que recebe o ouvinte.
 * @param {(texto: string, opcoes?: { recarregar?: boolean }) => HTMLElement|void} avisar Mostra o aviso de falha.
 * @param {{ loader: ReturnType<typeof lazyModule>, match: (e: MouseEvent) => HTMLElement|null, mark: string, reloadText: string }} cfg Configuração.
 */
function attachLazyClickTrigger(doc, avisar, { loader, match, mark, reloadText }) {
  const state = { falhas: 0, repeticoes: 0 };
  doc.addEventListener("click", (e) => {
    const gatilho = match(e);
    if (!gatilho || e[mark]) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    loader.load().then(
      () => {
        state.falhas = 0;
        if (++state.repeticoes > MAX_REPETICOES) return;
        setTimeout(() => { state.repeticoes = 0; }, 0);
        replayLazyClick(gatilho, e, mark);
      },
      () => handleLazyTriggerFailure(doc, avisar, state, reloadText),
    );
  }, true);
}

/**
 * Liga o ouvinte que carrega a folha no primeiro clique num gatilho e repete o clique, uma vez, para o ouvinte de verdade,
 * já ligado, tratá-lo (inclusive Shift e Alt, que pedem o disparo rápido). Sem rede e fora do cache, avisa e deixa tentar de novo.
 * @param {Document} [doc=globalThis.document] Documento que recebe o ouvinte.
 * @param {(texto: string, opcoes?: { recarregar?: boolean }) => HTMLElement|void} [avisar] Mostra o aviso de falha de carga e o devolve;
 *   `recarregar` pede o botão "Recarregar a página" no aviso.
 * @returns {void}
 */
export function attachExplodeLazyTrigger(doc = globalThis.document, avisar = () => {}) {
  attachLazyClickTrigger(doc, avisar, {
    loader: explodeDispatch,
    match: (e) => e.target?.closest?.(EXPLODE_TRIGGERS),
    mark: "explodeRepetido",
    reloadText: EXPLODE_RELOAD_TEXT,
  });
}

function matchQrUrlTrigger(e) {
  const btn = e.target?.closest?.(QR_URL_TRIGGERS);
  return btn && !btn.hasAttribute("data-qr-url-close") ? btn : null;
}

/**
 * Liga o ouvinte que carrega a folha de QR no primeiro clique em `[data-qr-share]` ou `[data-qr-url]` e repete o clique.
 * @param {Document} [doc=globalThis.document] Documento que recebe o ouvinte.
 * @param {(texto: string, opcoes?: { recarregar?: boolean }) => HTMLElement|void} [avisar] Mostra o aviso de falha de carga.
 * @returns {void}
 */
export function attachQrUrlLazyTrigger(doc = globalThis.document, avisar = () => {}) {
  attachLazyClickTrigger(doc, avisar, {
    loader: qrUrlSheet,
    match: matchQrUrlTrigger,
    mark: "qrRepetido",
    reloadText: EXPLODE_RELOAD_TEXT,
  });
}

/**
 * Liga o ouvinte que carrega o fluxo de denúncia e revisão no primeiro clique em `.btn-report-post` ou nos botões da faixa de revisão.
 * @param {Document} [doc=globalThis.document] Documento que recebe o ouvinte.
 * @param {(texto: string, opcoes?: { recarregar?: boolean }) => HTMLElement|void} [avisar] Mostra o aviso de falha de carga.
 * @returns {void}
 */
export function attachReportLazyTrigger(doc = globalThis.document, avisar = () => {}) {
  attachLazyClickTrigger(doc, avisar, {
    loader: reportFlow,
    match: (e) => e.target?.closest?.(REPORT_TRIGGERS),
    mark: "reportRepetido",
    reloadText: EXPLODE_RELOAD_TEXT,
  });
}

/** Compositor inline da Praça sob demanda (PM-01); segue no `SHELL_ASSETS` via `screens-compose.js`. */
export const inlineComposer = lazyModule(() => import("./inline-composer.js"));

function attachKeepingTypedText(mod, onPublished) {
  const textarea = document.getElementById("inline-topic-body");
  const typed = textarea?.value || "";
  mod.attachInlineComposerHandlers(onPublished);
  if (typed && textarea && textarea.value !== typed) {
    textarea.value = typed;
    textarea.dispatchEvent(new Event("input", { bubbles: true }));
  }
  if (globalThis.navigator?.onLine !== false) {
    void mod.inlineComposerPublish?.load?.().catch?.(() => {});
  }
}

function bindPreloadFormSubmit(form, root, isAttached, ensureLoaded) {
  const submitBtn = document.getElementById("btn-inline-submit");
  form?.addEventListener("submit", (e) => {
    if (isAttached()) return;
    e.preventDefault();
    if (submitBtn) submitBtn.disabled = true;
    void ensureLoaded(true).finally(() => {
      if (root.isConnected === false) return;
      if (submitBtn) submitBtn.disabled = false;
      if (isAttached()) form.requestSubmit?.(e.submitter || submitBtn || undefined);
    });
  });
}

function createInlineComposerLoader(root, onPublished, notifyError) {
  const state = { attached: false, loading: null, wantError: false };
  const ensureLoaded = (showError = false) => {
    if (showError) state.wantError = true;
    if (state.attached || root.isConnected === false) return state.loading;
    state.loading ??= inlineComposer.load().then(
      (mod) => {
        state.loading = null;
        state.wantError = false;
        if (state.attached || root.isConnected === false) return;
        state.attached = true;
        attachKeepingTypedText(mod, onPublished);
      },
      () => {
        const shouldNotify = state.wantError;
        state.loading = null;
        state.wantError = false;
        if (shouldNotify && root.isConnected !== false) notifyError();
      },
    );
    return state.loading;
  };
  return { isAttached: () => state.attached, ensureLoaded };
}

/**
 * Liga o compositor inline da Praça sob demanda: expande na hora se a pessoa clicar antes do módulo chegar,
 * preserva texto digitado antes da montagem, avisa em falha de rede e ignora raiz já desconectada.
 * @param {{ onPublished: () => void, expand: () => void, notifyError?: () => void }} opts Callbacks da Praça.
 * @returns {void}
 */
export function bindInlineComposerLazy({ onPublished, expand, notifyError = () => {} }) {
  const root = document.getElementById("feed-inline-composer");
  if (!root) return;
  const { isAttached, ensureLoaded } = createInlineComposerLoader(root, onPublished, notifyError);
  const expandNow = () => {
    if (isAttached()) return;
    expand();
    void ensureLoaded(true);
  };
  const collapsed = root.querySelector(".inline-composer-collapsed");
  collapsed?.addEventListener("click", expandNow);
  collapsed?.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); expandNow(); }
  });
  bindPreloadFormSubmit(document.getElementById("form-inline-topic"), root, isAttached, ensureLoaded);
  void ensureLoaded(false);
}
