/**
 * @file Telas `#/vinculo` (vínculo com responsável, 13-17) e `#/ajuda-urgente` ("Preciso de ajuda" e "Sair rápido").
 * A ajuda é estática: não envia nada, sem contador e sem registro de visita (o boot do app ainda lê config/flags.json; abre sem rede pelo precache).
 */
import * as age from "../age-gate.js";
import { linkExpiryNotice } from "../age-link-notice.js";
import { renderMinorLinkHtml, renderGuardianApproveHtml, renderHelpPageHtml, renderTeenNoticeHtml } from "../render/guardian-link.js";
import * as flow from "./guardian-link-flow.js";
import { getRouteId } from "../identity/index.js";
import { getActiveUser, makeShellProps } from "./context.js";
import * as render from "../render.js";
import { shortId } from "../short-id.js";
import { escapeHtml } from "../render/util.js";

/** Destino neutro do "Sair rápido". @type {string} */
export const QUICK_EXIT_URL = "https://pt.wikipedia.org/";
/**
 * Id desta aba como jogador de mesa (`PLAYER_TAB_KEY` de `dungeon/vtt-sync-codec.js`, repetido aqui para a tela de
 * ajuda não carregar a mesa; `tests/mesa-chave-jogador-aba.test.js` confere que os dois são iguais).
 * @type {string}
 */
export const MESA_TAB_KEY = "vox-vtt-tab";
/** Lista de abas esquecidas pelo "Sair rápido" (`PLAYER_TAB_FORGET_KEY` do mesmo módulo, repetido pelo mesmo motivo). @type {string} */
export const MESA_TAB_FORGET_KEY = "vox-vtt-tab-forget";
/** Convite guardado pela aba de jogador para voltar à mesa ao recarregar (`GUEST_INVITE_KEY` do mesmo módulo, repetido pelo mesmo motivo). @type {string} */
export const MESA_INVITE_KEY = "vox-vtt-convite";

function forgottenTabs(local) {
  try {
    const ids = JSON.parse(local?.getItem(MESA_TAB_FORGET_KEY) || "[]");
    return Array.isArray(ids) ? ids : [];
  } catch {
    return [];
  }
}

/**
 * "Sair rápido": esquece a identidade de jogador de mesa desta aba **antes** de trocar a página, para o botão Voltar
 * do navegador não devolver a mesa com o mesmo `routeId` (o convite guardado pela aba sai junto: recarregar não volta à
 * mesa). A saída é imediata e não espera o IndexedDB: o id da aba
 * vai para uma lista no `localStorage` e o par guardado, já inalcançável, é apagado na próxima abertura do app
 * (`sweepForgottenMesaTabs`). Depois troca a página pelo destino neutro, sem deixar esta no histórico.
 * @param {{storage?: Storage|null, local?: Storage|null, go?: (url: string) => void}} [opts] Armazenamentos da aba e do aparelho e a navegação (injetáveis em teste).
 * @returns {void}
 */
export function quickExit({ storage = globalThis.sessionStorage, local = globalThis.localStorage, go = (url) => location.replace(url) } = {}) {
  try {
    const tabId = storage?.getItem(MESA_TAB_KEY);
    storage?.removeItem(MESA_TAB_KEY);
    storage?.removeItem(MESA_INVITE_KEY);
    if (tabId) local?.setItem(MESA_TAB_FORGET_KEY, JSON.stringify([...forgottenTabs(local), tabId].slice(-50)));
  } catch { /* armazenamento indisponível: nada a esquecer */ }
  go(QUICK_EXIT_URL);
}

/**
 * Área de mensagens e quadros do fluxo.
 * @param {HTMLElement} main Raiz da tela.
 * @returns {HTMLElement}
 */
const area = (main) => main.querySelector("#guardian-flow-area");

/**
 * Mostra um quadro do código (QR e contador); com mais de um, o botão avança.
 * @param {HTMLElement} main Raiz da tela.
 * @param {string[]} frames Quadros do código.
 * @param {number} [at=0] Quadro mostrado.
 * @returns {void}
 */
