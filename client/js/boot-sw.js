/**
 * @file LAN-16: registra o Service Worker e avisa quando há versão nova. Script clássico (a CSP não permite script inline).
 *
 * O service worker novo assume as abas abertas e apaga o cache antigo. A aba continua com os módulos velhos na memória e,
 * ao abrir uma tela sob demanda, pode receber um módulo novo que não casa com eles. Aqui a página percebe a troca, mostra
 * um aviso que fica até a pessoa decidir e nunca recarrega sozinha. O aviso é desenhado neste arquivo, sem importar nada:
 * depois da troca, um módulo buscado na hora já seria o da outra versão.
 *
 * Os módulos do app consultam `globalThis.voxUpdate`:
 * - `ready`: já houve troca de versão nesta aba; `blocked`: alguma parte do app já falhou ao carregar depois dela;
 * - `request()`: pede para recarregar (avisa antes se há texto em edição);
 * - `showBlocked()`: mostra o aviso dizendo que a parte pedida só abre depois de atualizar;
 * - `explain(erro)`: se o erro é de carga de módulo depois da troca, mostra o aviso e devolve o texto; senão, texto vazio.
 */
"use strict";

if ("serviceWorker" in navigator) {
  const NOTICE_ID = "voxUpdateNotice";
  const TEXT_READY = "Há uma versão nova da Vox.";
  const TEXT_BLOCKED = "Há uma versão nova da Vox. Atualize para abrir esta parte.";
  const TEXT_UNSENT = "O que você escreveu aqui e ainda não enviou ou salvou se perde ao atualizar.";
  /** Falha de `import()` nos navegadores: arquivo que não veio, ou módulo novo que não casa com o velho. */
  const LOAD_FAILURE = /dynamically imported module|importing a module script|requested module|importing binding name|import not found/i;
  const NOT_TEXT = new Set(["hidden", "search", "checkbox", "radio", "range", "color", "file", "button", "submit", "reset", "image"]);
  /** Assistente de criar ficha aberto: o rascunho dele mora na memória e pode ter campos de outro passo. */
  const OPEN_WIZARD = '[data-dungeon="wizard-cancel"]';
  /** O que foi digitado nesta tela, por campo: uma tela que se redesenha repõe o texto como valor inicial do campo novo. */
  const typed = new Map();
  let controlled = Boolean(navigator.serviceWorker.controller);

  const fieldKey = (el) => el.id || el.name || "";

  /** Campo com texto que a pessoa pôs e a tela ainda mostra. */
  function hasUnsentText(el) {
    if (el.disabled || el.readOnly || NOT_TEXT.has(el.type)) return false;
    const value = el.value.trim();
    return value !== "" && (el.value !== el.defaultValue || typed.get(fieldKey(el)) === el.value);
  }

  /** O campo em edição (ou o assistente aberto), se houver. */
  function findUnsent() {
    return [...document.querySelectorAll("textarea, input")].find(hasUnsentText) || document.querySelector(OPEN_WIZARD);
  }

  function closeNotice() {
    document.getElementById(NOTICE_ID)?.remove();
    document.body.style.removeProperty("--update-notice-h");
  }

  function createNotice() {
    const box = document.createElement("div");
    box.id = NOTICE_ID;
    box.className = "update-notice";
    box.setAttribute("role", "region");
    box.setAttribute("aria-label", "Versão nova da Vox");
    document.body.append(box);
    return box;
  }

  function button(label, className, onClick) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = className;
    btn.textContent = label;
    btn.addEventListener("click", onClick);
    return btn;
  }

  /** Desenha o aviso (um só na página). O texto entra depois do parágrafo vazio, para o leitor de tela anunciar a mudança. */
  function drawNotice(text, buttons) {
    const box = document.getElementById(NOTICE_ID) || createNotice();
    const message = document.createElement("p");
    message.setAttribute("role", "status");
    const actions = document.createElement("div");
    actions.className = "update-notice-actions";
    actions.append(...buttons);
    box.replaceChildren(message, actions);
    setTimeout(() => {
      message.textContent = text;
      document.body.style.setProperty("--update-notice-h", `${box.offsetHeight || 0}px`);
    }, 50);
  }

  function showNotice(text) {
    const close = button("", "update-notice-close", closeNotice);
    close.setAttribute("aria-label", "Fechar aviso");
    drawNotice(text, [button("Atualizar", "agora-btn agora-btn--primary", request), close]);
  }

  /** Há texto em edição: recarregar pede uma confirmação; o foco vai para a saída que não perde nada. */
  function confirmReload(unsent) {
    const keep = button("Continuar escrevendo", "agora-btn agora-btn--primary", () => {
      showNotice(TEXT_READY);
      unsent.focus();
    });
    drawNotice(TEXT_UNSENT, [keep, button("Atualizar mesmo assim", "update-notice-plain", () => window.location.reload())]);
    keep.focus();
  }

  function request() {
    const unsent = findUnsent();
    if (unsent) confirmReload(unsent);
    else window.location.reload();
  }

  const update = { ready: false, blocked: false, request, showBlocked, explain };

  function showBlocked() {
    update.blocked = true;
    showNotice(TEXT_BLOCKED);
  }

  function explain(error) {
    if (!update.ready || !LOAD_FAILURE.test(String(error?.message ?? error ?? ""))) return "";
    showBlocked();
    return TEXT_BLOCKED;
  }

  window.voxUpdate = update;
  // A primeira instalação também troca o controlador, de nenhum para um: não é versão nova.
  navigator.serviceWorker.addEventListener?.("controllerchange", () => {
    if (controlled) {
      update.ready = true;
      showNotice(TEXT_READY);
    }
    controlled = true;
  });
  window.addEventListener("unhandledrejection", (event) => explain(event.reason));
  window.addEventListener("hashchange", () => typed.clear());
  window.addEventListener("input", (event) => {
    if (event.target && fieldKey(event.target)) typed.set(fieldKey(event.target), event.target.value);
  }, true);
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch((err) => {
      console.warn("[vox boot-sw] service worker não registrou:", err);
    });
  });
}
