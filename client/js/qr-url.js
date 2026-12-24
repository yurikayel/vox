/** QR of a canonical Vox page URL (not Pix EMV). Zero npm. */

import { connectShareUrl, inviteShareUrl, topicShareUrl, communityShareUrl } from "./share.js";
import {
  VERSIONS,
  assertVoxShareUrl,
  isVoxShareUrl,
  urlToBytes,
  chooseVersion,
  encodeBytePayload,
  blocksToBits,
  deinterleaveDataBits,
  splitDataBlocks,
  parseBytePayload,
} from "./qr-url-codec.js";
import { rsDivisor, rsRemainder } from "./qr-url-gf.js";
import {
  buildFunctionGrid,
  pickMaskedGrid,
  cloneModules,
  applyMask,
  readFormatMask,
  walkData,
} from "./qr-url-layout.js";

export { isVoxShareUrl };

/** Texto honesto exibido abaixo do QR explicando os requisitos de câmera e alcance do PWA. */
export const QR_URL_HONEST_COPY =
  "O outro celular precisa de câmera e de alcançar o PWA (rede ou shell em cache). O navegador não faz Wi-Fi Direct. Mutirão offline não é panfleto mágico para qualquer transeunte.";

const SHEET_ID = "qr-url-sheet";

/**
 * Codifica a URL em palavras-código do QR (dado e correção de erro).
 * @param {string} url Endereço da Vox
 * @returns {object} Versão e palavras-código.
 */
function encodeCodewords(url) {
  const text = assertVoxShareUrl(url);
  const bytes = urlToBytes(text);
  const version = chooseVersion(bytes.length);
  const spec = VERSIONS[version];
  const dataBlocks = splitDataBlocks(encodeBytePayload(bytes, spec.data, version), spec.blocks);
  const divisor = rsDivisor(spec.ec);
  const eccBlocks = dataBlocks.map((block) => rsRemainder(block, divisor));
  return { text, version, bits: blocksToBits(dataBlocks, eccBlocks) };
}

/**
 * Codifica uma URL canônica de compartilhamento da Vox em matriz de módulos QR.
 * @param {string} url URL canônica da Vox.
 * @returns {{ url: string, version: number, mask: number, size: number, modules: boolean[][] }} Grade QR pronta.
 */
export function encodeVoxUrl(url) {
  const { text, version, bits } = encodeCodewords(url);
  const picked = pickMaskedGrid(buildFunctionGrid(version), bits);
  return { url: text, version, mask: picked.mask, size: picked.size, modules: picked.modules };
}

/**
 * Decodifica uma matriz de módulos QR de volta para o texto original.
 * @param {boolean[][]} modules Matriz quadrada de módulos QR.
 * @returns {string} Conteúdo textual decodificado.
 */
export function decodeQrModules(modules) {
  const size = modules.length;
  const version = (size - 17) / 4;
  if (!VERSIONS[version]) throw new Error("QR: unsupported version");
  const func = buildFunctionGrid(version).func;
  const grid = { modules: cloneModules(modules), func, size, version };
  const mask = readFormatMask(grid.modules);
  applyMask(grid, mask);
  const bits = [];
  walkData(grid, (x, y) => bits.push(grid.modules[y][x] ? 1 : 0));
  return parseBytePayload(deinterleaveDataBits(bits, VERSIONS[version]), version);
}

/**
 * Converte uma matriz de módulos QR em marcação SVG vetorial com quiet zone.
 * @param {boolean[][]} modules Matriz quadrada de módulos QR.
 * @returns {string} String SVG pronta para renderização.
 */
export function modulesToSvg(modules) {
  const n = modules.length;
  const q = 4;
  const dim = n + q * 2;
  const parts = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${dim} ${dim}" shape-rendering="crispEdges">`,
    `<rect width="${dim}" height="${dim}" fill="#fff"/>`,
  ];
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      if (modules[y][x]) parts.push(`<rect x="${x + q}" y="${y + q}" width="1" height="1"/>`);
    }
  }
  parts.push("</svg>");
  return parts.join("");
}

/**
 * Devolve o HTML do painel do QR.
 * @returns {string} HTML.
 */
function qrSheetTemplate() {
  return `
    <div class="qr-url-panel" role="document">
      <h2 class="qr-url-title">QR deste link</h2>
      <div class="qr-url-svg" aria-hidden="true"></div>
      <p class="qr-url-copy"></p>
      <p class="qr-url-href meta"></p>
      <button type="button" class="btn btn-sm btn-primary" data-qr-url-close>Fechar</button>
    </div>`;
}

