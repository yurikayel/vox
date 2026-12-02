/**
 * @file Auxiliares de resiliência do mutador AST Tier A (PM-112): timeout adaptativo por suíte
 * e relatório isolado de erro por arquivo para impedir que um arquivo lento ou quebrado aborte a rodada.
 */

/** Piso padrão de timeout por mutante quando `--timeout` não é informado (30 s). */
export const DEFAULT_TIMEOUT_MS = 30_000;

/** Orçamento de tempo do modo `--base` (150 s): o job do PR tem 5 min e o setup leva cerca de 40 s. Passado dele não começa mutante novo. */
export const DEFAULT_DIFF_BUDGET_MS = 150_000;

/** Teto padrão de timeout para a rodada de baseline quando `--timeout` não é informado (120 s). */
export const BASELINE_TIMEOUT_MS = 120_000;

/**
 * Instante-limite do modo `--base`: depois dele não começa mutante nem arquivo novo, e o que faltou sai como "não medido".
 * @param {number|null|undefined} budgetMs Orçamento via `--budget`; `0` desliga o orçamento; `null` usa o padrão.
 * @param {number} [now] Instante atual em ms (injetável nos testes).
 * @returns {number|null} Instante-limite em ms, ou `null` sem orçamento.
 */
export function diffDeadline(budgetMs, now = Date.now()) {
  if (budgetMs === 0) return null;
  return now + (Number.isInteger(budgetMs) && budgetMs > 0 ? budgetMs : DEFAULT_DIFF_BUDGET_MS);
}

/**
 * Linha do relatório sobre o que o orçamento de tempo deixou sem medir (vazia quando mediu tudo). Não reprova o gate.
 * @param {{ unmeasured?: number, skippedFiles?: string[] }} report Relatório consolidado.
 * @returns {string}
 */
export function unmeasuredNote(report) {
  const files = report.skippedFiles || [];
  if (!(report.unmeasured > 0) && files.length === 0) return "";
  const parts = [];
  if (report.unmeasured > 0) parts.push(`${report.unmeasured} mutante(s)`);
  if (files.length > 0) parts.push(`${files.length} arquivo(s) inteiro(s): ${files.join(", ")}`);
  return `Não medido (orçamento de tempo, não reprova): ${parts.join("; ")}.`;
}

/**
 * Calcula o timeout da execução de baseline.
 * @param {number|null|undefined} explicitTimeoutMs Timeout explícito via `--timeout` ou `null`.
 * @returns {number} Timeout em milissegundos.
 */
export function resolveBaselineTimeout(explicitTimeoutMs) {
  return Number.isInteger(explicitTimeoutMs) && explicitTimeoutMs > 0 ? explicitTimeoutMs : BASELINE_TIMEOUT_MS;
}

/**
 * Calcula o timeout adaptativo por mutante: `max(30 s, 4 × baseline)` quando não há `--timeout` explícito.
 * @param {number} baselineDurationMs Duração medida do baseline, em ms.
 * @param {number|null|undefined} explicitTimeoutMs Timeout explícito via `--timeout` ou `null`.
 * @returns {number} Timeout em milissegundos.
 */
export function resolveMutantTimeout(baselineDurationMs, explicitTimeoutMs) {
  if (Number.isInteger(explicitTimeoutMs) && explicitTimeoutMs > 0) return explicitTimeoutMs;
  const scaled = Math.ceil(Math.max(0, baselineDurationMs) * 4);
  return Math.max(DEFAULT_TIMEOUT_MS, scaled);
}

/**
 * Constrói o relatório de erro isolado de um arquivo quando a mutação falha sem derrubar os demais.
 * @param {string} relFile Caminho relativo do módulo Tier A.
 * @param {string[]} relTests Testes resolvidos para o módulo.
 * @param {unknown} err Erro lançado durante a mutação do arquivo.
 * @returns {{ file: string, tests: string[], total: number, killed: number, survived: number, timeout: number, score: null, durationMs: number, survivors: object[], mutants: object[], error: string }} Relatório isolado de erro.
 */
export function buildErrorReport(relFile, relTests, err) {
  return {
    file: relFile,
    tests: relTests,
    total: 0,
    killed: 0,
    survived: 0,
    timeout: 0,
    score: null,
    durationMs: 0,
    survivors: [],
    mutants: [],
    error: err instanceof Error ? err.message : String(err),
  };
}

/**
 * Extrai a lista consolidada de erros de arquivo a partir dos relatórios individuais.
 * @param {object[]} fileReports Relatórios individuais de arquivo.
 * @returns {Array<{ file: string, message: string }>} Lista de arquivos que falharam.
 */
export function collectFileErrors(fileReports) {
  return fileReports.filter((r) => Boolean(r.error)).map((r) => ({ file: r.file, message: r.error }));
}

