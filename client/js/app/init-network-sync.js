/** @file Gossip routing, signaling health, inter-tab sync, and central memory hydration. */
import * as share from "../share.js";
import * as centralMemory from "../central-memory.js";
import * as peers from "../peers.js";
import * as voxels from "../voxels.js";
import { honestMessage } from "../honest-errors.js";
import { parseRoute } from "./route-parse.js";
import { route, setRedrawHold } from "./navigation.js";
import { showHome, showTagFeed } from "./screens-home.js";
import { bumpReplyCount, appendInlineReply } from "./compose-inline-replies.js";
import { cardsOnScreen, isWritingComment, onWritingMayEnd, retractCard } from "../render/feed-comments.js";
import { isWritingPost } from "../render/compose-chrome.js";
import { refreshNetworkChips, renderNetworkChip } from "../render/shell.js";
import { getCachedRouteIdSync } from "../identity/index.js";
import { getTombstone } from "../cache-node.js";
import { isUserBlocked } from "../moderation.js";
import { syncIdentity } from "./screens-network.js";
import { clearInFlight } from "../shared/async-dedupe.js";

/**
 * Telas (fora a Praça, que é a primeira) que uma novidade da rede redesenha: rota → carregador da função de desenho.
 * O redesenho só acontece com a tela aberta, ou seja, com o módulo já carregado pelo roteador: o `import()` devolve o
 * que está na memória e não vai à rede. Assim estes ouvintes não prendem as telas no boot (PM-01).
 */
const SCREEN_REDRAWS = {
  people: async () => {
    const { showPeople } = await import("./screens-people.js");
    return (cur) => showPeople(cur.query);
  },
  community: async () => {
    const { showCommunity } = await import("./screens-community.js");
    return (cur) => showCommunity(cur.id, cur.tab);
  },
  topic: async () => {
    const { showTopic } = await import("./community-topic-screen.js");
    return (cur) => showTopic(cur.id, cur.communityId);
  },
  proposal: async () => {
    const { showProposal } = await import("./screens-vote.js");
    return (cur) => showProposal(cur.communityId, cur.proposalId);
  },
};

/**
 * Redesenha a tela aberta, se a pessoa ainda estiver nela quando o módulo chegar. Falha de carga é ignorada: sem o
 * módulo a tela não estava desenhada, e quem mostra o aviso de conexão é o roteador.
 *
 * @param {{name: string}} cur Rota atual.
 * @param {() => Promise<(cur: object) => unknown>} [load] Carregador da função de desenho (padrão: o da rota).
 * @returns {Promise<void>}
 */
export async function redrawOpenScreen(cur, load = SCREEN_REDRAWS[cur.name]) {
  const hash = location.hash;
  const draw = await load().catch(() => null);
  if (draw && location.hash === hash) await draw(cur);
}

/**
 * Reflete uma resposta recebida pela rede: contador, painel aberto e rota atual.
 *
 * @param {object} item Resposta recebida.
 * @param {object} cur Rota atual.
 */
function handleGossipReply(item, cur) {
  const topicArticle = document.querySelector(`article[data-id="${item.replyTo}"]`);
  if (topicArticle) {
    bumpReplyCount(topicArticle);
    const panel = topicArticle.querySelector(".post-comments");
    if (panel && !panel.hidden) {
      appendInlineReply(panel, item);
    }
  }
  if (cur.name === "topic" && (cur.id === item.id || cur.id === item.replyTo)) {
    void redrawOrHold(cur, () => redrawOpenScreen(cur));
  }
  share.showToast(`Nova resposta na publicação: ${(item.body || "").slice(0, 24)}…`);
}

/** Espera depois do último sinal: o toque que tirou o foco do campo ainda precisa chegar ao botão tocado. */
const HELD_DELAY_MS = 400;
/** Redesenho à espera de quem escreve, com o endereço em que ele vale. @type {{hash: string, draw: () => unknown}|null} */
let held = null;
let heldTimer = null;

const ASSEMBLY_FIELDS = ["input", "textarea", "select"].map((tag) => `[data-assembly-form] ${tag}`).join(", ");

/** O campo está diferente de como a tela o desenhou (um voto já assinado vem preenchido, e isso não é escrita). */
function isEdited(field) {
  if (field.options) return field.selectedIndex !== Math.max(0, [...field.options].findIndex((o) => o.defaultSelected));
  return field.type === "checkbox" ? field.checked !== field.defaultChecked : field.value !== field.defaultValue;
}

