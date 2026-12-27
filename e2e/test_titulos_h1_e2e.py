"""E2E Playwright — telas com título de página (h1) e foco movido para ele ao trocar de rota (WCAG 1.3.1, 2.4.6, 2.4.3).

Ágora (feed) e os assistentes guiados (`#/backup`) não tinham h1: o leitor de tela não anunciava a tela nova e o foco
ficava no corpo da página. Servidor estático local, sem tráfego externo. Execução: `python -m unittest e2e.test_titulos_h1_e2e`.
"""

import pathlib
import sys

_E2E_DIR = pathlib.Path(__file__).resolve().parent
if str(_E2E_DIR) not in sys.path:
    sys.path.insert(0, str(_E2E_DIR))

from test_vox_e2e import PlaywrightE2EHarness, _close_ctx, _complete_onboarding, _goto_ready, _new_isolated_page

_H1 = "() => ({n: document.querySelectorAll('#app-root h1').length, ativo: document.activeElement.tagName, txt: (document.querySelector('#app-root h1') || {}).textContent})"


class TitulosH1E2ETests(PlaywrightE2EHarness):
    """Cada tela principal anuncia o próprio título."""

    def _pagina(self):
        ctx, page, _errors, _ = _new_isolated_page(self.browser, self.base_url, viewport={"width": 390, "height": 800})
        _goto_ready(page, f"{self.base_url}/#/")
        _complete_onboarding(page, "Titulo H1")
        return ctx, page

    def _ir(self, page, hash_, titulo):
        """Vai para a rota e espera o título do documento dela (o `announceRoute` roda depois do desenho da tela)."""
        page.evaluate("(h) => { location.hash = h; }", hash_)
        page.wait_for_function("(t) => document.title.startsWith(t)", arg=titulo, timeout=8000)
        page.wait_for_timeout(300)
        return page.evaluate(_H1)

    def test_01_agora_tem_um_h1_e_recebe_o_foco(self):
        ctx, page = self._pagina()
        try:
            self._ir(page, "#/perfil", "Meu perfil")
            r = self._ir(page, "#/", "Ágora")
            self.assertEqual(r["n"], 1)
            self.assertIn("Ágora", r["txt"])
            self.assertEqual(r["ativo"], "H1")
        finally:
            _close_ctx(ctx)

    def test_02_guia_de_backup_tem_um_h1_e_recebe_o_foco(self):
        ctx, page = self._pagina()
        try:
            r = self._ir(page, "#/backup", "Guia do backup")
            self.assertEqual(r["n"], 1)
            self.assertIn("cópia de segurança", r["txt"].lower())
            self.assertEqual(r["ativo"], "H1")
        finally:
            _close_ctx(ctx)


if __name__ == "__main__":
    import unittest

    unittest.main()
