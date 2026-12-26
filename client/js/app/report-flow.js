/** @file LAN-12 — fluxo de denúncia (modal em 2 etapas: motivo → resultado e próximos passos). */

import * as report from "../report.js";
import * as mod from "../moderation.js";
import * as share from "../share.js";
import * as cacheNode from "../cache-node.js";
import { bundledCommunity } from "../mock.js";
import { escapeHtml } from "../render/util.js";
import { getActiveUser } from "./context.js";
import { modalHost, clearModalHost, engageModalHost } from "../render/modal-host.js";
import { sendReportToModerator } from "./report-dm.js";
import { attachReviewHandlers } from "./report-review-flow.js";

const MODAL_ID = "report-modal-container";

/**
 * HTML da etapa 1 do fluxo de denúncia (motivo e detalhes).
 *
 * @returns {string}
 */
export function renderReportFormHtml() {
  const options = report.REPORT_REASONS.map(
    (r) => `
      <label class="report-reason" style="display:flex; gap:0.5rem; align-items:flex-start; margin:0.3rem 0;">
        <input type="radio" name="report-reason" value="${r.id}" /> <span>${escapeHtml(r.label)}</span>
      </label>`
  ).join("");
  return `
    <div class="modal-overlay modal-sheet" id="report-modal-overlay" role="dialog" aria-modal="true" aria-labelledby="report-title">
      <div class="modal-dialog modal-card report-modal">
        <h2 id="report-title" style="margin-top:0;">Denunciar publicação</h2>
        <form id="form-report">
          <fieldset style="border:0; padding:0; margin:0 0 0.5rem;"><legend class="desc">Qual é o problema?</legend>${options}</fieldset>
          <label for="report-detail" class="desc">Detalhes (opcional, até ${report.MAX_DETAIL_LEN} caracteres)</label>
          <textarea id="report-detail" class="form-control" rows="3" maxlength="${report.MAX_DETAIL_LEN}"></textarea>
          <div style="display:flex; gap:0.5rem; margin-top:0.75rem;">
            <button type="submit" class="btn btn-primary">Denunciar</button>
            <button type="button" class="btn btn-outline" id="btn-report-cancel">Cancelar</button>
          </div>
        </form>
      </div>
    </div>`;
}

/**
 * Monta o HTML dos canais oficiais para denúncias graves.
 *
 * @returns {string}
 */
function renderOfficialChannelsHtml() {
  const items = report.OFFICIAL_CHANNELS_PT.map(
    (c) => `<li><a href="${escapeHtml(c.href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(c.label)}</a></li>`
  ).join("");
  return `
    <div class="report-grave banner-info" role="alert" style="margin:0.5rem 0;">
      <strong>Caso grave: denuncie também às autoridades.</strong> Não baixe, não guarde e não compartilhe o conteúdo, nem para "provar".
      A equipe da Vox ainda não recebe denúncias diretamente.
      <ul style="margin:0.4rem 0 0; padding-left:1.1rem;">${items}</ul>
    </div>`;
}

const SENT_OK = new Set(["delivered", "queued-relay"]);

/** PM-69: o que aconteceu com o envio automático à moderação. */
function renderSentStatusHtml(sent) {
  if (SENT_OK.has(sent)) {
    return `<p class="desc report-sent-ok"><strong>A denúncia foi enviada à moderação</strong>, assinada e cifrada. Quando o aparelho de quem modera a receber, a publicação é <strong>arquivada para todos</strong> até a revisão (prazo de 48 h).</p>`;
  }
  if (!sent) return "";
  if (sent === "pending-retry") {
    return `<p class="desc report-sent-wait">A denúncia ficou na <strong>caixa de saída</strong> do seu aparelho: com a Vox aberta, ele tenta entregar sozinho por até 7 dias. Ela chega quando você e quem modera estiverem online ao mesmo tempo.</p>`;
  }
  return `<p class="desc report-sent-fail">Não deu para entregar a denúncia à moderação agora. Use o botão abaixo para mandar pela conversa.</p>`;
}

