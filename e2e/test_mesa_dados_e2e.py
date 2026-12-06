"""E2E Playwright — Mesa, lote 5: bandeja de dados compacta e crônica com avatar.

Execução: `python -m unittest e2e.test_mesa_dados_e2e`.
"""

import pathlib
import sys

from playwright.sync_api import expect

_E2E_DIR = pathlib.Path(__file__).resolve().parent
if str(_E2E_DIR) not in sys.path:
    sys.path.insert(0, str(_E2E_DIR))

from test_mesa_ttrpg_e2e import _goto_mesa, _set_viewer_gm
from test_vox_e2e import PlaywrightE2EHarness, _close_ctx, _complete_onboarding, _goto_ready, _new_isolated_page


class MesaDadosE2ETests(PlaywrightE2EHarness):
    """Interações do lote 5 de polimento da Mesa."""

    def _page(self, name, viewport):
        ctx, page, errors, _ = _new_isolated_page(self.browser, self.base_url)
        page.set_viewport_size(viewport)
        _goto_ready(page, f"{self.base_url}/#/")
        _complete_onboarding(page, name, errors)
        _goto_mesa(page, self.base_url)
        _set_viewer_gm(page)
        return ctx, page, errors

    def test_01_bandeja_compacta_e_modo_segmentado(self):
        ctx, page, errors = self._page("Dados E2E", {"width": 1280, "height": 840})
        try:
            head = page.locator(".sv-dice-head")
            expect(head).to_be_visible()
            self.assertLess(head.bounding_box()["height"], 140)
            page.locator("button[data-mode='advantage']").click()
            expect(page.locator("button[data-mode='advantage']")).to_have_attribute("aria-pressed", "true")
            expect(page.locator("button[data-mode='normal']")).to_have_attribute("aria-pressed", "false")
            page.locator(".sv-dice button[data-dungeon='roll-d20']").click()
            expect(page.locator(".sv-dice-result strong")).to_contain_text("d20 =")
            self.assertEqual(errors, [])
        finally:
            _close_ctx(ctx)

    def test_02_cronica_rola_por_dentro_e_declarar_acao_adiciona_card_com_avatar(self):
        ctx, page, errors = self._page("Cronica E2E", {"width": 390, "height": 844})
        try:
            before = page.locator(".dungeon-chronicle-list .dungeon-turn-card").count()
            page.locator("#dungeon-action-input").fill("Examino a porta")
            page.locator("button[data-dungeon='submit-action']").click()
            cards = page.locator(".dungeon-chronicle-list .dungeon-turn-card")
            self.assertGreater(cards.count(), before)
            expect(cards.last.locator(".sv-turn-who .sv-avatar")).to_be_visible()
            overflow = page.evaluate("document.documentElement.scrollWidth > document.documentElement.clientWidth")
            self.assertFalse(overflow)
            self.assertEqual(errors, [])
        finally:
            _close_ctx(ctx)
