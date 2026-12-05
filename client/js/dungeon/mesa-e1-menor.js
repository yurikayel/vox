/**
 * @file E1 anti-grooming na mesa (MVP-29): a faixa 13–17 só entra por convite direto, não vê chat de desconhecido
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
 * Tira da crônica (só exibição: a fala do desconhecido ainda chega ao aparelho; bloquear o envio exigiria saber a faixa do destinatário no remetente, o que o desenho não permite) as falas de quem o adolescente não conhece (só Mestre, ele mesmo e contatos conhecidos ficam). Adulto vê tudo.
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
 * Diz se este aparelho está na faixa 13–17 (a faixa nunca sai daqui; só o booleano é usado para exibir o aviso).
 * @returns {boolean} `true` quando a faixa não é adulta.
 */
export function viewerIsMinor() {
  return ageRestrictions().state !== "adulto";
}

/**
 * Filtra a crônica para o espectador atual: a faixa 13–17 não vê a fala de desconhecido (adulto vê tudo).
 * @param {Array<{author?: string}>} entries Entradas da crônica.
 * @param {{gmRouteId?: string, selfRouteId?: string, knownRoutes?: string[]}} who Quem é conhecido.
 * @returns {Array<object>} Entradas visíveis.
 */
export function visibleChatForViewer(entries, who) {
  return filterChatForViewer(entries, { ...who, restrictions: ageRestrictions() });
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
      <p>Se alguém pedir segredo, fotos, dinheiro ou um encontro, <strong>você não precisa responder</strong>. Pode ser qualquer adulto, inclusive alguém conhecido ou da família. Conte a alguém de confiança. Não é culpa sua.</p>
      <p>O botão <strong>Denunciar</strong> guarda o registro só no seu aparelho, e a pessoa denunciada não é avisada. A <strong>Carta X</strong> pede para parar a cena, sem explicar.</p>
      <p>Ninguém pode obrigar você a ficar vinculado, a mostrar suas mensagens ou a abrir esta tela. Para encerrar, use <strong>Sair do vínculo</strong> em Conta. Se alguém está te forçando, ou o caso é grave, estes canais ajudam:</p>
      <ul>${links}</ul>
    </section>`;
}
