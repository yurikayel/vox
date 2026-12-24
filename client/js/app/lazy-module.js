/**
 * @file Carga sob demanda de telas raras (PM-01): `import()` que lembra só o sucesso. Uma falha (sem rede, arquivo
 * ainda fora do cache) não fica guardada; a tela mostra um aviso com "Tentar de novo" e a próxima tentativa importa de
 * novo; se falhar outra vez, o aviso passa a oferecer também "Recarregar a página". Antes, `x ??= import(...)` guardava a promessa rejeitada e a tela nunca mais abria até recarregar a página.
 * @module app/lazy-module
 */
import { renderStateCard } from "../shared/state-card.js";
import { createFocusTrap } from "../render/focus-trap.js";
import { getRouteScope, routeLeft } from "./navigation.js";

const FAILURE_TEXT = "Esta tela precisa de conexão na primeira vez. Confira a internet e tente de novo.";
const RELOAD_TEXT = " Se continuar falhando, recarregue a página.";
/** Falha depois da troca de versão (`boot-sw.js`): o arquivo novo não casa com os módulos velhos desta aba, e a internet não tem culpa. */
const NEW_VERSION_TEXT = "Há uma versão nova da Vox. Atualize para abrir esta tela.";
/** A partir da 2ª falha seguida o aviso também oferece recarregar: o Chromium guarda a falha de rede no mapa de módulos e a mesma URL não é pedida de novo. */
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

/**
 * Troca o miolo da tela pelo aviso de versão nova com "Atualizar"; sem miolo nem casca, usa o aviso da página.
 * @param {{request: () => void, showBlocked: () => void}} update O `globalThis.voxUpdate` de `boot-sw.js`.
 * @param {HTMLElement|null} main Miolo da tela.
 * @returns {void}
 */
function showNewVersion(update, main) {
  if (!main) return update.showBlocked();
  main.innerHTML = renderStateCard({ kind: "error", text: NEW_VERSION_TEXT, action: { label: "Atualizar", data: { "lazy-update": "1" } } });
  main.querySelector("[data-lazy-update]")?.addEventListener("click", () => update.request());
}

/**
 * Troca o conteúdo da tela por um aviso de falha com "Tentar de novo" e, a partir da 2ª falha seguida, também "Recarregar
 * a página" (`location.reload`, sem mexer na URL do módulo, que quebraria o precache offline). A tela anterior continua no
 * shell; só o miolo muda. Sem miolo, desenha a casca antes. Quem já saiu da rota não vê nada disso. Se a versão do app
 * mudou com a aba aberta, o aviso é o de {@link showNewVersion}.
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

/** Gatilhos que abrem a folha; os mesmos que o ouvinte de `explode-events.js` trata depois de carregada. */
const EXPLODE_TRIGGERS = ".btn-share-post, #btn-share-topic, .btn-explode-post";

/**
 * Acrescenta ao aviso visível o botão "Recarregar a página" (`location.reload`, sem mexer na URL do módulo, que quebraria o
 * precache offline). Mesmo padrão do botão "Desfazer" do aviso de publicação.
 * @param {Document} doc Documento do aviso.
 * @returns {void}
 */
function addReloadButtonToToast(doc) {
  const toast = doc.querySelector?.(".vox-toast");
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

/** Texto do aviso quando a falha de carga se repete: o navegador guarda a falha de rede e só recarregar resolve (mesmo caso do F73). */
const EXPLODE_RELOAD_TEXT = "Ainda não deu para carregar. Recarregue a página.";

/**
 * Liga o ouvinte que carrega a folha no primeiro clique num gatilho e repete o clique, uma vez, para o ouvinte de verdade,
 * já ligado, tratá-lo (inclusive Shift e Alt, que pedem o disparo rápido). Sem rede e fora do cache, avisa e deixa tentar de
 * novo; a partir da 2ª falha seguida o aviso pede para recarregar a página, porque o navegador guarda a falha de rede no mapa
 * de módulos e a mesma URL não é pedida de novo. Se a versão do app mudou, quem fala é o aviso de versão nova.
 * @param {Document} [doc=globalThis.document] Documento que recebe o ouvinte.
 * @param {(texto: string, opcoes?: { recarregar?: boolean }) => void} [avisar] Mostra o aviso de falha de carga;
 *   `recarregar` pede o botão "Recarregar a página" no aviso.
 * @returns {void}
 */
export function attachExplodeLazyTrigger(doc = globalThis.document, avisar = () => {}) {
  let falhas = 0;
  let repeticoes = 0; // cliques repetidos na mesma rodada do navegador: o limite corta qualquer laço, mesmo que a marca se perca
  doc.addEventListener("click", (e) => {
    const gatilho = e.target?.closest?.(EXPLODE_TRIGGERS);
    if (!gatilho || e.explodeRepetido) return; // o clique repetido não volta para este ouvinte: sem laço, mesmo que o de verdade falhe em tratá-lo
    e.preventDefault();
    e.stopImmediatePropagation();
    explodeDispatch.load().then(
      () => {
        falhas = 0;
        if (++repeticoes > MAX_REPETICOES) return;
        setTimeout(() => { repeticoes = 0; }, 0);
        const repetido = new MouseEvent("click", { bubbles: true, cancelable: true, shiftKey: e.shiftKey, altKey: e.altKey });
        repetido.explodeRepetido = true;
        gatilho.dispatchEvent(repetido);
      },
      () => {
        if (globalThis.voxUpdate?.ready) return globalThis.voxUpdate.showBlocked();
        falhas += 1;
        if (falhas >= 2) {
          avisar(EXPLODE_RELOAD_TEXT, { recarregar: true });
          addReloadButtonToToast(doc);
        } else avisar(FAILURE_TEXT);
      },
    );
  }, true);
}
