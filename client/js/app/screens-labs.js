/** @file Labs — Open Frames iframe demo + T02 M-de-N. */
import * as render from "../render.js";
import * as mock from "../mock.js";
import { getFlags } from "../feature-flags.js";
import { root } from "../render/util.js";
import * as openFramesHost from "../open-frames-host.js";
import { getActiveUser, getLocalDisplayName, makeShellProps } from "./context.js";
import { renderMofnLab, wireMofnLab } from "../labs/mofn-lab.js";
import { getDungeonSession, leaveDungeonArea, renderDungeonLab, setVttAccountResolver, setVttHostKeyVault, wireDungeonLab } from "../labs/ai-social-dungeon-lab.js";
import { getRouteScope, onAreaUnmount, routeLeft } from "./navigation.js";
import { getCachedRouteIdSync, onActiveAccountChange, tableHostKeys } from "../identity/index.js";

/** Remove o listener `message` do host de frames da visita anterior (e o da própria saída da rota). */
onActiveAccountChange(() => getDungeonSession()); // trocar de conta descarta já a sessão da Mesa (e o aviso lido), em qualquer rota
setVttAccountResolver(getCachedRouteIdSync); // a Mesa guarda as campanhas por conta; quem injeta é a camada app
setVttHostKeyVault(tableHostKeys); // a chave privada do Mestre fica no cofre de chaves da conta, não na linha da campanha
let detachFramesHost = null;

/** Solta o host de frames atual, se houver. */
function releaseFramesHost() {
  const detach = detachFramesHost;
  detachFramesHost = null;
  detach?.();
}

/**
 * Monta o lab Open Frames com iframe sandbox e log de ações.
 *
 * @returns {Promise<void>}
 */
export async function showLabsFrames() {
  const user = await getActiveUser();
  const main = render.renderShell(makeShellProps(user, "home", "Open Frames"));
  mountFramesLab(main);
}

/**
 * Cria o iframe sandbox do demo e o anexa ao host.
 * @param {HTMLElement} host Contêiner do iframe.
 * @returns {HTMLIFrameElement} O iframe criado.
 */
function createDemoFrame(host) {
  const iframe = document.createElement("iframe");
  iframe.title = "Open Frame demo";
  iframe.sandbox = "allow-scripts allow-forms";
  iframe.referrerPolicy = "no-referrer";
  iframe.src = "./embed/frame-demo.html";
  iframe.style.width = "100%";
  iframe.style.border = "1px solid var(--border)";
  iframe.style.borderRadius = "8px";
  host.appendChild(iframe);
  return iframe;
}

/**
 * Monta o conteúdo do lab Open Frames em `main`, trocando o host de frames da visita anterior.
 *
 * @param {HTMLElement} main Contêiner do shell.
 * @param {Window} [win=window] Janela que recebe o listener `message` e o `hashchange` de saída.
 * @returns {void}
 */
export function mountFramesLab(main, win = window) {
  releaseFramesHost();
  main.innerHTML += `
    <a class="back-link" href="#/voxpedia">← Voxpedia</a>
    <div class="card">
      <h2>Open Frames (lab)</h2>
      <p class="desc">Iframe sandbox em origem opaca (sem <code>allow-same-origin</code>): o host só aceita mensagens da janela do próprio iframe, em lista fechada (<code>of:ready</code>, <code>of:resize</code>, <code>of:action</code>).</p>
      <div id="labs-frame-host" style="margin-top:0.75rem;"></div>
      <p class="meta" id="labs-frame-log" aria-live="polite">Nenhuma ação recebida ainda.</p>
    </div>`;
  const host = main.querySelector("#labs-frame-host");
  const iframe = createDemoFrame(host);
  const origin = win.location?.origin || "";
  const detach = openFramesHost.attachOpenFrameHost(host, iframe, {
    allowedOrigins: origin ? [origin] : [],
    win,
    onAction: (payload) => {
      const log = main.querySelector("#labs-frame-log");
      if (log) log.textContent = `Ação recebida do frame: ${String(payload?.action || "?")} (${String(payload?.value ?? "")})`;
    },
  });
  detachFramesHost = detach;
  // Ao sair da rota (hash muda) o listener some; se voltar à mesma rota, `showLabsFrames` remonta.
  win.addEventListener("hashchange", releaseFramesHost, { once: true });
}

/**
 * Monta o lab M-de-N (coleta M de N assinaturas).
 *
 * @returns {Promise<void>}
 */
export async function showLabsMofn() {
  const user = await getActiveUser();
  const main = render.renderShell(makeShellProps(user, "home", "Lab M-de-N"));
  main.innerHTML += renderMofnLab();
  wireMofnLab(main);
}

/** Área de telas do subVersus: as rotas `#/dungeon*` dividem a sincronia da mesa e os bitmaps decodificados. */
export const SUBVERSUS_AREA = "subversus";
/** Sair do subVersus fecha a sincronia da mesa e os bitmaps; a sessão fica para a volta. */
const leaveSubversus = () => leaveDungeonArea(getDungeonSession());

/**
 * Liga a tela montada ao ciclo de rotas: a troca de rota desmonta a tela (escopo da rota) e sair do subVersus fecha a
 * área.
 * @param {object|null} scope Escopo da rota que montou a tela.
 * @param {(() => void)|undefined} unmountView Desmontagem devolvida por `wireDungeonLab`.
 * @returns {void}
 */
function bindDungeonUnmount(scope, unmountView) {
  if (unmountView) scope?.onCleanup?.(unmountView);
  onAreaUnmount(SUBVERSUS_AREA, leaveSubversus);
}

/**
 * Monta e conecta a rota segregada AI Social Dungeon (`#/dungeon*`) fora do shell cívico.
 *
 * @param {object} [route={}] Parâmetros da sub-tela (`screen`, `tableId`, `charId`).
 * @param {object|null} [scope] Escopo da rota (o 2º argumento do despacho); por padrão o atual.
 * @returns {Promise<void>} Concluído após montar a tela segregada e conectar eventos.
 */
export async function showDungeonScreen(route = {}, scope = getRouteScope()) {
  const appRoot = root();
  // Rota que a pessoa deixou enquanto o módulo carregava não monta nada: nem desenha por cima da tela nova, nem abre
  // a sincronia (a área do subVersus já foi decidida pela rota nova).
  if (!appRoot || routeLeft(scope)) return;
  const notice = render.renderOpsNotice?.(getFlags().notice) || "";
  const demoBanner = mock.isDemoMode?.() ? render.renderDemoModeBanner?.() || "" : "";
  const opts = {
    screen: route.screen || "acampamento",
    tableId: route.tableId,
    charId: route.charId,
    joinP2p: Boolean(route.joinP2p),
    displayName: getLocalDisplayName(),
  };
  appRoot.innerHTML = `${notice}${demoBanner}<div id="dungeon-host">${renderDungeonLab(opts)}</div>`;
  const host = appRoot.querySelector("#dungeon-host");
  bindDungeonUnmount(scope, wireDungeonLab(host, opts));
}

/**
 * Monta e conecta a rota experimental AI Social Dungeon (`#/labs/dungeon`).
 *
 * @param {object|null} [scope] Escopo da rota; por padrão o atual.
 * @returns {Promise<void>} Concluído após renderizar e conectar eventos do lab.
 */
export async function showLabsDungeon(scope = getRouteScope()) {
  return showDungeonScreen({ screen: "acampamento" }, scope);
}
