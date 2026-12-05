/**
 * @file Teto de conexões WebSocket simultâneas por IP na sinalização Python: um IP não ocupa todas as vagas.
 * Sobe o relay real com `VOX_SIGNAL_MAX_PER_IP=2` e abre três WebSockets do mesmo IP.
 */
import test from "node:test";
import assert from "node:assert/strict";
import net from "node:net";
import { spawn } from "node:child_process";

const livrePorta = () =>
  new Promise((resolve) => {
    const srv = net.createServer();
    srv.listen(0, "127.0.0.1", () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });

const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

/** Faz o handshake WebSocket cru e devolve o socket e a linha de status. */
function abrir(port) {
  return new Promise((resolve, reject) => {
    const sock = net.connect(port, "127.0.0.1");
    sock.once("error", reject);
    sock.once("data", (d) => resolve({ sock, status: d.toString("latin1").split("\r\n")[0] }));
    sock.write(
      `GET / HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n` +
        "Sec-WebSocket-Key: dGVzdGUtdGV0by1pcA==\r\nSec-WebSocket-Version: 13\r\n\r\n",
    );
  });
}

test("a terceira conexão do mesmo IP leva 429 e a vaga volta quando uma fecha", async (t) => {
  const port = await livrePorta();
  const filho = spawn("python", ["relay/signaling.py", "--port", String(port), "--host", "127.0.0.1"], {
    stdio: "ignore",
    env: { ...process.env, VOX_SIGNAL_MAX_PER_IP: "2" },
  });
  const socks = [];
  t.after(() => {
    socks.forEach((s) => s.destroy());
    filho.kill();
  });
  let pronto = false;
  for (let i = 0; i < 150 && !pronto; i++) {
    try {
      pronto = (await fetch(`http://127.0.0.1:${port}/health`)).ok;
    } catch {
      await esperar(100);
    }
  }
  assert.ok(pronto, "o relay subiu");

  const a = await abrir(port);
  const b = await abrir(port);
  socks.push(a.sock, b.sock);
  assert.match(a.status, /101/);
  assert.match(b.status, /101/);
  const c = await abrir(port);
  socks.push(c.sock);
  assert.match(c.status, /429/);

  a.sock.destroy();
  let reaberta = "";
  for (let i = 0; i < 50 && !/101/.test(reaberta); i++) {
    await esperar(100);
    const d = await abrir(port);
    socks.push(d.sock);
    reaberta = d.status;
  }
  assert.match(reaberta, /101/);
});
