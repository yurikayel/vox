"""E2E Playwright: o texto do post em escrita sobrevive a recarregar e a fechar a aba, por conta, em 320 e 375 px e nos dois temas.

Só teclado para abrir, guardar (Esc), reabrir e descartar. Execução: `python -m unittest e2e.test_rascunho_post_e2e`.
Com `VOX_CAPTURAS=<pasta>`, salva uma imagem de cada tamanho e tema.
"""

import os
import pathlib
import sys

_E2E_DIR = pathlib.Path(__file__).resolve().parent
if str(_E2E_DIR) not in sys.path:
    sys.path.insert(0, str(_E2E_DIR))

from sinais import espera_no_estavel, espera_texto
from test_vox_e2e import PlaywrightE2EHarness, _close_ctx, _complete_onboarding, _goto_ready, _new_isolated_page

_FAIXA = "#feed-inline-composer .inline-composer-collapsed"
_CAMPO = "#inline-topic-body"
_AVISO = "#inline-draft-status"
_DESCARTAR = "#btn-inline-draft-discard"
_GUARDADO = """(t) => Object.keys(localStorage).some((k) => k.startsWith('vox-post-drafts-v1:') && localStorage.getItem(k).includes(t))"""
_CABE = "() => document.documentElement.scrollWidth <= document.documentElement.clientWidth"
_CONTRASTE = """(sel) => {
  const lum = (c) => { const v = c.map((x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; });
    return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
  const cor = (s) => { const x = document.createElement('canvas').getContext('2d'); x.fillStyle = s; x.fillRect(0, 0, 1, 1);
    return [...x.getImageData(0, 0, 1, 1).data]; };
  let e = document.querySelector(sel); const texto = cor(getComputedStyle(e).color).slice(0, 3); let fundo = [255, 255, 255];
  for (; e; e = e.parentElement) { const f = cor(getComputedStyle(e).backgroundColor); if (f[3] === 255) { fundo = f.slice(0, 3); break; } }
  const [a, b] = [lum(texto), lum(fundo)].sort((x, y) => y - x); return (a + 0.05) / (b + 0.05);
}"""


