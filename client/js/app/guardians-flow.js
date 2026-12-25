/**
 * @file Guardiões, partes 3b e 3d — transporte: dividir e mandar os pedaços, receber pedaço, recibo e revogação,
 * parar de guardar, trocar (divisão nova revoga a anterior) e tirar todos os guardiões. Tudo vai assinado e dentro de envelope de DM, pelo caminho da DM (WebRTC → caixa postal → caixa de
 * saída). Spec: `docs/specs/guardioes-v0.md` §4–§6, §8 e §12.
 *
 * @module app/guardians-flow
 * @see client/js/guardians.js
 */

import * as guardians from "../identity/index.js";
import { clearAccountExit, markAccountExit } from "../identity/index.js";

/**
 * Carrega as dependências reais do fluxo de guardiões.
 *
 * @returns {Promise<object>}
 */
async function defaultDeps() {
  const [gql, localAccount, wire, phrase, contacts, social, notice, share] = await Promise.all([
    import("../graphql.js"), import("../identity/index.js"),
    import("./dm-wire.js"), import("../identity/index.js"), import("../contacts.js"), import("../social.js"),
    import("../contact-notify.js"), import("../share.js"),
  ]);
  return {
    getMe: () => localAccount.getRouteId(),
    getOwnerName: () => localAccount.getDisplayName() || localAccount.getProfileEnrichment()?.displayName || "",
    getDmPub: (addr) => gql.resolveDmPub(addr, { requireProof: true }),
    sign: (body) => localAccount.signPayload(body),
    verify: (signed) => localAccount.verifyPayload(signed),
    seal: async (pub, text, meta) => (await import("./dm-seal.js")).sealDm(pub, text, meta),
    dispatch: (addr, env) => wire.dispatchSealedEnvelope(addr, env),
    openSecret: (pass) => phrase.openRecoverySecret(pass),
    follows: (id) => contacts.hasContact(id) || social.isWatching(id),
    addedMe: (id) => notice.hasAddedYou(id),
    alert: (text) => share.showToast(text),
  };
}

/**
 * Assina e envia uma mensagem de guardiões; sem chave do destino, devolve `no-key`.
 *
 * @param {object} d Dependências.
 * @param {string} me Rota de quem envia.
 * @param {string} to Rota do destino.
 * @param {object} body Corpo ainda sem assinatura.
 * @param {string|null} [pub=null] Chave pública já conhecida.
 * @returns {Promise<string>}
 */
async function sendSigned(d, me, to, body, pub = null) {
  const key = pub || (await d.getDmPub(to).catch(() => null));
  if (!key) return "no-key";
  const signed = await d.sign(body);
  const envelope = await d.seal(key, guardians.serializeGuardianDm(signed), { from: me, to });
  return d.dispatch(to, envelope);
}

/**
 * Revoga junto aos guardiões a divisão anterior; falhas de envio são ignoradas.
 *
 * @param {object} d Dependências.
 * @param {string} me Rota de quem envia.
 * @param {object|null} previous Divisão anterior.
 */
async function revokePrevious(d, me, previous) {
  if (!previous) return;
  for (const g of previous.guardians) {
    await sendSigned(d, me, g.routeId, guardians.buildRevokeBody({ to: g.routeId, splitId: previous.splitId })).catch(() => {});
  }
}

/**
 * Laço mútuo (spec §12.2): eu sigo ou tenho nos contatos, e a pessoa avisou que me adicionou.
 * @param {string[]} routeIds candidatos
 * @param {object|null} [deps]
 * @returns {Promise<string[]>}
 */
export async function filterMutualTies(routeIds, deps = null) {
  const d = deps || (await defaultDeps());
  const me = await Promise.resolve(d.getMe()).catch(() => "");
  return [...new Set(routeIds)].filter((id) => id && id !== me && d.follows(id) && d.addedMe(id));
}

/**
 * Divide o segredo da conta ativa e manda um pedaço para cada guardião; revoga a divisão anterior.
 * @param {{ guardians: string[], m: number, passphrase?: string }} opts
 * @param {object|null} [deps]
 * @returns {Promise<{ ok: boolean, reason?: string, missing?: string[], splitId?: string, results?: string[] }>}
 *   `reason: "storage-full"`: o navegador não tem espaço para anotar a divisão; nenhum pedaço sai e a anterior segue
 *   valendo. A divisão é anotada antes do envio para que nenhum recibo rápido se perca.
 * @throws {Error} se algum envio falhar; os outros saem e a anterior é revogada mesmo assim, e a tela mostra quem confirmou
 */
