/**
 * @file Preso de foco (WCAG 2.1.2): Tab e Shift+Tab circulam dentro do diálogo; ao fechar, o foco volta.
 */

const FOCUSABLE =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]):not([type="hidden"]), '
  + 'select:not([disabled]), [tabindex]:not([tabindex="-1"]), summary';

/**
 * O elemento não ocupa lugar na tela (`display: none` nele ou num ancestral) e por isso não recebe foco. Sem layout
 * (DOM em memória dos testes) devolve `false`.
 * @param {HTMLElement} el Elemento candidato.
 * @returns {boolean}
 */
function isNotRendered(el) {
  return typeof el.getClientRects === "function" && el.getClientRects().length === 0;
}

/**
 * O elemento não recebe Tab por causa de um `<details>`: o conteúdo de um `details` fechado fica de fora (só o seu
 * `<summary>` é o alvo) e um `<summary>` solto, fora de `details`, não é controle.
 * @param {HTMLElement} el Elemento candidato.
 * @returns {boolean}
 */
function isOutOfDetails(el) {
  const isSummary = el.tagName === "SUMMARY";
  if (isSummary && el.parentNode?.tagName !== "DETAILS") return true;
  const closed = el.closest?.("details:not([open])");
  return Boolean(closed) && !(isSummary && el.parentNode === closed);
}

/**
 * @param {HTMLElement} el Elemento.
 * @returns {boolean} É um radio com nome (entra na regra do grupo).
 */
function isNamedRadio(el) {
  return el.getAttribute?.("type") === "radio" && Boolean(el.getAttribute("name"));
}

/**
 * Um grupo de radios (mesmo `name`) é uma parada só do Tab: o navegador entra pelo marcado, ou pelo primeiro se nenhum
 * está marcado. Diz se este radio NÃO representa o grupo.
 * @param {HTMLElement} el Radio com nome.
 * @param {HTMLElement[]} visible Focáveis visíveis do diálogo.
 * @returns {boolean}
 */
function isRadioNotRepresentative(el, visible) {
  const group = visible.filter((r) => isNamedRadio(r) && r.getAttribute("name") === el.getAttribute("name"));
  const checked = group.find((r) => (typeof r.checked === "boolean" ? r.checked : r.hasAttribute("checked")));
  return el !== (checked ?? group[0]);
}

/**
 * Elementos focáveis visíveis dentro de `root`. Cada grupo de radios conta como uma parada só.
 * @param {ParentNode} root Nó raiz do diálogo ou menu.
 * @returns {HTMLElement[]}
 */
export function focusableIn(root) {
  if (!root?.querySelectorAll) return [];
  const visible = [...root.querySelectorAll(FOCUSABLE)].filter((el) => {
    if (el.hidden || el.closest?.("[hidden]") || el.getAttribute?.("aria-hidden") === "true") return false;
    if (el.hasAttribute?.("disabled")) return false;
    if (isOutOfDetails(el)) return false;
    return !isNotRendered(el);
  });
  return visible.filter((el) => !(isNamedRadio(el) && isRadioNotRepresentative(el, visible)));
}

/**
 * A parada que o elemento focado ocupa: um radio fora do marcado conta como o representante do seu grupo.
 * @param {Element|null} el Elemento com foco.
 * @param {HTMLElement[]} items Paradas do diálogo.
 * @returns {Element|null}
 */
function asStop(el, items) {
  if (!el || !isNamedRadio(el) || items.includes(el)) return el;
  return items.find((r) => isNamedRadio(r) && r.getAttribute("name") === el.getAttribute("name")) ?? el;
}

/**
 * @param {KeyboardEvent} e
 * @param {ParentNode} root
 * @param {Document} doc
 * @returns {void}
 */
function handleTrapTab(e, root, doc) {
  const items = focusableIn(root);
  if (items.length === 0) return;
  const first = items[0];
  const last = items[items.length - 1];
  const current = asStop(doc.activeElement, items);
  const inside = current && root.contains?.(current);
  if (e.shiftKey) {
    if (current === first || !inside) {
      e.preventDefault();
      last.focus();
    }
    return;
  }
  if (current === last || !inside) {
    e.preventDefault();
    first.focus();
  }
}

/**
 * Leva o foco para dentro do diálogo: o `[autofocus]` visível ou o primeiro focável; não mexe se o foco já está dentro.
 * @param {ParentNode} root Contêiner do diálogo.
 * @param {Document} doc Documento alvo.
 * @returns {void}
 */
