"""Caixa de DM: reenvio do mesmo id e apagar com registro ilegível."""

import copy
import http.client
import json
import tempfile
import threading
import unittest
from http.server import HTTPServer
from pathlib import Path
from unittest import mock

from relay import inbox, server

TOKEN = "ab" * 16
HASH = __import__("hashlib").sha256(bytes.fromhex(TOKEN)).hexdigest()


def envelope(msg_id="dm_1", ct="ct", with_del=True):
    env = {"id": msg_id, "v": 2, "ephPub": "pub", "ct": ct}
    if with_del:
        env["del"] = {"hash": HASH, "ct": "sealed"}
    return env


class _Base(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        previous = inbox.INBOX_DIR
        inbox.set_inbox_dir(Path(tmp.name))
        self.addCleanup(inbox.set_inbox_dir, previous)

    def arquivo(self):
        return inbox.INBOX_DIR / "vx_dest" / "dm_1.json"


class TestReenvio(_Base):
    def test_reenvio_identico_da_outbox_continua_valendo(self):
        inbox.store_envelope("vx_dest", envelope())
        self.assertEqual(inbox.store_envelope("vx_dest", copy.deepcopy(envelope()))["status"], "queued")

    def test_mesmo_id_com_outro_conteudo_e_recusado_e_nao_muda_o_arquivo(self):
        inbox.store_envelope("vx_dest", envelope())
        antes = self.arquivo().read_bytes()
        with self.assertRaises(inbox.InboxConflict):
            inbox.store_envelope("vx_dest", envelope(ct="trocada"))
        self.assertEqual(self.arquivo().read_bytes(), antes)

    def test_copiar_o_del_publico_nao_basta_para_trocar_a_mensagem(self):
        inbox.store_envelope("vx_dest", envelope())
        with self.assertRaises(inbox.InboxConflict):
            inbox.store_envelope("vx_dest", envelope(ct="outra"))
        self.assertEqual(inbox.get_envelopes("vx_dest")[0]["ct"], "ct")

    def test_registro_antigo_sem_delhash_tambem_nao_e_regravado_com_outro_conteudo(self):
        inbox.store_envelope("vx_dest", envelope(with_del=False))
        with self.assertRaises(inbox.InboxConflict):
            inbox.store_envelope("vx_dest", envelope(ct="trocada"))

    def test_registro_corrompido_pode_ser_regravado(self):
        inbox.store_envelope("vx_dest", envelope())
        self.arquivo().write_text("{lixo", encoding="utf-8")
        self.assertEqual(inbox.store_envelope("vx_dest", envelope(ct="nova"))["status"], "queued")

    def test_conflito_e_value_error(self):
        self.assertTrue(issubclass(inbox.InboxConflict, ValueError))

    def test_http_responde_409(self):
        httpd = HTTPServer(("127.0.0.1", 0), server.VoxRelayHandler)
        threading.Thread(target=httpd.serve_forever, daemon=True).start()
        self.addCleanup(httpd.server_close)
        self.addCleanup(httpd.shutdown)
        inbox.store_envelope("vx_dest", envelope())
        conn = http.client.HTTPConnection("127.0.0.1", httpd.server_address[1])
        conn.request(
            "POST", "/inbox/vx_dest", json.dumps(envelope(ct="trocada")),
            {"Content-Type": "application/json", "Origin": "http://localhost:8000"},
        )
        self.assertEqual(conn.getresponse().status, 409)


class TestApagar(_Base):
    def test_token_certo_apaga(self):
        inbox.store_envelope("vx_dest", envelope())
        self.assertEqual(inbox.delete_envelope("vx_dest", "dm_1", TOKEN), inbox.DELETED)

    def test_token_errado_nao_apaga(self):
        inbox.store_envelope("vx_dest", envelope())
        self.assertEqual(inbox.delete_envelope("vx_dest", "dm_1", "cd" * 16), inbox.FORBIDDEN)
        self.assertTrue(self.arquivo().is_file())

    def test_erro_de_leitura_nao_apaga(self):
        inbox.store_envelope("vx_dest", envelope())
        with mock.patch.object(Path, "read_text", side_effect=OSError("falhou")):
            self.assertEqual(inbox.delete_envelope("vx_dest", "dm_1", None), inbox.FORBIDDEN)
        self.assertTrue(self.arquivo().is_file())

    def test_json_ilegivel_nao_apaga_sem_token(self):
        inbox.store_envelope("vx_dest", envelope())
        self.arquivo().write_text("{lixo", encoding="utf-8")
        self.assertEqual(inbox.delete_envelope("vx_dest", "dm_1", None), inbox.FORBIDDEN)
        self.assertTrue(self.arquivo().is_file())

    def test_legado_sem_delhash_apaga_sem_token_compatibilidade_v1(self):
        inbox.store_envelope("vx_dest", envelope(with_del=False))
        self.assertEqual(inbox.delete_envelope("vx_dest", "dm_1", None), inbox.DELETED)
