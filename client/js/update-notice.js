/**
 * @file Aviso de versão nova: desenho, pergunta sobre o que se perde e recarga. Fora da abertura do app: `boot-sw.js` o
 * carrega quando uma versão nova começa a instalar. Não importa nada, porque depois da troca de versão um módulo buscado já
 * seria o da outra, e o contrato com `boot-sw.js` (`createUpdateNotice({ typed, keepers })` → `{ show, request }`) não pode
 * mudar de forma: as duas pontas podem vir de versões diferentes.
 * @module update-notice
 */
const TEXT_READY = "Há uma versão nova da Vox.";
const TEXT_ON_SCREEN = "o que escreveu ou anexou nesta tela";
const MEDIA_ON_SCREEN = "o que anexou ou gravou nesta tela";
/** Mídia sozinha: o texto ao lado dela está vazio ou gravado, e a pergunta não fala dele. */
const MEDIA = "#btn-inline-mic, #inline-topic-preview-wrap, #dm-media-draft-bar, #comm-photo-preview img";
const NOT_TEXT = new Set(["hidden", "search", "checkbox", "radio", "range", "color", "file", "button", "submit", "reset", "image"]);
/**
 * O que se perde fora dos campos de texto: o assistente de criar ficha aberto, em qualquer passo e também na pergunta de
 * descarte, a gravação de voz em andamento e a mídia anexada no post, na conversa e na comunidade nova.
 */
const OPEN_WORK = "[data-dungeon-wizard], #btn-inline-mic[aria-pressed=\"true\"], #inline-topic-preview-wrap:not([hidden]), #dm-media-draft-bar:not([hidden]), #comm-photo-preview img";

/** O digitado nesta tela, por campo (de `boot-sw.js`): a tela redesenhada o repõe como valor inicial do campo novo. */
let typed = new Map();
/** Rascunhos que outras partes do app guardam na memória ao trocar de página (`voxUpdate.keepsDraft`). */
let keepers = new Map();
/** O aviso na tela, se houver, e se ele está na pergunta sobre o que se perde. */
let notice = null;
let asking = false;
/** Cada troca de tela redesenha o app e leva o aviso junto: este observador o repõe. */
let redraws = null;

/**
 * O aparelho tem este texto agora? `where` diz onde (`[chave, lugar, campo]` em JSON). Confere na hora da pergunta, porque outra
 * aba pode ter gravado por cima; na dúvida, não tem.
 */
function isStored(where, text) {
  try {
    const [key, place, name] = JSON.parse(where);
    return JSON.parse(localStorage.getItem(key))[place][name] === text;
  } catch {
    return false;
  }
}

/** Campo com texto que a pessoa pôs e a tela ainda mostra; o que está gravado no aparelho (`data-draft-at`) volta sozinho. */
function hasUnsentText(el) {
  if (el.disabled || el.readOnly || NOT_TEXT.has(el.type)) return false;
  const value = el.value.trim();
  const written = value !== "" && (el.value !== el.defaultValue || typed.get(el.id || el.name) === el.value);
  return written && !isStored(el.dataset?.draftAt, el.value);
}

function findUnsent() {
  return [...document.querySelectorAll("textarea, input")].find(hasUnsentText) || document.querySelector(OPEN_WORK);
}

/** Sem o da página de agora, quando ele já está à mostra, nem o que o aparelho tem. Cada fonte devolve um, vários ou `null`. */
function findKept(unsent) {
  const here = unsent ? window.location.hash : "";
  return [...keepers.values()].flatMap((find) => find(here) ?? []).filter((k) => !isStored(k.stored, k.text));
}

function lossText(all) {
  const items = [...new Set(all)];
  const list = items.length > 1 ? `${items.slice(0, -1).join(", ")} e ${items.at(-1)}` : items[0];
  return `Ao atualizar, você perde ${list}. Isso ainda não foi enviado nem salvo.`;
}

/** Volta à página do rascunho e espera ela desenhar para pôr o foco. */
function returnTo(href, tries = 30) {
  if (!href) return;
  if (tries === 30) window.location.hash = href;
  if (window.location.hash !== href || tries === 0) return;
  if (document.querySelector(OPEN_WORK)) focusUnsent();
  else setTimeout(() => returnTo(href, tries - 1), 100);
}

/** O foco nunca vai a um botão que descarta. */
function focusUnsent() {
  const unsent = findUnsent();
  if (!unsent?.matches(OPEN_WORK)) return unsent?.focus();
  const composer = unsent.closest("#feed-inline-composer, .dm-composer-stack, form");
  (unsent.querySelector("[data-wizard-focus]") || unsent.querySelector("h3[tabindex]") || composer?.querySelector("textarea, input:not([type=file])"))?.focus();
}

/** Abaixo da barra do topo; sem barra (Mesa), antes do app. */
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

/** O texto entra depois do parágrafo vazio, para o leitor de tela anunciar. */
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

function confirmReload(unsent, kept) {
  asking = true;
  const keep = button("Continuar escrevendo", "agora-btn agora-btn--primary", () => {
    showNotice(TEXT_READY);
    if (unsent || !kept.length) focusUnsent();
    else returnTo(kept.find((k) => k.href)?.href);
  });
  drawNotice(lossText([...(unsent ? [unsent.matches(MEDIA) ? MEDIA_ON_SCREEN : TEXT_ON_SCREEN] : []), ...kept.map((k) => k.what)]), [keep, button("Atualizar mesmo assim", "update-notice-plain", () => window.location.reload())]);
  keep.focus();
}

function request() {
  const unsent = findUnsent();
  const kept = findKept(unsent);
  if (unsent || kept.length) confirmReload(unsent, kept);
  else window.location.reload();
}

/** Liga a folha de estilo do aviso e espera por ela; sem ela, o aviso aparece sem estilo, mas funciona. */
function loadStyle() {
  return new Promise((resolve) => {
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = "css/update-notice.css";
    link.addEventListener("load", resolve);
    link.addEventListener("error", resolve);
    document.head.append(link);
  });
}

/**
 * Prepara o aviso: guarda as fontes de rascunho, carrega o estilo e desfaz a pergunta quando a pessoa troca de página.
 * @param {{typed: Map<string, string>, keepers: Map<string, (here: string) => (object|object[]|null)>}} sources Mapas vivos de `boot-sw.js`.
 * @returns {Promise<{show: (text?: string) => void, request: () => void}>} `show` desenha o aviso; `request` recarrega, com pergunta antes se há o que perder.
 */
export async function createUpdateNotice(sources) {
  ({ typed, keepers } = sources);
  window.addEventListener("hashchange", () => { if (asking) showNotice(TEXT_READY); });
  await loadStyle();
  return { show: (text = TEXT_READY) => showNotice(text), request };
}
