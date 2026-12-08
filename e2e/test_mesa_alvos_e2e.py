"""E2E Playwright — Mesa no celular: barra de painéis sem corte, campo do tray legível e dock acima da faixa de conta.

Execução: `python -m unittest e2e.test_mesa_alvos_e2e`.
"""

import pathlib
import sys

from playwright.sync_api import expect

_E2E_DIR = pathlib.Path(__file__).resolve().parent
if str(_E2E_DIR) not in sys.path:
    sys.path.insert(0, str(_E2E_DIR))

from test_mesa_ttrpg_e2e import _goto_mesa, _set_viewer_gm
from test_vox_e2e import PlaywrightE2EHarness, _close_ctx, _complete_onboarding, _goto_ready, _new_isolated_page


class MesaAlvosE2ETests(PlaywrightE2EHarness):
    """Alvos de toque e cortes da Mesa em 375 px."""

    def test_01_barra_de_paineis_nao_corta_e_tray_tem_campo_legivel(self):
        ctx, page, errors, _ = _new_isolated_page(self.browser, self.base_url, viewport={"width": 375, "height": 812})
        try:
            _goto_ready(page, f"{self.base_url}/#/")
            _complete_onboarding(page, "Alvos E2E", errors)
            _goto_mesa(page, self.base_url)
            _set_viewer_gm(page)
            cortados = page.evaluate(
                "() => [...document.querySelectorAll('.dungeon-hud-panel-bar button')]"
                ".filter(b => b.scrollWidth > b.clientWidth + 1).map(b => b.textContent.trim())"
            )
            self.assertEqual(cortados, [])
            menor = page.evaluate(
                "() => Math.min(...[...document.querySelectorAll('.dungeon-sanctum .dungeon-chip-btn')]"
                ".filter(e => e.offsetParent).map(e => e.getBoundingClientRect().height))"
            )
            self.assertGreaterEqual(menor, 43.5)
            page.evaluate("document.querySelector('details[data-token-tray]').open = true")
            campo = page.locator("#dungeon-tray-name")
            expect(campo).to_be_visible()
            self.assertGreater(campo.bounding_box()["width"], 100)
            dock = page.locator("details.sv-dock").bounding_box()
            banner = page.locator(".account-exit-banner")
            if banner.count():
                self.assertLessEqual(dock["y"] + dock["height"], banner.bounding_box()["y"] + 0.5)
            self.assertEqual(errors, [])
        finally:
            _close_ctx(ctx)
