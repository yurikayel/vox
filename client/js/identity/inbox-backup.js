/**
 * @file Backup semanal e mensal no e-mail da própria pessoa, sem servidor. A Senha cifra num envelope do cofre v2
 * as chaves e a metade secreta de um par de backup; o conteúdo vai cifrado para a metade pública. Ver IDENTITY.md.
 */

import * as cacheNode from "../cache-node.js";
import * as contacts from "../contacts.js";
import * as cryptoDm from "../crypto-dm.js";
import { sanitizeStoredDm } from "../dm-messenger.js";
import { exportAccountBundle, importAccountBundle } from "./account-backup.js";
import { unwrapBackup } from "./account-backup-wrap.js";
import * as localAccount from "./local-account.js";
import { decryptVaultRecord, encryptVaultV2 } from "../vault/envelope.js";
import * as accountExit from "./account-exit.js";
import { readStoredRecord, writeStoredJson } from "./keystore.js";
import { getLocalIdentityMeta, setLocalIdentityMeta } from "../profile-identity-meta.js";
import { mergeFollowedCommunities, mergeLocalLists } from "../shared/device-merge.js";

/** Marca do arquivo de backup do e-mail. */
export const INBOX_BACKUP_TYPE = "vox-inbox-backup";
/** Chave de armazenamento local de comunidades seguidas (PM-13). */
export const FOLLOWED_COMMUNITIES_KEY = "vox-followed-communities-v1";
/** Chave de armazenamento local de listas locais (PM-13). */
export const LOCAL_LISTS_KEY = "vox-local-lists-v1";
const STATE_PREFIX = "vox-inbox-backup-v1:";
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Chave do estado do backup da caixa de entrada para a conta atual.
 *
 * @returns {string}
 */
const stateKey = () => STATE_PREFIX + (localAccount.getCachedRouteIdSync() || "");

/**
 * Lê o estado guardado do backup da caixa de entrada.
 *
 * @returns {object|null}
 */
function readState() {
  return readStoredRecord(stateKey(), null);
}

/**
 * Grava o estado do backup da caixa de entrada.
 *
 * @param {object} next
 */
function writeState(next) {
  localStorage.setItem(stateKey(), JSON.stringify(next));
}

/**
 * Lê uma lista JSON do `localStorage`, devolvendo array vazio se ausente ou inválida.
 * @param {string} key Chave no `localStorage`.
 * @returns {unknown[]} Lista lida.
 */
