/**
 * @file PM-69 — denúncia por DM: envio assinado (quem denuncia) e arquivamento automático
 * com salvaguardas (aparelho de quem modera). Regras em ADR-020 §2.1; lógica pura em `report-review.js`.
 */

import * as review from "../report-review.js";
import { fetchModActions, isModerator } from "../moderation.js";
import { authorOfPost } from "../report.js";
import { normalizeContextCard } from "../dm-messenger.js";

/**
 * Carrega as dependências reais do envio da denúncia.
 *
 * @returns {Promise<object>}
 */
async function defaultSendDeps() {
  const [gql, cacheNode, localAccount, wire] = await Promise.all([
    import("../graphql.js"),
    import("../cache-node.js"), import("../identity/index.js"), import("./dm-wire.js"),
  ]);
  return {
    getDmPub: (addr) => gql.resolveDmPub(addr),
    sign: (body) => localAccount.signPayload(body),
    seal: async (pub, text, meta) => (await import("./dm-seal.js")).sealDm(pub, text, meta),
    dispatch: (addr, envelope) => wire.dispatchSealedEnvelope(addr, envelope),
    saveDm: (msg) => cacheNode.saveDmMessage(msg),
  };
}

/**
 * Manda a denúncia assinada à moderação e guarda a mensagem no fio de quem denunciou.
 *
 * @param {string} user Rota de quem denuncia.
 * @param {string} moderator Rota do moderador destinatário.
 * @param {object} rec Registro da denúncia (`buildReport`).
 * @param {object|null} [deps=null] Dependências injetáveis; `null` usa as reais.
 * @returns {Promise<string>} Estado da entrega: `delivered`, `queued-relay`, `pending-retry` ou `no-key`.
 */
export async function sendReportToModerator(user, moderator, rec, deps = null) {
  const d = deps || (await defaultSendDeps());
  const pub = await d.getDmPub(moderator).catch(() => null);
  if (!pub) return "no-key";
  const signed = await d.sign(review.buildSignedReportBody(rec));
  const msg = review.buildReportDmMessage(rec);
  const envelope = await d.seal(pub, review.serializeReportDm(signed, msg), { from: user, to: moderator });
  const status = await d.dispatch(moderator, envelope);
  await d.saveDm({
    id: envelope.id,
    peerAddress: moderator,
    from: user,
    to: moderator,
    text: msg.text,
    contextCard: normalizeContextCard(msg.contextCard),
    ts: envelope.ts,
    status,
  });
  return status;
}

/**
 * Põe no aviso o botão que abre a publicação denunciada.
 *
 * @param {HTMLElement|undefined} toast Aviso na tela; nada quando não há tela.
 * @param {object} kase Caso de revisão.
 */
function addPostLink(toast, kase) {
  if (!toast?.appendChild) return;
  const btn = document.createElement("button");
  btn.type = "button";
  btn.textContent = "Ver publicação";
  btn.addEventListener("click", () => {
    location.hash = `#/t/${encodeURIComponent(kase.postId)}?c=${encodeURIComponent(kase.communityId)}`;
  });
  toast.appendChild(btn);
}

/**
 * Carrega as dependências reais do recebimento da denúncia.
 *
 * @returns {Promise<object>}
 */
async function defaultReceiveDeps() {
  const [community, cacheNode, localAccount, context, share] = await Promise.all([
    import("./screens-community.js"), import("../cache-node.js"), import("../identity/index.js"),
    import("./context.js"), import("../share.js"),
  ]);
  return {
    verify: (signed) => localAccount.verifyPayload(signed),
    /** As duas identidades do próprio aparelho: a ativa (carteira, se houver) e a conta local que assina. */
    getSelves: async () => [await context.getActiveUser().catch(() => ""), await localAccount.getRouteId().catch(() => "")],
    getCommunity: (id) => community.resolveCommunityMetadata(id),
    getPost: (id) => cacheNode.getLocalPost(id),
    getModActions: (id) => fetchModActions(id),
    checkMembership: (id, who, meta) => community.checkCommunityMembership(id, who, meta),
    dispatchModAction: (id, action, target, opts) => community.dispatchCommunityModAction(id, action, target, opts),
    notify: (kase, quiet) => addPostLink(share.showToast(describeReceivedCase(kase, quiet)), kase),
    notifyNatural: (signed, ctx) => notifyNaturalTargetSide(signed, ctx),
    storage: globalThis.localStorage,
    now: () => Date.now(),
  };
}

/**
 * Texto curto para quem modera, ao receber uma denúncia.
 *
 * @param {object} kase Caso de revisão com `status` e `why`.
 * @param {boolean} [quiet=false] Veio de conta bloqueada: não há conversa para onde mandar.
 * @returns {string} Mensagem para toast.
 */
export function describeReceivedCase(kase, quiet = false) {
  if (kase.status === "pending" && kase.why === "ok") {
    return `Denúncia recebida: a publicação foi arquivada para todos até você revisar (${review.describeDeadline(kase.receivedAt, kase.receivedAt)}).`;
  }
  const why = review.describeSkip(kase.why);
  return `Denúncia recebida e não arquivou sozinha${why ? `: ${why}` : ""}.${quiet ? "" : " Revise pela conversa."}`;
}

/**
 * Monta o contexto da denúncia para quem modera; sem moderação devolve null, e com a comunidade ainda não carregada, `"waiting"`.
 *
 * @param {object} signed Denúncia assinada.
 * @param {object} d Dependências.
 * @returns {Promise<object|"waiting"|null>}
 */
