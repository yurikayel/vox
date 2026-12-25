/**
 * @file PM-83 lotes B e C: a denúncia também vai, por mensagem cifrada, ao moderador natural de cada lado.
 * - N1 (lado do denunciado) vê o post e o motivo, nunca quem denunciou: o aviso de N1 sai do aparelho da moderação
 *   (que recebe a denúncia pelo PM-69), não de quem denunciou. Com vínculo de padrinho e poder firme
 *   (lote D: até 30 afilhados, menos de 3 reversões), arquiva para todos com a prova do vínculo.
 * - N2 (lado de quem denunciou), ou N1 sem poder firme, manda a concordância à moderação: o post fica em revisão.
 * - Qualquer um pode recusar sem custo: o caso segue com a moderação da comunidade na hora.
 * - Motivo grave (imagem íntima, abuso infantil, violência) não vai ao moderador natural: segue pela moderação
 *   e pelos canais oficiais, sem expor o conteúdo a mais gente.
 */
import * as natural from "../natural-mod.js";
import { escapeHtml } from "../shared/html.js";
import { isModerator } from "../moderation.js";
import { REPORT_REASONS, isGraveReason } from "../report.js";

/** @type {string} Chave de armazenamento local dos casos naturais. */
export const CASES_KEY = "vox-casos-naturais-v1";
const CASES_MAX = 200;

/**
 * Lê a lista de casos guardada; erro ou dado inválido devolve lista vazia.
 *
 * @param {Storage|null} [storage=globalThis.localStorage] Armazenamento.
 * @returns {object[]}
 */
