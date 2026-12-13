/**
 * @file Faixa etária autodeclarada e vínculo de responsável (ADR-020, política 13+).
 * A confirmação é autodeclarada e fica só no aparelho: nenhuma data de nascimento, documento
 * ou idade é coletada nem enviada. Sem ela, o pacto de entrada não pode ser aceito.
 *
 * Por padrão (`MINORS_ENABLED = false`) só vale 18+, como no ADR-020. Ligada, a faixa 13-17 entra
 * com um vínculo assinado pela chave de uma conta 18+ (`guardian_age_link`); sem vínculo válido a
 * conta fica só em leitura. Falha fechada: registro ausente, corrompido ou fora do enum não entra.
 *
 * Relógio: sem servidor não há hora confiável. O vencimento usa o relógio do aparelho com um piso: a data de emissão
 * assinada pelo responsável e a última hora que a conta já viu (`seenAt`). Relógio atrás do piso deixa a conta só em
 * leitura (`relogio_atrasado`). Isso impede esticar o prazo voltando a data; não impede quem mantém o relógio parado
 * perto da última marca, edita o armazenamento do navegador ou limpa os dados (docs/product/politica-13-parental.md, seção 17).
 */

/** Liga a faixa 13-17. Só passa a `true` depois do parecer jurídico (docs/product/politica-13-parental.md). @type {boolean} */
export const MINORS_ENABLED = false;
/**
 * Chave efetiva da faixa 13-17: a constante de build, ou o gancho de teste, que só vale em host local (localhost, 127.0.0.1, [::1]).
 * @returns {boolean}
 */
export function minorsFlag() {
  const host = globalThis.location?.hostname;
  const local = host === "localhost" || host === "127.0.0.1" || host === "[::1]";
  return MINORS_ENABLED || (local && globalThis.__VOX_TEST_MINORS__ === true);
}
/** Registro da faixa e do vínculo (só neste aparelho). @type {string} */
export const TIER_STORAGE_KEY = "vox-age-tier-v2";
/** Faixa de adulto. @type {string} */
export const TIER_ADULT = "18+";
/** Faixa de adolescente, que exige responsável vinculado. @type {string} */
export const TIER_MINOR = "13-17";
/** Tipo do vínculo assinado pelo responsável. @type {string} */
export const LINK_TYPE = "guardian_age_link";
/** Tipo do aviso de revogação assinado pelo responsável. @type {string} */
export const REVOKE_TYPE = "guardian_age_revoke";
/** Validade máxima de um vínculo, em ms (90 dias; renovação só presencial). @type {number} */
export const MAX_LINK_MS = 90 * 24 * 3600 * 1000;
/** Validade do pedido do adolescente, em ms (5 minutos, uso único). @type {number} */
export const REQUEST_TTL_MS = 5 * 60 * 1000;
/** Folga para correções normais do relógio, em ms (10 minutos): só um atraso maior que isso conta como relógio atrasado. @type {number} */
export const CLOCK_TOLERANCE_MS = 10 * 60 * 1000;
/** Intervalo mínimo entre duas gravações da última hora vista, em ms (1 minuto). */
const CLOCK_MARK_EVERY_MS = 60 * 1000;
/** Versão do texto de consentimento do responsável, assinada junto com o vínculo. @type {number} */
export const CONSENT_VERSION = 1;
/** Id do botão de opção "13 a 17 anos" no pacto (só existe com `MINORS_ENABLED`). @type {string} */
export const AGE_MINOR_ID = "pact-age-minor";
/** Id do botão de opção "menos de 13 anos": mostra a recusa e não grava nada. @type {string} */
export const AGE_UNDER_ID = "pact-age-under";

/** Chave no `localStorage` da confirmação de maioridade (só neste aparelho). @type {string} */
export const AGE_STORAGE_KEY = "vox-age-18-v1";
/** Id do checkbox de 18+ no HTML do pacto de entrada. @type {string} */
export const AGE_CHECKBOX_ID = "pact-age-18";

/**
 * Indica se este aparelho já confirmou maioridade.
 * @param {Storage|null} [storage=globalThis.localStorage] Armazenamento local.
 * @returns {boolean}
 */
