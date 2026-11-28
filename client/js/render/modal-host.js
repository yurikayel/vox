/**
 * @file Contêiner de modal avulso no <body>, para modais que abrem fora do #modal-container
 * (denúncia, apontamento). Criado sob demanda; limpar o conteúdo fecha o modal.
 */

import { createFocusTrap } from "./focus-trap.js";

/** @type {WeakMap<HTMLElement, ReturnType<typeof createFocusTrap>>} */
const hostTraps = new WeakMap();
/** @type {WeakMap<HTMLElement, ((e: KeyboardEvent) => void)|null>} Tratador do Esc do diálogo aberto agora em cada host. */
const escapeHandlers = new WeakMap();

/**
 * Observa filhos do host e liga/desliga o preso de foco conforme o conteúdo.
 * @param {HTMLElement} el Contêiner do modal.
 * @param {ReturnType<typeof createFocusTrap>} trap Preso associado.
 * @returns {void}
 */
function watchModalContent(el, trap) {
  /**
   * Mostra ou oculta o hospedeiro conforme ele tem modais dentro.
   */
  const sync = () => {
    const hasChildren = (el.childNodes?.length ?? 0) > 0;
    if (!hasChildren) trap.deactivate();
    else if (!trap.active()) trap.activate();
  };
  if (typeof MutationObserver === "undefined") {
    sync();
    return;
  }
  const observer = new MutationObserver(sync);
  observer.observe(el, { childList: true, subtree: false });
  sync();
}

/**
 * Garante um contêiner de modal no `<body>` pelo `id` (cria se não existir).
 * @param {string} id ID do elemento.
 * @param {Document} [doc=globalThis.document]
 * @returns {HTMLElement}
 */
export function modalHost(id, doc = globalThis.document) {
  let el = doc.getElementById(id);
  if (!el) {
    el = doc.createElement("div");
    el.id = id;
    doc.body.appendChild(el);
  }
  if (!hostTraps.has(el)) {
    const trap = createFocusTrap(el, { doc, onEscape: (e) => escapeHandlers.get(el)?.(e) });
    hostTraps.set(el, trap);
    watchModalContent(el, trap);
  }
  return el;
}

/**
 * Abre um diálogo no host `id` com o teclado resolvido: o preso de foco liga já, o foco entra no diálogo e o Esc chama
 * `onEscape` (quem decide se fecha ou pergunta antes). O botão que estava com o foco ao abrir é guardado antes de o
 * diálogo desenhar, e `clearModalHost` devolve o foco a ele, seja o fechamento por botão, clique fora ou Esc.
 * @param {string} id ID do elemento hospedeiro.
 * @param {(host: HTMLElement) => void} render Desenha o diálogo dentro do host.
 * @param {object} [options={}]
 * @param {Document} [options.doc=globalThis.document] Documento.
 * @param {((e: KeyboardEvent) => void)|null} [options.onEscape=null] Tratador do Esc (deve chamar `clearModalHost` para fechar).
 * @param {string} [options.focusSel=""] Seletor, dentro do diálogo, de quem recebe o foco ao abrir (título com `tabindex="-1"`).
 * @returns {HTMLElement} O host.
 */
export function openModalHost(id, render, { doc = globalThis.document, onEscape = null, focusSel = "" } = {}) {
  const returnFocus = doc.activeElement;
  const el = modalHost(id, doc);
  escapeHandlers.set(el, onEscape);
  render(el);
  hostTraps.get(el).activate({ returnFocus });
  if (focusSel) el.querySelector?.(focusSel)?.focus?.();
  return el;
}

/**
 * Esvazia o contêiner do modal (fecha visualmente sem remover o nó) e devolve o foco.
 * @param {string} id ID do elemento.
 * @param {Document} [doc=globalThis.document]
 * @returns {void}
 */
export function clearModalHost(id, doc = globalThis.document) {
  const el = doc?.getElementById?.(id);
  if (!el) return;
  hostTraps.get(el)?.deactivate();
  el.innerHTML = "";
}