/**
 * Executa a mutação de um arquivo com isolamento de erro: falha num arquivo retorna relatório de erro sem abortar os demais.
 * @param {() => object} runFn Função que executa `runFileMutation`.
 * @param {string} relFile Caminho relativo do módulo.
 * @param {string[]} relTests Testes resolvidos.
 * @returns {object} Relatório do arquivo ou relatório de erro isolado.
 */
export function runFileSafely(runFn, relFile, relTests) {
  try {
    return runFn();
  } catch (err) {
    return buildErrorReport(relFile, relTests, err);
  }
}

/**
 * Avalia se o relatório de mutação atende ao piso mínimo configurado.
 * Sem mutantes (`total === 0` ou `score === null`) ou sem piso (`minScore === null`),
 * o gate aprova de forma determinística (no-op seguro para PRs fora do Tier A).
 * @param {{ total: number, score: number|null, errors?: Array<{ file: string, message: string }> }} report Relatório consolidado.
 * @param {number|null} [minScore=null] Piso percentual mínimo (`0` a `100`) ou `null`.
 * @returns {{ passed: boolean, status: "pass"|"fail"|"noop", minScore: number|null, reason: string }} Veredito do gate.
 */
export function evaluateGate(report, minScore = null) {
  if (minScore === null || minScore === undefined) return { passed: true, status: "noop", minScore: null, reason: "Sem piso configurado." };
  if (report.errors?.length > 0) return { passed: false, status: "fail", minScore, reason: `${report.errors.length} arquivo(s) falharam na mutação.` };
  if (report.total === 0 || report.score === null) return { passed: true, status: "noop", minScore, reason: "Nenhum mutante Tier A no diff." };
  if (report.score >= minScore) return { passed: true, status: "pass", minScore, reason: `Score ${report.score}% >= piso ${minScore}%.` };
  return { passed: false, status: "fail", minScore, reason: `Score ${report.score}% abaixo do piso mínimo de ${minScore}%.` };
}

/**
 * Formata o relatório consolidado em texto legível para terminal.
 * @param {object} report Relatório retornado por `aggregateReports`.
 * @param {number|null} [minScore=null] Piso mínimo opcional exibido no resumo.
 * @returns {string} Saída formatada.
 */
export function formatTextReport(report, minScore = null) {
  const scoreLabel = report.score === null ? "n/a" : `${report.score}%`;
  const floorPart = minScore === null || minScore === undefined ? "" : `, min: ${minScore}%`;
  const lines = [
    `PM-112 AST Mutator (${report.mode}): ${report.killed} killed, ${report.survived} survived, ${report.timeout} timeout / ${report.total} total (score: ${scoreLabel}${floorPart}, ${report.durationMs}ms)`,
  ];
  if (report.survivors.length > 0) {
    lines.push("Sobreviventes:", ...report.survivors.map((s) => `  - ${s.location} [${s.kind}] ${s.description}`));
  }
  if (report.errors?.length > 0) {
    lines.push("Erros isolados:", ...report.errors.map((e) => `  - ${e.file}: ${e.message}`));
  }
  if (unmeasuredNote(report)) lines.push(unmeasuredNote(report));
  return lines.join("\n");
}

/**
 * Formata o relatório consolidado em Markdown para `$GITHUB_STEP_SUMMARY`.
 * @param {object} report Relatório retornado por `aggregateReports`.
 * @param {number|null} [minScore=null] Piso mínimo opcional para exibir status do gate.
 * @returns {string} Resumo em Markdown.
 */
export function formatSummaryMarkdown(report, minScore = null) {
  const score = report.score === null ? "n/a" : `${report.score}%`;
  const gate = evaluateGate(report, minScore);
  const gateLabel = gate.minScore === null ? "" : `, piso: **${gate.minScore}%**, gate: **${gate.status.toUpperCase()}**`;
  const cell = (v) => String(v).replace(/\\/g, "\\\\").replace(/\|/g, "\\|").replace(/[\r\n]+/g, " ");
  const header = `## Mutação Tier A (PM-112)\n\nModo \`${report.mode}\`: **${report.killed}** mortos, **${report.survived}** sobreviventes, **${report.timeout}** timeouts / **${report.total}** total (score: **${score}**${gateLabel}, ${report.durationMs}ms).`;
  const note = unmeasuredNote(report);
  const head = note ? `${header}\n\n> ${note}` : header;
  if (report.survivors.length === 0) return `${head}\n`;
  const rows = report.survivors.map((s) => `| \`${cell(s.location)}\` | \`${cell(s.kind)}\` | \`${cell(s.description)}\` |`);
  return [head, "", "| Local | Tipo | Mutação |", "|---|---|---|", ...rows, ""].join("\n");
}
