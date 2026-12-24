/**
 * @file Denúncia a 1 toque dentro da mesa (MVP-29), reaproveitando o registro de `report.js`. Motivo grave (inclui "criança")
 * vai aos canais oficiais e não entra no fluxo comunitário. O registro não leva faixa etária e nada é enviado ao denunciado.
 * @module dungeon/mesa-report
 */
import * as report from "../report.js";
import { escapeHtml } from "../shared/html.js";

const MODAL_ID = "mesa-report-container";

/** Fábrica do preso de foco, injetada pela camada de aplicação (esta camada não importa a de renderização). @type {Function|null} */
let focusTrapFactory = null;

/**
 * Injeta a fábrica do preso de foco (`createFocusTrap`) da denúncia da mesa.
 * @param {Function|null} factory Fábrica, ou `null` para tirar.
 * @returns {void}
 */
export function setMesaReportFocusTrap(factory) {
  focusTrapFactory = factory;
}

/**
 * Preso mínimo de reserva, para quando ninguém injetou a fábrica: o Esc fecha, a troca de rota cancela e o foco volta
 * ao gatilho. Mantém o contrato do preso completo (`activate({ returnFocus, refocus })` e `deactivate({ restoreFocus })`).
 * @param {Document} doc Documento que ouve o teclado.
 * @param {{onEscape: () => void, onRouteLeave: () => void}} on Ações do Esc e da troca de rota.
 * @returns {{activate: (opts?: {returnFocus?: Element|null, refocus?: (() => Element|null)|null}) => void, deactivate: (opts?: {restoreFocus?: boolean}) => void}}
 */
function escapeOnlyTrap(doc, { onEscape, onRouteLeave }) {
  let target = null;
  let refocusFn = null;
  const onKey = (ev) => { if (ev.key === "Escape") onEscape(); };
  const view = doc.defaultView;
  return {
    activate: ({ returnFocus = null, refocus = null } = {}) => {
      target = returnFocus;
      refocusFn = refocus;
      doc.addEventListener("keydown", onKey, true);
      view?.addEventListener?.("hashchange", onRouteLeave);
      view?.addEventListener?.("popstate", onRouteLeave);
    },
    deactivate: ({ restoreFocus = true } = {}) => {
      doc.removeEventListener("keydown", onKey, true);
      view?.removeEventListener?.("hashchange", onRouteLeave);
      view?.removeEventListener?.("popstate", onRouteLeave);
      const back = target?.isConnected === false ? refocusFn?.() : target;
      if (restoreFocus) back?.focus?.();
      target = null;
      refocusFn = null;
    },
  };
}

/**
 * Acha na tela o botão Denunciar que está à vista (a ação redesenha a tela e o botão de antes sai do documento).
 * @param {Document} doc Documento.
 * @returns {Element|null}
 */
function findReportTrigger(doc) {
  const all = [...(doc.body?.querySelectorAll?.('[data-dungeon="safety-report"]') ?? [])];
  return all.find((el) => typeof el.getClientRects !== "function" || el.getClientRects().length > 0) ?? null;
}

/**
 * Registra a denúncia da mesa. Motivo comum: salva e entrega ao fluxo comunitário (`deliver`). Motivo grave: só salva e devolve os canais oficiais.
 * @param {{tableId: string, targetRoute?: string, reason: string, detail?: string}} fields Mesa, denunciado, motivo e detalhes.
 * @param {{save?: (rec: object) => void, deliver?: (rec: object) => void, now?: number}} [deps] Gravação e entrega (trocáveis nos testes).
 * @returns {{rec: object, grave: boolean, channels: Array<{label: string, href: string}>}} Registro e canais a mostrar.
 * @throws {Error} Motivo ausente ou desconhecido.
 */
export function fileMesaReport({ tableId, targetRoute = "", reason, detail = "" }, { save = report.saveReport, deliver = () => {}, now = Date.now() } = {}) {
  const rec = report.buildReport({ postId: `mesa:${tableId || "local"}`, authorRoute: targetRoute, reason, detail }, now);
  save(rec);
  const grave = report.isGraveReason(reason);
  if (!grave) deliver(rec);
  return { rec, grave, channels: grave ? [...report.OFFICIAL_CHANNELS_PT] : [] };
}

/**
 * HTML do modal da denúncia da mesa (motivo e detalhes).
 * @returns {string}
 */
export function renderMesaReportFormHtml() {
  const options = report.REPORT_REASONS.map((r) => `<label class="report-reason sv-report-reason"><input type="radio" name="mesa-report-reason" value="${r.id}"${r.id === "outro" ? " checked" : ""} /> <span>${escapeHtml(r.label)}</span></label>`).join("");
  return `
    <div class="modal-overlay modal-sheet" role="dialog" aria-modal="true" aria-labelledby="mesa-report-title">
      <form class="modal-dialog modal-card report-modal" data-dungeon="safety-report-form">
        <h2 id="mesa-report-title">Denunciar na mesa</h2>
        <fieldset><legend class="desc">Qual é o problema?</legend>${options}</fieldset>
        <label for="mesa-report-detail" class="desc">Detalhes (opcional)</label>
        <textarea id="mesa-report-detail" class="form-control" rows="3" maxlength="${report.MAX_DETAIL_LEN}"></textarea>
        <div class="sv-safety-actions sv-report-actions"><button type="submit" class="dungeon-btn dungeon-btn-primary sv-safety-btn">Guardar denúncia</button><button type="button" class="dungeon-btn dungeon-btn-ghost sv-safety-btn" data-dungeon="safety-report-close">Cancelar</button></div>
      </form>
    </div>`;
}

