"""E2E Playwright — entrada visível do subVersus na navegação principal da Vox.

Confere: no celular (375x812) a barra de baixo mostra "subVersus" e leva a `#/dungeon`; todos os itens da barra têm
alvo de pelo menos 44 px e nenhum rótulo quebra linha nem passa da coluna; a Mesa abre sem faixa de laboratório. No
computador (1280x800) o menu lateral mostra "subVersus" com a dica "jogar RPG" e leva à Mesa. Servidor estático local,
sem tráfego externo. Execução: `python -m unittest e2e.test_subversus_entrada_e2e`.
"""

import pathlib
import sys

_E2E_DIR = pathlib.Path(__file__).resolve().parent
if str(_E2E_DIR) not in sys.path:
    sys.path.insert(0, str(_E2E_DIR))

from test_vox_e2e import PlaywrightE2EHarness, _close_ctx, _complete_onboarding, _new_isolated_page

ITEM = '.tab-nav > a.tab-item[data-tab="subversus"]'
_BARRA = """() => [...document.querySelectorAll('.tab-nav > .tab-item, .sidebar-compose-slot .compose-tab')]
  .filter((e) => e.checkVisibility())
  .map((e) => {
    const r = e.getBoundingClientRect();
    const l = e.querySelector('.tab-label');
    const lr = l.getBoundingClientRect();
    const linha = parseFloat(getComputedStyle(l).lineHeight) || lr.height;
    return {tab: e.dataset.tab || 'postar', w: r.width, h: r.height, cabe: l.scrollWidth <= r.width + 0.5,
      umaLinha: lr.height <= linha + 0.5 || l.classList.contains('sr-only') || lr.width <= 1};
  })"""


class SubversusEntradaE2ETests(PlaywrightE2EHarness):
    """A entrada do subVersus aparece na navegação, leva à Mesa e não aperta a barra de baixo."""

    def _pagina(self, largura, altura):
        ctx, page, _errors, _ = _new_isolated_page(self.browser, self.base_url, viewport={"width": largura, "height": altura})
        page.goto(f"{self.base_url}/#/", wait_until="domcontentloaded")
        _complete_onboarding(page, "Entrada subVersus")
        page.locator(ITEM).wait_for(state="visible", timeout=15000)
        return ctx, page

    def _abre_a_mesa_sem_laboratorio(self, page):
        page.locator(ITEM).click()
        page.wait_for_function("() => location.hash === '#/dungeon'", timeout=10000)
        sanctum = page.locator(".dungeon-sanctum")
        sanctum.wait_for(state="visible", timeout=15000)
        texto = sanctum.inner_text().lower()
        self.assertNotIn("laboratório", texto, "faixa de laboratório")
        self.assertNotIn("experimental", texto)

    def test_01_celular_375_barra_de_baixo_com_subversus(self):
        ctx, page = self._pagina(375, 812)
        try:
            item = page.locator(ITEM)
            self.assertEqual(item.get_attribute("href"), "#/dungeon")
            self.assertEqual(item.get_attribute("aria-label"), "subVersus: jogar RPG")
            self.assertEqual(item.locator(".tab-label").inner_text().strip(), "subVersus")
            itens = page.evaluate(_BARRA)
            self.assertEqual([i["tab"] for i in itens], ["home", "vote", "communities", "subversus", "profile", "postar"])
            for i in itens:
                self.assertGreaterEqual(min(i["w"], i["h"]), 44, f"alvo de 44 px: {i}")
                self.assertTrue(i["cabe"], f"rótulo passa da coluna: {i}")
                self.assertTrue(i["umaLinha"], f"rótulo quebrou linha: {i}")
            self._abre_a_mesa_sem_laboratorio(page)
        finally:
            _close_ctx(ctx)

    def test_02_computador_menu_lateral_com_dica(self):
        ctx, page = self._pagina(1280, 800)
        try:
            item = page.locator(ITEM)
            self.assertEqual(item.locator(".tab-hint").inner_text().strip(), "jogar RPG")
            self._abre_a_mesa_sem_laboratorio(page)
        finally:
            _close_ctx(ctx)