function focusInitial(root, doc) {
  const current = doc?.activeElement;
  if (current && root.contains?.(current)) return;
  const items = focusableIn(root);
  const wanted = root.querySelector?.("[autofocus]");
  const target = wanted && items.includes(wanted) ? wanted : items[0];
  target?.focus?.();
}

/**
 * Liga `fn` à troca de rota da janela (`hashchange` e `popstate`, o que o Voltar dispara), sem tocar no roteador.
 * @param {Document} doc Documento alvo.
 * @param {(() => void)|null} fn Ação da troca de rota.
 * @returns {() => void} Desliga o ouvinte.
 */
function listenRouteLeave(doc, fn) {
  const view = doc?.defaultView;
  const events = ["hashchange", "popstate"];
  if (!fn || !view?.addEventListener) return () => {};
  events.forEach((type) => view.addEventListener(type, fn));
  return () => events.forEach((type) => view.removeEventListener?.(type, fn));
}

/**
 * Para onde o foco volta: o gatilho, ou, se ele saiu do documento (tela redesenhada), o que `refocus` achar.
 * @param {Element|null} trigger Gatilho guardado ao ativar.
 * @param {(() => Element|null)|null} refocus Busca o gatilho atual.
 * @returns {Element|null}
 */
function returnTarget(trigger, refocus) {
  return trigger?.isConnected === false ? (refocus?.() ?? null) : trigger;
}

/**
 * Cria um preso de foco reutilizável para modais e folhas.
 * @param {ParentNode} root Contêiner onde o foco deve ficar.
 * @param {object} [options]
 * @param {Document} [options.doc=globalThis.document] Documento alvo.
 * @param {((e: KeyboardEvent) => void)|null} [options.onEscape=null] Ação opcional ao pressionar Escape.
 * @param {(() => void)|null} [options.onRouteLeave=null] Chamado quando a pessoa troca de rota (Voltar, link, `hashchange`) com o diálogo aberto; quem chama fecha o diálogo como cancelamento, sem devolver o foco (a tela nova já é dona dele).
 * @param {boolean} [options.focusOnActivate=false] Ao ativar, leva o foco para dentro (o `[autofocus]`, ou o primeiro focável), a menos que ele já esteja dentro. Desligado por padrão: quem já posiciona o foco (entrada, gaveta, folha ⋯) não muda.
 * @returns {{ activate: (opts?: { returnFocus?: Element|null, refocus?: (() => Element|null)|null }) => void, deactivate: (opts?: { restoreFocus?: boolean }) => void, active: () => boolean }}
 */
export function createFocusTrap(root, { doc = globalThis.document, onEscape = null, onRouteLeave = null, focusOnActivate = false } = {}) {
  let session = null;

  /**
   * Desliga o preso. O foco volta ao gatilho (ou ao que `refocus` achar se a tela foi redesenhada); com
   * `restoreFocus: false` (troca de rota) o foco fica com a tela nova.
   * @param {{ restoreFocus?: boolean }} [opts]
   * @returns {void}
   */
  function deactivate({ restoreFocus = true } = {}) {
    if (!session) return;
    const { onKeyDown, unlisten, trigger, refocus } = session;
    session = null;
    doc?.removeEventListener?.("keydown", onKeyDown, true);
    unlisten();
    if (restoreFocus) returnTarget(trigger, refocus)?.focus?.();
  }

  /**
   * Ativa o preso e opcionalmente define para onde devolver o foco ao desativar.
   * @param {{ returnFocus?: Element|null, refocus?: (() => Element|null)|null }} [opts] `refocus` acha o gatilho de novo se ele sair do documento.
   * @returns {void}
   */
  function activate({ returnFocus, refocus = null } = {}) {
    deactivate();
    const candidate = returnFocus ?? doc?.activeElement;
    const onKeyDown = (e) => {
      if (e.key === "Escape" && onEscape) onEscape(e);
      else if (e.key === "Tab") handleTrapTab(e, root, doc);
    };
    session = { onKeyDown, refocus, trigger: candidate?.focus ? candidate : null, unlisten: listenRouteLeave(doc, onRouteLeave) };
    doc?.addEventListener?.("keydown", onKeyDown, true);
    if (focusOnActivate) focusInitial(root, doc);
  }

  return { activate, deactivate, active: () => Boolean(session) };
}
