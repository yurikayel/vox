/**
 * @file Nó de sinalização falso, em memória, que fala o protocolo do relay (`register`, `registered`, `peer-joined`,
 * `peer-left`, `offer`, `answer`, `ice`, `ping`/`pong` e o erro `peer_id_in_use`) por um `WebSocket` falso. Serve para testar o
 * cliente de sinalização e o transporte reais da Mesa sem rede: tudo é entregue por microtarefa, sem timers.
 */

/** Entrega um quadro ao socket, por microtarefa, se ele ainda estiver aberto. */
function push(socket, obj) {
  queueMicrotask(() => { if (!socket.closed) socket.onmessage?.({ data: JSON.stringify(obj) }); });
}

/** Avisa todos os registrados, menos `exceptId`. */
function broadcast(node, exceptId, obj) {
  node.peers.forEach((socket, id) => { if (id !== exceptId) push(socket, obj); });
}

/** `register`: um id já ocupado por outra conexão (viva ou fantasma) recebe `peer_id_in_use` e o socket fica aberto. */
function register(node, socket, peerId) {
  const holder = node.peers.get(peerId);
  if (holder && holder !== socket) return push(socket, { type: "error", error: "peer_id_in_use", peerId });
  const others = [...node.peers.keys()].filter((id) => id !== peerId);
  node.peers.set(peerId, socket);
  socket.peerId = peerId;
  push(socket, { type: "registered", peerId, peers: others });
  broadcast(node, peerId, { type: "peer-joined", peerId });
  return undefined;
}

/** O socket saiu (fechou ou o nó o derrubou): libera o id e avisa os outros. */
function leave(node, socket) {
  if (!socket.peerId || node.peers.get(socket.peerId) !== socket) return;
  node.peers.delete(socket.peerId);
  broadcast(node, socket.peerId, { type: "peer-left", peerId: socket.peerId });
}

function route(node, socket, msg) {
  node.log.push({ ...msg, from: socket.peerId });
  if (msg.type === "register") return register(node, socket, msg.peerId);
  if (msg.type === "ping") return push(socket, { type: "pong" });
  const target = node.peers.get(msg.to);
  if (target && ["offer", "answer", "ice"].includes(msg.type)) push(target, { ...msg, from: socket.peerId });
  return undefined;
}

/**
 * Cria o nó falso.
 * @returns {{ WebSocket: Function, sockets: object[], peers: Map<string, object>, log: object[], ghost: (id: string) => object, attach: (id: string) => object, drop: (socket: object) => void }}
 *   `WebSocket`: classe para `WebSocketImpl`; `ghost(id)`: ocupa o id com uma conexão antiga que não responde;
 *   `attach(id)`: registra um par cru (sem cliente) e guarda o que ele recebe em `inbox`; `drop(socket)`: o nó fecha a conexão.
 */
export function createFakeSignalingNode() {
  const node = { sockets: [], peers: new Map(), log: [] };
  class NodeSocket {
    constructor(url) {
      Object.assign(this, { url, closed: false, peerId: "" });
      node.sockets.push(this);
      queueMicrotask(() => { if (!this.closed) this.onopen?.(); });
    }
    send(text) { if (!this.closed) route(node, this, JSON.parse(text)); }
    close() { if (this.closed) return; this.closed = true; leave(node, this); }
  }
  node.WebSocket = NodeSocket;
  node.ghost = (id) => { const s = { peerId: id, closed: false }; node.peers.set(id, s); return s; };
  node.attach = (id) => {
    const s = { peerId: id, closed: false, inbox: [], onmessage: (ev) => s.inbox.push(JSON.parse(ev.data)) };
    node.peers.set(id, s);
    broadcast(node, id, { type: "peer-joined", peerId: id });
    return s;
  };
  node.drop = (socket) => { if (socket.closed) return; socket.closed = true; leave(node, socket); socket.onclose?.(); };
  return node;
}
