"""E2E Playwright — alvos de toque de pelo menos 24 px de altura nos botões de texto discretos (WCAG 2.5.8, F80).

Mede em 390x844 e 1280x800, com conta nova e um post próprio: "Editar" e "Apagar" do post, "Algo errado aqui?" do rodapé
e "Desfazer" do toast de publicação. Servidor estático local, sem tráfego externo.
Execução: `python -m unittest e2e.test_alvos_24px_e2e`.
"""

import pathlib
import sys
import time

_E2E_DIR = pathlib.Path(__file__).resolve().parent
if str(_E2E_DIR) not in sys.path:
    sys.path.insert(0, str(_E2E_DIR))

from test_vox_e2e import PlaywrightE2EHarness, _close_ctx, _complete_onboarding, _goto_ready, _new_isolated_page

_ALVOS = [".post-head .btn-post-more-menu", ".post-toolbar .btn-like", ".app-footer-feedback", ".vox-toast-undo"]
_MEDE = """(seletores) => Object.fromEntries(seletores.map((s) => {
  const e = document.querySelector(s);
  if (!e || !e.checkVisibility()) return [s, null];
  const b = e.getBoundingClientRect();
  return [s, {w: Math.round(b.width * 10) / 10, h: Math.round(b.height * 10) / 10}];
}))"""


class Alvos24pxE2ETests(PlaywrightE2EHarness):
    """Os botões de texto discretos têm pelo menos 24 px de lado clicável."""

    def _medir(self, largura, altura):
        ctx, page, errors, _ = _new_isolated_page(self.browser, self.base_url, viewport={"width": largura, "height": altura})
        try:
            _goto_ready(page, f"{self.base_url}/#/")
            _complete_onboarding(page, "Alvos 24", errors)
            page.locator("#feed-inline-composer .inline-composer-collapsed").click()
            marcador = f"Alvos-{int(time.time())}"
            page.locator("#inline-topic-body").fill(f"Texto do post {marcador}")
            page.locator("#btn-inline-submit").click()
            page.locator(".vox-toast-undo").wait_for(state="visible", timeout=8000)
            medidas = page.evaluate(_MEDE, _ALVOS)
            malha = page.locator("#btn-permanence-mesh")
            if malha.is_visible():
                malha.click()
            page.locator("article", has_text=marcador).wait_for(state="visible", timeout=15000)
            page.wait_for_timeout(200)
            depois = page.evaluate(_MEDE, _ALVOS)
            for seletor, medida in depois.items():
                if medida is not None:
                    medidas[seletor] = medida
            self.assertEqual(errors, [])
            return medidas
        finally:
            _close_ctx(ctx)

    def _confere(self, medidas, onde):
        for seletor in _ALVOS:
            self.assertIsNotNone(medidas[seletor], f"{onde}: {seletor} aparece na tela ({medidas})")
            self.assertGreaterEqual(medidas[seletor]["h"], 24, f"{onde}: {seletor} tem 24 px de altura no mínimo ({medidas[seletor]})")
            self.assertGreaterEqual(medidas[seletor]["w"], 24, f"{onde}: {seletor} tem 24 px de largura no mínimo ({medidas[seletor]})")

    def test_60_alvos_de_24_px_no_celular(self):
        self._confere(self._medir(390, 844), "390 px")

    def test_61_alvos_de_24_px_no_computador(self):
        self._confere(self._medir(1280, 800), "1280 px")
