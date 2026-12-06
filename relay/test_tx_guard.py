"""Busca de transação nos gateways: cache negativo, teto de buscas simultâneas e limite por IP."""

import http.client
import tempfile
import threading
import unittest
from http.server import HTTPServer
from pathlib import Path
from unittest import mock

from relay import rate_limit, server, tx_guard


class FakeClock:
    def __init__(self):
        self.now = 100.0

    def __call__(self):
        return self.now


class TestTxFetchGuard(unittest.TestCase):
    def setUp(self):
        self.clock = FakeClock()
        self.guard = tx_guard.TxFetchGuard(
            clock=self.clock, negative_ttl=60.0, max_negative=3, max_concurrent=2
        )

    def test_ausente_lembrado_ate_o_prazo(self):
        self.assertFalse(self.guard.known_missing("a"))
        self.guard.remember_missing("a")
        self.assertTrue(self.guard.known_missing("a"))
        self.clock.now += 59.9
        self.assertTrue(self.guard.known_missing("a"))
        self.clock.now += 0.1
        self.assertFalse(self.guard.known_missing("a"), "no prazo exato a lembrança expira")

    def test_expirado_sai_do_mapa(self):
        self.guard.remember_missing("a")
        self.clock.now += 61
        self.guard.known_missing("a")
        self.assertEqual(self.guard.negative_size(), 0)

    def test_teto_do_cache_negativo_descarta_o_mais_antigo(self):
        for tx in ("a", "b", "c", "d"):
            self.guard.remember_missing(tx)
        self.assertEqual(self.guard.negative_size(), 3)
        self.assertFalse(self.guard.known_missing("a"))
        self.assertTrue(self.guard.known_missing("d"))

    def test_lembrar_de_novo_renova_o_prazo_sem_duplicar(self):
        self.guard.remember_missing("a")
        self.clock.now += 50
        self.guard.remember_missing("a")
        self.clock.now += 50
        self.assertTrue(self.guard.known_missing("a"))
        self.assertEqual(self.guard.negative_size(), 1)

    def test_buscas_simultaneas_tem_teto(self):
        self.assertTrue(self.guard.try_acquire())
        self.assertTrue(self.guard.try_acquire())
        self.assertFalse(self.guard.try_acquire())
        self.guard.release()
        self.assertTrue(self.guard.try_acquire())

    def test_padroes(self):
        self.assertEqual(tx_guard.NEGATIVE_TTL_SECONDS, 60.0)
        self.assertEqual(tx_guard.MAX_NEGATIVE_ENTRIES, 1024)
        self.assertEqual(tx_guard.MAX_CONCURRENT_FETCHES, 8)
        self.assertEqual(rate_limit.DEFAULT_POLICIES["tx_fetch"], rate_limit.Policy(30, 10))


TX_A = "A" * 43
TX_B = "B" * 43
TX_C = "C" * 43


class _Gateway:
    """Resposta falsa do gateway para `urlopen`."""

    status = 200
    headers = {}

    def __init__(self, body=b"{}"):
        self._body = body

    def read(self, size=-1):
        return self._body

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False


class TestTxRota(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        patcher = mock.patch.object(server, "CACHE_DIR", Path(self.tmp.name) / "cache")
        patcher.start()
        self.addCleanup(patcher.stop)
        server.ensure_cache_dir()
        self.guard = tx_guard.TxFetchGuard(max_concurrent=1)
        guard_patch = mock.patch.object(tx_guard, "GUARD", self.guard)
        guard_patch.start()
        self.addCleanup(guard_patch.stop)
        self.limiter = rate_limit.RateLimiter({"tx_fetch": rate_limit.Policy(60, 2)})
        limiter_patch = mock.patch.object(rate_limit, "LIMITER", self.limiter)
        limiter_patch.start()
        self.addCleanup(limiter_patch.stop)
        self.httpd = HTTPServer(("127.0.0.1", 0), server.VoxRelayHandler)
        self.port = self.httpd.server_address[1]
        threading.Thread(target=self.httpd.serve_forever, daemon=True).start()
        self.addCleanup(self.httpd.server_close)
        self.addCleanup(self.httpd.shutdown)

    def _get(self, tx_id):
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        conn.request("GET", f"/tx/{tx_id}")
        reply = conn.getresponse()
        reply.read()
        headers = dict(reply.getheaders())
        conn.close()
        return reply.status, headers

    def test_ausente_no_gateway_nao_volta_a_bater_la_dentro_do_prazo(self):
        with mock.patch.object(
            server.urllib.request, "urlopen", side_effect=OSError("fora")
        ) as opened:
            self.assertEqual(self._get(TX_A)[0], 404)
            calls_first = opened.call_count
            self.assertEqual(self._get(TX_A)[0], 404)
            self.assertEqual(opened.call_count, calls_first, "2ª leitura sai do cache negativo")

    def test_cache_negativo_nao_gasta_ficha_de_limite(self):
        with mock.patch.object(server.urllib.request, "urlopen", side_effect=OSError("fora")):
            self._get(TX_A)
            for _ in range(5):
                self.assertEqual(self._get(TX_A)[0], 404)

    def test_limite_por_ip_nas_buscas_externas_devolve_429_com_retry_after(self):
        with mock.patch.object(
            server.urllib.request, "urlopen", side_effect=OSError("fora")
        ) as opened:
            self.assertEqual(self._get(TX_A)[0], 404)
            self.assertEqual(self._get(TX_B)[0], 404)
            status, headers = self._get(TX_C)
            self.assertEqual(status, 429)
            self.assertGreaterEqual(int(headers["Retry-After"]), 1)
            self.assertEqual(opened.call_count, 2 * len(server.UPSTREAM_GATEWAYS))

    def test_acerto_de_cache_em_disco_nao_gasta_ficha(self):
        server.store_cache_entry_with_quota(server.CACHE_DIR / TX_A, b"{}")
        for _ in range(5):
            self.assertEqual(self._get(TX_A)[0], 200)

    def test_sem_vaga_de_busca_responde_503_e_nao_prende_a_conexao(self):
        self.assertTrue(self.guard.try_acquire())
        with mock.patch.object(server.urllib.request, "urlopen") as opened:
            status, headers = self._get(TX_A)
        self.assertEqual(status, 503)
        self.assertEqual(headers["Retry-After"], "1")
        opened.assert_not_called()

    def test_vaga_e_devolvida_depois_da_busca(self):
        with mock.patch.object(server.urllib.request, "urlopen", return_value=_Gateway()):
            self.assertEqual(self._get(TX_A)[0], 200)
        self.assertTrue(self.guard.try_acquire())

    def test_busca_que_acha_nao_vira_cache_negativo(self):
        with mock.patch.object(server.urllib.request, "urlopen", return_value=_Gateway()):
            self.assertEqual(self._get(TX_A)[0], 200)
        self.assertFalse(self.guard.known_missing(TX_A))


if __name__ == "__main__":
    unittest.main()
