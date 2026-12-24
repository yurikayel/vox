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
 * Lê o mínimo de presença: vazio vale 1; 0 aprovaria uma pauta sem ninguém presente.
 * @param {unknown} raw Valor do formulário.
 * @returns {number}
 * @throws {RangeError} Se não for inteiro de 1 em diante.
 */
function readQuorum(raw) {
  const quorum = raw == null || raw === "" ? 1 : Number(raw);
  if (!Number.isInteger(quorum) || quorum < 1) throw new RangeError("O mínimo de pessoas precisa ser um número inteiro a partir de 1.");
  return quorum;
}

/**
 * Recusa instante passado. O minuto atual vale, porque o campo de data do formulário não tem segundos.
 * @param {number} at Instante em ms.
 * @param {number} now Agora em ms.
 * @param {string} label Nome do campo na mensagem.
 * @returns {void}
 * @throws {RangeError} Se o instante é de um minuto anterior ao atual.
 */
function assertNotPast(at, now, label) {
  if (at < now - (now % 60_000)) throw new RangeError(`${label} já passou. Escolha uma data futura.`);
}

/**
 * Monta convocação de assembleia estendendo `aviso` (`convocacao`) com campos planos.
 * @param {object} draft Rascunho da convocação com pauta, data, quórum e ritual opcional.
 * @param {number} [now=Date.now()] Instante de criação em ms.
 * @returns {object} Payload pronto para `signPayload`.
 * @throws {Error} Se falta pauta, o mínimo é menor que 1, ou a data ou o prazo de votação já passou.
 */
export function buildAssemblyConvocacao(draft = {}, now = Date.now()) {
  const agenda = parseAgendaLines(draft.assemblyAgenda ?? draft.agenda);
  if (!agenda.length) throw new Error("Assembleia precisa de pelo menos 1 item de pauta.");
  const rule = cleanText(draft.ritualRule);
  if (rule && !VALID_RITUAL_RULES.includes(rule)) throw new RangeError(`ritualRule inválida: ${rule}`);
  const quorum = readQuorum(draft.quorumMin);
  const base = aviso.buildAviso({
    communityId: draft.communityId,
    avisoKind: "convocacao",
    title: draft.title,
    body: draft.body || "",
    eventAt: draft.eventAt,
    eventPlace: draft.eventPlace || "",
  }, now);
  assertNotPast(base.eventAt, now, "A data da assembleia");
  const closesAt = Number(draft.assemblyClosesAt) > 0 ? Number(draft.assemblyClosesAt) : base.eventAt + DEFAULT_DURATION_MS;
  assertNotPast(closesAt, now, "O prazo de votação");
  const out = { ...base, assemblyAgenda: agenda.map((a) => a.title).join("\n"), assemblyQuorumMin: quorum, assemblyClosesAt: closesAt };
  if (rule) out.ritualRule = rule;
  return out;
}