export function hasConfirmedAdult(storage = globalThis.localStorage) {
  try {
    const saved = JSON.parse(storage?.getItem(AGE_STORAGE_KEY) || "null");
    return saved?.adult === true;
  } catch {
    return false;
  }
}

/**
 * Grava a confirmação de maioridade (só o fato e o instante; sem dados pessoais).
 * @param {number} [now=Date.now()] Instantâneo da confirmação, em ms.
 * @param {Storage|null} [storage=globalThis.localStorage] Armazenamento local.
 * @returns {void}
 */
export function confirmAdult(now = Date.now(), storage = globalThis.localStorage) {
  storage?.setItem(AGE_STORAGE_KEY, JSON.stringify({ adult: true, confirmedAt: now, v: 1 }));
}

/**
 * HTML da confirmação obrigatória de idade para o pacto de entrada: caixa de 18+ ou, com menores ligados, escolha entre 18+ e 13-17.
 * @param {boolean} [minorsEnabled=MINORS_ENABLED] Se a faixa 13-17 está ligada.
 * @returns {string}
 */
export function renderAdultCheckHtml(minorsEnabled = minorsFlag()) {
  if (minorsEnabled) return renderAgeChoiceHtml();
  return `
    <label class="pact-age-check" for="${AGE_CHECKBOX_ID}">
      <input type="checkbox" id="${AGE_CHECKBOX_ID}" required>
      <span>Tenho <strong>18 anos ou mais</strong>. Nesta fase de teste, a Vox é só para adultos.</span>
    </label>`;
}

/**
 * HTML da escolha de faixa (18+ ou 13-17), com os dois botões de opção obrigatórios.
 * @returns {string}
 */
function renderAgeChoiceHtml() {
  return `
    <fieldset class="pact-age-check">
      <legend>Qual é a sua idade?</legend>
      <label for="${AGE_CHECKBOX_ID}"><input type="radio" name="pact-age" id="${AGE_CHECKBOX_ID}" value="${TIER_ADULT}" required> Tenho <strong>18 anos ou mais</strong></label>
      <label for="${AGE_MINOR_ID}"><input type="radio" name="pact-age" id="${AGE_MINOR_ID}" value="${TIER_MINOR}"> Tenho <strong>de 13 a 17 anos</strong> (preciso de um responsável com 18+ para usar)</label>
      <label for="${AGE_UNDER_ID}"><input type="radio" name="pact-age" id="${AGE_UNDER_ID}" value="<13"> Tenho <strong>menos de 13 anos</strong></label>
      <p id="pact-age-under-msg" role="status" hidden>A Vox é para quem tem 13 anos ou mais. Nada foi guardado. Volte quando fizer 13 ou, se precisar de ajuda, fale com um adulto de confiança ou ligue 100.</p>
    </fieldset>`;
}

/**
 * Garante o checkbox de 18+ no DOM do pacto (insere antes dos botões se faltar).
 * @param {Document|null} doc Documento da página.
 * @param {Element|null} anchor Âncora próxima aos botões do pacto.
 * @returns {HTMLInputElement|null}
 */
export function ensureAdultCheck(doc, anchor) {
  const existing = doc?.getElementById?.(AGE_CHECKBOX_ID) || null;
  if (existing || !anchor?.insertAdjacentHTML) return existing;
  const actions = anchor.closest?.(".modal-actions") || anchor;
  actions.insertAdjacentHTML("beforebegin", renderAdultCheckHtml());
  return doc.getElementById(AGE_CHECKBOX_ID) || null;
}

/**
 * Liga o checkbox de 18+ à habilitação dos botões do pacto.
 * @param {Document|null} doc Documento da página.
 * @param {Array<HTMLButtonElement|null>} [buttons=[]] Botões a habilitar somente com a caixa marcada.
 * @returns {HTMLInputElement|null}
 */
