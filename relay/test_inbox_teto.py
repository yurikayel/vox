"""Teto de envelopes por caixa do inbox."""

import http.client
import json
import tempfile
import threading
import time
import unittest
from http.server import HTTPServer
from pathlib import Path
from unittest import mock

from relay import inbox, server


def envelope(msg_id):
    return {"id": msg_id, "v": 2, "ephPub": "pub", "ct": "ct"}


class TestInboxTeto(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        previous = inbox.INBOX_DIR
        inbox.set_inbox_dir(Path(self._tmp.name))
        self.addCleanup(inbox.set_inbox_dir, previous)
        patcher = mock.patch.object(inbox, "MAX_ENVELOPES_PER_ADDRESS", 3)
        patcher.start()
        self.addCleanup(patcher.stop)

    def test_passou_do_teto_a_caixa_recusa(self):
        for n in range(3):
            inbox.store_envelope("vx_dest", envelope(f"m{n}"))
        with self.assertRaises(inbox.InboxFull):
            inbox.store_envelope("vx_dest", envelope("m3"))
        self.assertEqual(len(inbox.get_envelopes("vx_dest")), 3)

    def test_inbox_cheio_e_value_error(self):
        self.assertTrue(issubclass(inbox.InboxFull, ValueError))

    def test_reenviar_mesmo_id_com_a_caixa_cheia_nao_conta_como_novo(self):
        for n in range(3):
            inbox.store_envelope("vx_dest", envelope(f"m{n}"))
        self.assertEqual(inbox.store_envelope("vx_dest", envelope("m1"))["status"], "queued")

    def test_expirados_nao_ocupam_vaga(self):
        for n in range(3):
            inbox.store_envelope("vx_dest", envelope(f"m{n}"), ttl_seconds=-5)
        self.assertEqual(inbox.store_envelope("vx_dest", envelope("novo"))["status"], "queued")
        self.assertEqual([e["id"] for e in inbox.get_envelopes("vx_dest")], ["novo"])

    def test_cada_endereco_tem_a_sua_caixa(self):
        for n in range(3):
            inbox.store_envelope("vx_a", envelope(f"m{n}"))
        self.assertEqual(inbox.store_envelope("vx_b", envelope("m0"))["status"], "queued")

    def test_apagar_libera_vaga(self):
        for n in range(3):
            inbox.store_envelope("vx_dest", envelope(f"m{n}"))
        inbox.delete_envelope("vx_dest", "m0")
        self.assertEqual(inbox.store_envelope("vx_dest", envelope("m9"))["status"], "queued")

    def test_teto_padrao_e_500(self):
        with mock.patch.object(inbox, "MAX_ENVELOPES_PER_ADDRESS", 500):
            self.assertEqual(inbox.MAX_ENVELOPES_PER_ADDRESS, 500)
        self.assertEqual(inbox.DEFAULT_MAX_ENVELOPES_PER_ADDRESS, 500)


class TestInboxTetoHttp(unittest.TestCase):
    def test_http_responde_507_quando_a_caixa_esta_cheia(self):
        with tempfile.TemporaryDirectory() as tmp:
            previous = inbox.INBOX_DIR
            inbox.set_inbox_dir(Path(tmp))
            httpd = HTTPServer(("127.0.0.1", 0), server.VoxRelayHandler)
            threading.Thread(target=httpd.serve_forever, daemon=True).start()
            try:
                with mock.patch.object(inbox, "MAX_ENVELOPES_PER_ADDRESS", 1):
                    statuses = []
                    for n in range(2):
                        conn = http.client.HTTPConnection("127.0.0.1", httpd.server_address[1])
                        conn.request(
                            "POST",
                            "/inbox/vx_dest",
                            json.dumps(envelope(f"m{n}")),
                            {"Content-Type": "application/json"},
                        )
                        reply = conn.getresponse()
                        body = json.loads(reply.read())
                        statuses.append((reply.status, body))
                        conn.close()
                self.assertEqual(statuses[0][0], 200)
                self.assertEqual(statuses[1][0], 507)
                self.assertIn("error", statuses[1][1])
            finally:
                httpd.shutdown()
                httpd.server_close()
                inbox.set_inbox_dir(previous)
                time.sleep(0)


if __name__ == "__main__":
    unittest.main()
