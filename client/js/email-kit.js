/**
 * @module email-kit
 * @file ADR-032 §6.4–§6.7 — kit de recuperação enviado por `mailto:` para o próprio e-mail.
 *
 * O e-mail leva o link `#/sync?b=…` e o código cifrado `VOX1:…`, além de data, nome e `vx_…`.
 * A senha nunca vai no e-mail. A frase de recuperação também nunca vai: ela é a chave da conta e
 * `mailto:` passa por Intents do Android, pelo tratador do sistema e pelo provedor de e-mail.
 * A frase só sai em papel (tela "Pronto") ou dentro do cofre cifrado por senha.
 */

import { formatPtBrDateOnly } from "./shared/date-format.js";
import * as localAccount from "./identity/index.js";
import * as oauthVault from "./vault/index.js";
import * as share from "./share.js";
import { bringProvisionalData, takeLeftBehind } from "./social.js";
import { decodeVaultBundleFromUrl, encodeVaultBundleForUrl, normalizeVaultEmail } from "./vault/index.js";

/** Prefixo do código cifrado colável em "Já tenho conta". */
export const VOX_KIT_PREFIX = "VOX1:";
/** Teto conservador de URI `mailto:` para caber em clientes de e-mail e Windows (< 2.000). */
export const MAILTO_MAX_CHARS = 1950;
const PHRASE_EMAIL_KEY_PREFIX = "vox-phrase-in-email-v1:";

/**
 * Monta a chave de armazenamento da marca de frase no e-mail.
 * @param {string} routeId Id de rota
 * @returns {string} Chave do `localStorage`.
 */
const phraseEmailKey = (routeId) => PHRASE_EMAIL_KEY_PREFIX + routeId;

/**
 * Registra o envio da frase por e-mail. Mantida só para testes de contas antigas: o kit não grava mais isso.
 * @param {string} [routeId] Identificador da conta (padrão: conta ativa).
 * @param {number} [now] Timestamp em ms.
 * @returns {boolean} `true` se gravou no armazenamento local.
 */
export function recordPhraseSentInEmail(routeId = localAccount.getCachedRouteIdSync(), now = Date.now()) {
  if (!routeId) return false;
  try {
    localStorage.setItem(phraseEmailKey(routeId), JSON.stringify({ at: now }));
    return true;
  } catch {
    return false;
  }
}

/**
 * Remove o registro de frase enviada por e-mail (por exemplo, ao refazer o rascunho sem a frase).
 * @param {string} [routeId] Identificador da conta (padrão: conta ativa).
 */
export function clearPhraseSentInEmail(routeId = localAccount.getCachedRouteIdSync()) {
  if (!routeId) return;
  try {
    localStorage.removeItem(phraseEmailKey(routeId));
  } catch {
    /* ignore */
  }
}

/**
 * Lê o timestamp em que a frase foi marcada para envio por e-mail nesta conta.
 * @param {string} [routeId] Identificador da conta (padrão: conta ativa).
 * @returns {number|null} Timestamp em ms ou `null`.
 */
export function getPhraseSentInEmailAt(routeId = localAccount.getCachedRouteIdSync()) {
  if (!routeId) return null;
  try {
    const data = JSON.parse(localStorage.getItem(phraseEmailKey(routeId)) || "null");
    return typeof data?.at === "number" ? data.at : null;
  } catch {
    return null;
  }
}

/**
 * Texto curto para Perfil → Segurança quando a frase foi incluída no e-mail (§6.4).
 * @param {string} [routeId] Identificador da conta (padrão: conta ativa).
 * @returns {string} Aviso datado ou `""`.
 */
export function formatPhraseSentInEmailNotice(routeId = localAccount.getCachedRouteIdSync()) {
  const at = getPhraseSentInEmailAt(routeId);
  if (!at) return "";
  const dateLabel = formatPtBrDateOnly(at);
  return `Frase enviada por e-mail em ${dateLabel} (quem ler sua caixa de entrada entra na conta sem a senha).`;
}

/**
 * Marca que a conta ganhou saída soberana pelo kit de e-mail confirmado (§6.5).
 * @param {string} [routeId] Identificador da conta (padrão: conta ativa).
 * @param {number} [now] Timestamp em ms.
 * @returns {boolean} `true` se marcou.
 */
export function confirmEmailKitSent(routeId = localAccount.getCachedRouteIdSync(), now = Date.now()) {
  return localAccount.markAccountExit("email", routeId, now);
}

/**
 * Resolve o endereço base do link de sincronização, sem o fragmento.
 * @param {string} [baseUrl] Endereço base
 * @returns {string} Endereço base.
 */
