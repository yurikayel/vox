"""Caixa de entrada: aceita envelope de DM v1 (antigo) e v2 (assinado); recusa versão desconhecida."""

import tempfile
import unittest
from pathlib import Path

from relay import inbox


class InboxEnvelopeVersionTest(unittest.TestCase):
    """O relay é cego ao conteúdo, mas só guarda formatos de envelope que conhece."""

    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.addCleanup(inbox.set_inbox_dir, inbox.INBOX_DIR)
        inbox.set_inbox_dir(Path(self._tmp.name) / "inbox")

    @staticmethod
    def _env(version, msg_id):
        return {"v": version, "id": msg_id, "ephPub": {"kty": "EC"}, "ct": "c", "from": ""}

    def test_aceita_v1_e_v2_e_recusa_outra_versao(self):
        """v2 (remetente dentro do cifrado, `from` vazio) é guardado como o v1."""
        for version in (1, 2):
            res = inbox.store_envelope("vx_bob", self._env(version, f"m{version}"))
            self.assertEqual(res["status"], "queued")
        with self.assertRaises(ValueError):
            inbox.store_envelope("vx_bob", self._env(3, "m3"))


if __name__ == "__main__":
    unittest.main()