export function bindAdultCheck(doc, buttons = []) {
  const box = ensureAdultCheck(doc, buttons.find(Boolean));
  /**
   * Habilita os botões conforme a caixa de confirmação de idade está marcada.
   */
  const sync = () => {
    const ok = selectedTier(doc) !== null;
    const msg = doc?.getElementById?.("pact-age-under-msg");
    if (msg) msg.hidden = !doc.getElementById(AGE_UNDER_ID)?.checked;
    for (const btn of buttons) {
      if (!btn) continue;
      btn.disabled = !ok;
      btn.setAttribute?.("aria-disabled", String(!ok));
    }
  };
  box?.addEventListener?.("change", sync);
  doc?.getElementById?.(AGE_MINOR_ID)?.addEventListener?.("change", sync);
  doc?.getElementById?.(AGE_UNDER_ID)?.addEventListener?.("change", sync);
  sync();
  return box;
}

/**
 * Faixa escolhida no pacto: `"18+"`, `"13-17"` ou `null` se nada foi marcado.
 * @param {Document|null} doc Documento da página.
 * @returns {string|null}
 */
export function selectedTier(doc) {
  if (doc?.getElementById?.(AGE_CHECKBOX_ID)?.checked) return TIER_ADULT;
  if (doc?.getElementById?.(AGE_MINOR_ID)?.checked) return TIER_MINOR;
  return null;
}

/**
 * Lê o registro de faixa; qualquer valor inválido vira `null` (falha fechada). O registro antigo de 18+ vale como 18+.
 * @param {Storage|null} [storage=globalThis.localStorage] Armazenamento local.
 * @param {boolean} [minorsEnabled=MINORS_ENABLED] Se a faixa 13-17 está ligada.
 * @returns {{tier: string, confirmedAt: number, request: object|null, link: object|null, revoked: boolean, seenAt?: number}|null} `seenAt` é a última hora vista pela conta 13-17 com vínculo.
 */
export function readTier(storage = globalThis.localStorage, minorsEnabled = minorsFlag()) {
  let saved = null;
  try {
    saved = JSON.parse(storage?.getItem(TIER_STORAGE_KEY) || "null");
  } catch {
    return null;
  }
  const base = { confirmedAt: 0, request: null, link: null, revoked: false };
  if (saved?.v === 2 && saved.tier === TIER_ADULT) return { ...base, ...saved };
  if (saved?.v === 2 && saved.tier === TIER_MINOR && minorsEnabled) return { ...base, ...saved };
  if (saved === null && hasConfirmedAdult(storage)) return { ...base, tier: TIER_ADULT };
  return null;
}

/**
 * Grava a faixa declarada (só a faixa e o instante). 13-17 é recusada com menores desligados.
 * Conta que já declarou 13-17 não muda de faixa aqui, com a chave ligada ou não: declarar 18+ é recusado sem gravar nada
 * (o vínculo, o pedido e as restrições ficam), e repetir 13-17 mantém o registro como está. Quem errou a faixa ou fez
 * 18 anos recomeça apagando a conta deste aparelho.
 * @param {string} tier `"18+"` ou `"13-17"`.
 * @param {{now?: number, storage?: Storage|null, minorsEnabled?: boolean}} [opts] Instante, armazenamento e chave de ligação.
 * @returns {boolean} `false` quando a faixa é recusada.
 */
export function declareTier(tier, { now = Date.now(), storage = globalThis.localStorage, minorsEnabled = minorsFlag() } = {}) {
  if (readJson(storage, TIER_STORAGE_KEY)?.tier === TIER_MINOR) return tier === TIER_MINOR && minorsEnabled;
  if (tier === TIER_ADULT) confirmAdult(now, storage);
  else if (tier !== TIER_MINOR || !minorsEnabled) return false;
  storage?.setItem(TIER_STORAGE_KEY, JSON.stringify({ v: 2, tier, confirmedAt: now, request: null, link: null, revoked: false }));
  return true;
}

/**
 * Diz se o aparelho já declarou uma faixa válida (adulto ou adolescente).
 * @param {Storage|null} [storage=globalThis.localStorage] Armazenamento local.
 * @param {boolean} [minorsEnabled=MINORS_ENABLED] Se a faixa 13-17 está ligada.
 * @returns {boolean}
 */
export function hasDeclaredAge(storage = globalThis.localStorage, minorsEnabled = minorsFlag()) {
  return readTier(storage, minorsEnabled) !== null;
}