function showFrames(main, frames, at = 0) {
  main.__frames = { frames, at };
  const next = frames.length > 1 ? `<button type="button" class="btn btn-outline guardian-touch" data-guardian-action="next-frame">Próximo quadro</button>` : "";
  const testCode = globalThis.__VOX_TEST_MINORS__ === true ? `<textarea readonly class="guardian-test-code" aria-label="Código (build de teste)">${frames.join(String.fromCharCode(10))}</textarea>` : "";
  area(main).innerHTML = `${testCode}<div class="guardian-qr" role="img" aria-label="QR do código, quadro ${at + 1} de ${frames.length}">${flow.frameQrSvg(frames[at])}</div><p>Quadro ${at + 1} de ${frames.length}. Mostre ao outro aparelho, pessoalmente.</p>${next}`;
}

/**
 * Campo de leitura do código: a câmera lê o QR; o campo de texto só existe em build de teste.
 * @param {string} id Id do campo.
 * @param {string} action Ação do botão.
 * @param {string} label Rótulo.
 * @returns {string}
 */
function readerHtml(id, action, label) {
  if (globalThis.__VOX_TEST_MINORS__ !== true) return "";
  return `<label class="guardian-field-label" for="${escapeHtml(id)}">${label}</label><textarea class="guardian-field" id="${escapeHtml(id)}" rows="3"></textarea><button type="button" class="btn btn-outline guardian-touch" data-guardian-action="${escapeHtml(action)}">Ler código</button>`;
}

/** Falha de leitura na área de mensagens. */
const say = (main, text) => { area(main).insertAdjacentHTML("afterbegin", errorHtml(text)); };

/** Mensagem de erro com ícone e cor (não depende só de cor). */
function errorHtml(text) {
  return `<p role="alert" class="guardian-error"><span aria-hidden="true">⚠ </span>${text}</p>`;
}

/**
 * Responsável lê o pedido e vê o passo de aprovação.
 * @param {HTMLElement} main Raiz da tela.
 * @returns {void}
 */
function readRequest(main) {
  main.__rparts ??= new Map();
  const got = flow.collectFrame(main.__rparts, main.querySelector("#guardian-request-code")?.value);
  if (!got?.done) return say(main, got ? `Faltam quadros: ${got.have} de ${got.total}.` : "Código inválido.");
  main.__rparts = new Map();
  const request = flow.readRequestCode(got.code);
  if (!request) return say(main, "Pedido inválido ou vencido (vale 5 minutos). Peça um novo.");
  main.__request = request;
  area(main).innerHTML = renderGuardianApproveHtml({ minorShortId: shortId(request.minorRouteId) });
}

/**
 * Responsável aprova: só com a confirmação marcada.
 * @param {HTMLElement} main Raiz da tela.
 * @param {string} routeId Conta do responsável.
 * @returns {Promise<void>}
 */
async function approve(main, routeId) {
  if (!main.querySelector("#guardian-consent")?.checked) return say(main, "Marque a confirmação para continuar.");
  const frames = await flow.approveRequest(main.__request, { guardianRouteId: routeId });
  if (!frames) return say(main, "Não foi possível aprovar (este aparelho precisa ser 18+, com no máximo 5 vínculos ativos).");
  showFrames(main, frames);
}

/** Ações do vínculo, por `data-guardian-action`. @type {Record<string, (main: HTMLElement, routeId: string, el: Element) => any>} */
const ACTIONS = {
  "quick-exit": () => quickExit(),
  leave: (main, routeId) => { flow.leaveNow(); mountLink(main, routeId); },
  request: (main, routeId) => {
    const frames = flow.startMinorRequest(routeId);
    if (!frames) return;
    showFrames(main, frames);
    area(main).insertAdjacentHTML("beforeend", readerHtml("guardian-reply-code", "read-reply", "Código da resposta"));
  },
  "next-frame": (main) => showFrames(main, main.__frames.frames, (main.__frames.at + 1) % main.__frames.frames.length),
  "read-reply": (main, routeId) => readReply(main, routeId),
  "read-request": (main) => readRequest(main),
  approve: (main, routeId) => approve(main, routeId),
  revoke: async (main, routeId, el) => {
    const frames = await flow.revokeIssued(el.dataset.minor, { guardianRouteId: routeId });
    if (frames) showFrames(main, frames);
  },
};

