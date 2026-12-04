"""Testes do helper `e2e/touch_targets.py` contra uma página estática (sem o app, sem rede).

A página tem botões de 30 px e de 48 px, e também elementos que o helper tem de ignorar (oculto, desabilitado,
dentro do canvas) e texto de 10 px. O helper aponta só o que está abaixo do mínimo.
Execução: `python -m unittest e2e.test_touch_targets_helper -v`.
"""

import os
import pathlib
import sys
import unittest

from playwright.sync_api import sync_playwright

_E2E_DIR = pathlib.Path(__file__).resolve().parent
if str(_E2E_DIR) not in sys.path:
    sys.path.insert(0, str(_E2E_DIR))

from touch_targets import medir_pagina

_HTML = """<!doctype html><meta charset="utf-8"><body style="margin:0">
<button id="pequeno" style="width:30px;height:30px;padding:0">P</button>
<button id="grande" style="width:48px;height:48px;padding:0">G</button>
<button id="estreito" style="width:30px;height:48px;padding:0">E</button>
<button id="oculto" hidden style="width:20px;height:20px">O</button>
<button id="invisivel" style="width:20px;height:20px;visibility:hidden">I</button>
<button id="desligado" disabled style="width:20px;height:20px">D</button>
<input type="hidden" id="escondido">
<a id="link" href="#x" style="display:inline-block;width:20px;height:20px">L</a>
<a id="ancora">sem href</a>
<div id="foco" role="button" tabindex="0" style="width:24px;height:24px">F</div>
<div id="so-foco-programatico" tabindex="-1" style="width:10px;height:10px">x</div>
<button id="so-leitor" style="position:absolute;padding:0;border:0;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)">S</button>
<a id="atalho" href="#m" style="position:absolute;left:-999px;top:0;width:40px;height:20px">A</a>
<canvas id="c" width="100" height="100"><button id="no-canvas" style="width:10px;height:10px">N</button></canvas>
<p id="miudo" style="font-size:10px;margin:0">texto miúdo</p>
<p id="normal" style="font-size:16px;margin:0">texto normal</p>
</body>"""


class TouchTargetsHelperTests(unittest.TestCase):
    """O helper aponta só os alvos abaixo de 44 px e os textos abaixo de 12 px."""

    @classmethod
    def setUpClass(cls):
        cls.pw = sync_playwright().start()
        launch_kw = {"headless": True, "args": ["--no-sandbox"]}
        exe = os.environ.get("CHROMIUM_EXECUTABLE_PATH")
        if exe:
            launch_kw["executable_path"] = exe
        cls.browser = cls.pw.chromium.launch(**launch_kw)
        cls.page = cls.browser.new_page(viewport={"width": 390, "height": 844})
        cls.page.set_content(_HTML)
        cls.res = medir_pagina(cls.page)

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.pw.stop()

    def _ids(self):
        return [a["seletor"] for a in self.res["alvos"]]

    def test_01_aponta_o_de_30px_e_nao_o_de_48px(self):
        ids = self._ids()
        self.assertIn("button#pequeno", ids)
        self.assertNotIn("button#grande", ids)

    def test_02_mede_largura_e_altura_e_aponta_o_estreito(self):
        pequeno = next(a for a in self.res["alvos"] if a["seletor"] == "button#pequeno")
        self.assertEqual((pequeno["largura"], pequeno["altura"]), (30.0, 30.0))
        self.assertEqual(pequeno["texto"], "P")
        self.assertIn("button#estreito", self._ids())

    def test_03_ignora_oculto_desabilitado_hidden_e_canvas(self):
        for fora in ("oculto", "invisivel", "desligado", "escondido", "no-canvas", "ancora", "so-foco-programatico", "so-leitor", "atalho"):
            self.assertFalse([s for s in self._ids() if fora in s], f"{fora} não deveria aparecer: {self._ids()}")

    def test_04_pega_link_e_role_button_com_tabindex(self):
        ids = self._ids()
        self.assertTrue(any("a#link" in s for s in ids), ids)
        self.assertTrue(any("div#foco" in s for s in ids), ids)

    def test_05_texto_abaixo_de_12px(self):
        miudos = [t for t in self.res["textos"] if t["seletor"] == "p#miudo"]
        self.assertEqual(len(miudos), 1)
        self.assertEqual(miudos[0]["fonte_px"], 10.0)
        self.assertFalse([t for t in self.res["textos"] if t["seletor"] == "p#normal"])

    def test_06_nao_deixa_marca_na_pagina(self):
        self.assertEqual(self.page.locator("[data-tt-i]").count(), 0)


if __name__ == "__main__":
    unittest.main()