/**
 * Estado do acesso (com menores desligados e sem registro novo vale o G1: nada é restringido; a barreira é o pacto): `"adulto"`, `"vinculado"`, `"pendente"`, `"expirado"`, `"revogado"`, `"sem_responsavel"`, `"relogio_atrasado"` (relógio atrás do piso do vínculo) ou `"bloqueado"` (sem faixa válida).
 * Em conta 13-17 com vínculo, guarda a última hora vista (no máximo uma vez por minuto), que serve de piso nas próximas leituras.
 * @param {{storage?: Storage|null, now?: number, minorsEnabled?: boolean, routeId?: string}} [opts] Armazenamento, instante, chave de ligação e conta local (o vínculo de outra conta não vale).
 * @returns {string}
 */
export function accessState({ storage = globalThis.localStorage, now = Date.now(), minorsEnabled = minorsFlag(), routeId } = {}) {
  const rec = readTier(storage, minorsEnabled);
  if (!rec) return !minorsEnabled && storage?.getItem(TIER_STORAGE_KEY) == null ? "adulto" : "bloqueado";
  if (rec.tier === TIER_ADULT) return "adulto";
  markClock(storage, rec, now);
  return minorState(rec, now, routeId);
}

/**
 * Piso do relógio de uma conta 13-17: o maior entre a emissão assinada do vínculo e a última hora já vista.
 * @param {{seenAt?: number, link: object|null}} rec Registro lido.
 * @returns {number}
 */
function clockFloor(rec) {
  return Math.max(Number(rec.seenAt) || 0, Number(rec.link?.issuedAt) || 0);
}

/**
 * Guarda a hora atual como a última vista pela conta, se ela tem vínculo e o relógio andou ao menos um minuto além do
 * piso. Nunca anda para trás; armazenamento só de leitura ou cheio é ignorado (a leitura do acesso não pode falhar).
 * @param {Storage|null} storage Armazenamento local.
 * @param {object} rec Registro lido.
 * @param {number} now Instante atual, em ms.
 * @returns {void}
 */
function markClock(storage, rec, now) {
  if (!rec.link || !(now >= clockFloor(rec) + CLOCK_MARK_EVERY_MS) || typeof storage?.setItem !== "function") return;
  try {
    storage.setItem(TIER_STORAGE_KEY, JSON.stringify({ v: 2, ...rec, seenAt: now }));
  } catch { /* sem gravação a marca fica como estava */ }
}

/**
 * Estado de um registro 13-17: revogado, vínculo (de outra conta não vale; relógio atrás do piso não vale), pedido aberto ou sem responsável.
 * @param {{revoked: boolean, link: object|null, request: object|null, seenAt?: number}} rec Registro lido.
 * @param {number} now Instante atual, em ms.
 * @param {string} [routeId] Conta local; `undefined` = não confere, vazio = falha fechada.
 * @returns {string}
 */
function minorState(rec, now, routeId) {
  if (rec.revoked) return "revogado";
  if (rec.link && routeId !== undefined && rec.link.minorRouteId !== routeId) return "sem_responsavel";
  if (rec.link && now < clockFloor(rec) - CLOCK_TOLERANCE_MS) return "relogio_atrasado";
  if (rec.link) return Number(rec.link.expiresAt) > now ? "vinculado" : "expirado";
  return rec.request ? "pendente" : "sem_responsavel";
}

/**
 * Restrições do aparelho: adulto sem limite; adolescente vinculado sem Pix, Feira e DM de desconhecido; os demais (inclusive com o relógio atrasado) só leem.
 * @param {{storage?: Storage|null, now?: number, minorsEnabled?: boolean}} [opts] Armazenamento, instante e chave de ligação.
 * @returns {{state: string, canWrite: boolean, pix: boolean, listing: boolean, strangerDm: boolean, discoverable: boolean, likeCounts: boolean, media: boolean}}
 */
export function ageRestrictions(opts = {}) {
  const state = accessState(opts);
  const adult = state === "adulto";
  return { state, canWrite: adult || state === "vinculado", pix: adult, listing: adult, strangerDm: adult, discoverable: adult, likeCounts: adult, media: mediaAllowedFor(state) };
}