async function loadReportContext(signed, d) {
  const meta = await d.getCommunity(signed.communityId).catch(() => null);
  if (!meta || meta.unknown) return "waiting";
  const selves = await d.getSelves().catch(() => []);
  const self = selves.find((s) => isModerator(s, meta?.owner, meta?.moderators));
  if (!self) return null;
  const post = await d.getPost(signed.postId).catch(() => null);
  const target = authorOfPost(post);
  const { settleCases } = await import("./report-review-flow.js");
  const actions = await d.getModActions?.(signed.communityId).catch(() => null);
  const context = {
    isMember: Boolean(await d.checkMembership(signed.communityId, signed.author, meta).catch(() => false)),
    targetIsModerator: Boolean(target) && isModerator(target, meta.owner, meta.moderators),
    self,
    target,
    own: Boolean(target) && selves.some((s) => isModerator(s, target)),
  };
  const now = settleOpenCases(signed, { settleCases, actions, meta, post, viewer: self }, d);
  return { ...context, ...now };
}

/**
 * Acerta os casos abertos da comunidade com as ações de moderação, antes de decidir a denúncia nova: um caso já devolvido em
 * outro aparelho não pode contar como pendente. Sem as ações, nada muda.
 */
function settleOpenCases({ communityId, postId }, { settleCases, actions, meta, post, viewer }, d) {
  if (!actions) return {};
  const settle = (p) => settleCases({ communityId, post: p, actions, meta, viewer }, { storage: d.storage, now: d.now() });
  for (const id of new Set(review.openCasesForCommunity(communityId, d.storage).map((c) => c.postId))) settle({ id });
  const { hidden, inReview } = settle(post || { id: postId });
  return { hidden, inReview };
}

/**
 * PM-83: o aviso a N1 (moderador natural de quem foi denunciado) sai deste aparelho, da moderação,
 * para que N1 nunca saiba quem denunciou. Só com a flag de laboratório.
 */
async function notifyNaturalTargetSide(signed, { self, target }) {
  try {
    const { naturalModLabOn } = await import("./natural-mod-flow.js");
    if (!target || !naturalModLabOn()) return;
    const { sendCaseNotice } = await import("./natural-case-flow.js");
    const rec = { id: signed.reportId, postId: signed.postId, communityId: signed.communityId, reason: signed.reason };
    await sendCaseNotice(self, rec, { side: "target", target, reporter: signed.author });
  } catch {}
}

/**
 * Confere assinatura e salvaguardas, abre o caso e, se passar, publica `review-hide` na malha (gossip) e na memória central,
 * sem gravar no Arweave (ADR-019). Outra denúncia da mesma pessoa sobre a mesma publicação só avisa de novo se arquivar, e quem já
 * tem casos manuais demais não abre outro. Publicação que a moderação já ocultou não volta à revisão.
 *
 * @param {object} signed Corpo assinado da denúncia.
 * @param {object} d Dependências.
 * @param {boolean} quiet Veio de conta bloqueada.
 * @returns {Promise<object|"waiting"|null>} Caso criado, `"waiting"` se a comunidade não carregou, `null` quando ignorado.
 */
async function openReportCase(signed, d, quiet) {
  if (!(await review.verifySignedReport(signed, { verify: d.verify, now: d.now() }))) return null;
  const ctx = await loadReportContext(signed, d);
  const cases = review.listCases(d.storage);
  if (cases.some((c) => c.reportId === signed.reportId)) return null;
  if (!ctx || ctx === "waiting") return ctx;
  const { self, target, own, hidden, ...safeguards } = ctx;
  if (hidden) return null;
  const decision = review.decideAutoArchive({ cases, reportId: signed.reportId, postId: signed.postId, reporter: signed.author, communityId: signed.communityId, ...safeguards });
  const kase = { ...review.buildCase(signed, decision, d.now()), ...(own ? { own } : {}), ...(quiet || !ctx.isMember ? { weak: true } : {}) };
  if (review.isOverManualLimit(cases, kase)) return null;
  review.addCase(kase, d.storage);
  if (decision.archive) {
    await d.dispatchModAction(signed.communityId, review.REVIEW_HIDE_ACTION, signed.postId, { upload: false });
  }
  if (!own && (decision.archive || !review.isRepeatedPlea(cases, kase))) d.notify(kase, quiet);
  if (d.notifyNatural) void d.notifyNatural(signed, { self, target });
  return kase;
}

/**
 * Aparelho de quem modera: recebe a denúncia. Se a comunidade ainda não carregou aqui, ela espera ({@link retryHeldReports}).
 *
 * @param {object} env Metadados da DM recebida.
 * @param {object} signed Corpo assinado da denúncia.
 * @param {object|null} [deps=null] Dependências injetáveis; `null` usa as reais.
 * @param {{quiet?: boolean}} [opts] `quiet`: veio de conta bloqueada; o caso vale, e o aviso não manda à conversa.
 * @returns {Promise<object|null>} Caso criado ou `null` quando ignorado ou em espera.
 */
export async function receiveReportDm(env, signed, deps = null, { quiet = false } = {}) {
  const d = deps || (await defaultReceiveDeps());
  const kase = await openReportCase(signed, d, quiet);
  if (kase !== "waiting") return kase;
  review.holdReport({ signed, to: env.to, quiet }, d.storage, d.now());
  return null;
}

let retrying = false;

/**
 * Avalia de novo as denúncias que esperavam a comunidade carregar. Só sai da espera a que foi avaliada.
 *
 * @param {string} user Conta que as recebeu, agora ativa.
 * @returns {Promise<void>}
 */
export async function retryHeldReports(user) {
  if (retrying) return;
  retrying = true;
  try {
    const d = await defaultReceiveDeps();
    for (const held of review.heldReportsFor(user)) {
      if ((await openReportCase(held.signed, d, held.quiet)) !== "waiting") review.dropHeldReports(user, held.signed.reportId);
    }
  } finally {
    retrying = false;
  }
}