function readStoredList(key) {
  try {
    const raw = localStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/**
 * Lê e normaliza as comunidades seguidas (incluindo tombstones) armazenadas no aparelho.
 * @returns {object[]} Registros normalizados de comunidades seguidas.
 */
export function readFollowedCommunities() {
  return mergeFollowedCommunities(readStoredList(FOLLOWED_COMMUNITIES_KEY), []);
}

/**
 * Mescla comunidades seguidas remotas com as locais de forma determinística e persiste o resultado.
 * @param {Iterable<object|string>|null|undefined} remoteList Registros remotos de comunidades seguidas.
 * @returns {object[]} Lista convergida de comunidades seguidas (incluindo tombstones).
 */
export function mergeStoredFollowedCommunities(remoteList) {
  const merged = mergeFollowedCommunities(readStoredList(FOLLOWED_COMMUNITIES_KEY), remoteList);
  writeStoredJson(FOLLOWED_COMMUNITIES_KEY, merged);
  return merged;
}

/**
 * Lê e normaliza as listas locais (incluindo tombstones) armazenadas no aparelho.
 * @returns {object[]} Registros normalizados de listas locais.
 */
export function readLocalLists() {
  return mergeLocalLists(readStoredList(LOCAL_LISTS_KEY), []);
}

/**
 * Mescla listas locais remotas com as locais de forma determinística e persiste o resultado.
 * @param {Iterable<object>|null|undefined} remoteLists Registros remotos de listas locais.
 * @returns {object[]} Listas locais convergidas (incluindo tombstones).
 */
export function mergeStoredLocalLists(remoteLists) {
  const merged = mergeLocalLists(readStoredList(LOCAL_LISTS_KEY), remoteLists);
  writeStoredJson(LOCAL_LISTS_KEY, merged);
  return merged;
}

/**
 * Índice contínuo de mês (ano×12+mês) de um instante em ms.
 *
 * @param {number} ms
 * @returns {number}
 */
const monthOf = (ms) => {
  const d = new Date(ms);
  return d.getFullYear() * 12 + d.getMonth();
};

/**
 * Estado dos backups da conta ativa.
 * @returns {{ready: boolean, weekly: boolean, monthly: boolean, lastWeekly: number, lastMonthly: number}}
 */
export function getInboxBackupSettings() {
  const s = readState() || {};
  return {
    ready: Boolean(s.backupPub),
    weekly: s.weekly !== false,
    monthly: s.monthly !== false,
    lastWeekly: s.lastWeekly || 0,
    lastMonthly: s.lastMonthly || 0,
  };
}

/**
 * Liga ou desliga o semanal e o mensal.
 * @param {{weekly?: boolean, monthly?: boolean}} cadence O que muda.
 */
export function setInboxBackupCadence({ weekly, monthly } = {}) {
  const s = readState();
  if (!s) return;
  if (typeof weekly === "boolean") s.weekly = weekly;
  if (typeof monthly === "boolean") s.monthly = monthly;
  writeState(s);
}

/**
 * Liga os backups; única vez em que a Senha é pedida (e, como todo backup com senha, trava as chaves, PM-93).
 * @param {string} passphrase Senha Soberana (12+ caracteres).
 */
export async function enableInboxBackup(passphrase) {
  const secret = String(passphrase || "").trim();
  if (secret.length < 12) throw new Error("A Senha Soberana precisa ter 12 caracteres ou mais.");
  const account = await unwrapBackup(JSON.parse(await exportAccountBundle(secret)), secret);
  const pair = await cryptoDm.generateDmKeypair();
  const secrets = await encryptVaultV2({ account, privateJwk: pair.privateJwk }, secret);
  const now = Date.now();
  writeState({ ...readState(), secrets, backupPub: pair.publicJwk, lastWeekly: now, lastMonthly: now });
}

/**
 * Vencidos: o mensal no primeiro uso de um mês novo, o semanal 7 dias depois do último.
 * @param {number} [now] Agora, em ms.
 * @returns {Array<"semana"|"mes">} Períodos a enviar.
 */
export function dueInboxBackups(now = Date.now()) {
  const s = readState();
  if (!s?.backupPub) return [];
  const due = [];
  if (s.monthly !== false && monthOf(now) !== monthOf(s.lastMonthly || 0)) due.push("mes");
  if (s.weekly !== false && now - (s.lastWeekly || 0) >= WEEK_MS) due.push("semana");
  return due;
}

/**
 * `own-posts.js` importa `identity/index.js`, que importa este módulo: carga adiada quebra o ciclo estático.
 * @returns {Promise<typeof import("../own-posts.js")>}
 */
function loadOwnPosts() {
  return import("../own-posts.js");
}

/**
 * Reúne o conteúdo próprio (posts, contatos, perfil) do período `[from, to]`.
 *
 * @param {number} from
 * @param {number} to
 * @returns {Promise<object>}
 */
async function collectContent(from, to) {
  const me = localAccount.getCachedRouteIdSync();
  // Post editado ou apagado no período entra (versão atual ou lápide).
  /**
   * Diz se o registro foi criado ou editado dentro do período.
   *
   * @param {object} r
   * @returns {boolean}
   */
  const inRange = (r) => Math.max(r.ts || 0, r.editedAt || 0) >= from && (r.ts || 0) <= to;
  /**
   * Diz se o registro é da conta atual e está no período.
   *
   * @param {object} r
   * @returns {boolean}
   */
  const mine = (r) => (r.author || r.owner) === me && inRange(r);
  // PM-72: forma assinada e mídia à parte, para o post voltar conferido e seguir valendo na rede.
  const postEntries = await (await loadOwnPosts()).collectOwnPostEntries(me, { filter: inRange });
  const tombstones = (await cacheNode.getAllTombstones()).filter(mine);
  // `getAllDmMessages` já lê só as DMs da conta ativa: o backup de uma conta não leva as conversas de outra do aparelho.
  // `ownerVia` é marca deste aparelho (a carteira readotou a conversa); não viaja no arquivo.
  const dms = (await cacheNode.getAllDmMessages()).filter(inRange).map(({ ownerVia: _via, ...m }) => ({ ...m, mediaDataUrl: "" }));
  const profile = {
    displayName: localAccount.getDisplayName(),
    enrichment: localAccount.getProfileEnrichment(),
    pix: localAccount.getPixKey(),
    identityMeta: getLocalIdentityMeta(me),
  };
  return {
    profile,
    contacts: contacts.exportContactRecords(),
    followedCommunities: readFollowedCommunities(),
    localLists: readLocalLists(),
    postEntries,
    tombstones,
    dms,
  };
}

/**
 * Monta o arquivo: "completo" desde o começo; os outros desde o último envio do mesmo tipo.
 * @param {"semana"|"mes"|"completo"} period Período.
 * @param {number} [now] Agora, em ms.
 * @returns {Promise<{name: string, text: string, to: number}>} Nome do arquivo, conteúdo e fim do período.
 */
export async function buildInboxBackup(period, now = Date.now()) {
  const s = readState();
  if (!s?.backupPub) throw new Error("Ligue os backups em Sua rede primeiro.");
  const from = { semana: s.lastWeekly, mes: s.lastMonthly }[period] || 0;
  const content = await collectContent(from, now);
  const sealed = await cryptoDm.seal(s.backupPub, JSON.stringify(content));
  const file = { type: INBOX_BACKUP_TYPE, v: 1, period, from, to: now, secrets: s.secrets, sealed };
  const day = new Date(now).toISOString().slice(0, 10);
  return { name: `vox-backup-${period}-${day}.txt`, text: JSON.stringify(file), to: now };
}

/**
 * Registra o envio; o próximo do mesmo tipo começa daqui.
 * @param {"semana"|"mes"|"completo"} period Período enviado.
 * @param {number} to Fim do período enviado.
 * @param {"email"|"arquivo"} [via] `email`: envio confirmado; `arquivo`: só baixado (saída de arquivo, não de e-mail).
 */
export function markInboxBackupSent(period, to, via = "email") {
  const s = readState();
  if (!s) return;
  if (period === "semana") s.lastWeekly = to;
  if (period === "mes") s.lastMonthly = to;
  writeState(s);
  accountExit.markAccountExit(via === "arquivo" ? "arquivo" : "email");
}

/**
 * Aplica ao aparelho o perfil vindo do backup.
 *
 * @param {object|undefined} profile
 * @param {string} me
 */
function applyProfile(profile, me) {
  if (profile?.displayName) localAccount.setDisplayName(profile.displayName);
  if (profile?.enrichment) localAccount.setProfileEnrichment(profile.enrichment);
  if (profile?.pix) localAccount.setPixKey(profile.pix);
  if (profile?.identityMeta && me) setLocalIdentityMeta(me, profile.identityMeta);
}

/**
 * Aplica o conteúdo do backup ao aparelho; o que vem de fora passa pelo crivo do fio.
 *
 * @param {object} c
 * @param {string} me
 * @returns {Promise<void>}
 */
async function applyContent(c, me) {
  applyProfile(c.profile, me);
  if (c.contacts) contacts.mergeRemoteContacts(c.contacts);
  if (Array.isArray(c.followedCommunities)) mergeStoredFollowedCommunities(c.followedCommunities);
  if (Array.isArray(c.localLists)) mergeStoredLocalLists(c.localLists);
  // O arquivo vem de fora: cartão, citação e foto da DM passam pelo crivo do fio antes de ir para o aparelho.
  // As DMs do arquivo são da conta que restaura (`me`), mesmo que o arquivo traga um `owner` de outra ou nenhum.
  // A marca `ownerVia` é de quem a gravou neste aparelho; vinda do arquivo, não vale (sairia da conta ao trocar o dono da carteira).
  for (const m of c.dms || []) {
    const { ownerVia: _via, ...clean } = sanitizeStoredDm(m) || {};
    await cacheNode.saveDmMessage({ ...clean, owner: me });
  }
  // PM-72: só volta o post que confere (autor, assinatura, versão, hash da mídia); sem `postEntries`, nada.
  await (await loadOwnPosts()).restoreOwnPostEntries(c.postEntries, me);
  // Backup de antes do PM-72 (posts na forma de tela): volta como voltava.
  for (const p of c.posts || []) await cacheNode.saveLocalPost(p);
  for (const t of c.tombstones || []) await restoreTombstone(t, me);
}

/**
 * Devolve uma lápide do arquivo só se for desta conta e a assinatura conferir; do contrário fica de fora (um arquivo adulterado
 * não apaga post de ninguém).
 *
 * @param {object} t Lápide do arquivo.
 * @param {string} me Rota da conta que restaura.
 * @returns {Promise<void>}
 */
async function restoreTombstone(t, me) {
  if (!t?.id || t.author !== me) return;
  if (!(await localAccount.verifyPayload(t))) return;
  await cacheNode.saveTombstone(t);
}

/**
 * Diz se o texto é um backup da caixa de e-mail.
 * @param {string} text Conteúdo do arquivo.
 * @returns {boolean} True se for.
 */
export function isInboxBackupText(text) {
  return String(text || "").includes(`"type":"${INBOX_BACKUP_TYPE}"`);
}

/**
 * Restaura conta e conteúdo; os backups seguem neste aparelho sem pedir a Senha de novo.
 * @param {string} text Conteúdo do arquivo.
 * @param {string} passphrase Senha Soberana.
 * @returns {Promise<object>} A conta restaurada.
 */
export async function restoreInboxBackup(text, passphrase) {
  const file = JSON.parse(text);
  if (file?.type !== INBOX_BACKUP_TYPE) throw new Error("Este arquivo não é um backup da Vox.");
  const keys = await decryptVaultRecord(file.secrets, passphrase).catch(() => null);
  if (!keys?.privateJwk) throw new Error("Senha Soberana incorreta.");
  const acc = await importAccountBundle(keys.account, passphrase);
  accountExit.markAccountExit("email", acc.routeId);
  await localAccount.lockAfterPasswordBackup(passphrase);
  await applyContent(JSON.parse(await cryptoDm.open(file.sealed, keys.privateJwk)), acc.routeId);
  const { kty, crv, x, y } = keys.privateJwk;
  const now = Date.now();
  writeState({ ...readState(), secrets: file.secrets, backupPub: { kty, crv, x, y }, lastWeekly: now, lastMonthly: now });
  return acc;
}