class RascunhoDoPostE2ETests(PlaywrightE2EHarness):
    """O que a pessoa escreveu e ainda não publicou não se perde nem passa a outra conta."""

    def _abrir(self, largura=375, tema="light"):
        ctx, page, erros, _ = _new_isolated_page(
            self.browser, self.base_url, viewport={"width": largura, "height": 720}, color_scheme=tema)
        self.addCleanup(_close_ctx, ctx)
        _goto_ready(page, f"{self.base_url}/#/")
        _complete_onboarding(page, "Ana Rascunho")
        # Aceitar o pacto redesenha a Ágora com o compositor já à vista: o aviso sai logo antes, e o nó novo fica.
        espera_texto(page, "Bem-vindo à Vox!")
        espera_no_estavel(page, "#feed-inline-composer")
        return ctx, page, erros

    def _escrever(self, page, texto):
        page.locator(_FAIXA).focus()
        page.keyboard.press("Enter")
        page.keyboard.type(texto)

    def _esperar_rascunho(self, page, texto):
        page.locator(_FAIXA, has_text=f"Rascunho: {texto}").wait_for(state="visible", timeout=15000)

    def _percurso_pelo_teclado(self, largura, tema):
        _ctx, page, erros = self._abrir(largura, tema)
        self._escrever(page, "Mutirão sábado na praça, às nove")
        page.reload(wait_until="domcontentloaded")
        self._esperar_rascunho(page, "Mutirão sábado")
        page.locator(_FAIXA).focus()
        page.keyboard.press("Enter")
        self.assertEqual(page.locator(_CAMPO).input_value(), "Mutirão sábado na praça, às nove")
        self.assertIn("guardado neste aparelho", page.locator(_AVISO).inner_text())
        self.assertTrue(page.evaluate(_CABE), "sem rolagem lateral")
        self.assertGreaterEqual(page.evaluate(_CONTRASTE, _AVISO), 4.5)
        self.assertGreaterEqual(page.locator(_DESCARTAR).bounding_box()["height"], 43.5)
        if os.environ.get("VOX_CAPTURAS"):
            page.locator("#feed-inline-composer").screenshot(path=os.path.join(os.environ["VOX_CAPTURAS"], f"aberto-{largura}-{tema}.png"))
        page.keyboard.press("Escape")
        self.assertTrue(page.locator(_FAIXA).evaluate("(e) => e === document.activeElement"), "o foco volta à faixa")
        self.assertTrue(page.evaluate(_CABE), "sem rolagem lateral com a faixa recolhida")
        if os.environ.get("VOX_CAPTURAS"):
            page.locator("#feed-inline-composer").screenshot(path=os.path.join(os.environ["VOX_CAPTURAS"], f"faixa-{largura}-{tema}.png"))
        page.keyboard.press("Enter")
        page.keyboard.press("Tab")
        self.assertTrue(page.locator(_DESCARTAR).evaluate("(e) => e === document.activeElement"), "Descartar vem logo depois do texto")
        page.keyboard.press("Enter")
        self.assertEqual(page.locator(_CAMPO).input_value(), "")
        self.assertFalse(page.evaluate(_GUARDADO, "Mutirão"))
        self.assertEqual(erros, [])

    def test_01_teclado_320_claro(self):
        self._percurso_pelo_teclado(320, "light")

    def test_02_teclado_320_escuro(self):
        self._percurso_pelo_teclado(320, "dark")

    def test_03_teclado_375_claro(self):
        self._percurso_pelo_teclado(375, "light")

    def test_04_teclado_375_escuro(self):
        self._percurso_pelo_teclado(375, "dark")

    def test_05_aba_morta_sem_aviso(self):
        ctx, page, _erros = self._abrir()
        page.evaluate("() => addEventListener('pagehide', (e) => e.stopImmediatePropagation(), true)")
        self._escrever(page, "aba morta")
        page.wait_for_function(_GUARDADO, arg="aba morta", timeout=5000)
        page.close()
        nova = ctx.new_page()
        _goto_ready(nova, f"{self.base_url}/#/")
        self._esperar_rascunho(nova, "aba morta")

    def test_06_publicar_apaga_e_desfazer_devolve(self):
        _ctx, page, erros = self._abrir()
        self._escrever(page, "feira livre no domingo")
        page.locator("#btn-inline-submit").click()
        artigo = page.locator("article", has_text="feira livre no domingo")
        artigo.wait_for(state="visible", timeout=15000)
        self.assertFalse(page.evaluate(_GUARDADO, "feira livre"))
        page.locator(".vox-toast-undo").click()
        self._esperar_rascunho(page, "feira livre no domingo")
        artigo.wait_for(state="detached", timeout=15000)
        page.reload(wait_until="domcontentloaded")
        self._esperar_rascunho(page, "feira livre no domingo")
        self.assertEqual(page.locator("article", has_text="feira livre no domingo").count(), 0)
        self.assertEqual(erros, [])

    def test_07_outra_conta_nao_ve(self):
        _ctx, page, _erros = self._abrir()
        ana = page.evaluate("async () => (await import('/js/identity/index.js')).getCachedRouteIdSync()")
        self._escrever(page, "segredo da Ana")
        page.evaluate("async () => { await (await import('/js/identity/index.js')).createAdditionalAccount({ displayName: 'Bia' }); }")
        self.assertEqual(page.locator(_CAMPO).input_value(), "", "o texto sai da tela já aberta")
        page.reload(wait_until="domcontentloaded")
        page.locator(_FAIXA).wait_for(state="visible", timeout=15000)
        self.assertNotIn("segredo", page.locator("#feed-inline-composer").inner_text())
        self.assertEqual(page.locator(_CAMPO).input_value(), "")
        page.evaluate("async (id) => { await (await import('/js/identity/index.js')).switchActiveAccount(id); }", ana)
        page.reload(wait_until="domcontentloaded")
        self._esperar_rascunho(page, "segredo da Ana")

    def test_08_armazenamento_cheio(self):
        _ctx, page, erros = self._abrir(320)
        self._escrever(page, "sem ")
        page.evaluate("() => { Storage.prototype.setItem = () => { throw new DOMException('cheio', 'QuotaExceededError'); }; }")
        page.keyboard.type("espaço")
        page.locator(_AVISO, has_text="Não deu para guardar").wait_for(state="visible", timeout=5000)
        self.assertEqual(page.locator(_CAMPO).input_value(), "sem espaço")
        self.assertTrue(page.evaluate(_CABE))
        self.assertEqual(erros, [])

    def test_09_sair_da_tela_avisa(self):
        _ctx, page, _erros = self._abrir()
        self._escrever(page, "volto depois")
        page.evaluate("() => { location.hash = '#/communities'; }")
        page.locator(".vox-toast", has_text="Rascunho guardado").wait_for(state="visible", timeout=5000)
        page.evaluate("() => { location.hash = '#/'; }")
        self._esperar_rascunho(page, "volto depois")
