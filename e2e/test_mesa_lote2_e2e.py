"""E2E Playwright — Mesa, lote 2: dock de ferramentas, menu do token, iniciativa recolhível e bottom sheet no celular.

Execução: `python -m unittest e2e.test_mesa_lote2_e2e`.
"""

import pathlib
import sys

from playwright.sync_api import expect

_E2E_DIR = pathlib.Path(__file__).resolve().parent
if str(_E2E_DIR) not in sys.path:
    sys.path.insert(0, str(_E2E_DIR))

from test_mesa_ttrpg_e2e import _goto_mesa, _set_viewer_gm
from test_vox_e2e import PlaywrightE2EHarness, _close_ctx, _complete_onboarding, _goto_ready, _new_isolated_page


class MesaLote2E2ETests(PlaywrightE2EHarness):
    """Interações do 2º lote de polimento da Mesa."""

    def _gm_page(self, name):
        ctx, page, errors, _ = _new_isolated_page(self.browser, self.base_url)
        _goto_ready(page, f"{self.base_url}/#/")
        _complete_onboarding(page, name, errors)
        _goto_mesa(page, self.base_url)
        _set_viewer_gm(page)
        return ctx, page, errors

    def test_01_dock_recolhe_e_abre(self):
        ctx, page, errors = self._gm_page("Dock E2E")
        try:
            dock = page.locator("details.sv-dock")
            expect(dock).to_have_attribute("open", "")
            page.locator("details.sv-dock > summary").click()
            expect(dock).not_to_have_attribute("open", "")
            page.locator("details.sv-dock > summary").click()
            page.locator("button[data-dungeon='select-tool'][data-tool='ruler']").click()
            expect(page.locator("button[data-tool='ruler']")).to_have_attribute("aria-pressed", "true")
            self.assertEqual(errors, [])
        finally:
            _close_ctx(ctx)

    def test_02_menu_do_token_abre_com_acoes_do_mestre(self):
        ctx, page, errors = self._gm_page("Menu E2E")
        try:
            menu = page.locator("details.sv-token-menu").first
            menu.locator("summary").click()
            expect(menu.locator("[data-dungeon='toggle-token-layer']")).to_be_visible()
            expect(menu.locator("[data-dungeon='remove-token']")).to_be_visible()
            self.assertEqual(errors, [])
        finally:
            _close_ctx(ctx)

    def test_03_iniciativa_recolhe(self):
        ctx, page, errors = self._gm_page("Iniciativa E2E")
        try:
            panel = page.locator("details[data-sv-initiative]")
            panel.locator("summary").click()
            page.locator("button[data-dungeon='roll-initiative']").click()
            expect(panel.locator("li .sv-init-hp").first).to_be_visible()
            panel.locator("summary").click()
            expect(panel.locator("ul")).to_be_hidden()
            self.assertEqual(errors, [])
        finally:
            _close_ctx(ctx)

    def test_04_celular_dock_vira_bottom_sheet_recolhido(self):
        ctx, page, errors, _ = _new_isolated_page(self.browser, self.base_url, viewport={"width": 390, "height": 844})
        try:
            _goto_ready(page, f"{self.base_url}/#/")
            _complete_onboarding(page, "Sheet E2E", errors)
            _goto_mesa(page, self.base_url)
            dock = page.locator("details.sv-dock")
            expect(dock).not_to_have_attribute("open", "")
            # Fechada, só o puxador, no canto do mapa; aberta, folha fixa acima da navegação.
            alca, mapa = dock.bounding_box(), page.locator("#dungeon-vtt-canvas").bounding_box()
            self.assertGreaterEqual(alca["y"], mapa["y"])
            self.assertLessEqual(alca["y"] + alca["height"], mapa["y"] + mapa["height"] / 2)
            dock.locator("summary").click()
            expect(dock.locator(".dungeon-tactics-tools")).to_be_visible()
            self.assertEqual(dock.evaluate("e => getComputedStyle(e).position"), "fixed")
            box = dock.bounding_box()
            nav_top = page.locator(".dungeon-mobile-dock").bounding_box()["y"]
            self.assertLessEqual(box["y"] + box["height"], nav_top + 2)
            self.assertEqual(errors, [])
        finally:
            _close_ctx(ctx)