/** Fábrica do preso de foco, injetada pela camada de aplicação (esta camada não importa a de renderização). @type {Function|null} */
let focusTrapFactory = null;

/**
 * Injeta a fábrica do preso de foco (`createFocusTrap`) da folha do QR.
 * @param {Function|null} factory Fábrica, ou `null` para tirar.
 * @returns {void}
 */
export function setQrSheetFocusTrap(factory) {
  focusTrapFactory = factory;
}

/** Preso de foco da folha do QR, por painel (o foco entra ao abrir e volta ao gatilho ao fechar). */
const qrTraps = new WeakMap();

/**
 * Garante que o painel do QR existe no documento.
 * @returns {HTMLElement} Painel.
 */
function ensureQrSheet() {
  let root = document.getElementById(SHEET_ID);
  if (root) return root;
  root = document.createElement("div");
  root.id = SHEET_ID;
  root.className = "qr-url-sheet modal-overlay modal-sheet";
  root.hidden = true;
  root.setAttribute("aria-hidden", "true");
  root.setAttribute("role", "dialog");
  root.setAttribute("aria-modal", "true");
  root.setAttribute("aria-label", "QR deste link");
  root.innerHTML = qrSheetTemplate();
  document.body.appendChild(root);
  return root;
}

/**
 * Abre ou fecha o painel do QR.
 * @param {HTMLElement} root Painel
 * @param {boolean} open `true` para abrir
 */
function setQrSheetOpen(root, open) {
  root.hidden = !open;
  root.classList.toggle("is-open", open);
  root.setAttribute("aria-hidden", open ? "false" : "true");
}

/**
 * Fecha o modal/sheet de exibição do QR Code, se presente no DOM.
 * @returns {void}
 */
export function closeQrUrlSheet() {
  closeQrSheet(true);
}

/**
 * Fecha o painel; na troca de rota (`restoreFocus: false`) o foco fica com a tela nova.
 * @param {boolean} restoreFocus Devolve o foco ao gatilho.
 * @returns {void}
 */
function closeQrSheet(restoreFocus) {
  const root = document.getElementById(SHEET_ID);
  if (!root) return;
  qrTraps.get(root)?.deactivate({ restoreFocus });
  setQrSheetOpen(root, false);
}

/**
 * Abre o sheet modal exibindo o QR Code da URL informada.
 * @param {string} url URL canônica da Vox a exibir.
 * @returns {void}
 */
export function openQrUrlSheet(url) {
  const encoded = encodeVoxUrl(url);
  const root = ensureQrSheet();
  root.querySelector(".qr-url-svg").innerHTML = modulesToSvg(encoded.modules);
  root.querySelector(".qr-url-copy").textContent = QR_URL_HONEST_COPY;
  root.querySelector(".qr-url-href").textContent = encoded.url;
  setQrSheetOpen(root, true);
  if (!qrTraps.has(root) && focusTrapFactory) qrTraps.set(root, focusTrapFactory(root, { focusOnActivate: true, onRouteLeave: () => closeQrSheet(false) }));
  qrTraps.get(root)?.activate();
  root.querySelector("[data-qr-url-close]")?.focus?.();
}

/**
 * Lê a URL a compartilhar do botão.
 * @param {HTMLElement} btn Botão
 * @returns {string} Endereço.
 */
function urlFromButton(btn) {
  if (btn.dataset.qrUrl) return btn.dataset.qrUrl;
  const kind = btn.dataset.qrShare;
  const id = btn.dataset.qrId || "";
  if (kind === "connect") return btn.dataset.qrInvite === "1" ? inviteShareUrl(id) : connectShareUrl(id);
  if (kind === "topic") return topicShareUrl(id);
  if (kind === "community") return communityShareUrl(id);
  return "";
}

/**
 * Trata cliques no documento: fecha o painel do QR ou aciona seus botões.
 * @param {MouseEvent} e Evento de clique
 */
function onQrDocClick(e) {
  if (e.target.id === SHEET_ID || e.target.closest("[data-qr-url-close]")) {
    closeQrUrlSheet();
    return;
  }
  const btn = e.target.closest("[data-qr-share], [data-qr-url]");
  if (!btn || btn.hasAttribute("data-qr-url-close")) return;
  const url = urlFromButton(btn);
  if (!url) return;
  e.preventDefault();
  openQrUrlSheet(url);
}

let wired = false;

/**
 * Registra delegação global de cliques e `Escape` para abrir/fechar o sheet de QR.
 * @returns {void}
 */
export function attachQrUrlHandlers() {
  if (wired || typeof document === "undefined") return;
  wired = true;
  document.addEventListener("click", onQrDocClick);
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeQrUrlSheet();
  });
}
