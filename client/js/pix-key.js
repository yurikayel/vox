/**
 * Validação, normalização e mascaramento de chaves Pix (DICT - Banco Central).
 * Operação 100% client-side: formato sintático e privacidade visual sem consulta a PSPs.
 */

const CPF_REGEX = /^\d{11}$/;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Deixa só os dígitos do CPF.
 * @param {string} val Texto
 * @returns {string} Dígitos.
 */
function cleanCpf(val) {
  return String(val || "").replace(/\D/g, "");
}

/**
 * Confere os dígitos verificadores do CPF.
 * @param {string} cpf CPF só com dígitos
 * @returns {boolean} `true` se válido.
 */
export function validateCpfDigits(cpf) {
  if (cpf.length !== 11 || /^(\d)\1{10}$/.test(cpf)) return false;
  let sum = 0;
  for (let i = 0; i < 9; i++) sum += parseInt(cpf.charAt(i), 10) * (10 - i);
  let rev = 11 - (sum % 11);
  if (rev === 10 || rev === 11) rev = 0;
  if (rev !== parseInt(cpf.charAt(9), 10)) return false;

  sum = 0;
  for (let i = 0; i < 10; i++) sum += parseInt(cpf.charAt(i), 10) * (11 - i);
  rev = 11 - (sum % 11);
  if (rev === 10 || rev === 11) rev = 0;
  return rev === parseInt(cpf.charAt(10), 10);
}

/**
 * Detecta o tipo sintático de uma chave Pix brasileira.
 * @param {string} raw Texto bruto da chave Pix.
 * @returns {"cpf"|"email"|"phone"|"random"|"unknown"} Tipo identificado.
 */
export function detectPixType(raw) {
  const trimmed = String(raw || "").trim();
  if (EMAIL_REGEX.test(trimmed)) return "email";
  if (UUID_REGEX.test(trimmed)) return "random";

  // Se contiver pontuação típica de CPF (pontos e traço)
  if (/^\d{3}\.\d{3}\.\d{3}-\d{2}$/.test(trimmed)) {
    return "cpf";
  }

  // Telefone com prefixo +55 explícito ou formatação com DDD e hífen
  if (trimmed.startsWith("+55") || /^\(?\d{2}\)?\s*9?\d{4}-\d{4}$/.test(trimmed)) {
    return "phone";
  }

  const digits = cleanCpf(trimmed);
  if (digits.length === 11) {
    // Celular brasileiro com DDD precisa ter 9 como terceiro dígito
    if (!trimmed.includes(".") && /^[1-9]{2}9\d{8}$/.test(digits) && !validateCpfDigits(digits)) {
      return "phone";
    }
    return "cpf";
  }

  if (digits.length === 10 && /^[1-9]{2}[2-9]\d{7}$/.test(digits)) {
    return "phone";
  }

  return "unknown";
}

/**
 * Normaliza uma chave Pix conforme o tipo detectado ou informado.
 * @param {string} raw Texto bruto da chave Pix.
 * @param {"cpf"|"email"|"phone"|"random"|null} [typeHint=null] Tipo opcional já conhecido.
 * @returns {string} Chave normalizada.
 */
export function normalizePixKey(raw, typeHint = null) {
  const trimmed = String(raw || "").trim();
  const type = typeHint || detectPixType(trimmed);

  if (type === "cpf") {
    return cleanCpf(trimmed);
  }
  if (type === "email") {
    return trimmed.toLowerCase();
  }
  if (type === "phone") {
    const digits = trimmed.replace(/\D/g, "");
    if (digits.startsWith("55") && digits.length >= 12) return "+" + digits;
    return "+55" + digits;
  }
  if (type === "random") {
    return trimmed.toLowerCase();
  }
  return trimmed;
}

const PIX_VALIDATORS = {
  cpf: (norm) => (!CPF_REGEX.test(norm) || !validateCpfDigits(norm) ? "CPF inválido." : ""),
  email: (norm) => (!EMAIL_REGEX.test(norm) || norm.length > 77 ? "E-mail inválido." : ""),
  phone: (norm) => (!/^\+55\d{10,11}$/.test(norm) ? "Telefone inválido (use DDD + número com 8 ou 9 dígitos)." : ""),
  random: (norm) => (!UUID_REGEX.test(norm) ? "Chave aleatória inválida (formato UUID esperado)." : ""),
};

/**
 * Valida sintaticamente e normaliza uma chave Pix no cliente.
 * @param {string} raw Texto bruto da chave Pix.
 * @returns {{ ok: boolean, type: string, normalized: string, errorPt: string }} Resultado da validação.
 */
export function validatePixKey(raw) {
  const trimmed = String(raw || "").trim();
  if (!trimmed) {
    return { ok: false, type: "unknown", normalized: "", errorPt: "Chave Pix não informada." };
  }
  const type = detectPixType(trimmed);
  const normalized = normalizePixKey(trimmed, type);
  const validator = PIX_VALIDATORS[type];
  if (!validator) {
    return { ok: false, type: "unknown", normalized, errorPt: "Formato de chave Pix não reconhecido (use CPF, e-mail, celular com DDD ou chave aleatória)." };
  }
  const errorPt = validator(normalized);
  return { ok: !errorPt, type, normalized, errorPt };
}

