"""Testes do helper `e2e/sinais.py` contra uma página estática (sem o app, sem rede).

Cada caso atrasa de propósito o que o teste observa (uma animação de entrada de 1,2 s, uma gravação 400 ms depois do
clique) e confere duas coisas: a leitura imediata pega o estado intermediário, e o helper devolve o estado final.
Execução: `python -m unittest e2e.test_sinais_helper -v`.
"""

import os
import pathlib
import sys
import unittest

from playwright.sync_api import sync_playwright

_E2E_DIR = pathlib.Path(__file__).resolve().parent
if str(_E2E_DIR) not in sys.path:
    sys.path.insert(0, str(_E2E_DIR))

from navegador import abrir_navegador
from sinais import caixa_assentada, espera_no_estavel, espera_registro, espera_texto

_HTML = """<!doctype html><meta charset="utf-8"><style>
@keyframes entra { from { transform: scale(0.5) translateY(40px); } to { transform: scale(1) translateY(0); } }
@keyframes gira { to { transform: rotate(360deg); } }
.folha { animation: entra 1.2s linear; }
.gira { width: 10px; height: 10px; animation: gira 1s linear infinite; }
#desliza { width: 50px; height: 20px; transition: width 0.8s linear; }
#desliza.largo { width: 200px; }
</style><body style="margin:0">
<button id="abre" style="width:60px;height:44px">abrir</button>
<button id="grava" style="width:60px;height:44px">gravar</button>
<button id="troca" style="width:60px;height:44px">trocar</button>
<div id="desliza"></div>
<div id="area"></div>
<script>
document.getElementById("abre").onclick = () => {
  document.getElementById("area").innerHTML = '<div class="folha"><div class="gira"></div><button id="guardar" style="width:100px;height:44px;padding:0;border:0">Guardar</button></div>';
};
document.getElementById("grava").onclick = () => {
  setTimeout(() => { localStorage.setItem("registro", JSON.stringify({ revoked: true })); document.getElementById("area").textContent = "Vínculo ENCERRADO"; }, 400);
};
document.getElementById("troca").onclick = () => {
  const desenha = (n) => { document.getElementById("area").innerHTML = `<p id="campo" data-n="${n}">campo</p>`; };
  desenha(1);
  setTimeout(() => desenha(2), 250);
  setTimeout(() => { document.getElementById("area").textContent = ""; }, 500);
  setTimeout(() => desenha(3), 750);
};
</script></body>"""


class SinaisHelperTests(unittest.TestCase):
    """O helper espera o estado final; a leitura imediata, não."""

    @classmethod
    def setUpClass(cls):
        cls._pw = sync_playwright().start()
        cls.browser = abrir_navegador(cls._pw, headless=os.environ.get("VOX_E2E_HEADED") != "1")

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls._pw.stop()

    def setUp(self):
        self.ctx = self.browser.new_context(viewport={"width": 375, "height": 667})
        self.page = self.ctx.new_page()
        self.page.route("http://sinais.test/", lambda r: r.fulfill(status=200, content_type="text/html", body=_HTML))
        self.page.goto("http://sinais.test/")

    def tearDown(self):
        self.ctx.close()

    def test_01_caixa_assentada_mede_depois_da_animacao_de_entrada(self):
        self.page.locator("#abre").click()
        botao = self.page.locator("#guardar")
        self.assertLess(botao.bounding_box()["height"], 43.5, "a leitura imediata pega a animação no meio")
        caixa = caixa_assentada(botao)
        self.assertEqual(caixa["height"], 44)
        self.assertEqual(caixa["width"], 100)

    def test_02_caixa_assentada_espera_transicao_e_nao_trava_em_animacao_infinita(self):
        self.page.locator("#abre").click()
        self.assertEqual(caixa_assentada(self.page.locator(".folha"))["width"], 375, "o indicador que gira sem parar não segura a espera")
        self.page.evaluate("() => document.getElementById('desliza').classList.add('largo')")
        self.assertEqual(caixa_assentada(self.page.locator("#desliza"))["width"], 200)

    def test_03_espera_registro_e_espera_texto_aguardam_a_gravacao(self):
        self.page.locator("#grava").click()
        self.assertIsNone(self.page.evaluate("() => localStorage.getItem('registro')"), "a leitura imediata pega o valor antigo")
        espera_registro(self.page, "registro", "revoked", True)
        espera_texto(self.page, "vínculo encerrado")
        self.assertEqual(self.page.evaluate("() => JSON.parse(localStorage.getItem('registro')).revoked"), True)

    def test_04_espera_no_estavel_recomeca_quando_a_tela_troca_ou_tira_o_no(self):
        self.page.locator("#troca").click()
        campo = self.page.locator("#campo")
        self.assertNotEqual(campo.get_attribute("data-n"), "3", "a leitura imediata pega um nó que ainda vai ser trocado")
        espera_no_estavel(self.page, "#campo")
        self.assertEqual(campo.get_attribute("data-n"), "3")


if __name__ == "__main__":
    unittest.main()
