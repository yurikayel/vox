/**
 * @file Vínculo do responsável 18+ com adolescente 13-17: aprovação, lista, revogação e tela (política 13+).
 *
 * Carregado sob demanda (`import()`) só pelas telas de vínculo, para não pesar o boot. A regra de validação mora em
 * `age-gate.js`; aqui ficam o registro local do responsável, o texto de consentimento e as telas. Nada daqui vai à rede:
 * pedido, resposta e aviso de revogação são códigos de texto que as duas pessoas trocam entre si.
 *
 * @module age-guardian
 * @see docs/product/politica-13-parental.md
 */

import * as age from "./age-gate.js";
import { escapeHtml } from "./shared/html.js";

/** Lista de adolescentes vinculados a este responsável (só neste aparelho). @type {string} */
export const WARDS_STORAGE_KEY = "vox-guardian-wards-v1";
/** Tamanho máximo aceito de um código colado, em caracteres. @type {number} */
export const MAX_CODE_LENGTH = 6000;
/** Quanto tempo um pedido vale para ser aprovado, em ms (7 dias). @type {number} */
export const REQUEST_TTL_MS = 7 * 24 * 3600 * 1000;

/** Texto de consentimento do responsável (versão `CONSENT_VERSION`), mostrado em destaque antes de aprovar. @type {string} */
export const CONSENT_TEXT =
  "Sou responsável legal por esta pessoa e a conheço pessoalmente. Entendo que o Vox não verifica idade nem parentesco, " +
  "que não leio as mensagens dela, que posso encerrar este vínculo quando quiser e que ele vale por 90 dias.";

/**
 * Lê um código de texto colado e devolve o objeto, ou `null` se estiver malformado ou grande demais.
 * @param {string} text Texto colado.
 * @returns {object|null}
 */
export function parseCode(text) {
  const raw = String(text || "").trim();
  if (!raw || raw.length > MAX_CODE_LENGTH) return null;
  try {
    const obj = JSON.parse(raw);
    return obj && typeof obj === "object" && !Array.isArray(obj) ? obj : null;
  } catch {
    return null;
  }
}

/**
 * Lista os adolescentes vinculados a este aparelho (responsável).
 * @param {Storage|null} [storage=globalThis.localStorage] Armazenamento local.
 * @returns {{minorRouteId: string, issuedAt: number, expiresAt: number, nonce: string, link: object}[]}
 */
export function listWards(storage = globalThis.localStorage) {
  try {
    const list = JSON.parse(storage?.getItem(WARDS_STORAGE_KEY) || "[]");
    return Array.isArray(list) ? list.filter((w) => w?.minorRouteId && w.link) : [];
  } catch {
    return [];
  }
}

/**
 * Grava a lista de vinculados.
 * @param {object[]} wards Lista nova.
 * @param {Storage|null} storage Armazenamento local.
 * @returns {void}
 */
function saveWards(wards, storage) {
  storage?.setItem(WARDS_STORAGE_KEY, JSON.stringify(wards));
}

/**
 * Responsável aprova um pedido colado: valida o pedido, exige o consentimento, assina e registra.
 * @param {string} requestText Código do pedido, vindo do adolescente.
 * @param {{consent: boolean, sign: Function, guardianRouteId: string, now?: number, storage?: Storage|null}} ctx Consentimento marcado, assinatura, conta do responsável, instante e armazenamento.
 * @returns {Promise<string|null>} Código de resposta para o adolescente, ou `null` se recusado.
 */
export async function approveRequest(requestText, { consent, sign, guardianRouteId, now = Date.now(), storage = globalThis.localStorage }) {
  const req = parseCode(requestText);
  const fresh = Number(req?.createdAt) > now - REQUEST_TTL_MS && Number(req.createdAt) <= now + 3600000;
  const valid = req?.type === "guardian_age_request" && /^[0-9a-f]{32}$/.test(String(req.nonce)) && /^vx_/.test(String(req.minorRouteId));
  if (!consent || !valid || !fresh) return null;
  const link = await age.issueGuardianLink(req, { sign, guardianRouteId, now, storage });
  if (!link) return null;
  const rest = listWards(storage).filter((w) => w.minorRouteId !== link.minorRouteId);
  saveWards([...rest, { minorRouteId: link.minorRouteId, issuedAt: link.issuedAt, expiresAt: link.expiresAt, nonce: link.nonce, link }], storage);
  return JSON.stringify(link);
}