/**
 * Diz se uma regra de risco está liberada para este aparelho.
 * @param {"pix"|"listing"|"strangerDm"|"discoverable"|"likeCounts"|"media"} feature Recurso de risco.
 * @param {{storage?: Storage|null, now?: number, minorsEnabled?: boolean}} [opts] Armazenamento, instante e chave de ligação.
 * @returns {boolean}
 */
export function isAllowed(feature, opts = {}) {
  return ageRestrictions(opts)[feature] === true;
}

/** Motivo mostrado quando uma conta de 13 a 17 anos tenta anexar foto, vídeo ou áudio, ou usar foto de perfil. @type {string} */
export const MEDIA_DENIED_MESSAGE = "Contas de 13 a 17 anos publicam só texto: sem foto, vídeo nem áudio. O avatar do perfil é gerado, não uma foto.";
/** Campos de um conteúdo assinado que carregam foto, vídeo ou áudio (ou a imagem de uma comunidade). @type {readonly string[]} */
export const MEDIA_PAYLOAD_FIELDS = Object.freeze(["image", "audio", "video", "mediaRef", "mediaHash", "mediaDataUrl", "avatar"]);

/**
 * Política única de mídia: só o estado `"adulto"` libera foto, vídeo, áudio e foto de perfil. Qualquer outro estado
 * (menor, vínculo vencido ou revogado, faixa ausente, corrompida ou desconhecida) recusa: falha fechada.
 * @param {string|null|undefined} state Estado de `accessState`.
 * @returns {boolean}
 */
export function mediaAllowedFor(state) {
  return state === "adulto";
}

/**
 * Diz se esta conta pode anexar mídia agora. É a pergunta que toda tela e todo envio fazem.
 * @param {{storage?: Storage|null, now?: number, minorsEnabled?: boolean, routeId?: string}} [opts] Armazenamento, instante, chave de ligação e conta.
 * @returns {boolean}
 */
export function mediaAllowed(opts = {}) {
  return mediaAllowedFor(accessState(opts));
}

/**
 * Diz se um conteúdo a assinar traz mídia (campos não vazios de `MEDIA_PAYLOAD_FIELDS`).
 * @param {object|null|undefined} payload Conteúdo.
 * @returns {boolean}
 */
export function payloadCarriesMedia(payload) {
  return MEDIA_PAYLOAD_FIELDS.some((field) => Boolean(payload?.[field]));
}

/**
 * Recusa com o motivo em português quando a conta não pode anexar mídia.
 * @param {{storage?: Storage|null, now?: number, minorsEnabled?: boolean, routeId?: string}} [opts] Armazenamento, instante, chave de ligação e conta.
 * @returns {void}
 * @throws {Error} Com `MEDIA_DENIED_MESSAGE` e `code = "media_denied"`.
 */
export function assertMediaAllowed(opts = {}) {
  if (mediaAllowed(opts)) return;
  throw Object.assign(new Error(MEDIA_DENIED_MESSAGE), { code: "media_denied" });
}

/**
 * Barra, na assinatura, o conteúdo que traz mídia vindo de conta que não pode anexá-la, mesmo se a tela foi burlada.
 * A foto de perfil (`authorAvatar`, `avatarUrl`) não derruba o envio: sai em branco e o app mostra o avatar gerado.
 * @param {object} payload Conteúdo a assinar.
 * @param {{storage?: Storage|null, now?: number, minorsEnabled?: boolean, routeId?: string}} [opts] Armazenamento, instante, chave de ligação e conta.
 * @returns {object} O conteúdo, sem foto de perfil quando a conta não pode ter uma.
 * @throws {Error} Como `assertMediaAllowed`.
 */
export function assertPayloadMedia(payload, opts = {}) {
  if (payloadCarriesMedia(payload)) assertMediaAllowed(opts);
  if (mediaAllowed(opts)) return payload;
  const blank = (field) => (payload?.[field] ? { [field]: "" } : {});
  return { ...payload, ...blank("authorAvatar"), ...blank("avatarUrl") };
}

/**
 * Grava de volta o registro de faixa com campos trocados.
 * @param {Storage|null} storage Armazenamento local.
 * @param {object} patch Campos a trocar.
 * @param {boolean} [minorsEnabled=MINORS_ENABLED] Se a faixa 13-17 está ligada.
 * @returns {void}
 */
