/**
 * @file Guardiões, partes 3b e 3d — transporte: dividir e mandar os pedaços, receber pedaço, recibo e revogação,
 * parar de guardar, trocar (a divisão nova revoga a anterior conforme os guardiões confirmam) e tirar todos os guardiões. Tudo vai assinado e dentro de envelope de DM, pelo caminho da DM (WebRTC → caixa postal → caixa de
 * saída). Spec: `docs/specs/guardioes-v0.md` §4–§6, §8 e §12.
 *
 * @module app/guardians-flow
 * @see client/js/guardians.js
 */

import * as guardians from "../identity/index.js";
import { clearAccountExit, markAccountExit } from "../identity/index.js";
import { isUserBlocked } from "../moderation.js";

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
 * Manda à dona o recibo do que esta conta guarda (ou soltou), com as outras divisões que conhece.
 *
 * @param {object} d Dependências.
 * @param {string} me Rota de quem guarda.
 * @param {{ owner: string, splitId: string, x: number, released?: boolean }} what Pedaço do recibo.
 * @param {{ now: number, others: string[] }} [facts] De `nextReceipt`, se já foi pedido.
 * @returns {Promise<string>} O resultado do envio; `failed` se ele falhou.
 */
async function sendReceipt(d, me, what, facts = null) {
  const { now, others } = facts || (await guardians.nextReceipt(what.owner, me));
  return sendSigned(d, me, what.owner, guardians.buildReceiptBody({ ...what, now, others })).catch(() => "failed");
}

/**
 * Manda as revogações que já podem sair. A que falhar fica na lista e volta a ser tentada a cada recibo e ao abrir a tela.
 *
 * @param {object} d Dependências.
 * @param {string} me Rota de quem envia.
 */
async function sendDueRevocations(d, me) {
  for (const pair of guardians.dueRevocations(me)) {
    const stillDue = guardians.dueRevocations(me).some((p) => p.to === pair.to && p.splitId === pair.splitId);
    if (!stillDue) continue;
    const status = await sendSigned(d, me, pair.to, guardians.buildRevokeBody(pair)).catch(() => "failed");
    if (status !== "failed" && status !== "no-key") guardians.markRevocationSent(me, pair);
  }
}

/**
 * Tenta de novo as revogações que ainda não saíram.
 * @param {object|null} [deps]
 * @returns {Promise<void>}
 */
export async function retryRevocations(deps = null) {
  const d = deps || (await defaultDeps());
  await sendDueRevocations(d, await d.getMe());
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
 * Divide o segredo da conta ativa e manda um pedaço para cada guardião. A divisão anterior só é revogada depois,
 * conforme os recibos chegam (`onReceipt`): até lá, cada guardião fica com o pedaço antigo ou com o novo.
 * @param {{ guardians: string[], m: number, passphrase?: string }} opts
 * @param {object|null} [deps]
 * @returns {Promise<{ ok: boolean, reason?: string, missing?: string[], splitId?: string, results?: string[] }>}
 *   `reason: "storage-full"`: o navegador não tem espaço para anotar a divisão; nenhum pedaço sai e a anterior segue
 *   valendo. A divisão é anotada antes do envio para que nenhum recibo rápido se perca. `reason: "partial"`: algum envio falhou; os
 *   outros saíram, e quem não recebeu segue com o pedaço anterior.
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
  if (!guardians.recordOwnerSplit(me, split, now)) return { ok: false, reason: "storage-full", splitId: split.splitId };
  clearAccountExit("guardioes", me);
  const results = [];
  for (const [i, item] of split.bodies.entries()) {
    results.push(await sendSigned(d, me, item.to, item.body, pubs[i]).catch(() => "failed"));
  }
  const outcome = { splitId: split.splitId, results };
  return results.includes("failed") ? { ok: false, reason: "partial", ...outcome } : { ok: true, ...outcome };
}

/**
 * Tira todos os guardiões (spec §8): esquece a divisão, tira a saída `guardioes` e manda a revogação assinada para
 * cada guardião, também das divisões anteriores que algum ainda possa guardar. A saída cai antes do envio, então guardião offline não
 * mantém a conta marcada como protegida.
 * @param {object|null} [deps]
 * @returns {Promise<boolean>} se havia divisão
 */
