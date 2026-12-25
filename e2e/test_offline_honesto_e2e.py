"""E2E Playwright: sem internet, o app diz o que fez e nenhuma tela fica em branco. 320 px, nos dois temas.

Publicar avisa que o post ficou guardado no aparelho; Sobre, avisos e novo aviso mostram o cartão com "Tentar de novo";
"Nova ficha" avisa em português; e a comunidade abre com o que há no aparelho enquanto o servidor não responde.
Execução: `python -m unittest e2e.test_offline_honesto_e2e`. Com `VOX_CAPTURAS=<pasta>`, salva uma imagem de cada caso.
"""

import os
import pathlib
import re
import sys

_E2E_DIR = pathlib.Path(__file__).resolve().parent
if str(_E2E_DIR) not in sys.path:
    sys.path.insert(0, str(_E2E_DIR))

from sinais import espera_no_estavel, espera_texto
from test_vox_e2e import PlaywrightE2EHarness, _close_ctx, _complete_onboarding, _goto_ready, _new_isolated_page

_CARTAO = "#app-main .sv-state--offline"
_TENTAR = "#app-main [data-lazy-retry]"
_ABERTA = re.compile("aviso", re.IGNORECASE)
_CABE = "() => document.documentElement.scrollWidth <= document.documentElement.clientWidth"
_PARADA = """() => document.getAnimations().every((a) => a.playState !== 'running'
  || a.effect?.getTiming().iterations === Infinity)"""
_TELAS = {"sobre": "#/sobre", "avisos": "#/c/vox/avisos", "novo-aviso": "#/compose/aviso?c=vox"}


class OfflineHonestoE2ETests(PlaywrightE2EHarness):
    """O que a pessoa lê e vê quando a internet cai ou o servidor não responde."""

    def _abrir(self, tema):
        ctx, page, _erros, _ = _new_isolated_page(
            self.browser, self.base_url, viewport={"width": 320, "height": 720}, color_scheme=tema)
        self.addCleanup(_close_ctx, ctx)
        _goto_ready(page, f"{self.base_url}/#/")
        _complete_onboarding(page, "Ana Sem Rede")
        espera_texto(page, "Bem-vindo à Vox!")
        espera_no_estavel(page, "#feed-inline-composer")
        return ctx, page

    def _ir(self, page, hash_):
        page.evaluate("(h) => { location.hash = h; }", hash_)

    def _fotografar(self, page, nome):
        self.assertTrue(page.evaluate(_CABE), f"{nome}: sem rolagem lateral a 320 px")
        if os.environ.get("VOX_CAPTURAS"):
            page.wait_for_function(_PARADA)
            page.screenshot(path=os.path.join(os.environ["VOX_CAPTURAS"], f"{nome}.png"))

    def _publicar(self, tema):
        ctx, page = self._abrir(tema)
        ctx.set_offline(True)
        page.locator("#feed-inline-composer .inline-composer-collapsed").click()
        page.locator("#inline-topic-body").fill("mutirão sem internet")
        page.locator("#btn-inline-submit").click()
        aviso = page.locator(".vox-toast.visible", has_text="ost").last
        aviso.wait_for(state="visible", timeout=15000)
        self.assertIn("guardado neste aparelho", aviso.inner_text())
        self.assertNotIn("publicado na rede", aviso.inner_text())
        self._fotografar(page, f"publicar-{tema}")

    def _telas_sob_demanda(self, tema):
        ctx, page = self._abrir(tema)
        ctx.set_offline(True)
        for nome, hash_ in _TELAS.items():
            page.evaluate("(s) => document.querySelector(s)?.remove()", _CARTAO)  # o da tela anterior não vale
            self._ir(page, hash_)
            page.locator(_CARTAO).wait_for(state="visible", timeout=10000)
            self.assertGreaterEqual(page.locator(_TENTAR).bounding_box()["height"], 43.5)
            self._fotografar(page, f"{nome}-{tema}")
        ctx.set_offline(False)
        page.locator(_TENTAR).click()
        # O Chromium guarda a falha do módulo e não pede o arquivo de novo: a 2ª falha oferece recarregar, e aí a tela abre.
        page.locator("#app-main [data-lazy-reload]").click(timeout=10000)
        page.locator("#app-main").get_by_role("heading", name=_ABERTA).first.wait_for(state="visible", timeout=15000)

    def _nova_ficha(self, tema):
        ctx, page = self._abrir(tema)
        self._ir(page, "#/dungeon/ficha/heroi")
        botao = page.locator('[data-dungeon="wizard-open"]')
        botao.wait_for(state="visible", timeout=20000)
        ctx.set_offline(True)
        botao.click()
        aviso = page.locator(".dungeon-notice-erro")
        aviso.wait_for(state="visible", timeout=10000)
        self.assertNotRegex(aviso.inner_text(), r"(?i)fetch|module|failed|error")
        self.assertIn("internet", aviso.inner_text())
        self._fotografar(page, f"nova-ficha-{tema}")

    def _comunidade_com_servidor_mudo(self, tema):
        _ctx, page = self._abrir(tema)
        mudos = []  # aceita o pedido e nunca responde
        page.route("**/graphql", lambda rota: mudos.append(rota))
        self.addCleanup(lambda: [rota.abort() for rota in mudos])
        self._ir(page, "#/c/vox")
        page.locator('.community-vox-page[data-community-id="vox"]').wait_for(state="visible", timeout=3000)
        self._fotografar(page, f"comunidade-{tema}")
        page.locator("#comm-tab-members").click()
        page.locator("#comm-panel-members").wait_for(state="visible", timeout=3000)

    def _selo_da_rede(self, tema):
        ctx, page = self._abrir(tema)
        self._ir(page, "#/perfil")
        page.locator("#agora-ajustes-toggle").click()
        selo = page.locator("#agora-identity-drawer .network-chip")
        selo.wait_for(state="visible", timeout=10000)
        ctx.set_offline(True)
        page.locator("#agora-identity-drawer .network-chip.offline").wait_for(state="visible", timeout=5000)
        self.assertNotIn("Rede ativa", selo.inner_text())
        self._fotografar(page, f"selo-{tema}")

    def test_01_publicar_claro(self):
        self._publicar("light")

    def test_02_publicar_escuro(self):
        self._publicar("dark")

    def test_03_telas_sob_demanda_claro(self):
        self._telas_sob_demanda("light")

    def test_04_telas_sob_demanda_escuro(self):
        self._telas_sob_demanda("dark")

    def test_05_nova_ficha_claro(self):
        self._nova_ficha("light")

    def test_06_nova_ficha_escuro(self):
        self._nova_ficha("dark")

    def test_07_comunidade_com_servidor_mudo_claro(self):
        self._comunidade_com_servidor_mudo("light")

    def test_08_comunidade_com_servidor_mudo_escuro(self):
        self._comunidade_com_servidor_mudo("dark")

    def test_09_selo_da_rede_claro(self):
        self._selo_da_rede("light")

    def test_10_selo_da_rede_escuro(self):
        self._selo_da_rede("dark")