/**
 * Mascara o CPF, mostrando só os dígitos do meio.
 * @param {string} str CPF
 * @returns {string} CPF mascarado.
 */
function maskCpf(str) {
  const d = cleanCpf(str);
  return d.length === 11 ? `***.${d.slice(3, 6)}.${d.slice(6, 9)}-**` : "***.***.***-**";
}

/**
 * Mascara o e-mail, mostrando só o começo e o fim do usuário.
 * @param {string} str E-mail
 * @returns {string} E-mail mascarado.
 */
function maskEmail(str) {
  const [user, domain] = str.split("@");
  if (!domain) return "***@***";
  const maskedUser = user.length <= 2 ? user.slice(0, 1) + "***" : user.slice(0, 2) + "***" + user.slice(-1);
  return `${maskedUser}@${domain}`;
}

/**
 * Mascara o telefone, mostrando DDD e os quatro últimos dígitos.
 * @param {string} str Telefone
 * @returns {string} Telefone mascarado.
 */
function maskPhone(str) {
  const d = str.replace(/\D/g, "");
  const ddd = d.length >= 12 ? d.slice(2, 4) : d.slice(0, 2);
  return `+55 (${ddd}) *****-${d.slice(-4)}`;
}

/**
 * Mascara a chave aleatória, mostrando só as pontas.
 * @param {string} str Chave
 * @returns {string} Chave mascarada.
 */
function maskRandom(str) {
  return str.length >= 16 ? `${str.slice(0, 4)}••••-••••-••••-${str.slice(-4)}` : "••••-••••-••••";
}

const PIX_MASKERS = {
  cpf: maskCpf,
  email: maskEmail,
  phone: maskPhone,
  random: maskRandom,
};

/**
 * Mascara uma chave Pix para exibição com privacidade visual.
 * @param {string} key Chave Pix original ou normalizada.
 * @param {"cpf"|"email"|"phone"|"random"|null} [type=null] Tipo opcional da chave.
 * @returns {string} Chave mascarada.
 */
export function maskForDisplay(key, type = null) {
  if (!key) return "";
  const keyType = type || detectPixType(key);
  const masker = PIX_MASKERS[keyType];
  return masker ? masker(String(key)) : "••••••••";
}

/**
 * REV-13 — o Manual de Padrões para Iniciação do Pix (BCB) manda o app do pagador mostrar
 * "o nome do usuário recebedor conforme registrado no DICT", com QUALQUER tipo de chave
 * (inclusive aleatória/EVP). Fonte: docs/research/pesquisa-complementar-2026-11.md §1-E.
 */
export const PIX_RECEIVER_NAME_NOTICE_PT =
  "Atenção: quem paga vê o seu nome completo como está no banco (e parte do CPF/CNPJ), com qualquer tipo de chave — inclusive a aleatória. Se você usa pseudônimo na Vox, receba numa chave do seu coletivo ou associação.";

/** Aviso ao pagador para conferir a titularidade da chave Pix no próprio banco. */
export const PIX_PAYER_CHECK_NOTICE_PT =
  "Antes de confirmar, o seu banco mostra o nome de quem vai receber. Confira se é quem você espera — a Vox não verifica a titularidade da chave.";

/**
 * A chave Pix como texto, a partir do que `localAccount.getPixKey()` devolve: o registro guardado
 * `{ normalized, type, masked }` (formato atual) ou um texto solto (dado antigo). Sem chave, "".
 * @param {{ normalized?: string }|string|null|undefined} stored
 * @returns {string}
 */
export function storedPixValue(stored) {
  if (typeof stored === "string") return stored;
  return typeof stored?.normalized === "string" ? stored.normalized : "";
}

/**
 * Chave do `localStorage` com o Pix da conta ativa (fica no aparelho; entra na limpeza local).
 * @type {string}
 */
export const PIX_STORAGE = "vox-pix-key-v1";

/**
 * Chave Pix da conta ativa (normalizada, tipo e versão mascarada).
 * @returns {{ normalized: string, type: string, masked: string, updatedAt: number }|null}
 */
export function getPixKey() {
  try {
    const parsed = JSON.parse(localStorage.getItem(PIX_STORAGE));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * Grava a chave Pix da conta ativa.
 * @param {{ normalized: string, type: string, masked?: string }} pix chave já validada
 * @returns {{ normalized: string, type: string, masked: string, updatedAt: number }|null} o que foi gravado, ou null
 */
export function setPixKey({ normalized, type, masked = "" }) {
  try {
    const data = {
      normalized: String(normalized || ""),
      type: String(type || "unknown"),
      masked: String(masked || ""),
      updatedAt: Date.now(),
    };
    localStorage.setItem(PIX_STORAGE, JSON.stringify(data));
    return data;
  } catch {
    return null;
  }
}

/**
 * Apaga a chave Pix da conta ativa.
 * @returns {boolean} se apagou
 */
export function clearPixKey() {
  try {
    localStorage.removeItem(PIX_STORAGE);
    return true;
  } catch {
    return false;
  }
}
