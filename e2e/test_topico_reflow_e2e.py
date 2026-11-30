"""E2E Playwright — o Tópico não rola de lado a 320 px e nenhuma ação da barra some (F84).

A barra de ações (`.post-toolbar`: curtir, comentar, repostar, compartilhar, salvar e o menu ⋯) media 343 px a 320 px e
alargava a página. Agora quebra em duas linhas quando não cabe no cartão e continua em uma só a 390 px. Servidor estático
local, sem tráfego externo. Execução: `python -m unittest e2e.test_topico_reflow_e2e`.
"""

import pathlib
import sys
import time

_E2E_DIR = pathlib.Path(__file__).resolve().parent
if str(_E2E_DIR) not in sys.path:
    sys.path.insert(0, str(_E2E_DIR))

from test_vox_e2e import PlaywrightE2EHarness, _close_ctx, _complete_onboarding, _goto_ready, _new_isolated_page

_ACOES = ["btn-like", "btn-comment", "btn-repost", "btn-share", "btn-save", "btn-toolbar-more"]
_MEDE = """(acoes) => {
  const barra = document.querySelector('.post-toolbar');
  const b = barra.getBoundingClientRect();
  const visiveis = acoes.filter((c) => { const e = barra.querySelector('.' + c); return e && e.checkVisibility(); });
  const foraDaTela = [...barra.querySelectorAll('.toolbar-primary > *, .toolbar-secondary > *')].filter((e) => e.checkVisibility() && e.getBoundingClientRect().right > innerWidth + 0.5).length;
  return {vw: innerWidth, pagina: document.documentElement.scrollWidth, altura: Math.round(b.height), visiveis, foraDaTela};
}"""


class TopicoReflowE2ETests(PlaywrightE2EHarness):
    """A barra de ações do Tópico cabe na largura da janela, sem esconder ação nenhuma."""

    def _medir(self, largura):
        ctx, page, errors, _ = _new_isolated_page(self.browser, self.base_url, viewport={"width": largura, "height": 800})
        try:
            _goto_ready(page, f"{self.base_url}/#/")
            _complete_onboarding(page, "Reflow Topico", errors)
            page.locator("#feed-inline-composer .inline-composer-collapsed").click()
            marcador = f"Reflow-{int(time.time())}"
            page.locator("#inline-topic-body").fill(f"Texto do tópico {marcador}")
            page.locator("#btn-inline-submit").click()
            malha = page.locator("#btn-permanence-mesh")
            if malha.is_visible():
                malha.click()
            artigo = page.locator("article", has_text=marcador)
            artigo.wait_for(state="visible", timeout=15000)
            href = artigo.locator("a[href^='#/t/']").first.get_attribute("href")
            page.goto(f"{self.base_url}/{href}", wait_until="domcontentloaded")
            page.locator(".post-toolbar").first.wait_for(state="visible", timeout=15000)
            page.wait_for_timeout(300)
            medidas = page.evaluate(_MEDE, _ACOES)
            self.assertEqual(errors, [])
            return medidas
        finally:
            _close_ctx(ctx)

    def test_50_a_320_a_pagina_nao_rola_de_lado_e_as_6_acoes_seguem_visiveis(self):
        medidas = self._medir(320)
        self.assertLessEqual(medidas["pagina"], medidas["vw"], f"a página não passa da janela ({medidas})")
        self.assertEqual(medidas["visiveis"], _ACOES, f"nenhuma ação some ({medidas})")
        self.assertEqual(medidas["foraDaTela"], 0, f"nenhuma ação fica além da borda direita ({medidas})")

    def test_51_a_390_a_barra_segue_em_uma_linha(self):
        medidas = self._medir(390)
        self.assertLessEqual(medidas["pagina"], medidas["vw"], f"({medidas})")
        self.assertEqual(medidas["visiveis"], _ACOES)
        self.assertLessEqual(medidas["altura"], 60, f"a 390 px a barra continua em uma linha, como antes ({medidas})")
