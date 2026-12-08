"""E2E Playwright — Mesa, lote 3: mapa primeiro (canvas alto, dock agrupado, alvos de toque no celular).

Execução: `python -m unittest e2e.test_mesa_mapa_e2e`.
"""

import pathlib
import sys

from playwright.sync_api import expect

_E2E_DIR = pathlib.Path(__file__).resolve().parent
if str(_E2E_DIR) not in sys.path:
    sys.path.insert(0, str(_E2E_DIR))

from test_mesa_ttrpg_e2e import _goto_mesa, _set_viewer_gm
from test_vox_e2e import PlaywrightE2EHarness, _close_ctx, _complete_onboarding, _goto_ready, _new_isolated_page


class MesaMapaE2ETests(PlaywrightE2EHarness):
    """Interações do lote 3 de polimento da Mesa."""

    def _page(self, name, viewport):
        ctx, page, errors, _ = _new_isolated_page(self.browser, self.base_url)
        page.set_viewport_size(viewport)
        _goto_ready(page, f"{self.base_url}/#/")
        _complete_onboarding(page, name, errors)
        _goto_mesa(page, self.base_url)
        _set_viewer_gm(page)
        return ctx, page, errors

    def test_01_canvas_ocupa_mais_da_metade_da_janela_no_desktop(self):
        ctx, page, errors = self._page("Mapa Desktop", {"width": 1440, "height": 900})
        try:
            box = page.locator("#dungeon-vtt-canvas").bounding_box()
            self.assertGreaterEqual(box["height"], 450)
            groups = page.locator("[data-sv-tool-group]")
            self.assertGreaterEqual(groups.count(), 4)
            page.locator("button[data-tool='draw']").click()
            expect(page.locator("button[data-tool='draw']")).to_have_attribute("aria-pressed", "true")
            expect(page.locator("button[data-tool='select']")).to_have_attribute("aria-pressed", "false")
            self.assertEqual(errors, [])
        finally:
            _close_ctx(ctx)

    def test_02_ferramentas_com_alvo_44px_no_celular(self):
        ctx, page, errors = self._page("Mapa Celular", {"width": 390, "height": 844})
        try:
            page.locator("details.sv-dock > summary").click()
            small = page.evaluate(
                """() => [...document.querySelectorAll('.sv-tool')].map(b => b.getBoundingClientRect())
                    .filter(r => r.width < 44 || r.height < 44).length"""
            )
            self.assertEqual(small, 0)
            self.assertEqual(errors, [])
        finally:
            _close_ctx(ctx)

    def test_03_roster_com_avatar_e_iniciativa_com_selo_de_turno(self):
        ctx, page, errors = self._page("Roster", {"width": 1280, "height": 840})
        try:
            chips = page.locator(".dungeon-token-roster button[data-dungeon='select-token']")
            self.assertGreaterEqual(chips.count(), 1)
            expect(chips.first.locator(".sv-avatar")).to_be_visible()
            chips.first.click()
            expect(chips.first).to_have_attribute("aria-pressed", "true")
            page.locator("details[data-sv-initiative] > summary").click()
            expect(page.locator("[aria-label='Rastreador de Iniciativa'] li.dungeon-muted")).to_be_visible()
            page.locator("button[data-dungeon='roll-initiative']").click()
            expect(page.locator(".sv-turn-pill")).to_have_count(1)
            expect(page.locator("[aria-label='Rastreador de Iniciativa'] li .sv-avatar").first).to_be_visible()
            self.assertEqual(errors, [])
        finally:
            _close_ctx(ctx)