/**
 * Responsável encerra o vínculo: gera o aviso assinado para o adolescente e tira o nome da lista.
 * @param {string} minorRouteId Conta do adolescente.
 * @param {{sign: Function, storage?: Storage|null}} ctx Assinatura e armazenamento.
 * @returns {Promise<string|null>} Código do aviso de revogação, ou `null` se não há vínculo.
 */
export async function revokeWard(minorRouteId, { sign, storage = globalThis.localStorage }) {
  const ward = listWards(storage).find((w) => w.minorRouteId === minorRouteId);
  if (!ward) return null;
  const notice = await age.issueGuardianRevoke(ward.link, sign);
  saveWards(listWards(storage).filter((w) => w.minorRouteId !== minorRouteId), storage);
  return JSON.stringify(notice);
}

/**
 * Adolescente cola o código que o responsável mandou: vínculo novo ou aviso de revogação.
 * @param {string} text Código colado.
 * @param {{verify: Function, minorRouteId: string, now?: number, storage?: Storage|null, minorsEnabled?: boolean}} ctx Verificação, conta local, instante, armazenamento e chave de ligação.
 * @returns {Promise<"vinculado"|"revogado"|null>} O que aconteceu; `null` se o código não vale (sem dizer o motivo).
 */
export async function acceptCode(text, ctx) {
  const obj = parseCode(text);
  if (obj?.type === age.LINK_TYPE) return (await age.acceptGuardianLink(obj, ctx)) ? "vinculado" : null;
  if (obj?.type === age.REVOKE_TYPE) return (await age.applyGuardianRevoke(obj, ctx)) ? "revogado" : null;
  return null;
}

/**
 * Dias que faltam para o vínculo vencer (0 se já venceu).
 * @param {number} expiresAt Vencimento, em ms.
 * @param {number} [now=Date.now()] Instante atual.
 * @returns {number}
 */
export function daysLeft(expiresAt, now = Date.now()) {
  return Math.max(0, Math.ceil((Number(expiresAt) - now) / 86400000));
}

/**
 * Painel do responsável (conta 18+): aprovar pedido, ver vinculados e encerrar.
 * @param {{wards: object[], now?: number}} data Vinculados atuais e instante.
 * @returns {string}
 */
export function renderGuardianPanelHtml({ wards, now = Date.now() }) {
  const rows = wards.map((w) => `
    <li class="guardian-ward"><span>Conta <code>${escapeHtml(w.minorRouteId.slice(0, 12))}…</code> · vence em ${daysLeft(w.expiresAt, now)} dias</span>
    <button type="button" class="btn btn-outline" data-guardian-revoke="${escapeHtml(w.minorRouteId)}">Encerrar vínculo</button></li>`).join("");
  return `
    <div class="card" id="guardian-panel" style="margin-top:0.75rem;">
      <h3>Responsável por adolescente</h3>
      <p class="desc">Só aprove quem você conhece pessoalmente e de quem é responsável legal. Você não vê as mensagens do adolescente.</p>
      <label for="guardian-request-input">Cole o código do pedido</label>
      <textarea id="guardian-request-input" rows="3" maxlength="${MAX_CODE_LENGTH}"></textarea>
      <label class="guardian-consent"><input type="checkbox" id="guardian-consent"> <strong>${escapeHtml(CONSENT_TEXT)}</strong></label>
      <button type="button" class="btn btn-primary" id="btn-guardian-approve">Aprovar</button>
      <p id="guardian-feedback" role="status"></p>
      <textarea id="guardian-output" rows="3" readonly hidden aria-label="Código para enviar ao adolescente"></textarea>
      <ul class="guardian-wards">${rows || "<li>Nenhum adolescente vinculado.</li>"}</ul>
    </div>`;
}

/**
 * Aviso permanente no aparelho do adolescente vinculado (o que o responsável vê e não vê).
 * @param {{expiresAt: number, now?: number}} link Vínculo ativo.
 * @returns {string}
 */
