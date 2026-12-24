"""E2E Playwright — a falha da carga do feed aparece como aviso em linha (não como cartão alto) e o botão "Tentar de novo" mantém 44px.

O servidor estático local não tem relay, então o feed cai no estado de falha. Mede em 360x800, 390x844 e 1280x800. Execução:
`python -m unittest e2e.test_ui_feed_aviso_e2e`.
"""

import pathlib
import sys

_E2E_DIR = pathlib.Path(__file__).resolve().parent
if str(_E2E_DIR) not in sys.path:
    sys.path.insert(0, str(_E2E_DIR))

from test_vox_e2e import PlaywrightE2EHarness, _close_ctx, _complete_onboarding, _new_isolated_page

# Passar a função (e não a expressão `(...)()`) ao `wait_for_function`: a expressão é reavaliada a cada quadro, e a CSP proíbe `eval`.
_AVISO = """() => {
  const a = document.querySelector('.feed-chrome ~ .sv-state--error, .feed-chrome ~ .sv-state--offline');
  if (!a) return null;
  const b = a.getBoundingClientRect(); const btn = a.querySelector('.sv-state-action').getBoundingClientRect();
  return {altura: b.height, direcao: getComputedStyle(a).flexDirection, botao: btn.height, largura: b.width};
}"""


class UiFeedAvisoE2ETests(PlaywrightE2EHarness):
    """O aviso de falha do feed é uma linha compacta."""

    def _medir(self, largura, altura):
        ctx, page, _e, _ = _new_isolated_page(self.browser, self.base_url, viewport={"width": largura, "height": altura})
        try:
            page.goto(f"{self.base_url}/#/", wait_until="domcontentloaded")
            _complete_onboarding(page, "Aviso Feed")
            page.wait_for_function(_AVISO, timeout=20000)
            page.wait_for_timeout(500)
            return page.wait_for_function(_AVISO, timeout=5000).json_value()
        finally:
            _close_ctx(ctx)

    def test_01_celular_aviso_em_linha_e_compacto(self):
        m = self._medir(390, 844)
        self.assertEqual(m["direcao"], "row", m)
        self.assertLessEqual(m["altura"], 80, m)
        self.assertGreaterEqual(m["botao"], 43.5, m)

    def test_02_desktop_aviso_em_linha_e_compacto(self):
        m = self._medir(1280, 800)
        self.assertEqual(m["direcao"], "row", m)
        self.assertLessEqual(m["altura"], 64, m)

    def test_03_celular_estreito_aviso_em_linha_e_compacto(self):
        m = self._medir(360, 800)
        self.assertEqual(m["direcao"], "row", m)
        self.assertLessEqual(m["altura"], 80, m)
        self.assertGreaterEqual(m["botao"], 43.5, m)