function patchTier(storage, patch, minorsEnabled = minorsFlag()) {
  const rec = readTier(storage, minorsEnabled);
  if (rec) storage?.setItem(TIER_STORAGE_KEY, JSON.stringify({ v: 2, ...rec, ...patch }));
}

/**
 * Gera o pedido de aprovação do responsável (sem dado civil) e guarda o desafio ativo. Troca o `nonce` a cada chamada.
 * @param {string} minorRouteId Conta do adolescente.
 * @param {{now?: number, storage?: Storage|null, random?: (n: number) => Uint8Array, minorsEnabled?: boolean}} [opts] Instante, armazenamento, fonte de bytes e chave de ligação.
 * @returns {{type: string, minorRouteId: string, nonce: string, createdAt: number}|null} `null` fora da faixa 13-17.
 */
export function createGuardianRequest(minorRouteId, { now = Date.now(), storage = globalThis.localStorage, random = (n) => crypto.getRandomValues(new Uint8Array(n)), minorsEnabled = minorsFlag() } = {}) {
  if (readTier(storage, minorsEnabled)?.tier !== TIER_MINOR || !minorRouteId) return null;
  const nonce = Array.from(random(16), (b) => b.toString(16).padStart(2, "0")).join("");
  const request = { type: "guardian_age_request", minorRouteId, nonce, createdAt: now };
  patchTier(storage, { request, revoked: false }, minorsEnabled);
  return request;
}

/**
 * O pedido ainda está dentro dos 5 minutos de validade.
 * @param {{createdAt?: number}} request Pedido do adolescente.
 * @param {number} now Instante atual, em ms.
 * @returns {boolean}
 */
function isRequestFresh(request, now) {
  const age = now - Number(request?.createdAt);
  return Number.isFinite(age) && age >= 0 && age <= REQUEST_TTL_MS;
}

/**
 * Responsável assina o vínculo do pedido. Só conta 18+ neste aparelho aprova.
 * @param {{minorRouteId: string, nonce: string}} request Pedido recebido do adolescente.
 * @param {{sign: (p: object) => Promise<object>, guardianRouteId: string, now?: number, storage?: Storage|null}} ctx Assinatura, conta do responsável, instante e armazenamento.
 * @returns {Promise<object|null>} Vínculo assinado ou `null` se recusado.
 */
export async function issueGuardianLink(request, { sign, guardianRouteId, now = Date.now(), storage = globalThis.localStorage }) {
  const ok = readTier(storage)?.tier === TIER_ADULT && request?.minorRouteId && request?.nonce;
  if (!ok || request.minorRouteId === guardianRouteId || !isRequestFresh(request, now)) return null;
  return sign({ type: LINK_TYPE, version: 1, minorRouteId: request.minorRouteId, guardianRouteId, issuedAt: now, expiresAt: now + MAX_LINK_MS, nonce: request.nonce, consent: CONSENT_VERSION });
}

/**
 * Forma do vínculo: tipo, versão, `sigv`, conta do menor, validade dentro do teto, emissão que não está no futuro deste aparelho (além da folga) e responsável = autor, diferente do menor.
 * @param {object} link Vínculo recebido.
 * @param {string} minorRouteId Conta local do adolescente.
 * @param {number} now Instante atual, em ms.
 * @returns {boolean}
 */
function isLinkWellFormed(link, minorRouteId, now) {
  const fresh = Number(link?.expiresAt) > now && Number(link.expiresAt) - Number(link.issuedAt) <= MAX_LINK_MS && Number(link.issuedAt) <= now + CLOCK_TOLERANCE_MS;
  const shape = link?.type === LINK_TYPE && link.version === 1 && link.consent === CONSENT_VERSION && link.sigv === 2 && link.minorRouteId === minorRouteId;
  return fresh && shape && link.guardianRouteId === link.author && link.guardianRouteId !== minorRouteId;
}