function readCases(storage = globalThis.localStorage) {
  try {
    const list = JSON.parse(storage?.getItem(CASES_KEY) || "[]");
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

/**
 * Grava a lista de casos, mantendo só os mais recentes.
 *
 * @param {object[]} list Casos.
 * @param {Storage|null} [storage=globalThis.localStorage] Armazenamento.
 */
function writeCases(list, storage = globalThis.localStorage) {
  try {
    storage?.setItem(CASES_KEY, JSON.stringify(list.slice(-CASES_MAX)));
  } catch {}
}

/**
 * Lista os casos de moderação natural guardados neste aparelho.
 * @param {Storage} [storage] Armazenamento local opcional.
 * @returns {object[]} Casos armazenados.
 */
export const listCases = (storage) => readCases(storage);

/**
 * Atualiza campos de um caso identificado por caso e lado.
 *
 * @param {string} caseId Caso.
 * @param {string} side Lado da pessoa no caso.
 * @param {object} patch Campos a alterar.
 * @param {Storage|null} storage Armazenamento.
 */
function updateCase(caseId, side, patch, storage) {
  writeCases(readCases(storage).map((c) => (c.caseId === caseId && c.side === side ? { ...c, ...patch } : c)), storage);
}

/**
 * Carrega as dependências reais do envio de mensagens do caso.
 *
 * @returns {Promise<object>}
 */
async function dmDeps() {
  const [gql, cacheNode, wire] = await Promise.all([
    import("../graphql.js"), import("../cache-node.js"), import("./dm-wire.js"),
  ]);
  return {
    getDmPub: (addr) => gql.resolveDmPub(addr),
    seal: async (pub, text, meta) => (await import("./dm-seal.js")).sealDm(pub, text, meta),
    dispatch: (addr, envelope) => wire.dispatchSealedEnvelope(addr, envelope),
    saveDm: (msg) => cacheNode.saveDmMessage(msg),
  };
}

/**
 * Manda uma DM cifrada e guarda no fio. Devolve o estado da entrega ou "no-key".
 * @param {string} self Rota deste aparelho.
 * @param {string} to Rota de destino.
 * @param {object} msg Conteúdo (`payload`, `text`, `card`).
 * @param {object} d Dependências de DM cifrada.
 * @returns {Promise<string>} Estado de entrega ou `"no-key"`.
 */
export async function sendDm(self, to, { payload, text, card = null }, d) {
  const pub = await d.getDmPub(to).catch(() => null);
  if (!pub) return "no-key";
  const envelope = await d.seal(pub, payload, { from: self, to });
  const status = await d.dispatch(to, envelope);
  await d.saveDm({ id: envelope.id, peerAddress: to, from: self, to, text, contextCard: card, ts: envelope.ts, status });
  return status;
}

const NOTICE_TEXT = {
  target: "Denúncia sobre um post de alguém pelo qual você responde na Vox. Você vê o post e o motivo; quem denunciou fica em sigilo. Decida na tela Pessoas → Meus vínculos.",
  reporter: "Alguém pelo qual você responde na Vox denunciou este post. Decida na tela Pessoas → Meus vínculos.",
};

/**
 * Quem recebe o aviso de um lado do caso. `side: "target"` (N1) é chamado pelo aparelho da moderação;
 * `side: "reporter"` (N2) por quem denunciou. Se N1 e N2 forem a mesma pessoa, ela recebe só o aviso de N1,
 * que não revela quem denunciou. Ninguém recebe aviso sobre a própria denúncia ou do próprio aparelho.
 * @param {object[]} links Vínculos assinados válidos.
 * @param {object} opts Dados do caso (`side`, `target`, `reporter`, `sender`, `members`).
 * @returns {object|null} Plano `{ to, side }` ou `null`.
 */
export function casePlan(links, { side, target, reporter, sender, members = null }) {
  const { n1, n2 } = natural.caseModerators(links, { target, reporter, members });
  const pick = side === "target" ? n1 : n2 && n2.route !== n1?.route ? n2 : null;
  return pick && pick.route !== sender ? { to: pick.route, side } : null;
}

/**
 * Avisa o moderador natural de um lado. `rec`: `{ id, postId, communityId, reason }`; `sender`: este aparelho. Devolve `{ to, side, status }` ou null.
 * @param {string} sender Rota deste aparelho.
 * @param {object} rec Registro da denúncia (`id`, `postId`, `communityId`, `reason`).
 * @param {object} opts Participantes (`side`, `target`, `reporter`, `members`).
 * @param {object|null} [deps=null] Dependências opcionais para testes.
 * @returns {Promise<object|null>} Plano com `status` de entrega ou `null`.
 */
export async function sendCaseNotice(sender, rec, { side, target, reporter, members = null }, deps = null) {
  if (isGraveReason(rec.reason)) return null;
  const d = deps || { ...(await dmDeps()), loadLinks: async () => (await import("./natural-mod-flow.js")).loadLinks() };
  const plan = casePlan(await d.loadLinks(), { side, target, reporter, sender, members });
  if (!plan) return null;
  const notice = natural.buildCaseNotice({ caseId: rec.id, postId: rec.postId, communityId: rec.communityId, target, reason: rec.reason, side });
  const card = { type: "topic", id: rec.postId, title: "Denúncia para você decidir" };
  const text = NOTICE_TEXT[side];
  return { ...plan, status: await sendDm(sender, plan.to, { payload: natural.serializeCaseDm(notice, text), text, card }, d) };
}

/**
 * Aparelho do moderador natural: guarda o caso (sem repetir). Guarda só o necessário para decidir: nem quem
 * denunciou nem quem mandou o aviso ficam no caso (a conversa cifrada já tem o que precisar). Devolve true se guardou.
 * @param {object} notice Aviso de caso extraído da DM.
 * @param {object} [opts={}] Opções (`now`, `storage`).
 * @returns {boolean} Verdadeiro se um novo caso foi salvo.
 */
export function receiveCase(notice, { now = Date.now(), storage } = {}) {
  const list = readCases(storage);
  if (list.some((c) => c.caseId === notice.caseId && c.side === notice.side)) return false;
  const { caseId, postId, communityId, target, reason, side } = notice;
  writeCases([...list, { caseId, postId, communityId, target, reason, side, receivedAt: now, status: "aberto" }], storage);
  return true;
}

/**
 * Rótulo do motivo da denúncia pelo identificador.
 *
 * @param {string} id Motivo.
 * @returns {string}
 */
const reasonLabel = (id) => REPORT_REASONS.find((r) => r.id === id)?.label || "não informado";
const STATUS = { arquivado: "Você arquivou para todos.", revisao: "Mandado para a moderação revisar.", recusado: "Você não quis decidir; seguiu para a moderação.", retido: "Sua decisão ficou só neste aparelho: não foi enviada à moderação, porque quem modera esta comunidade é a pessoa denunciada." };

/**
 * Botões de decisão de um caso (arquivar, revisar ou recusar).
 *
 * @param {object} c Caso.
 * @param {boolean} firm A pessoa tem poder firme de arquivar.
 * @returns {string}
 */
function caseButtons(c, firm) {
  const id = escapeHtml(c.caseId);
  /**
   * Monta o HTML de um botão de ação do caso.
   *
   * @param {string} action Ação (`data-case-action`).
   * @param {string} text Rótulo.
   * @param {string} [cls="btn-outline"] Classes do botão.
   * @returns {string}
   */
  const btn = (action, text, cls = "btn-outline") =>
    `<button type="button" class="btn ${cls} btn-sm" data-case-action="${action}" data-case-id="${id}" data-case-side="${c.side}">${text}</button>`;
  const agree = firm ? btn("arquivar", "Arquivar para todos", "btn-primary") : btn("revisao", "Concordo: mandar para revisão", "btn-primary");
  return `<div class="aviso-actions">${agree}${btn("recusar", "Não quero decidir")}</div>`;
}

/**
 * Lista de casos para quem é moderador natural. `firmFor(target)`: tenho poder firme sobre esta pessoa?
 * @param {object[]} [cases=[]] Casos recebidos neste aparelho.
 * @param {function(string): boolean} [firmFor] Predicado de poder firme por alvo.
 * @returns {string} HTML da lista de casos ou string vazia.
 */
export function renderCasesHtml(cases = [], firmFor = () => false) {
  if (!cases.length) return "";
  const items = cases.map((c) => {
    const who = c.side === "target" ? "Post de alguém pelo qual você responde" : "Denúncia feita por alguém pelo qual você responde";
    const done = c.status !== "aberto" ? `<p class="hint">${STATUS[c.status] || ""}</p>` : caseButtons(c, c.side === "target" && firmFor(c.target));
    return `<li class="natural-case"><p>${who} · motivo: <strong>${escapeHtml(reasonLabel(c.reason))}</strong> ·
      <a href="#/t/${encodeURIComponent(c.postId)}">ver o post</a></p>${done}</li>`;
  }).join("");
  return `<div class="natural-cases"><h3>Casos para você decidir</h3><ul>${items}</ul>
    <p class="hint">Arquivar esconde o post para todos até a moderação da comunidade rever. Se a moderação desfizer 3 vezes em 90 dias, você perde esse poder nesta comunidade.</p></div>`;
}

/**
 * Resolve a rota de quem modera o post do caso.
 *
 * @param {object} c Caso.
 * @returns {Promise<string>}
 */
async function moderatorOf(c) {
  const { resolveModeratorRoute } = await import("./report-flow.js");
  return (await resolveModeratorRoute(c.postId, c.communityId)).moderator;
}

const MOD_TEXT = {
  revisao: "O moderador natural concorda com a denúncia deste post. O caso segue em revisão com você.",
  recusado: "O moderador natural não quis decidir sobre este post. O caso segue com você.",
};

/**
 * Avisa a moderação do que a pessoa decidiu no caso. Se quem modera é a pessoa denunciada, nada é enviado (`"retido"`).
 *
 * @param {string} self Rota de quem avisa.
 * @param {object} c Caso.
 * @param {string} kind Tipo do aviso.
 * @param {object} d Dependências.
 * @returns {Promise<string>}
 */
async function tellModerator(self, c, kind, d) {
  const mod = await moderatorOf(c);
  if (!mod || mod === self) return "sem-moderacao";
  if (isModerator(c.target, mod)) return "retido";
  const card = { type: "topic", id: c.postId, title: "Caso do moderador natural" };
  return sendDm(self, mod, { payload: JSON.stringify({ __vox_dm_v2: 1, kind: "message", text: MOD_TEXT[kind], contextCard: card }), text: MOD_TEXT[kind], card }, d);
}

/**
 * Arquiva o post com o poder firme de padrinho, publicando o ocultamento assinado.
 *
 * @param {string} self Rota de quem arquiva.
 * @param {object} c Caso.
 */
async function archiveFirm(self, c) {
  const [cacheNode, localAccount, peers] = await Promise.all([import("../cache-node.js"), import("../identity/index.js"), import("../peers.js")]);
  const proof = (await cacheNode.getWirePosts()).find((r) => r.type === "vox-link" && r.kind === "confirm" && r.author === self && r.to === c.target && r.sponsor === true);
  if (!proof) throw new Error("Não achei o vínculo de padrinho neste aparelho.");
  const signed = await localAccount.signPayload({ ...natural.buildNaturalHide({ communityId: c.communityId, postId: c.postId, target: c.target, proofRecord: proof }), id: `nat_${c.caseId}` });
  await cacheNode.saveLocalPost(signed);
  peers.broadcastGossip(signed);
}

/**
 * Decide um caso: "arquivar" (N1 com poder firme), "revisao" ou "recusar".
 * @param {string} self Rota deste aparelho.
 * @param {object} c Caso natural selecionado.
 * @param {string} action Ação (`"arquivar"`, `"revisao"` ou `"recusar"`).
 * @param {object|null} [deps=null] Dependências opcionais para testes.
 * @returns {Promise<string>} Mensagem de retorno para a interface.
 */
export async function decideCase(self, c, action, deps = null) {
  if (action === "arquivar") {
    await archiveFirm(self, c);
    updateCase(c.caseId, c.side, { status: "arquivado" });
    return "Arquivado para todos. A moderação da comunidade pode desfazer.";
  }
  const d = deps || (await dmDeps());
  const kind = action === "revisao" ? "revisao" : "recusado";
  if ((await tellModerator(self, c, kind, d)) === "retido") {
    updateCase(c.caseId, c.side, { status: "retido" });
    return STATUS.retido;
  }
  updateCase(c.caseId, c.side, { status: kind });
  return kind === "revisao" ? "Mandado para a moderação revisar." : "Caso devolvido à moderação da comunidade.";
}
