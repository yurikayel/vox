"""E2E Playwright — alvos de toque de pelo menos 24 px na tela da Rede (WCAG 2.5.8, F81).

Mede em 320x640, 390x844 e 1280x800, com conta nova: os links "participation-link" (altura) e o rótulo que envolve o checkbox de
conexão direta (24 px de lado, e o clique nele liga e desliga o campo). Os links moram num <details> fechado, que o teste abre. Servidor estático local, sem tráfego externo.
Execução: `python -m unittest e2e.test_rede_alvos_e2e`.
"""

import pathlib
import sys

_E2E_DIR = pathlib.Path(__file__).resolve().parent
if str(_E2E_DIR) not in sys.path:
    sys.path.insert(0, str(_E2E_DIR))

from playwright.sync_api import expect

from test_vox_e2e import PlaywrightE2EHarness, _close_ctx, _complete_onboarding, _goto_ready, _new_isolated_page

_MEDE = """() => ({
  links: [...document.querySelectorAll("a.participation-link")].filter((e) => e.checkVisibility()).map((e) => {
    const b = e.getBoundingClientRect();
    return {texto: e.textContent.trim().slice(0, 30), w: Math.round(b.width * 10) / 10, h: Math.round(b.height * 10) / 10};
  }),
  rotulo: (() => {
    const caixa = document.querySelector("#net-webrtc");
    const r = caixa && caixa.closest("label");
    if (!r || !r.checkVisibility()) return null;
    const b = r.getBoundingClientRect();
    return {w: Math.round(b.width * 10) / 10, h: Math.round(b.height * 10) / 10, alinha: getComputedStyle(r).alignItems, margemBaixo: getComputedStyle(r).marginBottom};
  })(),
})"""


class RedeAlvosE2ETests(PlaywrightE2EHarness):
    """Os links e o rótulo do checkbox da Rede têm 24 px de lado clicável."""

    def _medir(self, largura, altura):
        ctx, page, errors, _ = _new_isolated_page(self.browser, self.base_url, viewport={"width": largura, "height": altura})
        try:
            _goto_ready(page, f"{self.base_url}/#/")
            _complete_onboarding(page, "Alvos Rede", errors)
            page.goto(f"{self.base_url}/#/settings/network", wait_until="domcontentloaded")
            caixa = page.locator("#net-webrtc")
            rotulo = page.locator("label.check-target")
            caixa.wait_for(state="attached", timeout=15000)
            rotulo.wait_for(state="visible", timeout=15000)  # a tela monta por etapas: medir só com o rótulo pronto
            # os links ficam dentro de um <details> fechado: só são alvo com ele aberto
            page.evaluate("() => document.querySelectorAll('details').forEach((d) => { d.open = true; })")
            page.locator("a.participation-link").first.wait_for(state="visible", timeout=15000)
            medidas = page.evaluate(_MEDE)
            antes = caixa.is_checked()
            rotulo.click()
            expect(caixa).to_be_checked(checked=not antes, timeout=5000)
            medidas["alternou"] = True
            self.assertEqual(errors, [])
            return medidas
        finally:
            _close_ctx(ctx)

    def _confere(self, medidas, onde):
        self.assertGreaterEqual(len(medidas["links"]), 2, f"{onde}: os links de participação aparecem ({medidas})")
        for link in medidas["links"]:
            self.assertGreaterEqual(link["h"], 24, f"{onde}: o link '{link['texto']}' tem 24 px de altura no mínimo ({link})")
        self.assertIsNotNone(medidas["rotulo"], f"{onde}: o rótulo do checkbox aparece ({medidas})")
        self.assertGreaterEqual(medidas["rotulo"]["h"], 24, f"{onde}: o rótulo do checkbox tem 24 px de altura ({medidas['rotulo']})")
        self.assertGreaterEqual(medidas["rotulo"]["w"], 24, f"{onde}: o rótulo do checkbox tem 24 px de largura ({medidas['rotulo']})")
        self.assertEqual(medidas["rotulo"]["alinha"], "center", f"{onde}: o `.form-group label` não pode vencer o `.check-target` ({medidas['rotulo']})")
        self.assertEqual(medidas["rotulo"]["margemBaixo"], "0px", f"{onde}: o rótulo não ganha a margem de baixo do `.form-group label`")
        self.assertTrue(medidas["alternou"], f"{onde}: clicar no rótulo liga e desliga o checkbox")

    def test_01_celular_390(self):
        self._confere(self._medir(390, 844), "390 px")

    def test_02_celular_320(self):
        self._confere(self._medir(320, 640), "320 px")

    def test_03_desktop_1280(self):
        self._confere(self._medir(1280, 800), "1280 px")