/**
 * Confere o vínculo no aparelho do adolescente e o guarda se tudo bater. A última hora vista recomeça da emissão assinada.
 * @param {object} link Vínculo assinado.
 * @param {{verify: (s: object) => Promise<boolean>, minorRouteId: string, now?: number, storage?: Storage|null, minorsEnabled?: boolean}} ctx Verificação, conta local, instante, armazenamento e chave de ligação.
 * @returns {Promise<boolean>} `true` só se o vínculo vale para este pedido; sem detalhar o motivo.
 */
export async function acceptGuardianLink(link, { verify, minorRouteId, now = Date.now(), storage = globalThis.localStorage, minorsEnabled = minorsFlag() }) {
  const rec = readTier(storage, minorsEnabled);
  if (rec?.tier !== TIER_MINOR || !isLinkWellFormed(link, minorRouteId, now) || link.nonce !== rec.request?.nonce || !isRequestFresh(rec.request, now)) return false;
  if (!(await verify(link))) return false;
  patchTier(storage, { link, request: null, revoked: false, seenAt: Number(link.issuedAt) }, minorsEnabled);
  return true;
}

/**
 * Responsável assina o aviso de revogação do vínculo.
 * @param {object} link Vínculo emitido antes.
 * @param {(p: object) => Promise<object>} sign Assinatura da conta do responsável.
 * @returns {Promise<object>} Aviso assinado.
 */
export function issueGuardianRevoke(link, sign) {
  return sign({ type: REVOKE_TYPE, version: 1, minorRouteId: link.minorRouteId, guardianRouteId: link.guardianRouteId, nonce: link.nonce });
}

/**
 * Aplica o aviso de revogação no aparelho do adolescente (só do mesmo responsável, do mesmo vínculo).
 * @param {object} notice Aviso assinado.
 * @param {{verify: (s: object) => Promise<boolean>, storage?: Storage|null, minorsEnabled?: boolean}} ctx Verificação, armazenamento e chave de ligação.
 * @returns {Promise<boolean>} `true` se o vínculo foi revogado.
 */
export async function applyGuardianRevoke(notice, { verify, storage = globalThis.localStorage, minorsEnabled = minorsFlag() }) {
  const link = readTier(storage, minorsEnabled)?.link;
  const same = link && notice?.type === REVOKE_TYPE && notice.nonce === link.nonce && notice.author === link.guardianRouteId && notice.minorRouteId === link.minorRouteId;
  if (!same || !(await verify(notice))) return false;
  patchTier(storage, { link: null, revoked: true }, minorsEnabled);
  return true;
}

/**
 * O adolescente desfaz o próprio vínculo e volta a ficar sem responsável.
 * @param {Storage|null} [storage=globalThis.localStorage] Armazenamento local.
 * @param {boolean} [minorsEnabled=MINORS_ENABLED] Se a faixa 13-17 está ligada.
 * @returns {void}
 */
export function unlinkGuardian(storage = globalThis.localStorage, minorsEnabled = minorsFlag()) {
  patchTier(storage, { link: null, request: null, revoked: false }, minorsEnabled);
}

/** Campos do registro de uma conta guardados ao trocar de conta: faixa e confirmação antiga de 18+. */
const STASHED = [["tier", TIER_STORAGE_KEY], ["adult", AGE_STORAGE_KEY]];

/**
 * Chave do registro de faixa guardado de uma conta que não está ativa neste aparelho.
 * @param {string} routeId Conta (`vx_…`).
 * @returns {string}
 */
function stashKey(routeId) {
  return `${TIER_STORAGE_KEY}:${routeId}`;
}

/**
 * Lê um JSON do armazenamento; ilegível vira `null`.
 * @param {Storage|null} storage Armazenamento local.
 * @param {string} key Chave.
 * @returns {*}
 */
function readJson(storage, key) {
  try {
    return JSON.parse(storage?.getItem(key) || "null");
  } catch {
    return null;
  }
}

/**
 * Diz se há faixa 13-17 neste aparelho (registro ativo ou guardado de alguma conta).
 * @param {Storage|null} storage Armazenamento local.
 * @returns {boolean}
 */
