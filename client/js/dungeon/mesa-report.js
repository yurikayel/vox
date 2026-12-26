/**
 * @file Denúncia a 1 toque dentro da mesa (MVP-29), reaproveitando o registro de `report.js`. Três passos: motivo, acolhida
 * (com o texto opcional) e guardado; "Sair da mesa" fica a um toque em todos. Motivo grave (inclui "criança") vai aos canais
 * oficiais e não entra no fluxo comunitário. O registro não leva faixa etária e nada é enviado ao denunciado.
 * @module dungeon/mesa-report
 */
import * as report from "../report.js";
import { escapeHtml } from "../shared/html.js";

const MODAL_ID = "mesa-report-container";
const TITLE_ID = "mesa-report-title";
const DONE_ID = "mesa-report-done";

/** Motivos que não são `grave` em `report.js` (seguem no fluxo comunitário), mas na mesa pedem a mesma acolhida. */
const CARE_REASONS = new Set(["assedio", "odio", "falso"]);

/** Põe o 190 (emergência imediata) no topo da lista exibida na mesa, mantendo a ordem dos demais canais. */
const orderEmergencyFirst = (list) => [...list.filter((c) => c.href === "tel:190"), ...list.filter((c) => c.href !== "tel:190")];

/** Canais mostrados na mesa: 190 no topo, demais canais oficiais e o apoio emocional de `render/guardian-link.js`. */
const HELP_CHANNELS = orderEmergencyFirst([...report.OFFICIAL_CHANNELS_PT, { label: "CVV 188 — apoio emocional, 24 horas, gratuito", href: "tel:188" }]);

/** Junta os canais recebidos aos da mesa (com CVV 188), sem duplicar `href` e mantendo o 190 no topo. */
const mergeHelpChannels = (channels = []) => {
  const seen = new Set(channels.map((c) => c.href));
  return orderEmergencyFirst([...channels, ...HELP_CHANNELS.filter((c) => !seen.has(c.href))]);
};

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
 * @throws {Error} Motivo ausente ou desconhecido, ou registro que não ficou gravado no aparelho.
 */
export function fileMesaReport({ tableId, targetRoute = "", reason, detail = "" }, { save = saveOrThrow, deliver = () => {}, now = Date.now() } = {}) {
  const rec = report.buildReport({ postId: `mesa:${tableId || "local"}`, authorRoute: targetRoute, reason, detail }, now);
  save(rec);
  const grave = report.isGraveReason(reason);
  if (!grave) deliver(rec);
  return { rec, grave, channels: grave ? [...report.OFFICIAL_CHANNELS_PT] : [] };
}

/**
 * Grava a denúncia e confere se ela ficou no aparelho (`saveReport` engole a falha do armazenamento cheio ou bloqueado).
 * @param {object} rec Registro de `buildReport`.
 * @returns {void}
 * @throws {Error} O registro não ficou gravado; mensagem em português para mostrar.
 */
function saveOrThrow(rec) {
  report.saveReport(rec);
  if (!report.listReports().some((r) => r.id === rec.id)) throw new Error("Não deu para guardar neste aparelho. O que você escreveu continua aqui.");
}

/** Atributos de abertura externa só para links `http(s):` (omitidos em `tel:` para não abrir aba vazia). */
const externalAttrs = (href) => (/^https?:/i.test(href) ? ' target="_blank" rel="noopener noreferrer"' : "");

/** Lista de canais de ajuda. @param {Array<{label: string, href: string}>} channels Canais. @returns {string} HTML. */
function channelsHtml(channels) {
  const item = (c) => `<li><a href="${escapeHtml(c.href)}"${externalAttrs(c.href)}>${escapeHtml(c.label)}</a></li>`;
  return `<ul class="sv-report-help">${channels.map(item).join("")}</ul>`;
}

/** Aviso curto de aparelho compartilhado com atalho para a tela de ajuda urgente. @returns {string} HTML. */
const sharedDeviceNoteHtml = () => `<p class="desc">Quem usa este aparelho pode ver o que você guardar. <a class="sv-report-link" href="#/ajuda-urgente">Mais ajuda</a></p>`;

/** Canais recolhidos, a um toque, para motivo que não abre a acolhida. @returns {string} HTML. */
const foldedChannelsHtml = () => `<details class="sv-report-more"><summary>Ver canais de ajuda</summary>${channelsHtml(HELP_CHANNELS)}</details>`;

/** Botão que deixa a mesa na hora; vazio quando quem abriu não informou como sair. @param {boolean} canLeave Há como sair. @returns {string} HTML. */
const leaveHtml = (canLeave) => (canLeave ? `<button type="button" class="dungeon-btn dungeon-btn-secondary sv-safety-btn sv-report-leave" data-dungeon="safety-report-leave">Sair da mesa</button>` : "");

