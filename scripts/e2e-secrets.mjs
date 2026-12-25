/**
 * @file Vigia de segredos dos E2E: acha senha e palavras de recuperação em pedidos, console, endereço e armazenamento,
 * mesmo codificadas em URL ou JSON, e tira do terminal a linha que as traria.
 */

/** Frase com pelo menos este tanto de palavras é vigiada em pedaços; menos que isso é senha, vigiada inteira. */
const PHRASE_MIN_WORDS = 11;

/** Tamanho do pedaço de frase que já conta como vazamento. */
const PHRASE_CHUNK = 4;

/** Linha do registro do Playwright com o valor digitado num campo. */
const TYPED_VALUE = /\bfill\(/;

/**
 * Deixa só letras e números separados por espaço.
 * @param {string} text Texto bruto.
 * @returns {string}
 */
function normalize(text) {
  let plain = String(text).replace(/\+/g, " ");
  plain = plain.replace(/(%[0-9a-f]{2})+/gi, (code) => {
    try { return decodeURIComponent(code); } catch { return " "; }
  });
  return plain.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ");
}

/**
 * Cria um vigia vazio.
 * @returns {{ watchSecret: (secret: string) => void, hasSecret: (text: string) => boolean, safeText: (text: unknown) => string }}
 *   `watchSecret` passa a vigiar uma senha ou frase; `hasSecret` diz se o texto traz alguma; `safeText` devolve o texto
 *   sem as linhas que trazem segredo ou valor digitado.
 */
export function createSecretWatch() {
  const forbidden = new Set();
  const watchSecret = (secret) => {
    const words = normalize(secret).trim().split(" ");
    if (words.length < PHRASE_MIN_WORDS) return void forbidden.add(words.join(" "));
    for (let i = 0; i + PHRASE_CHUNK <= words.length; i += 1) forbidden.add(words.slice(i, i + PHRASE_CHUNK).join(" "));
  };
  const hasSecret = (text) => {
    const plain = normalize(text);
    return [...forbidden].some((part) => plain.includes(part));
  };
  const safeText = (text) =>
    String(text).split("\n").map((line) => (hasSecret(line) || TYPED_VALUE.test(line) ? "[linha omitida: valor digitado]" : line)).join("\n");
  return { watchSecret, hasSecret, safeText };
}