export function renderMinorStatusHtml({ expiresAt, now = Date.now() }) {
  return `
    <div class="card" id="guardian-minor-status" style="margin-top:0.75rem;">
      <h3>Seu responsável</h3>
      <p class="desc">Há um adulto vinculado à sua conta por mais ${daysLeft(expiresAt, now)} dias. Ele <strong>não lê suas mensagens</strong>: só sabe que a conta existe e quando o vínculo vence. Você pode desvincular quando quiser.</p>
      <button type="button" class="btn btn-outline" id="btn-guardian-unlink">Desvincular</button>
    </div>`;
}

/**
 * Dependências reais de identidade (carregadas só quando a tela é usada).
 * @returns {Promise<{sign: Function, verify: Function, routeId: string}>}
 */
async function realDeps() {
  const la = await import("./identity/local-account.js");
  return { sign: la.signPayload, verify: la.verifyPayload, routeId: await la.getRouteId() };
}

/**
 * Escreve uma mensagem de retorno na tela.
 * @param {ParentNode} root Raiz da tela.
 * @param {string} message Texto curto.
 * @returns {void}
 */
function say(root, message) {
  const el = root.querySelector("#guardian-feedback");
  if (el) el.textContent = message;
}

/**
 * Liga o painel do responsável: aprovar pedido e encerrar vínculo.
 * @param {HTMLElement} root Contêiner do painel.
 * @param {() => void} redraw Redesenha o painel.
 * @param {object} deps Dependências de identidade.
 * @returns {void}
 */
function bindPanel(root, redraw, deps) {
  root.querySelector("#btn-guardian-approve")?.addEventListener("click", async () => {
    const code = await approveRequest(root.querySelector("#guardian-request-input").value, {
      consent: root.querySelector("#guardian-consent").checked, sign: deps.sign, guardianRouteId: deps.routeId,
    });
    if (!code) return say(root, "Esse pedido não vale. Confira o código e marque o consentimento.");
    redraw();
    const out = root.querySelector("#guardian-output");
    out.hidden = false;
    out.value = code;
    say(root, "Pronto. Envie este código ao adolescente.");
  });
  root.querySelectorAll("[data-guardian-revoke]").forEach((btn) => btn.addEventListener("click", async () => {
    const notice = await revokeWard(btn.dataset.guardianRevoke, { sign: deps.sign });
    redraw();
    const out = root.querySelector("#guardian-output");
    if (notice && out) Object.assign(out, { hidden: false, value: notice });
  }));
}

/**
 * Monta a seção de vínculo no perfil: painel para adulto, aviso e "Desvincular" para adolescente vinculado.
 * @param {HTMLElement|null} root Contêiner da seção.
 * @param {object|null} [deps=null] Dependências injetáveis; `null` usa as reais.
 * @returns {Promise<void>}
 */
export async function mountGuardianSection(root, deps = null) {
  if (!root) return;
  const state = age.accessState();
  if (state === "adulto") {
    const d = deps || (await realDeps());
    const redraw = () => { root.innerHTML = renderGuardianPanelHtml({ wards: listWards() }); bindPanel(root, redraw, d); };
    return redraw();
  }
  const link = age.readTier()?.link;
  if (state !== "vinculado" || !link) return;
  root.innerHTML = renderMinorStatusHtml({ expiresAt: link.expiresAt });
  root.querySelector("#btn-guardian-unlink")?.addEventListener("click", () => { age.unlinkGuardian(); root.innerHTML = ""; });
}

/**
 * Liga o campo de resposta da tela de espera do adolescente.
 * @param {HTMLElement|null} root Contêiner da tela de espera.
 * @param {{onLinked: () => void}} hooks Chamado quando o vínculo vale.
 * @param {object|null} [deps=null] Dependências injetáveis; `null` usa as reais.
 * @returns {void}
 */
export function bindWaitScreen(root, { onLinked }, deps = null) {
  root?.querySelector("#btn-guardian-accept")?.addEventListener("click", async () => {
    const d = deps || (await realDeps());
    const done = await acceptCode(root.querySelector("#guardian-response-input").value, { verify: d.verify, minorRouteId: d.routeId });
    if (done === "vinculado") return onLinked();
    say(root, done === "revogado" ? "Vínculo encerrado." : "Esse código não vale para este pedido.");
  });
}
