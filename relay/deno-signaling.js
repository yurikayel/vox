// Servidor de Sinalização WebRTC Vox para Deno Deploy / Edge Runtime
// PAUSADO (2026-11): o deploy no Deno foi descontinuado por enquanto — sem deno.json
// nem entrypoint na raiz, e os endpoints *.deno.net saíram de client/config/signaling.json.
// Para reativar: recriar deno.json (entrypoint relay/deno-signaling.js), religar o projeto
// no Deno Deploy e devolver os wss:// ao signaling.json e ao sentinel-keepalive.yml.
// Compatível com RFC 6455 e protocolo de mensagens do Vox (register, offer, answer, ice)
// Usa BroadcastChannel para sincronizar nós de borda globalmente sem banco de dados.

const channel = new BroadcastChannel("vox-mesh-signaling");
const peers = new Map(); // peerId -> WebSocket
const addresses = new Map(); // peerId -> Arweave address
const dmPubs = new Map(); // peerId -> public JWK
const resumeTokens = new Map(); // peerId -> token de retomada, entregue só ao dono da conexão

Deno.serve((req) => {
  const url = new URL(req.url);

  // Requisição HTTP de Health Check e Status
  if (req.headers.get("upgrade")?.toLowerCase() !== "websocket") {
    if (url.pathname === "/" || url.pathname === "/health" || url.pathname === "/status" || url.pathname === "/ping") {
      return new Response(
        JSON.stringify({
          status: "ok",
          service: "vox-signaling",
          version: "1.0.0",
          platform: "deno-edge",
          peers: peers.size,
          timestamp: Date.now(),
        }),
        {
          status: 200,
          headers: {
            "content-type": "application/json",
            "access-control-allow-origin": "*",
            "access-control-allow-methods": "GET, HEAD, OPTIONS",
          },
        }
      );
    }
    return new Response(JSON.stringify({ error: "not_found" }), {
      status: 404,
      headers: { "content-type": "application/json" },
    });
  }

  // Upgrade para WebSocket RFC 6455
  const { socket, response } = Deno.upgradeWebSocket(req);
  let currentPeerId = null;

  socket.onmessage = (event) => {
    try {
      const msg = JSON.parse(event.data);
      const mtype = msg.type;

      if (mtype === "register" && msg.peerId) {
        const claimed = String(msg.peerId);
        const holder = peers.get(claimed);
        if (holder && holder !== socket && !tokenMatches(claimed, msg.resumeToken)) {
          // peerId ativo em outra conexão e sem prova de posse: o dono segue intocado.
          socket.send(JSON.stringify({ type: "error", error: "peer_id_in_use", peerId: claimed }));
          return;
        }
        currentPeerId = claimed;
        peers.set(currentPeerId, socket);
        resumeTokens.set(currentPeerId, newResumeToken());
        recordIdentity(currentPeerId, msg);

        const otherPeers = Array.from(peers.keys()).filter((id) => id !== currentPeerId);
        const addressMap = {};
        for (const [id, addr] of addresses.entries()) {
          if (id !== currentPeerId) {
            addressMap[addr] = { peerId: id, dmPub: dmPubs.get(id) };
          }
        }

        socket.send(
          JSON.stringify({
            type: "registered",
            peerId: currentPeerId,
            peers: otherPeers,
            addressMap,
            resumeToken: resumeTokens.get(currentPeerId),
          })
        );

        const joinMsg = {
          type: "peer-joined",
          peerId: currentPeerId,
          // Só o que o relay aceitou: o que outro dono vivo já segura não é repassado.
          address: addresses.get(currentPeerId) || "",
          dmPub: dmPubs.get(currentPeerId) ?? null,
        };
        broadcastLocal(currentPeerId, joinMsg);
        channel.postMessage({ kind: "broadcast", from: currentPeerId, data: joinMsg });
      } else if (mtype === "offer" || mtype === "answer" || mtype === "ice") {
        msg.from = currentPeerId;
        const target = peers.get(msg.to);
        if (target && target.readyState === WebSocket.OPEN) {
          target.send(JSON.stringify(msg));
        } else {
          channel.postMessage({ kind: "route", to: msg.to, data: msg });
        }
      } else if (mtype === "ping") {
        socket.send(JSON.stringify({ type: "pong" }));
      }
    } catch {}
  };

  socket.onclose = () => {
    if (currentPeerId) {
      cleanupPeer(currentPeerId, socket);
      currentPeerId = null;
    }
  };

  socket.onerror = () => {
    if (currentPeerId) {
      cleanupPeer(currentPeerId, socket);
      currentPeerId = null;
    }
  };

  return response;
});

channel.onmessage = (event) => {
  const { kind, to, from, data } = event.data || {};
  if (kind === "broadcast") {
    broadcastLocal(from, data);
  } else if (kind === "route" && to) {
    const target = peers.get(to);
    if (target && target.readyState === WebSocket.OPEN) {
      target.send(JSON.stringify(data));
    }
  }
};

/** Token aleatório de 128 bits em hexadecimal. */
function newResumeToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Diz se `token` é o de retomada vigente do par (comparação sem parar no primeiro byte diferente). */
function tokenMatches(peerId, token) {
  const expected = resumeTokens.get(peerId);
  if (typeof token !== "string" || !expected || token.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i += 1) diff |= token.charCodeAt(i) ^ expected.charCodeAt(i);
  return diff === 0;
}

/** Diz se outro par conectado já responde por `address`. */
function addressHeldByOther(address, peerId) {
  for (const [id, held] of addresses.entries()) {
    if (id !== peerId && held === address) return true;
  }
  return false;
}

/** Guarda endereço e chave do registro, salvo se o endereço já tem dono conectado (o dono mantém os dois). */
function recordIdentity(peerId, msg) {
  const address = msg.address ? String(msg.address) : "";
  if (address && addressHeldByOther(address, peerId)) return;
  if (address) addresses.set(peerId, address);
  if (msg.dmPub) dmPubs.set(peerId, msg.dmPub);
}

function cleanupPeer(peerId, socket) {
  if (!peerId) return;
  if (socket && peers.get(peerId) !== socket) return; // conexão já substituída pelo dono: não derruba a nova
  const ws = peers.get(peerId);
  peers.delete(peerId);
  addresses.delete(peerId);
  dmPubs.delete(peerId);
  resumeTokens.delete(peerId);
  if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
    try { ws.close(); } catch {}
  }
  const leftMsg = { type: "peer-left", peerId };
  broadcastLocal(peerId, leftMsg);
  try {
    channel.postMessage({ kind: "broadcast", from: peerId, data: leftMsg });
  } catch {}
}

function broadcastLocal(excludeId, data) {
  const raw = JSON.stringify(data);
  const dead = [];
  for (const [id, ws] of peers.entries()) {
    if (id === excludeId) continue;
    if (ws.readyState === WebSocket.OPEN) {
      try {
        ws.send(raw);
      } catch {
        dead.push(id);
      }
    } else if (ws.readyState === WebSocket.CLOSED || ws.readyState === WebSocket.CLOSING) {
      dead.push(id);
    }
  }
  for (const deadId of dead) {
    cleanupPeer(deadId);
  }
}
