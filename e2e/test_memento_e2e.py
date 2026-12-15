"""E2E Playwright — post memento na Praça e perfil memento (`#/memento/<slug>`).

Em 375x812 e 1280x800: tocar no cartão abre o perfil do autor; tocar em Guardar não navega e liga o `aria-pressed`;
a citação encaixa sem corte (o miolo não transborda e a letra fica em 15 px ou mais); o hover pinta o nome de menta; a
última linha da citação tem pelo menos 3 palavras. Execução: `python -m unittest e2e.test_memento_e2e`.
"""

import pathlib
import sys

_E2E_DIR = pathlib.Path(__file__).resolve().parent
if str(_E2E_DIR) not in sys.path:
    sys.path.insert(0, str(_E2E_DIR))

from test_vox_e2e import PlaywrightE2EHarness, _close_ctx, _complete_onboarding, _new_isolated_page

_MENTAS = ("rgb(120, 214, 207)", "rgb(0, 106, 101)")

_MEDIR = """() => {
  const card = document.querySelector('.sv-memento');
  const meio = card.querySelector('.sv-memento-meio');
  const texto = card.querySelector('.sv-memento-texto p');
  const no = texto.firstChild;
  const tops = [];
  const re = /[^\\s]+/g;  // \\s inclui o U+00A0: cada palavra conta, mesmo as presas
  let m;
  while ((m = re.exec(no.textContent))) {
    const r = document.createRange();
    r.setStart(no, m.index);
    r.setEnd(no, m.index + m[0].length);
    const rects = r.getClientRects();
    tops.push(Math.round(rects[rects.length - 1].top));
  }
  const ultima = Math.max(...tops);
  return {fit: card.hasAttribute('data-fit'), cabe: meio.scrollHeight <= meio.clientHeight,
          px: parseFloat(getComputedStyle(card.querySelector('.sv-memento-texto')).fontSize),
          palavrasNaUltima: tops.filter((t) => t === ultima).length, linhas: new Set(tops).size,
          quadrado: Math.abs(card.offsetWidth - card.offsetHeight) <= 1};
}"""


class MementoE2ETests(PlaywrightE2EHarness):
    """Post memento: navegação, guardar, encaixe, hover e última linha."""

    def _praca(self, largura, altura):
        ctx, page, _e, _ = _new_isolated_page(self.browser, self.base_url, viewport={"width": largura, "height": altura})
        page.goto(f"{self.base_url}/#/", wait_until="domcontentloaded")
        _complete_onboarding(page, "Memento E2E")
        page.locator(".sv-memento").first.wait_for(state="visible", timeout=15000)
        page.wait_for_function("() => document.querySelector('.sv-memento')?.hasAttribute('data-fit')", timeout=15000)
        return ctx, page

    def _confere(self, largura, altura):
        ctx, page = self._praca(largura, altura)
        try:
            m = page.evaluate(_MEDIR)
            self.assertTrue(m["fit"] and m["cabe"], f"citação transborda: {m}")
            self.assertGreaterEqual(m["px"], 15, m)
            self.assertLessEqual(m["px"], 26, m)
            self.assertTrue(m["quadrado"], m)
            if m["linhas"] > 1:
                self.assertGreaterEqual(m["palavrasNaUltima"], 3, f"última linha curta: {m}")

            card = page.locator(".sv-memento").first
            card.hover()
            cor = page.evaluate("() => getComputedStyle(document.querySelector('.sv-memento-nome')).color")
            self.assertIn(cor, _MENTAS, "o hover pinta o texto de menta")

            salvar = card.locator("[data-memento-save]")
            salvar.click()
            page.wait_for_function("() => document.querySelector('[data-memento-save]').getAttribute('aria-pressed') === 'true'", timeout=10000)
            self.assertIn(page.evaluate("() => location.hash"), ("", "#/"), "Guardar não navega")

            card.click()  # o centro é a citação, coberta pelo link do cartão
            page.wait_for_function("() => location.hash.startsWith('#/memento/')", timeout=10000)
            page.locator(".sv-mp-cabeca h1").wait_for(state="visible", timeout=15000)
            self.assertGreaterEqual(page.locator(".sv-mp-lista .sv-memento").count(), 1)
            self.assertIn("· Vox", page.title())
        finally:
            _close_ctx(ctx)

    def test_01_celular(self):
        self._confere(375, 812)

    def test_02_desktop(self):
        self._confere(1280, 800)

    def test_03_slug_inexistente(self):
        ctx, page = self._praca(375, 812)
        try:
            page.evaluate("() => { location.hash = '#/memento/xyz'; }")
            page.get_by_role("heading", name="Perfil não encontrado").wait_for(state="visible", timeout=15000)
            self.assertEqual(page.locator("a[href='#/']").filter(has_text="Ir para a Praça").count(), 1)
        finally:
            _close_ctx(ctx)
