/**
 * @file Reporter do `node:test` para o vermelho na base (PM-111): uma linha JSON por teste folha, com o desfecho.
 *
 * `assert` = falhou por asserção (`ERR_ASSERTION`), a única falha que prova que o teste pega o defeito; `other` =
 * falhou por outro motivo (import, sintaxe, função que não existe na base, tempo esgotado), que fica inconclusiva;
 * `pass` = passou na base. Suítes e pais que só repetem a falha de um subteste ficam de fora.
 */

import { inspect } from "node:util";

/**
 * Classifica uma falha do `node:test` pela causa original.
 * @param {any} error erro de `details.error` do evento `test:fail`.
 * @returns {"assert" | "other" | null} null quando é só o pai repetindo a falha de subtestes.
 */
export function failureOutcome(error) {
  if (error?.failureType === "subtestsFailed") return null;
  try {
    const cause = error?.cause ?? error;
    const isAssert = cause?.code === "ERR_ASSERTION" || cause?.name === "AssertionError";
    return isAssert ? "assert" : "other";
  } catch {
    return "other";
  }
}

/**
 * Texto de uma causa de falha sem nunca lançar: a mensagem quando há uma, senão a descrição do valor (`inspect` não
 * chama `toString`, então objeto sem protótipo, símbolo e objeto cujo `toString` lança viram texto). O que nem o acesso
 * à mensagem nem o `inspect` conseguem ler vira um texto fixo.
 * @param {unknown} cause Valor lançado pelo teste, ou o erro que o embrulha.
 * @returns {string}
 */
function causeText(cause) {
  if (cause == null) return "";
  try {
    const message = cause.message;
    if (typeof message === "string" && message) return message;
    return typeof cause === "string" ? cause : inspect(cause, { depth: 0, breakLength: Infinity });
  } catch {
    return "(mensagem ilegível)";
  }
}

/**
 * Devolve a primeira linha da mensagem do erro, limitada a 200 caracteres. Qualquer causa serve (objeto sem protótipo,
 * símbolo, `Symbol.toPrimitive` ou getter que lança): o reporter não pode lançar, porque a falha dele derruba o fluxo e a
 * tabela some com os testes que vinham depois.
 * @param {Error|unknown} error Erro do teste.
 * @returns {string}
 */
function firstLine(error) {
  try {
    return causeText(error?.cause ?? error).split("\n")[0].slice(0, 200);
  } catch {
    return "(mensagem ilegível)";
  }
}

/**
 * Monta a linha de resultado de um teste, ou `null` para eventos que não são teste.
 * @param {string} type Tipo do evento do `node:test`.
 * @param {object} data Dados do evento.
 * @returns {string|null}
 */
function resultLine(type, data) {
  if ((type !== "test:pass" && type !== "test:fail") || data.details?.type === "suite") return null;
  const outcome = type === "test:pass" ? "pass" : failureOutcome(data.details?.error);
  if (!outcome) return null;
  const message = outcome === "pass" ? "" : firstLine(data.details?.error);
  return `${JSON.stringify({ file: data.file ?? "", name: data.name, outcome, message })}\n`;
}

/**
 * Reporter: transforma os eventos `test:pass` / `test:fail` em linhas JSON `{ file, name, outcome, message }`.
 * @param {AsyncIterable<{ type: string, data: any }>} source eventos do `node:test`.
 * @returns {AsyncGenerator<string>} linhas JSON terminadas em quebra de linha.
 */
export default async function* redOnBaseReporter(source) {
  for await (const { type, data } of source) {
    const line = resultLine(type, data);
    if (line) yield line;
  }
}
