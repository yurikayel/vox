"""Autoria na memória central: quem não é o autor não sobrescreve nem apaga o post."""

import tempfile
import unittest
from pathlib import Path

from relay import central_memory
from relay.genesis_data import GENESIS_MS

AUTHOR = "vx_autora"
OTHER = "vx_outro"
T1 = GENESIS_MS + 60_000
T2 = GENESIS_MS + 120_000
T3 = GENESIS_MS + 180_000


def topic(post_id, ts, **extra):
    return {"id": post_id, "type": "topic", "ts": ts, "title": "t", **extra}


def tombstone(post_id, ts, **extra):
    return {"id": post_id, "type": "tombstone", "editedAt": ts, **extra}


class TestAutoria(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self._previous = central_memory.MEMORY_DIR
        central_memory.set_memory_dir(Path(self._tmp.name) / "mem")

    def tearDown(self):
        central_memory.set_memory_dir(self._previous)
        self._tmp.cleanup()

    def _posts(self):
        return central_memory.load_state()["posts"]

    def test_edicao_sem_autor_nao_sobrescreve_post_com_autor(self):
        central_memory.ingest_event(topic("p", T1, author=AUTHOR))
        out = central_memory.ingest_event(topic("p", T2, title="trocado"))
        self.assertFalse(out["changed"])
        self.assertEqual(self._posts()["p"]["title"], "t")
        self.assertEqual(self._posts()["p"]["author"], AUTHOR)

    def test_edicao_de_outro_autor_continua_recusada(self):
        central_memory.ingest_event(topic("p", T1, author=AUTHOR))
        self.assertFalse(central_memory.ingest_event(topic("p", T2, author=OTHER))["changed"])

    def test_edicao_do_mesmo_autor_vale_inclusive_por_owner(self):
        central_memory.ingest_event(topic("p", T1, author=AUTHOR))
        self.assertTrue(
            central_memory.ingest_event(topic("p", T2, owner=AUTHOR, title="novo"))["changed"]
        )
        self.assertEqual(self._posts()["p"]["title"], "novo")

    def test_post_antigo_sem_autor_pode_ser_assumido(self):
        central_memory.ingest_event(topic("p", T1))
        self.assertTrue(central_memory.ingest_event(topic("p", T2, author=AUTHOR))["changed"])

    def test_tombstone_sem_autor_nao_apaga_post_com_autor(self):
        central_memory.ingest_event(topic("p", T1, author=AUTHOR))
        self.assertFalse(central_memory.ingest_event(tombstone("p", T3))["changed"])
        self.assertIn("p", self._posts())

    def test_tombstone_de_outro_autor_nao_apaga(self):
        central_memory.ingest_event(topic("p", T1, author=AUTHOR))
        self.assertFalse(central_memory.ingest_event(tombstone("p", T3, author=OTHER))["changed"])
        self.assertIn("p", self._posts())

    def test_tombstone_do_autor_apaga_inclusive_post_com_owner(self):
        central_memory.ingest_event(topic("p", T1, author=AUTHOR))
        central_memory.ingest_event(topic("q", T1, owner=AUTHOR))
        self.assertTrue(central_memory.ingest_event(tombstone("p", T3, author=AUTHOR))["changed"])
        self.assertTrue(central_memory.ingest_event(tombstone("q", T3, author=AUTHOR))["changed"])
        self.assertEqual(self._posts(), {})

    def test_tombstone_de_post_sem_autor_continua_valendo(self):
        central_memory.ingest_event(topic("p", T1))
        self.assertTrue(central_memory.ingest_event(tombstone("p", T3))["changed"])


    def test_data_futura_nao_trava_o_post_contra_a_lapide_do_autor(self):
        longe = 2**53
        central_memory.ingest_event(topic("p", longe, author=AUTHOR))
        out = central_memory.ingest_event(tombstone("p", GENESIS_MS + 999_000, author=AUTHOR))
        self.assertTrue(out["changed"])
        self.assertNotIn("p", self._posts())

    def test_lapide_com_data_futura_vale_como_agora(self):
        central_memory.ingest_event(topic("q", T1, author=AUTHOR))
        central_memory.ingest_event(tombstone("q", 2**53, author=AUTHOR))
        self.assertNotIn("q", self._posts())
        # reenvio do post antigo não ressuscita: a lápide ficou com a hora do servidor
        self.assertFalse(central_memory.ingest_event(topic("q", T2, author=AUTHOR))["changed"])


if __name__ == "__main__":
    unittest.main()
