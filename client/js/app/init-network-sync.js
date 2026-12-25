/** @file Gossip routing, signaling health, inter-tab sync, and central memory hydration. */
import * as share from "../share.js";
import * as centralMemory from "../central-memory.js";
import * as peers from "../peers.js";
import * as voxels from "../voxels.js";
import { honestMessage } from "../honest-errors.js";
import { parseRoute } from "./route-parse.js";
import { route } from "./navigation.js";
import { showHome, showTagFeed } from "./screens-home.js";
import { bumpReplyCount, appendInlineReply, isWritingComment } from "./compose-inline-replies.js";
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
    void redrawOpenScreen(cur);
  }
  share.showToast(`Nova resposta na publicação: ${(item.body || "").slice(0, 24)}…`);
}

/**
 * Se o redesenho desta tela deve esperar porque alguém escreve um comentário nela. A do tópico não espera: ela troca só o
 * que está em volta do campo.
 *
 * @param {{name: string}} cur Rota atual.
 * @returns {boolean}
 */
function mustHoldRedraw(cur) {
  return cur.name !== "topic" && isWritingComment();
}

/**
 * Redesenha a rota atual quando chega um post pela rede.
 *
 * @param {object} cur Rota atual.
 * @param {object} item Post recebido.
 */
function refreshRouteForGossip(cur, item) {
  if (mustHoldRedraw(cur)) return;
  if (cur.name === "home") {
    showHome(cur.feed);
  } else if (cur.name === "community" && cur.id === item.communityId) {
    void redrawOpenScreen(cur);
  } else if (cur.name === "proposal" && (cur.proposalId === item.proposalId || cur.proposalId === item.id)) {
    void redrawOpenScreen(cur);
  } else if (cur.name === "topic" && (cur.id === item.id || cur.id === item.replyTo)) {
    void redrawOpenScreen(cur);
  } else if (cur.name === "tag-feed" && cur.slug) {
    showTagFeed(cur.slug);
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
  if (mustHoldRedraw(cur)) return;
  if (cur.name === "home") {
    showHome(cur.feed);
  } else if (cur.name === "community") {
    void redrawOpenScreen(cur);
  } else if (cur.name === "topic" && cur.id === tombstone.id) {
    location.hash = "#/";
  } else if (cur.name === "tag-feed" && cur.slug) {
    showTagFeed(cur.slug);
  }
}

/**
 * Redesenha a rota atual depois da sincronização com a memória central.
 */
function refreshAfterCentralMemorySync() {
  const cur = parseRoute();
  if (mustHoldRedraw(cur)) return;
  if (cur.name === "home") {
    showHome(cur.feed);
  } else if (cur.name === "tag-feed" && cur.slug) {
    showTagFeed(cur.slug);
  } else if (Object.hasOwn(SCREEN_REDRAWS, cur.name)) {
    void redrawOpenScreen(cur);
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

  peers.onSignalingHealth((down) => {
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