/**
 * Erro do formulário: cor, ícone e `role="alert"` (o leitor de tela anuncia sem mover o foco).
 * @param {string} message Mensagem em português.
 * @returns {string} HTML.
 */
export function renderMesaReportErrorHtml(message) {
  return `<p role="alert" class="sv-report-error"><span aria-hidden="true">⚠</span> ${escapeHtml(message)}</p>`;
}

/**
 * HTML do resultado. Diz a verdade: a denúncia fica só neste aparelho e ninguém a recebeu. Caso grave mostra os canais oficiais.
 * Texto proposto pela revisão psicológica; **pendente de revisão por profissional habilitado** (ver spec).
 * @param {{grave: boolean, channels: Array<{label: string, href: string}>}} out Resultado de {@link fileMesaReport}.
 * @returns {string}
 */
export function renderMesaReportDoneHtml({ grave, channels }) {
  const links = channels.map((c) => `<li><a href="${escapeHtml(c.href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(c.label)}</a></li>`).join("");
  const extra = grave
    ? `<p><strong>Isto é sério e você não tem culpa.</strong> Peça ajuda agora: conte a um adulto de confiança ou use um canal abaixo.</p><ul>${links}</ul>`
    : "";
  return `
    <div class="modal-overlay modal-sheet" role="dialog" aria-modal="true" aria-labelledby="mesa-report-done">
      <div class="modal-dialog modal-card report-modal">
        <h2 id="mesa-report-done">Guardamos esta denúncia só no seu aparelho</h2>
        <p class="desc">Por enquanto ninguém a recebeu. Se alguém te pressiona, ameaça ou pede algo estranho, fale com um adulto de confiança. Você não fez nada de errado.</p>${extra}
        <button type="button" class="dungeon-btn dungeon-btn-ghost sv-safety-btn" data-dungeon="safety-report-close">Fechar</button>
      </div>
    </div>`;
}

/**
 * Host do modal, anexado ao `<body>`, fora da moldura `.dungeon-sanctum`. Leva `data-realm="subversus"` para herdar o
 * escopo escuro de `sv-tokens.css`: com o tema claro da Praça ligado, a denúncia continua no tema do subVersus.
 * @param {Document} doc Documento onde o nó é criado.
 * @returns {HTMLElement} Host vazio com o id do modal.
 */
function createModalHost(doc) {
  const host = Object.assign(doc.createElement("div"), { id: MODAL_ID });
  host.setAttribute("data-realm", "subversus");
  return host;
}

/**
 * Abre o modal da denúncia da mesa: Tab e Shift+Tab circulam dentro dele, Esc fecha e o foco volta ao botão que o abriu.
 * O preso de foco vem de {@link setMesaReportFocusTrap} (o módulo fica em `dungeon/`, que não importa a camada de render).
 * @param {{tableId?: string, targetRoute?: string}} ctx Mesa atual e, se houver, a pessoa denunciada.
 * @param {{returnFocus?: Element|null, doc?: Document}} [opts] Gatilho para onde o foco volta e documento.
 * @returns {void}
 */
export function openMesaReport(ctx, { doc = globalThis.document, returnFocus = globalThis.document?.activeElement ?? null } = {}) {
  if (!doc?.body) return;
  const host = doc.getElementById(MODAL_ID) || doc.body.appendChild(createModalHost(doc));
  /** Fecha o modal; na troca de rota (`restoreFocus: false`) é cancelamento e o foco fica com a tela nova. */
  const close = ({ restoreFocus = true } = {}) => {
    trap.deactivate({ restoreFocus });
    host.innerHTML = "";
  };
  const onEscape = () => close();
  const onRouteLeave = () => close({ restoreFocus: false });
  const trap = focusTrapFactory?.(host, { doc, onEscape, onRouteLeave }) ?? escapeOnlyTrap(doc, { onEscape, onRouteLeave });
  const wireClose = () => host.querySelector('[data-dungeon="safety-report-close"]')?.addEventListener("click", () => close());
  host.innerHTML = renderMesaReportFormHtml();
  wireClose();
  trap.activate({ returnFocus, refocus: () => findReportTrigger(doc) });
  (host.querySelector("input:checked") ?? host.querySelector("input"))?.focus?.(); // entra pelo radio marcado, a parada do grupo
  host.querySelector("form")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const reason = host.querySelector('input[name="mesa-report-reason"]:checked')?.value || "";
    const detail = host.querySelector("#mesa-report-detail")?.value || "";
    try {
      host.innerHTML = renderMesaReportDoneHtml(fileMesaReport({ tableId: ctx.tableId, targetRoute: ctx.targetRoute, reason, detail }));
      wireClose();
      host.querySelector('[data-dungeon="safety-report-close"]')?.focus?.();
    } catch (err) {
      host.querySelector("fieldset")?.insertAdjacentHTML("afterend", renderMesaReportErrorHtml(err.message));
    }
  });
}