/**
 * Trata um clique de ação da tela do vínculo.
 * @param {HTMLElement} main Raiz da tela.
 * @param {Element} el Elemento com `data-guardian-action`.
 * @param {string} routeId Conta local.
 * @returns {Promise<void>}
 */
async function onAction(main, el, routeId) {
  await ACTIONS[el.dataset.guardianAction]?.(main, routeId, el);
}

/**
 * Lê quadro da resposta do responsável (vínculo ou aviso de revogação) e aplica quando completo.
 * @param {HTMLElement} main Raiz da tela.
 * @param {string} routeId Conta local.
 * @returns {Promise<void>}
 */
async function readReply(main, routeId) {
  main.__parts ??= new Map();
  const got = flow.collectFrame(main.__parts, main.querySelector("#guardian-reply-code")?.value);
  if (!got?.done) { area(main).insertAdjacentHTML("afterbegin", errorHtml(got ? `Faltam quadros: ${got.have} de ${got.total}.` : "Código inválido.")); return; }
  main.__parts = new Map();
  const res = await flow.applyReturnCode(got.code, routeId);
  mountLink(main, routeId, res === "recusado" ? "Não foi possível usar este código." : "");
}

/**
 * Lista dos vínculos emitidos pela conta ativa, cada um com "Encerrar vínculo".
 * @param {string} routeId Conta local do responsável.
 * @returns {string}
 */
function issuedHtml(routeId) {
  const items = flow.listIssued(routeId).map((l) => `<li>${shortId(l.minorRouteId)} · vence em ${new Date(l.expiresAt).toLocaleDateString("pt-BR")} <button type="button" class="btn btn-outline guardian-touch" data-guardian-action="revoke" data-minor="${escapeHtml(l.minorRouteId)}">Encerrar vínculo</button></li>`);
  return items.length ? `<h3>Vínculos que você emitiu</h3><p>O adolescente pode encerrar a qualquer momento sem aviso a você; esta data não prova que o vínculo continua.</p><ul>${items.join("")}</ul>` : "";
}

/**
 * Monta o painel do vínculo (adolescente) ou a leitura do pedido (responsável) conforme a faixa do aparelho.
 * @param {HTMLElement} main Raiz da tela.
 * @param {string} routeId Conta local.
 * @param {string} [message=""] Aviso de resultado.
 * @returns {void}
 */
function mountLink(main, routeId, message = "") {
  const rec = age.readTier();
  const state = age.accessState({ routeId });
  const alert = message ? errorHtml(message) : "";
  if (!age.minorsFlag()) main.innerHTML = `<p>O vínculo com responsável ainda não está disponível.</p><a class="btn btn-outline guardian-touch" href="#/ajuda-urgente">Preciso de ajuda</a>`;
  else if (rec?.tier === age.TIER_MINOR) main.innerHTML = alert + renderTeenNoticeHtml() + renderMinorLinkHtml({ state, now: Date.now(), link: rec.link, expiry: linkExpiryNotice() });
  else main.innerHTML = alert + `<section><h2>Aprovar um adolescente</h2>${readerHtml("guardian-request-code", "read-request", "Código do pedido")}<div id="guardian-flow-area" aria-live="polite"></div>${issuedHtml(routeId)}</section>`;
}

/**
 * Tela do vínculo com responsável.
 * @returns {Promise<void>}
 */
export async function showGuardianLink() {
  const user = await getActiveUser();
  const main = render.renderShell(makeShellProps(user, "", "Seu responsável"));
  const routeId = await getRouteId().catch(() => "");
  mountLink(main, routeId);
  main.addEventListener("click", (e) => {
    const el = e.target?.closest?.("[data-guardian-action]");
    if (el) void onAction(main, el, routeId);
  });
}

/**
 * Página "Preciso de ajuda": estática, não envia nada e não guarda a visita (abre sem rede).
 * @returns {Promise<void>}
 */
export async function showUrgentHelp() {
  const user = await getActiveUser();
  const main = render.renderShell(makeShellProps(user, "", "Preciso de ajuda"));
  main.innerHTML = renderHelpPageHtml();
  main.addEventListener("click", (e) => {
    if (e.target?.closest?.('[data-guardian-action="quick-exit"]')) quickExit();
  });
}

export { renderGuardianApproveHtml };
