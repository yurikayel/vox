"""E2E Playwright — as abas do Perfil cabem na tela com a fonte padrão do navegador maior (F47, WCAG 1.4.4 e 1.4.10).

Mede no navegador, a 320 px de largura com a fonte padrão em 20 px (CDP `Page.setFontSizes`, o mesmo que o ajuste do
navegador), que a barra de abas do Perfil não alarga a página e que as 5 abas ficam dentro da tela. O teste de folha
`tests/perfil-abas-quebram.test.js` só lê a regra; este mede o resultado, então pega também uma regra posterior ou mais
específica que desfaça o `flex-wrap` e um texto de aba com largura mínima. Servidor estático local, sem tráfego externo.
Execução: `python -m unittest e2e.test_perfil_abas_e2e`.
"""

import pathlib
import sys

_E2E_DIR = pathlib.Path(__file__).resolve().parent
if str(_E2E_DIR) not in sys.path:
    sys.path.insert(0, str(_E2E_DIR))

from test_vox_e2e import PlaywrightE2EHarness, _close_ctx, _complete_onboarding, _goto_ready, _new_isolated_page

_ABAS_ESPERADAS = 5
_MEDIDA = """() => {
  const bar = document.querySelector('.profile-grid-tabs');
  const abas = [...document.querySelectorAll('.profile-grid-tab')].map((a) => {
    const r = a.getBoundingClientRect();
    return { left: r.left, right: r.right, width: r.width };
  });
  return {
    iw: window.innerWidth,
    pagina: document.documentElement.scrollWidth,
    barraRola: bar.scrollWidth > bar.clientWidth,
    abas,
  };
}"""


class PerfilAbasE2ETests(PlaywrightE2EHarness):
    """A barra de abas do Perfil quebra de linha em vez de passar da tela."""

    def _medir(self, largura, fonte_px):
        ctx, page, errors, _ = _new_isolated_page(self.browser, self.base_url, viewport={"width": largura, "height": 844})
        try:
            cdp = ctx.new_cdp_session(page)
            cdp.send("Page.setFontSizes", {"fontSizes": {"standard": fonte_px, "fixed": 13}})
            _goto_ready(page, f"{self.base_url}/#/")
            _complete_onboarding(page, "Abas Perfil", errors)
            page.goto(f"{self.base_url}/#/perfil", wait_until="domcontentloaded")
            page.locator(".profile-grid-tabs").wait_for(state="attached", timeout=20000)
            medida = page.evaluate(_MEDIDA)
            self.assertEqual(errors, [])
            return medida
        finally:
            _close_ctx(ctx)

    def _afirmar_cabe(self, medida):
        self.assertEqual(len(medida["abas"]), _ABAS_ESPERADAS, "as 5 abas estão na barra")
        self.assertLessEqual(medida["pagina"], medida["iw"], "a página não rola de lado")
        self.assertFalse(medida["barraRola"], "a barra de abas não passa da própria largura")
        for i, aba in enumerate(medida["abas"]):
            self.assertGreater(aba["width"], 0, f"a aba {i} aparece")
            self.assertGreaterEqual(aba["left"], 0, f"a aba {i} não sai pela esquerda")
            self.assertLessEqual(aba["right"], medida["iw"], f"a aba {i} não sai pela direita")

    def test_01_320px_com_fonte_de_20px_as_abas_cabem(self):
        self._afirmar_cabe(self._medir(320, 20))

    def test_02_320px_com_fonte_padrao_as_abas_seguem_cabendo(self):
        self._afirmar_cabe(self._medir(320, 16))
