/**
 * @file Carga sob demanda de telas raras (PM-01): `import()` que lembra só o sucesso. Uma falha (sem rede, arquivo
 * ainda fora do cache) não fica guardada; a tela mostra um aviso com "Tentar de novo" e a próxima tentativa importa de
 * novo; se falhar outra vez, o aviso passa a oferecer também "Recarregar a página". Antes, `x ??= import(...)` guardava a promessa rejeitada e a tela nunca mais abria até recarregar a página.
 * @module app/lazy-module
 */
import { renderStateCard } from "../shared/state-card.js";

const FAILURE_TEXT = "Esta tela precisa de conexão na primeira vez. Confira a internet e tente de novo.";
const RELOAD_TEXT = " Se continuar falhando, recarregue a página.";
/** A partir da 2ª falha seguida o aviso também oferece recarregar: o Chromium guarda a falha de rede no mapa de módulos e a mesma URL não é pedida de novo. */
const RELOAD_AFTER_FAILURES = 2;

/**
 * Troca o conteúdo da tela por um aviso de falha com "Tentar de novo" e, a partir da 2ª falha seguida, também "Recarregar
 * a página" (`location.reload`, sem mexer na URL do módulo, que quebraria o precache offline). A tela anterior continua no
 * shell; só o miolo muda.
 *
 * @param {() => unknown} retry Refaz a abertura da tela quando a pessoa toca no botão.
 * @param {number} failures Quantas falhas seguidas já houve (esta inclusa).
 * @returns {void}
 * @throws {Error} Quando não há miolo de tela para mostrar o aviso.
 */
function showLoadFailure(retry, failures) {
  const main = document.getElementById("app-main");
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
 *   open: <R>(run: (mod: M) => R) => Promise<R|void>,
 *   useLoaderForTests: (next: () => Promise<M>) => () => void,
 * }} `load` devolve o módulo (rejeita se falhar); `open(run)` carrega e roda `run`, e na falha de carga mostra o aviso com
 * "Tentar de novo"; `useLoaderForTests` troca o `import()` por outro e devolve a função que restaura o original.
 */
export function lazyModule(loader) {
  let current = loader;
  const memo = memoizeSuccess(() => current);
  let failures = 0;
  async function open(run) {
    let mod;
    try {
      mod = await memo.load();
      failures = 0;
    } catch {
      failures += 1;
      return showLoadFailure(() => open(run), failures);
    }
    return run(mod);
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
  return { load: memo.load, open, useLoaderForTests };
}