export async function sendGuardianShares({ guardians: chosen, m, passphrase = "" }, deps = null) {
  const d = deps || (await defaultDeps());
  const me = await d.getMe();
  if ((await filterMutualTies(chosen, d)).length !== chosen.length) return { ok: false, reason: "not-mutual" };
  const pubs = await Promise.all(chosen.map((id) => d.getDmPub(id).catch(() => null)));
  const missing = chosen.filter((_, i) => !pubs[i]);
  if (missing.length) return { ok: false, reason: "no-key", missing };
  const { secret, kind } = await d.openSecret(passphrase);
  const now = guardians.nextSplitTime(me);
  const split = guardians.buildShareBodies({ secret, kind, ownerName: d.getOwnerName(), guardians: chosen, m, now });
  secret.fill(0);
  const previous = guardians.getOwnerSplit(me);
  if (!guardians.recordOwnerSplit(me, split, now)) return { ok: false, reason: "storage-full", splitId: split.splitId };
  clearAccountExit("guardioes", me);
  const results = [];
  let failure = null;
  for (const [i, item] of split.bodies.entries()) {
    results.push(await sendSigned(d, me, item.to, item.body, pubs[i]).catch((err) => { failure ||= err; return "failed"; }));
  }
  await revokePrevious(d, me, previous);
  if (failure) throw failure;
  return { ok: true, splitId: split.splitId, results };
}

/**
 * Tira todos os guardiões (spec §8): esquece a divisão, tira a saída `guardioes` e manda a revogação assinada para
 * cada guardião. A saída cai antes do envio, então guardião offline não mantém a conta marcada como protegida.
 * @param {object|null} [deps]
 * @returns {Promise<boolean>} se havia divisão
 */
export async function removeAllGuardians(deps = null) {
  const d = deps || (await defaultDeps());
  const me = await d.getMe();
  const current = guardians.getOwnerSplit(me);
  if (!current) return false;
  guardians.clearOwnerSplit(me);
  clearAccountExit("guardioes", me);
  await revokePrevious(d, me, current);
  return true;
}

/**
 * Trata um pedaço recebido: guarda, confirma ao dono e avisa a pessoa. O recusado (antigo ou revogado) não gera recibo.
 *
 * @param {object} d Dependências.
 * @param {string} me Rota de quem recebe.
 * @param {object} p Pedaço recebido.
 */
async function onShare(d, me, p) {
  if (!guardians.isWellFormedShare(p) || !d.follows(p.author)) return;
  if (!(await guardians.storeHeldShare(p, me))) return;
  await sendSigned(d, me, p.author, guardians.buildReceiptBody({ owner: p.author, splitId: p.splitId, x: p.x })).catch(() => {});
  d.alert(`${p.ownerName || "Uma pessoa"} escolheu você para guardar a volta da conta. Sozinho, o seu pedaço não abre nada.`);
}

/**
 * Trata o recibo de um guardião e marca ou limpa a saída soberana conforme o quórum.
 *
 * @param {string} me Rota do dono.
 * @param {object} p Recibo recebido.
 */
function onReceipt(me, p) {
  if (!guardians.applyReceipt(me, p)) return;
  const { confirmed, m } = guardians.countConfirmed(me);
  if (confirmed >= m) markAccountExit("guardioes", me);
  else clearAccountExit("guardioes", me);
}

/**
 * Trata uma mensagem de guardião decifrada. Devolve true se o texto era uma (válida ou não), para não virar
 * mensagem no fio.
 * @param {{ from?: string }} env envelope recebido
 * @param {string} rawText texto decifrado
 * @param {object|null} [deps]
 * @returns {Promise<boolean>}
 */
export async function receiveGuardianDm(env, rawText, deps = null) {
  const p = guardians.parseGuardianDm(rawText);
  if (!p) return false;
  if (env?.from && env.from !== p.author) return true;
  const d = deps || (await defaultDeps());
  const me = await Promise.resolve(d.getMe()).catch(() => "");
  if (!me || p.to !== me || p.author === me) return true;
  if (!(await Promise.resolve(d.verify(p)).catch(() => false))) return true;
  if (p.type === guardians.SHARE_TYPE) await onShare(d, me, p);
  else if (p.type === guardians.RECEIPT_TYPE) onReceipt(me, p);
  else await guardians.dropHeldShare(p.author, p.splitId, { me, remember: Boolean(d.follows(p.author)) });
  return true;
}

/**
 * Para de guardar o pedaço de uma dona e avisa ela (o recibo vira "soltou").
 * @param {string} owner
 * @param {object|null} [deps]
 * @returns {Promise<boolean>} se havia pedaço
 */
export async function stopGuarding(owner, deps = null) {
  const d = deps || (await defaultDeps());
  const me = await d.getMe();
  const dropped = await guardians.dropHeldShare(owner, "", { me });
  if (!dropped) return false;
  const body = guardians.buildReceiptBody({ owner, splitId: dropped.splitId, x: dropped.x, released: true });
  await sendSigned(d, me, owner, body).catch(() => {});
  return true;
}