/**
 * Moldura dos três passos. O título recebe o foco ao abrir e a cada passo: o leitor de tela lê título e texto antes dos botões.
 * @param {{tag?: "form"|"div", titleId?: string, title: string, lead: string, body: string}} parts Partes do passo (`lead`, `body`: HTML pronto).
 * @returns {string} HTML.
 */
function dialogHtml({ tag = "form", titleId = TITLE_ID, title, lead, body }) {
  return `
    <div class="modal-overlay modal-sheet" role="dialog" aria-modal="true" aria-labelledby="${titleId}" aria-describedby="mesa-report-lead">
      <${tag} class="modal-dialog modal-card report-modal"${tag === "form" ? ' data-dungeon="safety-report-form"' : ""}>
        <h2 id="${titleId}" tabindex="-1">${escapeHtml(title)}</h2>
        <p id="mesa-report-lead">${lead}</p>
        ${body}
      </${tag}>
    </div>`;
}

/**
 * Passo 1: sair agora ou dizer o motivo. Não pede texto.
 * @param {{reason?: string, canLeave?: boolean}} [opts] Motivo já marcado e se há como sair da mesa.
 * @returns {string} HTML.
 */
export function renderMesaReportFormHtml({ reason = "outro", canLeave = false } = {}) {
  const options = report.REPORT_REASONS.map((r) => `<label class="report-reason sv-report-reason"><input type="radio" name="mesa-report-reason" value="${escapeHtml(r.id)}"${r.id === reason ? " checked" : ""} /> <span>${escapeHtml(r.label)}</span></label>`).join("");
  return dialogHtml({
    title: "O que aconteceu na mesa?",
    lead: canLeave ? "Você pode sair agora, sem explicar nada." : "Você não precisa dar detalhes.",
    body: `${leaveHtml(canLeave)}
        <fieldset><legend class="desc">Se quiser, escolha um motivo</legend>${options}</fieldset>
        <p class="desc">A denúncia fica só neste aparelho. Por enquanto ninguém a recebe, nem a mesa, nem a pessoa denunciada.</p>
        <div class="sv-safety-actions sv-report-actions"><button type="submit" class="dungeon-btn dungeon-btn-primary sv-safety-btn">Continuar</button><button type="button" class="dungeon-btn dungeon-btn-ghost sv-safety-btn" data-dungeon="safety-report-close">Cancelar</button></div>`,
  });
}

/**
 * Passo 2: acolhe e mostra saída e ajuda; só depois vem o campo de texto, opcional.
 * Textos **pendentes de revisão por profissional habilitado** (ver spec).
 * @param {{reason: string, detail?: string, canLeave?: boolean}} opts Motivo escolhido, texto já escrito e se há como sair da mesa.
 * @returns {string} HTML.
 */