function resolveSyncBaseUrl(baseUrl) {
  if (baseUrl) return String(baseUrl).replace(/#.*$/, "");
  const origin = globalThis.location?.origin;
  const pathname = globalThis.location?.pathname || "/";
  if (origin && origin !== "null" && /^https?:\/\//i.test(origin)) return `${origin}${pathname}`;
  return "https://yurikayel.github.io/vox/";
}

/**
 * Monta um link `mailto:` com assunto e corpo.
 * @param {string} email Destinatário
 * @param {string} subject Assunto
 * @param {string} body Corpo
 * @returns {string} Link `mailto:`.
 */
function buildMailtoUri(email, subject, body) {
  return `mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

/**
 * Monta o corpo do e-mail do kit de acesso.
 * @param {object} parts Dados do kit (nome, chave, data, link, código, `compact`). Nunca a frase.
 * @returns {string} Corpo do e-mail.
 */
function formatKitBody({ displayName, routeId, dateIso, syncUrl, kitCode, compact }) {
  const lines = [
    `Conta: ${displayName || "Cidadão"}`,
    `Chave: ${routeId || "vox"}`,
    `Data: ${dateIso}`,
    "",
    "Link de volta (pede sua senha; ela nao vai aqui):",
    syncUrl,
  ];
  if (!compact) {
    lines.push("", 'Codigo alternativo (cole em "Ja tenho conta"):', kitCode);
  }
  return lines.join("\n");
}

/**
 * Escolhe o `mailto:` completo ou o compacto, conforme o limite de tamanho.
 * @param {string} email Destinatário
 * @param {string} subject Assunto
 * @param {object} parts Dados do kit
 * @returns {{mailtoUrl: string, truncatedForMailto: boolean}} Link e se foi encurtado.
 */
function selectMailtoUrl(email, subject, parts) {
  const fullMailto = buildMailtoUri(email, subject, formatKitBody({ ...parts, compact: false }));
  if (fullMailto.length <= MAILTO_MAX_CHARS) return { mailtoUrl: fullMailto, truncatedForMailto: false };
  const compactMailto = buildMailtoUri(email, subject, formatKitBody({ ...parts, compact: true }));
  if (compactMailto.length <= MAILTO_MAX_CHARS) return { mailtoUrl: compactMailto, truncatedForMailto: true };
  return { mailtoUrl: buildMailtoUri(email, subject, parts.syncUrl), truncatedForMailto: true };
}

/**
 * Monta o kit de retorno por e-mail (assunto, corpo para copiar/baixar e URI `mailto:` dentro do teto).
 * Nunca inclui a senha nem a frase de recuperação: `phrase` e `includePhrase` são ignorados de propósito.
 * @param {object} opts Opções (`email`, `displayName`, `routeId`, `encodedVault`, `baseUrl`, `now`).
 * @returns {{to: string, subject: string, body: string, copyText: string, filename: string, syncUrl: string, kitCode: string, mailtoUrl: string, includePhrase: false, truncatedForMailto: boolean}} Kit pronto.
 */
export function buildEmailKit(opts = {}) {
  const to = normalizeVaultEmail(opts.email || "");
  const encodedVault = String(opts.encodedVault || "").trim();
  if (!to || !to.includes("@")) throw new Error("Informe um e-mail válido.");
  if (!encodedVault) throw new Error("Cofre cifrado ausente para o kit.");
  const dateIso = new Date(opts.now || Date.now()).toISOString().slice(0, 10);
  const syncUrl = `${resolveSyncBaseUrl(opts.baseUrl)}#/sync?b=${encodedVault}`;
  const kitCode = `${VOX_KIT_PREFIX}${encodedVault}`;
  const label = String(opts.displayName || "").trim() || "sua conta";
  const subject = `Vox — acesso de ${label} (${dateIso})`;
  const parts = { displayName: opts.displayName, routeId: opts.routeId, dateIso, syncUrl, kitCode };
  const body = formatKitBody({ ...parts, compact: false });
  const { mailtoUrl, truncatedForMailto } = selectMailtoUrl(to, subject, parts);
  return {
    to,
    subject,
    body,
    copyText: `Assunto: ${subject}\n\n${body}`,
    filename: `vox-acesso-${dateIso}.txt`,
    syncUrl,
    kitCode,
    mailtoUrl,
    includePhrase: false,
    truncatedForMailto,
  };
}

/**
 * Decodifica um trecho de URL; se falhar, devolve o texto como veio.
 * @param {string} value Texto codificado
 * @returns {string} Texto decodificado.
 */
function decodeUriSafe(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/**
 * Reúne os trechos do texto que podem ser o kit de acesso.
 * @param {string} raw Texto colado
 * @returns {string[]} Candidatos.
 */
function collectKitCandidates(raw) {
  const out = [];
  const urlMatch = raw.match(/#\/?sync\?[^#\s"']*?\bb=([A-Za-z0-9._~%-]+)/i);
  if (urlMatch?.[1]) out.push(decodeUriSafe(urlMatch[1]));
  const codeMatch = raw.match(/VOX1:\s*([A-Za-z0-9._~=-]+)/i);
  if (codeMatch?.[1]) out.push(codeMatch[1]);
  const v2Match = raw.match(/\b(v2\.[A-Za-z0-9_-]{20,})\b/);
  if (v2Match?.[1]) out.push(v2Match[1]);
  if (!/\s/.test(raw)) out.push(raw);
  return out;
}

/**
 * Extrai o token codificado do cofre de um link `#/sync?b=…`, código `VOX1:…` ou texto do e-mail.
 * @param {string} rawText Texto colado pelo usuário.
 * @returns {string} Token codificado válido ou `""`.
 */
export function extractEncodedVaultFromText(rawText) {
  const raw = String(rawText || "").trim();
  if (!raw) return "";
  for (const candidate of collectKitCandidates(raw)) {
    if (decodeVaultBundleFromUrl(candidate)) return candidate;
  }
  return "";
}

/**
 * Decodifica o registro do cofre cifrado a partir de link `#/sync?b=…`, código `VOX1:…` ou e-mail colado.
 * @param {string} rawText Texto colado pelo usuário.
 * @returns {object|null} Registro do cofre cifrado ou `null`.
 */
export function extractVaultRecordFromEmailKit(rawText) {
  const encoded = extractEncodedVaultFromText(rawText);
  return encoded ? decodeVaultBundleFromUrl(encoded) : null;
}

/**
 * Dispara a abertura do rascunho `mailto:` sem tirar o aplicativo da página atual.
 * @param {string} mailtoUrl URI `mailto:` completo.
 * @param {Document} [doc] Documento DOM (injetável para testes).
 * @returns {boolean} `true` se o clique no link foi acionado.
 */
export function triggerMailtoDraft(mailtoUrl, doc = globalThis.document) {
  if (!mailtoUrl || !doc?.createElement) return false;
  const link = doc.createElement("a");
  link.href = mailtoUrl;
  link.rel = "noopener";
  if (link.style) link.style.display = "none";
  doc.body?.appendChild?.(link);
  link.click?.();
  link.remove?.();
  return true;
}

/**
 * Copia assunto e corpo do kit para colar no webmail.
 * @param {{ copyText?: string }} kit Kit gerado por `buildEmailKit`.
 * @returns {Promise<boolean>} `true` se copiou.
 */
export async function copyEmailKit(kit) {
  try {
    if (!kit?.copyText || !navigator?.clipboard?.writeText) return false;
    await navigator.clipboard.writeText(kit.copyText);
    share.showToast("E-mail copiado — cole no seu webmail e envie para você mesmo.");
    return true;
  } catch {
    share.showToast("Não foi possível copiar o texto automaticamente.", "error");
    return false;
  }
}

/**
 * Baixa o kit como arquivo `.txt` e confirma a saída soberana local.
 * @param {{ copyText?: string, filename?: string }} kit Kit gerado por `buildEmailKit`.
 * @param {string} [routeId] Conta dona do kit.
 * @returns {boolean} `true` se iniciou o download.
 */
export function downloadEmailKitFile(kit, routeId = localAccount.getCachedRouteIdSync()) {
  if (!kit?.copyText) return false;
  share.downloadBlob(new Blob([kit.copyText], { type: "text/plain;charset=utf-8" }), kit.filename || "vox-acesso.txt");
  confirmEmailKitSent(routeId);
  share.showToast("Cópia do acesso salva neste aparelho.");
  return true;
}

/**
 * Define o nome, garante a conta local com semente, salva o cofre por e-mail/senha e gera o kit (§6.2–§6.4).
 * Ao corrigir e-mail (`draftState.pass` já preenchido), migra o cofre e revoga o endereço anterior (§6.3.7).
 * @param {object} opts `{ rawName, email, pass, draftState }`. `includePhrase` é ignorado: a frase não sai por e-mail.
 * @returns {Promise<{ ok: boolean, reason?: string, routeId?: string, kit?: object }>} Resultado com `kit` pronto.
 */
export async function createEmailAccountKit({ rawName, email, pass, draftState = { email: "", pass: "" } }) {
  // Antes de gravar: e-mail inválido não pode revogar o cofre anterior para só então falhar em `buildEmailKit`.
  const normalizedEmail = normalizeVaultEmail(email || "");
  if (!normalizedEmail.includes("@")) return { ok: false, reason: "Informe um e-mail válido." };
  localAccount.setDisplayName(rawName);
  const acc = await localAccount.ensureLocalAccount();
  await localAccount.hasSovereignExit(acc.routeId);
  const vaultOpts = draftState.pass ? { email, prevEmail: draftState.email, prevPassphrase: draftState.pass } : email;
  const saved = await oauthVault.savePassphraseVault(pass, vaultOpts);
  if (!saved.ok) return { ok: false, reason: saved.reason || "Não foi possível salvar seu cofre." };
  const hadPrevDraft = Boolean(draftState.pass);
  draftState.email = email;
  draftState.pass = pass;
  if (hadPrevDraft) clearPhraseSentInEmail(saved.routeId);
  const kit = buildEmailKit({
    email,
    displayName: rawName,
    routeId: saved.routeId,
    encodedVault: encodeVaultBundleForUrl(saved.syncBundle || saved.bundle),
  });
  return { ok: true, routeId: saved.routeId, kit };
}

/**
 * Primeira falha de validação da entrada (§6.2 / LT-07).
 * Sem e-mail e senha (e com a frase desmarcada), libera a entrada só com o nome (§6.2.5).
 * @param {{ rawName?: string, email?: string, pass?: string, includePhrase?: boolean }} values Valores do formulário.
 * @returns {{ message: string, field: "name"|"email"|"pass" } | null} `null` quando válido.
 */
export function validateEmailEntryIssue({ rawName = "", email = "", pass = "", includePhrase = false } = {}) {
  if (!rawName) return { message: "Digite um nome ou apelido para continuar.", field: "name" };
  if (!email && !pass && !includePhrase) return null;
  if (!email || !email.includes("@")) {
    return { message: "Informe um e-mail válido para preparar seu kit de volta.", field: "email" };
  }
  if (pass.length < oauthVault.VAULT_PASSPHRASE_MIN) {
    return {
      message: `Use uma senha com pelo menos ${oauthVault.VAULT_PASSPHRASE_MIN} caracteres (uma frase de 4 palavras serve).`,
      field: "pass",
    };
  }
  return null;
}

/**
 * Mensagem de erro de `validateEmailEntryIssue` ou `""` (§6.2 / §6.2.5).
 * @param {{ rawName?: string, email?: string, pass?: string, includePhrase?: boolean }} values Valores do formulário.
 * @returns {string} Mensagem de erro ou `""` se válido.
 */
export function validateEmailEntry(values) {
  return validateEmailEntryIssue(values)?.message ?? "";
}

/**
 * Tenta restaurar uma conta existente a partir de link/código do kit, frase (ADR-032),
 * arquivos `.txt`/`.voxid` ou busca de cofre por e-mail/senha (§6.3.8). Quem usava uma conta sem nome leva os dados dela.
 * @param {{ email?: string, pass?: string, kitText?: string, phraseText?: string, files?: File[] }} opts Dados informados na volta.
 * @returns {Promise<{ ok: boolean, reason?: string, routeId?: string, displayName?: string, noServer?: boolean }>} Resultado.
 */
export function restoreAccountFromInputs(opts = {}) {
  return restoreKeepingData(() => restoreFromInputs(opts));
}

/**
 * A conta tem post ou conversa neste aparelho? Na dúvida, sim: os dados dela não se juntam aos de outra.
 * @param {string} routeId Conta (`vx_…`).
 * @returns {Promise<boolean>}
 */
async function hasOwnContent(routeId) {
  try {
    if ((await localAccount.countOwnPosts(routeId)) > 0) return true;
    const [{ getAllDmMessagesOnDevice }, { DM_OWNER_UNKNOWN }] = await Promise.all([import("./cache-node.js"), import("./cache-node-dm.js")]);
    return (await getAllDmMessagesOnDevice({ strict: true })).some((m) => m.owner === routeId || m.owner === DM_OWNER_UNKNOWN);
  } catch {
    return true;
  }
}

/** Espera antes do aviso, para não cobrir o de boas-vindas. */
const LEFT_BEHIND_DELAY_MS = 6000;

/**
 * Toda volta a uma conta passa por aqui: traz os dados de quem só usava sem nome ou avisa que eles ficaram (se a tela
 * recarregar antes, o aviso sai na abertura).
 * @template T
 * @param {() => Promise<T>} restore Restauração.
 * @returns {Promise<T>} O que a restauração devolveu.
 */
export async function restoreKeepingData(restore) {
  const result = await bringProvisionalData(restore, hasOwnContent);
  warnDataLeftBehindSoon();
  return result;
}

/**
 * Agenda o aviso de que os dados ficaram na conta sem nome.
 * @returns {void}
 */
export function warnDataLeftBehindSoon() {
  setTimeout(warnDataLeftBehind, LEFT_BEHIND_DELAY_MS)?.unref?.();
}

/**
 * Diz, uma vez, que os contatos e salvos da conta sem nome não vieram e onde estão.
 * @returns {void}
 */
export function warnDataLeftBehind() {
  const left = takeLeftBehind();
  if (!left) return;
  const where = left === "listed" ? "Continuam nela: abra o Perfil, em Sobre, para trocar de conta." : "Continuam guardados neste aparelho e aparecem se você entrar de novo nela.";
  share.showToast(`Os contatos e salvos da conta sem nome que estava aberta não vieram, porque ela pode ser de outra pessoa. ${where}`);
}

/**
 * Escolhe o caminho da volta pelo que a pessoa informou.
 * @param {{ email?: string, pass?: string, kitText?: string, phraseText?: string, files?: File[] }} opts Dados informados na volta.
 * @returns {Promise<object>} Resultado.
 */
async function restoreFromInputs({ email = "", pass = "", kitText = "", phraseText = "", files = [] }) {
  const directRecord = extractVaultRecordFromEmailKit(kitText || phraseText);
  if (directRecord) {
    if (!pass) return { ok: false, reason: "Digite a Senha Soberana para abrir o link ou código do e-mail." };
    const result = await oauthVault.restoreFromPassphraseVault(pass, { email, directRecord });
    if (result.ok) confirmEmailKitSent(result.routeId);
    return result;
  }
  if (kitText) return { ok: false, reason: "Não achei um link #/sync?b=… ou código VOX1:… válido nesse texto." };
  if (phraseText) return (await import("./identity/index.js")).restoreFromPhrase(phraseText);
  if (files.length) return restoreFromInboxFiles(files, pass, email);
  if (!pass) return { ok: false, reason: "Digite seu e-mail e senha, a frase de recuperação ou cole o código do e-mail." };
  return oauthVault.restoreFromPassphraseVault(pass, { email });
}

/**
 * Restaura de um arquivo de backup ou de kit de acesso.
 * @param {string} text Conteúdo do arquivo
 * @param {string} pass Senha
 * @param {string} email E-mail
 * @returns {Promise<object>} Resultado da restauração.
 */
async function restoreSingleBackupFile(text, pass, email) {
  const kitRecord = extractVaultRecordFromEmailKit(text);
  if (kitRecord) {
    if (!pass) return { ok: false, reason: "Digite a Senha Soberana para abrir o arquivo de acesso." };
    const res = await oauthVault.restoreFromPassphraseVault(pass, { email, directRecord: kitRecord });
    if (res.ok) confirmEmailKitSent(res.routeId);
    return res;
  }
  const { KIND_PLAIN, KIND_WRAPPED, peekBackupKind, importAccountBundle } = await import("./identity/index.js");
  const kind = peekBackupKind(text);
  if (kind !== KIND_PLAIN && kind !== KIND_WRAPPED) return null;
  if (kind === KIND_WRAPPED && !pass) return { ok: false, reason: "Digite a Senha Soberana para abrir o arquivo .voxid." };
  const acc = await importAccountBundle(text, pass, { asFile: true });
  return { ok: true, routeId: acc?.routeId, displayName: localAccount.getDisplayName() };
}

/**
 * Restaura a partir dos arquivos escolhidos da caixa de entrada.
 * @param {File[]} files Arquivos
 * @param {string} pass Senha
 * @param {string} [email=""] E-mail
 * @returns {Promise<object>} Resultado da restauração.
 */
async function restoreFromInboxFiles(files, pass, email = "") {
  const texts = await Promise.all(files.map((f) => f.text()));
  if (texts.length === 1) {
    const single = await restoreSingleBackupFile(texts[0], pass, email);
    if (single) return single;
  }
  if (!pass) return { ok: false, reason: "Digite a Senha Soberana para abrir os backups." };
  const backup = await import("./identity/index.js");
  if (!texts.every(backup.isInboxBackupText)) return { ok: false, reason: "Escolha o arquivo de acesso (.txt/.voxid) ou os backups do e-mail (.txt)." };
  let acc = null;
  for (const text of texts.sort((a, b) => JSON.parse(a).to - JSON.parse(b).to)) acc = await backup.restoreInboxBackup(text, pass);
  return { ok: true, routeId: acc?.routeId, displayName: localAccount.getDisplayName() };
}