function deviceHasMinor(storage) {
  if (readJson(storage, TIER_STORAGE_KEY)?.tier === TIER_MINOR) return true;
  for (let i = 0; i < (storage?.length ?? 0); i += 1) {
    const key = storage.key(i);
    if (key?.startsWith(`${TIER_STORAGE_KEY}:`) && readJson(storage, key)?.tier?.includes?.(TIER_MINOR)) return true;
  }
  return false;
}

/**
 * Troca a faixa e o vínculo ao trocar de conta no aparelho: a faixa é de cada conta, não do aparelho (E2). O registro da
 * conta que sai vai para uma chave própria e o da que entra volta; quem entra sem registro fica sem faixa (falha fechada),
 * nunca com a da outra conta. Sem nenhuma faixa 13-17 no aparelho a conta que entra segue com o registro de adulto de hoje (G1), e o da que saiu fica guardado para quando voltar.
 * @param {string} fromRouteId Conta que sai (`""` se não havia).
 * @param {string} toRouteId Conta que entra (`""` se não há).
 * @param {Storage|null} [storage=globalThis.localStorage] Armazenamento local.
 * @param {{minorsEnabled?: boolean}} [opts] Com a faixa 13-17 ligada o isolamento vale sempre: conta nova sem registro fica sem faixa (bloqueada), nunca com o 18+ da anterior.
 * @returns {void}
 */
export function swapAccountTier(fromRouteId, toRouteId, storage = globalThis.localStorage, { minorsEnabled = minorsFlag() } = {}) {
  if (!storage || fromRouteId === toRouteId) return;
  const isolate = minorsEnabled || deviceHasMinor(storage);
  const own = Object.fromEntries(STASHED.map(([field, key]) => [field, storage.getItem(key)]));
  const incoming = toRouteId ? readJson(storage, stashKey(toRouteId)) : null;
  if (fromRouteId && Object.values(own).some((v) => v !== null)) storage.setItem(stashKey(fromRouteId), JSON.stringify(own));
  if (isolate || incoming) for (const [, key] of STASHED) storage.removeItem(key);
  if (!incoming) return;
  restoreStashed(storage, toRouteId, incoming);
}

/**
 * Devolve ao registro ativo o que estava guardado da conta que entra e apaga o guardado.
 * @param {Storage} storage Armazenamento local.
 * @param {string} routeId Conta que entra.
 * @param {object} saved Registro guardado dela.
 * @returns {void}
 */
function restoreStashed(storage, routeId, saved) {
  for (const [field, key] of STASHED) if (typeof saved[field] === "string") storage.setItem(key, saved[field]);
  storage.removeItem(stashKey(routeId));
}

/**
 * Bases das chaves guardadas por conta (`<base>:<routeId>`): a faixa e as duas listas do responsável, que vivem em
 * `age-guardian-store.js` (carregado só pelas telas do vínculo; `tests/age-guardian-listas-por-conta.test.js` confere os nomes).
 */
const ACCOUNT_KEY_BASES = [TIER_STORAGE_KEY, "vox-guardian-wards-v1", "vox-guardian-issued-v1"];

/**
 * Apaga a faixa, o vínculo e as listas de responsável guardados de uma conta removida do aparelho.
 * @param {string} routeId Conta removida (`vx_…`).
 * @param {Storage|null} [storage=globalThis.localStorage] Armazenamento local.
 * @returns {void}
 */
export function dropAccountTier(routeId, storage = globalThis.localStorage) {
  if (routeId) for (const base of ACCOUNT_KEY_BASES) storage?.removeItem(`${base}:${routeId}`);
}

/**
 * Apaga toda faixa, todo vínculo e toda lista de responsável deste aparelho (excluir a conta): o ativo, o de maioridade, os guardados por conta e as listas antigas, que eram do aparelho.
 * @param {Storage|null} [storage=globalThis.localStorage] Armazenamento local.
 * @returns {void}
 */
export function dropAllTiers(storage = globalThis.localStorage) {
  if (!storage) return;
  const stale = [];
  for (let i = 0; i < storage.length; i += 1) {
    const key = storage.key(i);
    if (ACCOUNT_KEY_BASES.some((base) => key?.startsWith(`${base}:`))) stale.push(key);
  }
  for (const key of [...ACCOUNT_KEY_BASES, AGE_STORAGE_KEY, ...stale]) storage.removeItem(key);
}