/** Há convocação ou voto de assembleia em escrita: com o foco, ou com algo mudado e não enviado. */
function isWritingAssembly() {
  return Boolean(document.activeElement?.closest?.("[data-assembly-form]")) || [...(document.querySelectorAll?.(ASSEMBLY_FIELDS) || [])].some(isEdited);
}

/** Há um comentário, um post, uma convocação ou um voto em escrita nesta tela. @returns {boolean} */
const isWriting = () => isWritingComment() || isWritingPost() || isWritingAssembly();

/** Executa o redesenho guardado, se a pessoa terminou. Em outra tela ele já não serve: a navegação a desenhou. */
function runHeldRedraw() {
  if (!held) return;
  clearTimeout(heldTimer);
  heldTimer = setTimeout(() => {
    if (!held || (held.hash === location.hash && isWriting())) return;
    const { hash, draw } = held;
    held = null;
    if (hash === location.hash) void draw();
  }, HELD_DELAY_MS);
}

/**
 * Tira da tela, sem redesenhar, as publicações de conta bloqueada ou apagadas pelo autor: a rede entrega remoção de qualquer um.
 * @returns {Promise<boolean>} `true` se saiu a publicação em que a pessoa escreve.
 */
async function dropRemovedCards() {
  const gone = await Promise.all(cardsOnScreen().map(async (item) => {
    if (!item.author) return item.form?.dataset.gone === "1";
    if (!isUserBlocked(item.author) && (await getTombstone(item.id, item.author))?.author !== item.author) return false;
    retractCard(item);
    return Boolean(item.form);
  }));
  return gone.includes(true);
}

/**
 * Redesenha a tela ou, se alguém escreve nela, guarda o redesenho e só tira o que foi apagado ou bloqueado. O tópico não espera,
 * porque troca só o que está em volta do campo, a menos que ele mesmo tenha saído.
 * @param {{name: string}} cur Rota atual.
 * @param {() => unknown} draw Redesenho.
 * @returns {Promise<void>}
 */
async function redrawOrHold(cur, draw) {
  if (!isWriting()) {
    draw();
    return;
  }
  const { hash } = location;
  const gone = await dropRemovedCards();
  if (location.hash !== hash) return;
  if (cur.name === "topic" && !gone) {
    draw();
    return;
  }
  held = { hash, draw };
  runHeldRedraw(); // a pessoa pode ter terminado durante a consulta
}

/**
 * Guarda um redesenho pedido pelo app ou por outra aba, se o foco está num dos campos, ou se há texto não enviado na
 * assembleia ou num comentário, e a conta ainda é a que abriu a tela.
 * @param {() => unknown} draw Redesenho.
 * @param {string} fields Seletor dos campos.
 * @returns {boolean} `true` se guardou.
 */
function holdWhileTyping(draw, fields) {
  const owner = document.getElementById?.("feed-inline-composer")?.dataset?.account;
  const writing = document.activeElement?.closest?.(fields)
    || (fields.includes("[data-assembly-form]") && isWritingAssembly())
    || (fields.includes(".post-comment-composer") && isWritingComment());
  if (!writing || (owner && owner !== getCachedRouteIdSync())) {
    held = null; // quem pediu desenha agora
    return false;
  }
  held = { hash: location.hash, draw };
  void dropRemovedCards();
  return true;
}

/**
 * Redesenha a rota atual quando chega um post pela rede.
 *
 * @param {object} cur Rota atual.
 * @param {object} item Post recebido.
 */
function refreshRouteForGossip(cur, item) {
  if (cur.name === "home") {
    void redrawOrHold(cur, () => showHome(cur.feed));
  } else if (cur.name === "community" && cur.id === item.communityId) {
    void redrawOrHold(cur, () => redrawOpenScreen(cur));
  } else if (cur.name === "proposal" && (cur.proposalId === item.proposalId || cur.proposalId === item.id)) {
    void redrawOpenScreen(cur);
  } else if (cur.name === "topic" && (cur.id === item.id || cur.id === item.replyTo)) {
    void redrawOrHold(cur, () => redrawOpenScreen(cur));
  } else if (cur.name === "tag-feed" && cur.slug) {
    void redrawOrHold(cur, () => showTagFeed(cur.slug));
  }
}

const GOSSIP_TOAST_MAP = {
  listing: (item) => `Nova oferta na feira: ${item.title?.slice(0, 24) || "..."}`,
  "governance-proposal": (item) => `Nova proposta de governança: ${item.title?.slice(0, 24) || "..."}`,
  "governance-vote": () => "Novo voto registrado na proposta!",
  "frame-action": () => "Nova interação no mini-app do post!",
};

