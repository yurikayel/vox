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
 * - `keepsDraft(chave, fn)`: quem guarda rascunho na memória ao trocar de página registra `fn(aqui)`, chamada na hora de
 *   atualizar; devolve `{ what, href }` (o que se perde e a página dele) ou `null`. `aqui` é a página já contada na pergunta;
 * - `showBlocked()`: mostra o aviso dizendo que a parte pedida só abre depois de atualizar;
 * - `explain(erro)`: se o erro é de carga de módulo depois da troca, mostra o aviso e devolve o texto; senão, texto vazio.
 */
"use strict";

if ("serviceWorker" in navigator) {
  const TEXT_READY = "Há uma versão nova da Vox.";
  const TEXT_BLOCKED = "Há uma versão nova da Vox. Atualize para abrir esta parte.";
  const TEXT_ON_SCREEN = "o que escreveu ou anexou nesta tela";
  /** Falha de `import()` nos navegadores: arquivo que não veio, ou módulo novo que não casa com o velho. */
  const LOAD_FAILURE = /dynamically imported module|importing a module script|requested module|importing binding name|import not found/i;
  const NOT_TEXT = new Set(["hidden", "search", "checkbox", "radio", "range", "color", "file", "button", "submit", "reset", "image"]);
  /**
   * O que se perde sem estar num campo de texto à mostra: o assistente de criar ficha aberto, em qualquer passo e também na
   * pergunta de descarte (o rascunho mora na memória), e a mídia anexada no post, na conversa e na comunidade nova.
   */
  const OPEN_WORK = "[data-dungeon-wizard], #inline-topic-preview-wrap:not([hidden]), #dm-media-draft-bar:not([hidden]), #comm-photo-preview img";
  /** O que foi digitado nesta tela, por campo: uma tela que se redesenha repõe o texto como valor inicial do campo novo. */
  const typed = new Map();
  /** Rascunhos guardados na memória por outras partes do app, que sobrevivem à troca de página mas não à recarga. */
  const keepers = new Map();
  /** O aviso na tela, se houver, e se ele está na pergunta sobre o que se perde. */
  let notice = null;
  let asking = false;
  /** Observa o app: cada troca de tela o redesenha inteiro e leva o aviso junto, que então volta para o lugar. */
  let redraws = null;
  let controlled = Boolean(navigator.serviceWorker.controller);

  const fieldKey = (el) => el.id || el.name || "";

  /** Campo com texto que a pessoa pôs e a tela ainda mostra. */
  function hasUnsentText(el) {
    if (el.disabled || el.readOnly || NOT_TEXT.has(el.type)) return false;
    const value = el.value.trim();
    return value !== "" && (el.value !== el.defaultValue || typed.get(fieldKey(el)) === el.value);
  }

  /** O campo em edição, o assistente aberto ou a mídia anexada, se houver. */
  function findUnsent() {
    return [...document.querySelectorAll("textarea, input")].find(hasUnsentText) || document.querySelector(OPEN_WORK);
  }

  /** Rascunhos guardados na memória, fora o da página de agora quando ele já está à mostra. */
  function findKept(unsent) {
    const here = unsent ? window.location.hash : "";
    return [...keepers.values()].map((find) => find(here)).filter(Boolean);
  }

  function lossText(items) {
    const list = items.length > 1 ? `${items.slice(0, -1).join(", ")} e ${items.at(-1)}` : items[0];
    return `Ao atualizar, você perde ${list}. Isso ainda não foi enviado nem salvo.`;
  }

  /** Volta à página do rascunho e, quando ela termina de desenhar, põe o foco nele; desiste se a pessoa for para outra. */
  function returnTo(href, tries = 30) {
    if (tries === 30) window.location.hash = href;
    if (window.location.hash !== href || tries === 0) return;
    if (document.querySelector(OPEN_WORK)) focusUnsent();
    else setTimeout(() => returnTo(href, tries - 1), 100);
  }

  /** Volta ao que estava em edição, se ainda está na tela. No assistente e na mídia o foco nunca vai a um botão que descarta. */
  function focusUnsent() {
    const unsent = findUnsent();
    if (!unsent?.matches(OPEN_WORK)) return unsent?.focus();
    const composer = unsent.closest("#feed-inline-composer, .dm-composer-stack, form");
    (unsent.querySelector("[data-wizard-focus]") || unsent.querySelector("h3[tabindex]") || composer?.querySelector("textarea, input:not([type=file])"))?.focus();
  }

  /** Põe o aviso logo abaixo da barra do topo, na ordem do teclado; sem barra (Mesa), antes do app. */
  function placeNotice() {
    const topbar = document.querySelector(".agora-topbar");
    const root = document.getElementById("app-root");
    if (topbar && topbar.nextElementSibling !== notice) topbar.after(notice);
    else if (!topbar && root.previousElementSibling !== notice) root.before(notice);
  }

  function closeNotice() {
    redraws?.disconnect();
    notice?.remove();
    notice = null;
    asking = false;
    document.body.style.removeProperty("--update-notice-h");
  }

  function createNotice() {
    const box = document.createElement("div");
    box.id = "voxUpdateNotice";
    box.className = "update-notice";
    box.setAttribute("role", "region");
    box.setAttribute("aria-label", "Versão nova da Vox");
    notice = box;
    placeNotice();
    redraws = new MutationObserver(placeNotice);
    redraws.observe(document.getElementById("app-root"), { childList: true });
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
    const box = notice || createNotice();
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
    asking = false;
    const close = button("", "update-notice-close", closeNotice);
    close.setAttribute("aria-label", "Fechar aviso");
    drawNotice(text, [button("Atualizar", "agora-btn agora-btn--primary", request), close]);
  }

  /** Há algo a perder: recarregar pede uma confirmação; o foco vai para a saída que não perde nada. */
  function confirmReload(unsent, kept) {
    asking = true;
    const keep = button("Continuar escrevendo", "agora-btn agora-btn--primary", () => {
      showNotice(TEXT_READY);
      if (unsent || !kept.length) focusUnsent();
      else returnTo(kept[0].href);
    });
    drawNotice(lossText([...(unsent ? [TEXT_ON_SCREEN] : []), ...kept.map((k) => k.what)]), [keep, button("Atualizar mesmo assim", "update-notice-plain", () => window.location.reload())]);
    keep.focus();
  }

  function request() {
    const unsent = findUnsent();
    const kept = findKept(unsent);
    if (unsent || kept.length) confirmReload(unsent, kept);
    else window.location.reload();
  }

  const update = { ready: false, blocked: false, request, showBlocked, explain, keepsDraft: (key, find) => keepers.set(key, find) };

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
  window.addEventListener("hashchange", () => {
    typed.clear();
    if (asking) showNotice(TEXT_READY); // a pergunta era sobre a tela que ficou para trás
  });
  window.addEventListener("input", (event) => {
    if (event.target && fieldKey(event.target)) typed.set(fieldKey(event.target), event.target.value);
  }, true);
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch((err) => {
      console.warn("[vox boot-sw] service worker não registrou:", err);
    });
  });
}
