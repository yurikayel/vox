"""E2E Playwright — Mesa: atalho fixo "Denunciar" em 375 e 390 px, sem cobrir dock nem faixa de conta, em até 2 toques.

Execução: `python -m unittest e2e.test_mesa_denunciar_e2e`.
"""

import pathlib
import sys

from playwright.sync_api import expect

_E2E_DIR = pathlib.Path(__file__).resolve().parent
if str(_E2E_DIR) not in sys.path:
    sys.path.insert(0, str(_E2E_DIR))

from test_mesa_ttrpg_e2e import _goto_mesa, _set_viewer_gm
from test_vox_e2e import PlaywrightE2EHarness, _close_ctx, _complete_onboarding, _goto_ready, _new_isolated_page


def _sobrepoe(a, b):
    """Diz se dois retângulos {x,y,width,height} se cruzam."""
    return not (a["x"] + a["width"] <= b["x"] or b["x"] + b["width"] <= a["x"] or a["y"] + a["height"] <= b["y"] or b["y"] + b["height"] <= a["y"])


class MesaDenunciarE2ETests(PlaywrightE2EHarness):
    """Atalho fixo de denúncia (condição do piloto)."""

    def _mesa(self, width, height=812):
        ctx, page, errors, _ = _new_isolated_page(self.browser, self.base_url, viewport={"width": width, "height": height})
        _goto_ready(page, f"{self.base_url}/#/")
        _complete_onboarding(page, "Denuncia E2E", errors)
        _goto_mesa(page, self.base_url)
        _set_viewer_gm(page)
        return ctx, page, errors

    def test_01_fab_visivel_44px_sem_cobrir_dock_nem_faixa(self):
        for width in (375, 390):
            ctx, page, errors = self._mesa(width)
            try:
                fab = page.locator(".sv-report-fab:not(.sv-xcard-fab)")
                expect(fab).to_be_visible()
                for aberto in (False, True):
                    page.evaluate("(v) => { document.querySelector('details.sv-dock').open = v; }", aberto)
                    page.wait_for_timeout(150)
                    box = fab.bounding_box()
                    self.assertGreaterEqual(box["height"], 43.5)
                    self.assertGreaterEqual(box["width"], 43.5)
                    self.assertGreaterEqual(box["y"], 0)
                    self.assertFalse(_sobrepoe(box, page.locator("details.sv-dock").bounding_box()), f"{width}px aberto={aberto}")
                    banner = page.locator(".account-exit-banner")
                    if banner.count() and banner.is_visible():
                        self.assertFalse(_sobrepoe(box, banner.bounding_box()), f"{width}px faixa")
                self.assertFalse(_sobrepoe(fab.bounding_box(), page.locator(".sv-xcard-fab").bounding_box()), f"{width}px Carta X fixa")
                self.assertEqual(errors, [])
            finally:
                _close_ctx(ctx)

    def test_03_carta_x_e_denunciar_sem_rolar(self):
        for width, height in ((375, 667), (390, 844)):
            ctx, page, errors = self._mesa(width, height)
            try:
                for sel in (".sv-xcard-fab", ".sv-report-fab:not(.sv-xcard-fab)"):
                    box = page.locator(sel).bounding_box()
                    self.assertGreaterEqual(box["height"], 43.5, sel)
                    self.assertGreaterEqual(box["width"], 43.5, sel)
                    self.assertTrue(0 <= box["y"] and box["y"] + box["height"] <= height, f"{sel} fora da tela a {width}x{height}")
                    self.assertTrue(0 <= box["x"] and box["x"] + box["width"] <= width, f"{sel} fora da tela a {width}x{height}")
                self.assertEqual(errors, [])
            finally:
                _close_ctx(ctx)

    def test_02_denuncia_em_dois_toques(self):
        ctx, page, errors = self._mesa(390)
        try:
            page.locator(".sv-report-fab:not(.sv-xcard-fab)").click()
            page.locator("form[data-dungeon='safety-report-form'] button[type='submit']").click()
            expect(page.locator("#mesa-report-done")).to_be_visible()
            self.assertEqual(errors, [])
        finally:
            _close_ctx(ctx)


class MesaDenunciaGuardarVisivelTests(PlaywrightE2EHarness):
    """O botão Guardar denúncia aparece sem rolar a 375x667."""

    def test_guardar_visivel_sem_rolar_375x667(self):
        ctx, page, errors, _ = _new_isolated_page(self.browser, self.base_url, viewport={"width": 375, "height": 667})
        try:
            _goto_ready(page, f"{self.base_url}/#/")
            _complete_onboarding(page, "Denuncia E2E", errors)
            _goto_mesa(page, self.base_url)
            _set_viewer_gm(page)
            page.locator(".sv-report-fab:not(.sv-xcard-fab)").click()
            box = page.locator("form[data-dungeon='safety-report-form'] button[type='submit']").bounding_box()
            self.assertTrue(box["y"] >= 0 and box["y"] + box["height"] <= 667, f"Guardar fora da tela: {box}")
            self.assertGreaterEqual(box["height"], 43.5)
        finally:
            _close_ctx(ctx)
