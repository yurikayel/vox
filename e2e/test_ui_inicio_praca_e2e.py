"""E2E Playwright — Início na direção "praça calma": abas sublinhadas na mesma linha do Filtro, compositor e publicações planos.

Mede em 390x844 e em 1280x800: o segmento Social/Cívico não tem moldura, a aba ativa é marcada por um sublinhado, o Filtro fica
na mesma linha, e a publicação não tem borda lateral arredondada nem sombra. Execução: `python -m unittest e2e.test_ui_inicio_praca_e2e`.
"""

import pathlib
import sys

_E2E_DIR = pathlib.Path(__file__).resolve().parent
if str(_E2E_DIR) not in sys.path:
    sys.path.insert(0, str(_E2E_DIR))

from test_vox_e2e import PlaywrightE2EHarness, _close_ctx, _complete_onboarding, _new_isolated_page

_MEDIR = """() => {
  const st = (s) => { const e = document.querySelector(s); return e ? getComputedStyle(e) : null; };
  const seg = st('.sv-feedbar .sv-seg'), ativo = st('.sv-feedbar .sv-seg-btn[aria-current=page]'), post = st('.feed-container .post');
  const topSeg = document.querySelector('.sv-feedbar .sv-seg').getBoundingClientRect().top;
  const topFiltro = document.querySelector('.sv-feedbar .sv-filtro').getBoundingClientRect().top;
  const comp = st('.feed-composer-section .inline-composer');
  return {segBorda: seg.borderTopWidth + seg.borderLeftWidth, ativoSombra: ativo.boxShadow, postRaio: post.borderTopLeftRadius,
          postSombra: post.boxShadow, compBorda: comp.borderLeftWidth, mesmaLinha: Math.abs(topSeg - topFiltro) < 20};
}"""


class UiInicioPracaE2ETests(PlaywrightE2EHarness):
    """Início plano: sem molduras nas abas, no compositor e nas publicações."""

    def _medir(self, largura, altura):
        ctx, page, _e, _ = _new_isolated_page(self.browser, self.base_url, viewport={"width": largura, "height": altura})
        try:
            page.goto(f"{self.base_url}/#/", wait_until="domcontentloaded")
            _complete_onboarding(page, "Praça UI")
            page.locator(".feed-container .post").first.wait_for(state="visible", timeout=15000)
            return page.evaluate(_MEDIR)
        finally:
            _close_ctx(ctx)

    def _confere(self, m):
        self.assertEqual(m["segBorda"], "0px0px", m)
        self.assertNotEqual(m["ativoSombra"], "none", "a aba ativa precisa do sublinhado")
        self.assertEqual(m["postRaio"], "0px", m)
        self.assertTrue(m["postSombra"] == "none" or m["postSombra"].startswith("rgba(0, 0, 0, 0)"), m)
        self.assertEqual(m["compBorda"], "0px", m)
        self.assertTrue(m["mesmaLinha"], f"Filtro fora da linha das abas: {m}")

    def test_01_celular(self):
        self._confere(self._medir(390, 844))

    def test_02_desktop(self):
        self._confere(self._medir(1280, 800))