/** Por que a denúncia não foi à moderação da comunidade, quando há moderador conhecido ou o motivo é grave. */
const WITHHELD_TEXT = Object.freeze({
  grave: "Caso grave não vai à moderação da comunidade: esta denúncia não foi enviada a ninguém. Use os canais acima.",
  accused: "A denúncia não foi enviada à moderação, porque quem modera esta comunidade é a pessoa denunciada.",
  unconfirmed: "Não deu para confirmar que quem modera esta comunidade não é a pessoa denunciada. Por isso, a denúncia não foi enviada à moderação.",
  unknown: "Este aparelho não sabe quem publicou. Por isso, a denúncia não foi enviada à moderação.",
  entry: "A denúncia não foi enviada à moderação, porque sua entrada na Vox ainda não está completa.",
  self: "Você modera esta comunidade: a denúncia ficou só neste aparelho.",
});

/** Botão da conversa com a moderação ou, sem destino, a frase que diz por quê. */
function renderModeratorActionHtml({ moderatorHash, sent, withheld }) {
  if (!moderatorHash) {
    const why = WITHHELD_TEXT[withheld] || "Esta publicação não tem moderador conhecido no seu aparelho.";
    return `<p class="desc">${why} Ela continua oculta para você.</p>`;
  }
  const ok = SENT_OK.has(sent);
  const label = ok ? "Acrescentar detalhes na conversa" : "Enviar aos moderadores (mensagem cifrada)";
  return `<a class="btn ${ok ? "btn-outline" : "btn-primary"}" href="${escapeHtml(moderatorHash)}" id="btn-report-to-mod">${label}</a>`;
}

/**
 * HTML da etapa 2 após registrar denúncia local.
 *
 * @param {object} [options={}]
 * @param {boolean} [options.grave=false] Se o motivo exige canais oficiais.
 * @param {string} [options.moderatorHash=""] Link para DM com moderador.
 * @param {string} [options.sent=""] Status do envio automático.
 * @param {string} [options.withheld=""] Motivo de não ter havido envio ({@link moderatorRecipient}).
 * @returns {string}
 */
export function renderReportDoneHtml({ grave = false, moderatorHash = "", sent = "", withheld = "" } = {}) {
  return `
    <div class="modal-overlay modal-sheet" id="report-modal-overlay" role="dialog" aria-modal="true" aria-labelledby="report-done-title">
      <div class="modal-dialog modal-card report-modal">
        <h2 id="report-done-title" style="margin-top:0;">Denúncia registrada</h2>
        <p class="desc">Ficou salva no seu aparelho e a publicação foi <strong>ocultada para você</strong> (e o seu app não a repassa na malha).</p>
        ${renderSentStatusHtml(sent)}
        ${grave ? renderOfficialChannelsHtml() : ""}
        <div style="display:flex; flex-direction:column; gap:0.5rem; margin-top:0.5rem;">
          ${renderModeratorActionHtml({ moderatorHash, sent, withheld })}
          <button type="button" class="btn btn-outline" id="btn-report-close">Fechar</button>
        </div>
      </div>
    </div>`;
}

/**
 * Elemento que hospeda o modal de denúncia.
 *
 * @returns {HTMLElement}
 */
const container = () => modalHost(MODAL_ID);
/**
 * Fecha o modal de denúncia.
 *
 * @returns {void}
 */
const closeReportModal = () => clearModalHost(MODAL_ID);

/**
 * HTML da pergunta "Descartar a denúncia?", mostrada quando o Esc chega com texto digitado nos detalhes.
 *
 * @returns {string}
 */
function renderReportDiscardHtml() {
  return `
    <div id="report-discard-confirm" role="alertdialog" aria-label="Descartar a denúncia?" aria-describedby="report-discard-text" class="banner-info" style="margin-top:0.75rem;">
      <p id="report-discard-text" style="margin:0 0 0.5rem;"><strong>Descartar a denúncia?</strong> O que foi digitado será perdido; nada foi enviado.</p>
      <div style="display:flex; gap:0.5rem;">
        <button type="button" class="btn btn-primary" id="btn-report-keep">Continuar escrevendo</button>
        <button type="button" class="btn btn-outline" id="btn-report-discard">Descartar</button>
      </div>
    </div>`;
}