export async function removeAllGuardians(deps = null) {
  const d = deps || (await defaultDeps());
  const me = await d.getMe();
  if (!guardians.getOwnerSplit(me)) return false;
  guardians.clearOwnerSplit(me);
  clearAccountExit("guardioes", me);
  await sendDueRevocations(d, me);
  return true;
}

/**
 * Trata um pedaço recebido: guarda, confirma ao dono e avisa a pessoa. Se recusou (antigo, revogado ou data absurda) e guarda outro,
 * o recibo diz qual: é assim que a dona sabe que a troca não valeu aqui.
 *
 * @param {object} d Dependências.
 * @param {string} me Rota de quem recebe.
 * @param {object} p Pedaço recebido.
 */
async function onShare(d, me, p) {
  if (!guardians.isWellFormedShare(p) || !d.follows(p.author)) return;
  const stored = await guardians.storeHeldShare(p, me);
  const kept = stored ? p : (await guardians.listHeldBy(me)).find((e) => e.owner === p.author);
  if (!kept) return;
  await sendReceipt(d, me, { owner: p.author, splitId: kept.splitId, x: kept.x });
  if (!stored) return;
  // Bloquear não desfaz a volta da conta de ninguém: o pedaço é guardado e confirmado, só o aviso com o nome dela não aparece.
  if (isUserBlocked(p.author, me)) return;
  d.alert(`${p.ownerName || "Uma pessoa"} escolheu você para guardar a volta da conta. Sozinho, o seu pedaço não abre nada.`);
}

/**
 * Trata a revogação de uma divisão. Se ela esvaziou o guardião, ele avisa que soltou; se o pedaço ficou porque ele conhece outra divisão
 * viva, diz qual: sem isso a dona mostraria um estado que não existe.
 *
 * @param {object} d Dependências.
 * @param {string} me Rota de quem guarda.
 * @param {object} p Revogação recebida.
 */
async function onRevoke(d, me, p) {
  const owner = p.author;
  const dropped = await guardians.dropHeldShare(owner, p.splitId, { me, remember: Boolean(d.follows(owner)) });
  if (dropped) return sendReceipt(d, me, { owner, ...dropped, released: true });
  const kept = (await guardians.listHeldBy(me)).find((e) => e.owner === owner && e.splitId === p.splitId);
  if (!kept) return;
  const facts = await guardians.nextReceipt(owner, me);
  if (facts.revoked.includes(p.splitId)) await sendReceipt(d, me, { owner, splitId: kept.splitId, x: kept.x }, facts);
}

/**
 * Trata o recibo de um guardião: marca ou limpa a saída soberana conforme o quórum e manda as revogações que já podem sair.
 *
 * @param {object} d Dependências.
 * @param {string} me Rota do dono.
 * @param {object} p Recibo recebido.
 */
async function onReceipt(d, me, p) {
  if (guardians.applyReceipt(me, p)) {
    const { confirmed, m } = guardians.countConfirmed(me);
    if (confirmed >= m) markAccountExit("guardioes", me);
    else clearAccountExit("guardioes", me);
  }
  await sendDueRevocations(d, me);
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
  else if (p.type === guardians.RECEIPT_TYPE) await onReceipt(d, me, p);
  else await onRevoke(d, me, p);
  return true;
}

/**
 * Para de guardar o pedaço de uma dona e avisa ela (o recibo vira "soltou").
 * @param {string} owner
 * @param {object|null} [deps]
 * @returns {Promise<{ stopped: boolean, notice: string }>} `stopped`: o pedaço não está mais aqui; `notice`: o resultado do envio do
 *   aviso, como em `dispatchSealedEnvelope`, ou `no-key`; vazio se nada saiu
 */
export async function stopGuarding(owner, deps = null) {
  const d = deps || (await defaultDeps());
  const me = await d.getMe();
  const dropped = await guardians.dropHeldShare(owner, "", { me });
  if (!dropped) return { stopped: !(await guardians.listHeldBy(me)).some((e) => e.owner === owner), notice: "" };
  return { stopped: true, notice: await sendReceipt(d, me, { owner, ...dropped, released: true }) };
}
