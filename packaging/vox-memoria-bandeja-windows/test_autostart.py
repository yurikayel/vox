"""Início automático da bandeja: o valor antigo migra para o novo só se existir, e nunca mexe no de outro pacote."""

from __future__ import annotations

import sys
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent))
import tray_app  # noqa: E402

OUTRO_PACOTE = "VoxPopuliZeroCentralMemory"


class FakeWinreg:
    """Registro em memória com a mesma superfície que `tray_app` usa de `winreg`."""

    HKEY_CURRENT_USER = "HKCU"
    KEY_SET_VALUE = 2
    REG_SZ = 1

    def __init__(self, valores: dict[str, str]) -> None:
        self.valores = valores

    def OpenKey(self, *_args):  # noqa: N802
        return self

    def __enter__(self):
        return self

    def __exit__(self, *_exc):
        return False

    def QueryValueEx(self, _key, name):  # noqa: N802
        if name not in self.valores:
            raise FileNotFoundError(name)
        return self.valores[name], self.REG_SZ

    def SetValueEx(self, _key, name, _r, _t, value):  # noqa: N802
        self.valores[name] = value

    def DeleteValue(self, _key, name):  # noqa: N802
        if name not in self.valores:
            raise FileNotFoundError(name)
        del self.valores[name]


class AutostartTests(unittest.TestCase):
    def _com(self, valores: dict[str, str]):
        return mock.patch.object(tray_app, "winreg", FakeWinreg(valores))

    def test_valor_antigo_migra_para_o_novo_e_o_outro_pacote_fica(self) -> None:
        valores = {tray_app.LEGACY_RUN_VALUE: "antigo", OUTRO_PACOTE: "central"}
        with self._com(valores):
            tray_app.migrate_autostart()
        self.assertIn(tray_app.RUN_VALUE, valores)
        self.assertNotIn(tray_app.LEGACY_RUN_VALUE, valores)
        self.assertEqual(valores[OUTRO_PACOTE], "central")

    def test_sem_valor_antigo_nada_e_criado(self) -> None:
        valores = {OUTRO_PACOTE: "central"}
        with self._com(valores):
            tray_app.migrate_autostart()
        self.assertEqual(valores, {OUTRO_PACOTE: "central"})

    def test_ligado_olha_o_novo_e_ate_migrar_o_antigo(self) -> None:
        for valores, esperado in (
            ({}, False),
            ({OUTRO_PACOTE: "x"}, False),
            ({tray_app.LEGACY_RUN_VALUE: "a"}, True),
            ({tray_app.RUN_VALUE: "n"}, True),
        ):
            with self._com(dict(valores)):
                self.assertIs(tray_app.autostart_enabled(), esperado, valores)

    def test_desligar_apaga_o_novo_e_o_antigo_deste_pacote_so(self) -> None:
        valores = {tray_app.RUN_VALUE: "n", tray_app.LEGACY_RUN_VALUE: "a", OUTRO_PACOTE: "central"}
        with self._com(valores):
            tray_app.set_autostart(False)
        self.assertEqual(valores, {OUTRO_PACOTE: "central"})


if __name__ == "__main__":
    unittest.main()