export function renderMesaReportCareHtml({ reason, detail = "", canLeave = false }) {
  const care = report.isGraveReason(reason) || CARE_REASONS.has(reason);
  const lead = care
    ? "<strong>Isto é sério e você não tem culpa.</strong> Conte a alguém de confiança ou use um canal abaixo."
    : "Você não fez nada de errado. Escrever é opcional.";
  return dialogHtml({
    title: care ? "Peça ajuda agora" : "Quer contar mais?",
    lead,
    body: `${leaveHtml(canLeave)}
        ${care ? channelsHtml(HELP_CHANNELS) : foldedChannelsHtml()}
        <label for="mesa-report-detail" class="desc">Anotar só neste aparelho (opcional)${canLeave ? ". Sair da mesa não guarda a anotação." : ""}</label>
        <textarea id="mesa-report-detail" class="form-control" rows="3" maxlength="${report.MAX_DETAIL_LEN}">${escapeHtml(detail)}</textarea>
        ${sharedDeviceNoteHtml()}
        <div class="sv-safety-actions"><button type="submit" class="dungeon-btn dungeon-btn-primary sv-safety-btn">Guardar denúncia</button><button type="button" class="dungeon-btn dungeon-btn-ghost sv-safety-btn" data-dungeon="safety-report-back">Trocar motivo</button><button type="button" class="dungeon-btn dungeon-btn-ghost sv-safety-btn" data-dungeon="safety-report-close">Cancelar</button></div>`,
  });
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
 * Passo 3, depois de gravar. Diz a verdade: a denúncia fica só neste aparelho e ninguém a recebeu. Caso grave mostra os canais.
 * Texto proposto pela revisão psicológica; **pendente de revisão por profissional habilitado** (ver spec).
 * @param {{grave: boolean, reason?: string, channels: Array<{label: string, href: string}>, canLeave?: boolean}} out Resultado de {@link fileMesaReport}, motivo e se há como sair da mesa.
 * @returns {string}
 */
export function renderMesaReportDoneHtml({ grave, reason = "", channels = [], canLeave = false }) {
  const care = Boolean(grave) || CARE_REASONS.has(reason);
  const extra = care
    ? `<p><strong>Isto é sério e você não tem culpa.</strong> Peça ajuda agora: conte a alguém de confiança ou use um canal abaixo.</p>${channelsHtml(mergeHelpChannels(channels))}`
    : foldedChannelsHtml();
  return dialogHtml({
    tag: "div",
    titleId: DONE_ID,
    title: "Guardamos esta denúncia só no seu aparelho",
    lead: "Por enquanto ninguém a recebeu. Se alguém te pressiona, ameaça ou pede algo estranho, fale com alguém de confiança. Você não fez nada de errado.",
    body: `${leaveHtml(canLeave)}
        ${extra}
        ${sharedDeviceNoteHtml()}
        <div class="sv-safety-actions"><button type="button" class="dungeon-btn dungeon-btn-ghost sv-safety-btn" data-dungeon="safety-report-close">${canLeave ? "Voltar à mesa" : "Fechar"}</button></div>`,
  });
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
 * Troca o passo mostrado, liga os botões que existem nele e leva o foco ao título. O preso de foco não conhece o título
 * (não é parada do Tab), então o Shift+Tab nele vai daqui ao último botão, em vez de sair da janela.
 * @param {HTMLElement} host Host do modal.
 * @param {string} html Passo a mostrar.
 * @param {{submit?: () => void, close: () => void, leave: () => void, back?: () => void}} on Ações do passo.
 * @returns {void}
 */
function showStep(host, html, on) {
  host.innerHTML = html;
  for (const name of ["close", "leave", "back"]) host.querySelector(`[data-dungeon="safety-report-${name}"]`)?.addEventListener("click", () => on[name]());
  host.querySelector("form")?.addEventListener("submit", (e) => { e.preventDefault(); on.submit(); });
  const title = host.querySelector("h2");
  title?.addEventListener("keydown", (e) => {
    if (e.key !== "Tab" || !e.shiftKey) return;
    e.preventDefault();
    host.querySelector('[data-dungeon="safety-report-close"]')?.focus();
  });
  title?.focus?.();
}

/**
 * Passos da denúncia: motivo, acolhida com texto opcional e guardado. O rascunho vive só na memória desta janela.
 * @param {HTMLElement} host Host do modal.
 * @param {{tableId?: string, targetRoute?: string, onLeave?: () => void}} ctx Contexto de {@link openMesaReport}.
 * @param {{close: () => void, leave: () => void}} nav Fechar e sair da mesa.
 * @returns {void}
 */
function runReportSteps(host, ctx, nav) {
  const draft = { reason: "outro", detail: "" };
  const canLeave = Boolean(ctx.onLeave);
  const readDetail = () => { draft.detail = host.querySelector("#mesa-report-detail")?.value ?? draft.detail; };
  const save = () => {
    readDetail();
    try {
      const out = fileMesaReport({ tableId: ctx.tableId, targetRoute: ctx.targetRoute, ...draft });
      showStep(host, renderMesaReportDoneHtml({ ...out, reason: draft.reason, canLeave }), nav);
    } catch (err) {
      host.querySelector('[role="alert"]')?.remove();
      host.querySelector("#mesa-report-detail")?.insertAdjacentHTML("afterend", renderMesaReportErrorHtml(err.message));
    }
  };
  const askReason = () => showStep(host, renderMesaReportFormHtml({ reason: draft.reason, canLeave }), { ...nav, submit: care });
  /** Lê o motivo do passo 1 e mostra a acolhida. */
  function care() {
    draft.reason = host.querySelector('input[name="mesa-report-reason"]:checked')?.value || draft.reason;
    showStep(host, renderMesaReportCareHtml({ ...draft, canLeave }), { ...nav, submit: save, back: () => { readDetail(); askReason(); } });
  }
  askReason();
}

/**
 * Abre o modal da denúncia da mesa: Tab e Shift+Tab circulam dentro dele, Esc fecha e o foco volta ao botão que o abriu.
 * O preso de foco vem de {@link setMesaReportFocusTrap} (o módulo fica em `dungeon/`, que não importa a camada de render).
 * @param {{tableId?: string, targetRoute?: string, onLeave?: () => void}} ctx Mesa atual, a pessoa denunciada (se houver) e como sair da mesa (sem ela, não há botão de sair).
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
  trap.activate({ returnFocus, refocus: () => findReportTrigger(doc) });
  runReportSteps(host, ctx, { close, leave: () => { onRouteLeave(); ctx.onLeave(); } });
}
