/**
 * @file PM-23 — Convocação do Modo Assembleia (v0): estende o `aviso` (`convocacao`) com pauta, quórum, prazo e ritual.
 * Fica fora de `assembly-minutes.js` para que o painel da aba Governança (no boot) não puxe `aviso.js` e `aviso/aviso-link.js`:
 * só quem publica a convocação (`app/assembly-ui.js`, carregado por `import()`) precisa deles.
 *
 * @module assembly-convocacao
 * @see docs/specs/modo-assembleia-v0.md
 * @see client/js/assembly-minutes.js
 */
import * as aviso from "./aviso.js";
import { DEFAULT_DURATION_MS, parseAgendaLines, VALID_RITUAL_RULES } from "./assembly-minutes.js";

/**
 * Converte valor em string aparada.
 * @param {unknown} value Valor bruto.
 * @returns {string}
 */
const cleanText = (value) => String(value ?? "").trim();

/**
 * Monta convocação de assembleia estendendo `aviso` (`convocacao`) com campos planos.
 * @param {object} draft Rascunho da convocação com pauta, data, quórum e ritual opcional.
 * @param {number} [now=Date.now()] Instante de criação em ms.
 * @returns {object} Payload pronto para `signPayload`.
 */
export function buildAssemblyConvocacao(draft = {}, now = Date.now()) {
  const agenda = parseAgendaLines(draft.assemblyAgenda ?? draft.agenda);
  if (!agenda.length) throw new Error("Assembleia precisa de pelo menos 1 item de pauta.");
  const rule = cleanText(draft.ritualRule);
  if (rule && !VALID_RITUAL_RULES.includes(rule)) throw new RangeError(`ritualRule inválida: ${rule}`);
  const quorum = draft.quorumMin == null || draft.quorumMin === "" ? 1 : Number(draft.quorumMin);
  if (!Number.isInteger(quorum) || quorum < 0) throw new RangeError("quorumMin deve ser inteiro >= 0.");
  const base = aviso.buildAviso({
    communityId: draft.communityId,
    avisoKind: "convocacao",
    title: draft.title,
    body: draft.body || "",
    eventAt: draft.eventAt,
    eventPlace: draft.eventPlace || "",
  }, now);
  const closesAt = Number(draft.assemblyClosesAt) > 0 ? Number(draft.assemblyClosesAt) : base.eventAt + DEFAULT_DURATION_MS;
  const out = { ...base, assemblyAgenda: agenda.map((a) => a.title).join("\n"), assemblyQuorumMin: quorum, assemblyClosesAt: closesAt };
  if (rule) out.ritualRule = rule;
  return out;
}
