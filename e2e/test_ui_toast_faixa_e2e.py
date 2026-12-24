"""E2E Playwright — o aviso (toast) não cobre a faixa de conta local nem a barra de baixo, e a faixa tem alvos de 44px.

Mede em 390x844 e em 1280x800, com conta local recém-criada. Servidor estático local, sem tráfego externo.
Execução: `python -m unittest e2e.test_ui_toast_faixa_e2e`.
"""

import pathlib
import sys

_E2E_DIR = pathlib.Path(__file__).resolve().parent
if str(_E2E_DIR) not in sys.path:
    sys.path.insert(0, str(_E2E_DIR))

from test_vox_e2e import PlaywrightE2EHarness, _close_ctx, _complete_onboarding, _new_isolated_page

_MOSTRAR_AVISO = """async () => {
  const m = await import('/js/share.js');
  m.showToast('Aviso de teste do sistema de UI');
  [...document.querySelectorAll('.vox-toast')].at(-1).setAttribute('data-medir', ''); // o mais novo é o de baixo da pilha
}"""
_CAIXAS = """() => {
  const r = (s) => { const e = document.querySelector(s); if (!e || !e.checkVisibility()) return null; const b = e.getBoundingClientRect(); return {top: b.top, bottom: b.bottom, height: b.height, width: b.width}; };
  return {toast: r('.vox-toast[data-medir]'), faixa: r('#accountExitBanner'), nav: r('.app-sidebar.tab-bar, .tab-bar'),
          botoes: [...document.querySelectorAll('#accountExitBanner a, #accountExitBanner button')].map((e) => { const b = e.getBoundingClientRect(); return b.height; })};
}"""


class UiToastFaixaE2ETests(PlaywrightE2EHarness):
    """Toast acima da faixa e da navegação inferior; alvos da faixa com 44px."""

    def _caixas(self, largura, altura):
        ctx, page, errors, _ = _new_isolated_page(self.browser, self.base_url, viewport={"width": largura, "height": altura})
        try:
            page.goto(f"{self.base_url}/#/", wait_until="domcontentloaded")
            _complete_onboarding(page, "Aviso UI")
            page.locator("#accountExitBanner").wait_for(state="visible", timeout=15000)
            page.evaluate(_MOSTRAR_AVISO)
            page.locator(".vox-toast.visible[data-medir]").wait_for(state="visible", timeout=5000)
            page.wait_for_timeout(300)
            return page.evaluate(_CAIXAS)
        finally:
            _close_ctx(ctx)

    def test_01_celular_toast_acima_da_faixa_e_dos_alvos_de_44(self):
        c = self._caixas(390, 844)
        self.assertLessEqual(c["toast"]["bottom"], c["faixa"]["top"] + 0.5, f"toast cobre a faixa: {c}")
        for h in c["botoes"]:
            self.assertGreaterEqual(h, 43.5, f"alvo da faixa menor que 44px: {c['botoes']}")

    def test_02_desktop_toast_acima_da_faixa(self):
        c = self._caixas(1280, 800)
        self.assertLessEqual(c["toast"]["bottom"], c["faixa"]["top"] + 0.5, f"toast cobre a faixa: {c}")
