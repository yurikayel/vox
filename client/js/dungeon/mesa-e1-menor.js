/**
 * @file E1 anti-grooming na mesa (MVP-29): a faixa 13–17 só entra por convite direto, não recebe chat nem voz de desconhecido
 * e vê o aviso com as saídas (denunciar, desvincular, canais oficiais). A faixa nunca sai do aparelho.
 * @module dungeon/mesa-e1-menor
 */
import { ageRestrictions } from "../age-gate.js";
import { OFFICIAL_CHANNELS_PT } from "../report.js";
import { escapeHtml } from "../shared/html.js";

/**
 * Decide se este aparelho pode entrar numa mesa. Adulto entra por qualquer via; adolescente só com responsável vinculado
 * e só por convite direto do Mestre (nunca por descoberta pública).
 * @param {{via?: "invite"|"public", storage?: Storage|null, now?: number, minorsEnabled?: boolean}} [opts] Via de entrada e parâmetros da faixa.
 * @returns {{allowed: boolean, reason: string}} `reason` vazio quando liberado; senão `sem_responsavel` ou `convite_direto`.
 */
export function minorTableGate({ via = "invite", ...ageOpts } = {}) {
  const r = ageRestrictions(ageOpts);
  if (r.state === "adulto") return { allowed: true, reason: "" };
  if (!r.canWrite) return { allowed: false, reason: "sem_responsavel" };
  return via === "invite" ? { allowed: true, reason: "" } : { allowed: false, reason: "convite_direto" };
}

/**
 * Tira da crônica as falas de quem o adolescente não conhece (só Mestre, ele mesmo e contatos conhecidos ficam). Adulto vê tudo.
 * @param {Array<{author?: string}>} entries Entradas da crônica.
 * @param {{restrictions: {strangerDm: boolean}, gmRouteId?: string, selfRouteId?: string, knownRoutes?: string[]}} ctx Restrições e quem é conhecido.
 * @returns {Array<object>} Entradas visíveis.
 */
export function filterChatForViewer(entries, { restrictions, gmRouteId = "", selfRouteId = "", knownRoutes = [] }) {
  if (restrictions?.strangerDm) return entries;
  const known = new Set([gmRouteId, selfRouteId, ...knownRoutes].filter(Boolean));
  return entries.filter((e) => known.has(e?.author));
}

/**
 * Voz só com quem é conhecido quando a faixa é 13–17.
 * @param {{strangerDm: boolean}} restrictions Restrições do aparelho.
 * @param {{known?: boolean}} [peer] A outra pessoa é conhecida?
 * @returns {boolean}
 */
export function voiceAllowed(restrictions, { known = false } = {}) {
  return restrictions?.strangerDm === true || known === true;
}

/**
 * Aviso ao adolescente, visível na mesa: como denunciar, desvincular e os canais oficiais.
 * @returns {string} HTML.
 */
export function renderTeenNoticeHtml() {
  const links = OFFICIAL_CHANNELS_PT.map((c) => `<li><a href="${escapeHtml(c.href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(c.label)}</a></li>`).join("");
  return `
    <section class="dungeon-panel sv-teen-notice" role="region" aria-labelledby="sv-teen-title">
      <h2 id="sv-teen-title">Sua segurança na mesa</h2>
      <p>Alguém pediu algo que te deixou desconfortável, ou quer levar a conversa para outro lugar? Você pode <strong>denunciar</strong> no botão "Denunciar" desta tela, e ninguém é avisado de que foi você. Para parar a qualquer momento, use a <strong>Carta X</strong>.</p>
      <p>Se quiser encerrar o vínculo com seu responsável, vá em Conta e escolha <strong>desvincular</strong>. Casos graves também vão às autoridades:</p>
      <ul>${links}</ul>
    </section>`;
}
