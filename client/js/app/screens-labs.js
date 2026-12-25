/** @file Labs — Open Frames iframe demo, T02 M-de-N e a rota da Mesa (`#/dungeon*`), que liga a Mesa à conta ativa ao carregar. */
import * as render from "../render.js";
import * as mock from "../mock.js";
import { getFlags } from "../feature-flags.js";
import { root } from "../render/util.js";
import * as openFramesHost from "../open-frames-host.js";
import { askInviteName, entryHold } from "./onboarding.js";
import { getActiveUser, getLocalDisplayName, makeShellProps } from "./context.js";
import { renderMofnLab, wireMofnLab } from "../labs/mofn-lab.js";
import { setMesaReportFocusTrap } from "../dungeon/mesa-report.js";
import { createFocusTrap } from "../render/focus-trap.js";
import { getDungeonSession, leaveDungeonArea, renderDungeonLab, setVttAccountResolver, setVttHostKeyVault, wireDungeonLab } from "../labs/ai-social-dungeon-lab.js";
import { getRouteScope, onAreaUnmount, routeLeft } from "./navigation.js";
import { getCachedRouteIdSync, onActiveAccountChange, tableHostKeys } from "../identity/index.js";

// Liga a Mesa à conta ativa, uma vez por aba, na avaliação do módulo. `dungeon/` não importa `identity/`: quem injeta é a
// camada app, por qualquer porta de entrada da Mesa (esta rota e o link direto `#/ficha/ver`, que importa este módulo).
// A fiação mora aqui, e não num arquivo próprio, porque este módulo já está no precache: um import novo fora do
// `SHELL_ASSETS` impede a Mesa de abrir sem rede, e o `sw.js` só muda no corte.
onActiveAccountChange(() => getDungeonSession()); // trocar de conta descarta já a sessão da Mesa (e o aviso lido), em qualquer rota
setVttAccountResolver(getCachedRouteIdSync); // a Mesa guarda as campanhas por conta
setVttHostKeyVault(tableHostKeys); // a chave privada do Mestre fica no cofre de chaves da conta, não na linha da campanha
setMesaReportFocusTrap(createFocusTrap); // a denúncia da mesa prende o foco; a fábrica vem da camada app

/** Remove o listener `message` do host de frames da visita anterior (e o da própria saída da rota). */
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

/** Área de telas do subVersus: as rotas `#/dungeon*` dividem os bitmaps decodificados do mapa e dos retratos. */
export const SUBVERSUS_AREA = "subversus";

/**
 * Liga a tela montada ao ciclo de rotas: a troca de rota desmonta a tela (escopo da rota) e sair do subVersus fecha
 * os bitmaps da área e, na aba do Mestre, a sincronia da mesa (com o aviso de saída aos jogadores; a volta a religa).
 * @param {object|null} scope Escopo da rota que montou a tela.
 * @param {(() => void)|undefined} unmountView Desmontagem devolvida por `wireDungeonLab`.
 * @returns {void}
 */
function bindDungeonUnmount(scope, unmountView) {
  if (unmountView) scope?.onCleanup?.(unmountView);
  onAreaUnmount(SUBVERSUS_AREA, leaveDungeonArea);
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
  // Rota que a pessoa deixou enquanto o módulo carregava não monta nada: nem desenha por cima da tela nova, nem
  // reivindica a área do subVersus (quem decide é a rota nova).
  if (!appRoot || routeLeft(scope)) return;
  const notice = render.renderOpsNotice?.(getFlags().notice) || "";
  const demoBanner = mock.isDemoMode?.() ? render.renderDemoModeBanner?.() || "" : "";
  if (route.joinP2p && entryHold() === "nome") askInviteName(); // entrada completa mas sem nome (usou "Pular"): pede só o nome
  const opts = {
    screen: route.screen || "acampamento",
    tableId: route.tableId,
    charId: route.charId,
    joinP2p: Boolean(route.joinP2p),
    displayName: getLocalDisplayName(),
    entryHold, // convite de mesa só conecta com a entrada completa (`dungeon/` não importa `app/`)
  };
  appRoot.innerHTML = `${notice}${demoBanner}<div id="dungeon-host">${renderDungeonLab(opts)}</div>`;
  render.pointSkipLink(); // o skip-link do index.html aponta para #app-main, que não existe nesta área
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