/**
 * Pergunta se a pessoa quer descartar o que digitou: "Continuar escrevendo" volta ao campo, "Descartar" fecha o modal.
 *
 * @returns {void}
 */
function askToDiscardReport() {
  document.getElementById("form-report")?.insertAdjacentHTML("beforeend", renderReportDiscardHtml());
  document.getElementById("btn-report-discard")?.addEventListener("click", closeReportModal);
  document.getElementById("btn-report-keep")?.addEventListener("click", () => {
    document.getElementById("report-discard-confirm")?.remove();
    document.getElementById("report-detail")?.focus?.();
  });
  document.getElementById("btn-report-keep")?.focus?.();
}

/**
 * Esc no modal de denúncia: fecha e devolve o foco ao botão que o abriu. Se há texto nos detalhes, pede a confirmação de
 * descarte antes (a regra do assistente de ficha: Esc nunca apaga o que foi digitado sem perguntar); com a pergunta já
 * aberta, não faz nada, e quem decide é o botão.
 *
 * @param {KeyboardEvent} e Evento de teclado.
 * @returns {void}
 */
function onReportEscape(e) {
  e.preventDefault?.();
  if (document.getElementById("report-discard-confirm")) return;
  const typed = document.getElementById("report-detail")?.value.trim();
  if (typed) askToDiscardReport();
  else closeReportModal();
}

/**
 * Dono da comunidade (moderador conhecido) do post, se houver. O dono das comunidades que o app traz é uma conta do sistema,
 * que ninguém lê: nelas não há moderador conhecido.
 *
 * @param {string} postId Id da publicação denunciada.
 * @param {string} [communityIdHint=""] Dica de comunidade quando o post não tem o campo.
 * @param {object} [options={}]
 * @param {Function} [options.getPost] Leitor de post local.
 * @param {Function} [options.getCommunity] Resolvedor de metadados.
 * @returns {Promise<{communityId: string, moderator: string}>}
 */
export async function resolveModeratorRoute(postId, communityIdHint = "", { getPost = cacheNode.getLocalPost, getCommunity } = {}) {
  const post = await getPost(postId).catch(() => null);
  const communityId = post?.communityId || communityIdHint;
  if (!communityId || bundledCommunity(communityId)) return { communityId: communityId || "", moderator: "" };
  const resolver = getCommunity || (async (id) => (await import("./screens-community.js")).resolveCommunityMetadata(id));
  const meta = await resolver(communityId).catch(() => null);
  return { communityId, moderator: meta?.owner || "" };
}

/**
 * Quem recebe a denúncia. Motivo grave não vai à moderação da comunidade, e a denúncia nunca vai a quem é denunciado. Vale a
 * autoria do post guardado; só sem ele, a da tela.
 *
 * @param {string} moderator Rota de quem modera a comunidade.
 * @param {{reason: string, postId: string, authorRoute?: string}} rec Denúncia.
 * @param {string} self Rota de quem denuncia.
 * @param {boolean} entered Se a pessoa completou a entrada.
 * @returns {Promise<{to: string, withheld: string}>} `to` vazio se não há a quem enviar; `withheld` diz por quê, e é vazio sem moderador.
 */
async function moderatorRecipient(moderator, rec, self, entered) {
  const withhold = (withheld) => ({ to: "", withheld });
  if (report.isGraveReason(rec.reason)) return withhold("grave");
  if (!moderator) return withhold("");
  if (!entered) return withhold("entry");
  if (moderator === self) return withhold("self");
  const post = await cacheNode.getLocalPost(rec.postId).catch(() => null);
  const conflict = report.moderatorConflict(moderator, report.authorOfPost(post) || rec.authorRoute);
  return conflict ? withhold(conflict) : { to: moderator, withheld: "" };
}