/**
 * Mostra o aviso de que chegou um post ou atualização pela rede.
 *
 * @param {object} item Post recebido.
 */
function showGossipToast(item) {
  if (!item?.type) return;
  if (item.type === "topic") {
    const isUpdate = Boolean(item.editedAt && item.editedAt > 0);
    share.showToast(isUpdate ? "Publicação atualizada na rede." : `Novo post na rede: ${item.title?.slice(0, 24) || "..."}`);
    return;
  }
  const msgFn = GOSSIP_TOAST_MAP[item.type];
  if (msgFn) share.showToast(msgFn(item));
}

/**
 * Reflete na rota atual a remoção de um post (tumba) recebida pela rede.
 *
 * @param {object} tombstone Marca de remoção.
 * @param {object} cur Rota atual.
 */
function handleGossipTombstone(tombstone, cur) {
  if (cur.name === "home") {
    void redrawOrHold(cur, () => showHome(cur.feed));
  } else if (cur.name === "community") {
    void redrawOrHold(cur, () => redrawOpenScreen(cur));
  } else if (cur.name === "topic" && cur.id === tombstone.id) {
    void leaveRemovedTopic();
  } else if (cur.name === "tag-feed" && cur.slug) {
    void redrawOrHold(cur, () => showTagFeed(cur.slug));
  } else if (isWriting()) {
    void dropRemovedCards();
  }
}

/** Volta para a Ágora quando o tópico aberto foi apagado; se a pessoa escreve nele, só depois que ela terminar. */
async function leaveRemovedTopic() {
  const goHome = () => { location.hash = "#/"; };
  if (!isWritingComment()) {
    goHome();
    return;
  }
  const { hash } = location;
  if (!(await dropRemovedCards()) || location.hash !== hash) return;
  held = { hash, draw: goHome };
  runHeldRedraw();
}

/**
 * Redesenha a rota atual depois da sincronização com a memória central.
 */
function refreshAfterCentralMemorySync() {
  const cur = parseRoute();
  if (cur.name === "home") {
    void redrawOrHold(cur, () => showHome(cur.feed));
  } else if (cur.name === "tag-feed" && cur.slug) {
    void redrawOrHold(cur, () => showTagFeed(cur.slug));
  } else if (Object.hasOwn(SCREEN_REDRAWS, cur.name)) {
    void redrawOrHold(cur, () => redrawOpenScreen(cur));
  }
}

/**
 * S30-S5: sincronização entre abas; import dinâmico — incluir em `SHELL_ASSETS` quando o PR tocar `sw.js`.
 *
 * @returns {void}
 */
export function wireTabSyncAtBoot() {
  void import("../identity/index.js").then((identity) => {
    identity.startTabSync({
      onReload: ({ reason }) => {
        if (reason === "identity") {
          clearInFlight("profile-onchain:");
          void syncIdentity();
        }
        void route();
      },
    });
  });
}

/** Acerta os selos de rede da tela com a conexão de agora. */
function syncNetworkChips() {
  refreshNetworkChips(renderNetworkChip(peers.getPeerMetrics(), peers.getRtcStatus(), peers.getPeerSettings()));
}

/**
 * Registra ouvintes de gossip, sinalização e recompensa de voxel local.
 *
 * @returns {void}
 */
export function bindGossipSubscriptions() {
  peers.onGossipPost((item) => {
    const cur = parseRoute();
    if (item?.type === "reply" && item.replyTo) {
      handleGossipReply(item, cur);
      return;
    }
    refreshRouteForGossip(cur, item);
    showGossipToast(item);
  });

  peers.onGossipTombstone((tombstone) => {
    handleGossipTombstone(tombstone, parseRoute());
  });

  onWritingMayEnd(runHeldRedraw);
  setRedrawHold(holdWhileTyping);

  for (const event of ["online", "offline", "vox:aparelhos-mudou"]) globalThis.addEventListener?.(event, syncNetworkChips);
  peers.onSignalingHealth((down) => {
    syncNetworkChips();
    share.showToast(honestMessage(down ? "signalingDown" : "signalingBack"), down ? "warning" : "info");
  });

  centralMemory.startCentralMemoryLoop({
    onHydrated: () => refreshAfterCentralMemorySync(),
  });

  void voxels.triggerLocalNodeBoostReward({
    checkRelayFn: peers.checkDesktopRelay,
    toastFn: share.showToast,
  });
}
