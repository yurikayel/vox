"""Sinalização: teto de conexões simultâneas por IP (um IP não ocupa todas as vagas)."""

from __future__ import annotations

import base64
import socket
import threading
import time
import unittest
from unittest import mock

from relay import rate_limit, signaling

LOOPBACK = "127.0.0.1"
WAIT_SECONDS = 30


class TestResolveMaxPerIp(unittest.TestCase):
    def test_default_when_unset(self):
        self.assertEqual(signaling.resolve_max_per_ip({}), 8)

    def test_env_override(self):
        self.assertEqual(signaling.resolve_max_per_ip({"VOX_SIGNAL_MAX_PER_IP": "3"}), 3)

    def test_invalid_or_non_positive_falls_back(self):
        for raw in ("nope", "0", "-2", ""):
            self.assertEqual(signaling.resolve_max_per_ip({"VOX_SIGNAL_MAX_PER_IP": raw}), 8, raw)


class TestIpConnectionCounter(unittest.TestCase):
    def test_acquire_up_to_limit_then_refuse_and_release_reopens(self):
        counter = signaling.IpConnectionCounter(2)
        self.assertTrue(counter.acquire("1.1.1.1"))
        self.assertTrue(counter.acquire("1.1.1.1"))
        self.assertFalse(counter.acquire("1.1.1.1"))
        self.assertTrue(counter.acquire("2.2.2.2"), "outro IP não é afetado")
        counter.release("1.1.1.1")
        self.assertTrue(counter.acquire("1.1.1.1"))

    def test_release_to_zero_drops_entry(self):
        counter = signaling.IpConnectionCounter(1)
        counter.acquire("1.1.1.1")
        counter.release("1.1.1.1")
        self.assertEqual(counter.tracked(), 0)
        counter.release("1.1.1.1")  # liberar de novo não quebra nem fica negativo
        self.assertTrue(counter.acquire("1.1.1.1"))
        self.assertFalse(counter.acquire("1.1.1.1"))


class TestSignalingPerIpCap(unittest.TestCase):
    def setUp(self):
        self._sockets = []
        policies = {n: rate_limit.Policy(60000, 100000) for n in rate_limit.DEFAULT_POLICIES}
        patcher = mock.patch.object(rate_limit, "LIMITER", rate_limit.RateLimiter(policies))
        patcher.start()
        self.addCleanup(patcher.stop)
        patcher = mock.patch.object(signaling, "IP_CONNECTIONS", signaling.IpConnectionCounter(2))
        patcher.start()
        self.addCleanup(patcher.stop)
        self.server = signaling.ThreadedTCPServer((LOOPBACK, 0), signaling.WebSocketHandler, max_connections=16)
        self.port = self.server.server_address[1]
        thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        thread.start()
        self.addCleanup(self._stop, thread)

    def _stop(self, thread):
        for sock in self._sockets:
            sock.close()
        self.server.shutdown()
        self.server.server_close()
        thread.join(timeout=5)

    def handshake(self):
        sock = socket.create_connection((LOOPBACK, self.port), timeout=3)
        self._sockets.append(sock)
        key = base64.b64encode(b"per-ip-cap-key").decode("ascii")
        sock.sendall(
            (
                f"GET / HTTP/1.1\r\nHost: {LOOPBACK}:{self.port}\r\nUpgrade: websocket\r\n"
                f"Connection: Upgrade\r\nSec-WebSocket-Key: {key}\r\nSec-WebSocket-Version: 13\r\n\r\n"
            ).encode("ascii")
        )
        return sock, sock.recv(1024).decode("latin1")

    def test_third_connection_from_same_ip_is_refused_and_slot_returns_on_close(self):
        first, r1 = self.handshake()
        _second, r2 = self.handshake()
        self.assertIn("101 Switching Protocols", r1)
        self.assertIn("101 Switching Protocols", r2)
        _third, r3 = self.handshake()
        self.assertIn("429 Too Many Requests", r3)
        self.assertIn("Retry-After:", r3)
        first.close()
        deadline = time.monotonic() + WAIT_SECONDS
        status = ""
        while "101" not in status and time.monotonic() < deadline:
            _s, status = self.handshake()
            time.sleep(0.02)
        self.assertIn("101 Switching Protocols", status)

    def test_rejected_handshake_does_not_leak_a_slot(self):
        for _ in range(6):  # pedido HTTP comum (sem Sec-WebSocket-Key) não consome vaga
            sock = socket.create_connection((LOOPBACK, self.port), timeout=3)
            self._sockets.append(sock)
            sock.sendall(f"GET /health HTTP/1.1\r\nHost: {LOOPBACK}\r\nConnection: close\r\n\r\n".encode())
            sock.recv(256)
        _s, r = self.handshake()
        self.assertIn("101 Switching Protocols", r)


if __name__ == "__main__":
    unittest.main()