/**
 * PM-83 lote B: com a flag, quem denunciou avisa só N2 (o próprio padrinho ou próximo). N1 é avisado pelo
 * aparelho da moderação, para não saber quem denunciou. Motivo grave não vai a moderador natural.
 */
async function notifyNaturalModerators(self, rec, target) {
  try {
    const { naturalModLabOn } = await import("./natural-mod-flow.js");
    if (!target || !naturalModLabOn()) return;
    const { sendCaseNotice } = await import("./natural-case-flow.js");
    await sendCaseNotice(self, rec, { side: "reporter", target, reporter: self });
  } catch {}
}

/**
 * Registra a denúncia do formulário e a envia a quem modera, se puder ({@link moderatorRecipient}).
 *
 * @param {{postId: string, authorRoute: string, communityId: string}} ctx Contexto do post denunciado.
 * @param {HTMLFormElement} form Formulário preenchido.
 */
async function submitReport(ctx, form) {
  const reason = form.querySelector('input[name="report-reason"]:checked')?.value || "";
  const detail = form.querySelector("#report-detail")?.value || "";
  const { communityId, moderator } = await resolveModeratorRoute(ctx.postId, ctx.communityId);
  const rec = report.buildReport({ postId: ctx.postId, authorRoute: ctx.authorRoute, communityId, reason, detail });
  report.saveReport(rec);
  mod.quarantinePost(ctx.postId);
  const self = await getActiveUser().catch(() => "");
  const entered = (await import("./onboarding.js")).hasFullEntry();
  const { to, withheld } = await moderatorRecipient(moderator, rec, self, entered);
  const sent = to ? await sendReportToModerator(self, to, rec).catch(() => "failed") : "";
  if (entered && self) void notifyNaturalModerators(self, rec, ctx.authorRoute);
  const done = container();
  done.innerHTML = renderReportDoneHtml({
    grave: report.isGraveReason(reason),
    moderatorHash: report.buildModeratorDmHash(to, rec),
    sent,
    withheld,
  });
  engageModalHost(done, { onEscape: onReportEscape });
  document.getElementById("btn-report-close")?.addEventListener("click", closeReportModal);
  document.getElementById("btn-report-to-mod")?.addEventListener("click", closeReportModal);
}

/**
 * Abre o modal de denúncia para um post do menu ⋯.
 *
 * @param {object} [ctx={}] `postId`, `authorRoute`, `communityId`.
 * @param {{ returnFocus?: Element|null }} [opts] Gatilho para onde o foco volta ao fechar; sem ele vale o foco atual.
 * @returns {void}
 */
export function openReportFlow(ctx = {}, { returnFocus = null } = {}) {
  if (!ctx.postId) return;
  const el = container();
  el.innerHTML = renderReportFormHtml();
  engageModalHost(el, { returnFocus, onEscape: onReportEscape });
  document.getElementById("btn-report-cancel")?.addEventListener("click", closeReportModal);
  document.getElementById("form-report")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      await submitReport(ctx, e.target);
    } catch (err) {
      share.showToast(err.message || "Não foi possível registrar a denúncia.", "error");
    }
  });
}

let reportHandlersWired = false;

/**
 * Liga os itens "Denunciar" dos menus ⋯ de texto/tópico (`.btn-report-post`) ao fluxo.
 *
 * @param {Document} [doc=globalThis.document] Documento que recebe o listener.
 * @returns {void}
 */
export function attachReportHandlers(doc = globalThis.document) {
  if (reportHandlersWired || !doc?.addEventListener) return;
  reportHandlersWired = true;
  attachReviewHandlers(doc);
  doc.addEventListener("click", (e) => {
    const btn = e.target?.closest?.(".btn-report-post");
    if (!btn) return;
    e.preventDefault();
    const menu = btn.closest("details");
    const trigger = menu?.querySelector("summary") ?? null;
    menu?.removeAttribute("open");
    openReportFlow({ postId: btn.dataset.id || "", authorRoute: btn.dataset.author || "", communityId: btn.dataset.comm || "" }, { returnFocus: trigger });
  });
}
