/**
 * @file Contêiner de modal avulso no <body>, para modais que abrem fora do #modal-container
 * (denúncia, apontamento, Pix). Criado sob demanda; limpar o conteúdo fecha o modal. O Esc segue o tratador do diálogo
 * ligado por `engageModalHost` (ou não faz nada, se ele não tem tratador); num modal nunca ligado o Esc o fecha, como o
 * limpar, e devolve o foco ao elemento que o tinha antes de o modal abrir.
 */

import { createFocusTrap, focusableIn } from "./focus-trap.js";

/** @type {WeakMap<HTMLElement, ReturnType<typeof createFocusTrap>>} */
const hostTraps = new WeakMap();
/** Para onde devolver o foco quando o modal fechar, por contêiner (só vale até o preso ativar). */
const returnTargets = new WeakMap();
/** Sincroniza o preso com o conteúdo do contêiner (o mesmo que o observador chama). */
const syncs = new WeakMap();
/** Tratador do Esc do diálogo aberto, por contêiner; sem tratador o Esc não faz nada. */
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
    if (!hasChildren) {
      trap.deactivate();
      escapeHandlers.delete(el); // o tratador (ou a falta dele) era do diálogo que fechou
    } else if (!trap.active()) {
      trap.activate({ returnFocus: returnTargets.get(el) });
      returnTargets.delete(el);
    }
  };
  syncs.set(el, sync);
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
    // Diálogo ligado por `engageModalHost`: o Esc faz o que o tratador manda (ou nada, se não há). Modal que nunca foi
    // ligado (o apontamento e a denúncia do fluxo antigo): o Esc o fecha, como antes. `focusOnActivate`: o foco entra no
    // diálogo ao abrir (o [autofocus] ou o primeiro controle).
    const trap = createFocusTrap(el, {
      doc,
      onEscape: (e) => (escapeHandlers.has(el) ? escapeHandlers.get(el)?.(e) : clearModalHost(id, doc)),
      focusOnActivate: true,
    });
    hostTraps.set(el, trap);
    watchModalContent(el, trap);
  }
  return el;
}

/**
 * Esvazia o contêiner do modal (fecha visualmente sem remover o nó) e devolve o foco.
 * @param {string} id ID do elemento.
 * @param {Document} [doc=globalThis.document]
 * @returns {void}
 */
export function clearModalHost(id, doc = globalThis.document) {
  closeModalHost(doc?.getElementById?.(id));
}

/**
 * Liga o preso de foco já com o conteúdo do modal montado: guarda o gatilho para onde o foco volta ao fechar
 * (o foco do documento pode já ter caído no body, por exemplo quando o item do menu que abriu o modal some) e
 * leva o foco para dentro do diálogo. Com o modal já aberto (troca de etapa), mantém o gatilho original.
 * O gatilho vale uma abertura só: abrir sem gatilho (ou fechar) descarta o que ficou guardado. O mesmo vale para o
 * tratador do Esc: ele é do diálogo aberto e segue o mesmo na troca de etapa.
 * @param {HTMLElement} el Contêiner devolvido por {@link modalHost}, com o conteúdo já escrito.
 * @param {{ returnFocus?: Element|null, onEscape?: ((e: KeyboardEvent) => void)|null }} [opts] Gatilho que abriu o
 *   modal (sem ele vale o foco atual) e o que o Esc faz (sem ele o Esc não faz nada neste diálogo; um modal que nunca
 *   passa por aqui segue fechando com o Esc, pelo `clearModalHost` do contêiner).
 * @returns {void}
 */
export function engageModalHost(el, { returnFocus = null, onEscape = null } = {}) {
  if (!el) return;
  if (!hostTraps.get(el)?.active()) {
    if (returnFocus) returnTargets.set(el, returnFocus);
    else returnTargets.delete(el);
    escapeHandlers.set(el, onEscape || null); // ligado sem tratador: o Esc não faz nada neste diálogo
  }
  syncs.get(el)?.();
  focusableIn(el)[0]?.focus?.();
}

/**
 * Fecha o modal do contêiner: solta o preso (o foco volta ao gatilho) e esvazia o conteúdo.
 * @param {HTMLElement|null} el Contêiner do modal; `null` não faz nada.
 * @returns {void}
 */
export function closeModalHost(el) {
  if (!el) return;
  hostTraps.get(el)?.deactivate();
  el.innerHTML = "";
}