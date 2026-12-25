"""E2E Playwright — a faixa "Esta conta só existe neste navegador…" não cobre o conteúdo nem o campo focado (F69).

Mede em 390x844, com conta local recém-criada, em Acampamento, Mesa e Ficha (abas Itens e Sobre): no fim da página nenhum
controle do conteúdo fica atrás da faixa, o campo focado pelo teclado fica visível acima dela, e "Agora não" devolve o
espaço. Servidor estático local, sem tráfego externo. Execução: `python -m unittest e2e.test_conta_local_banner_e2e`.
"""

import pathlib
import sys

_E2E_DIR = pathlib.Path(__file__).resolve().parent
if str(_E2E_DIR) not in sys.path:
    sys.path.insert(0, str(_E2E_DIR))

from test_mesa_ttrpg_e2e import _goto_mesa, _onboard_and_campaign
from test_vox_e2e import PlaywrightE2EHarness, _close_ctx, _new_isolated_page

# Controles do conteúdo (fora de barras fixas e da faixa) que, no fim da rolagem, ficam atrás da faixa.
_COBERTOS_NO_FIM = """() => {
  const banner = document.querySelector('#accountExitBanner').getBoundingClientRect();
  window.scrollTo(0, 1e6);
  const fixo = (e) => { for (let n = e; n && n !== document.body; n = n.parentElement) { const p = getComputedStyle(n).position; if (p === 'fixed' || p === 'sticky') return true; } return false; };
  const els = [...document.querySelectorAll('a[href],button,input,select,textarea,summary')]
    .filter((e) => e.checkVisibility() && !e.closest('#accountExitBanner') && !fixo(e));
  return els.map((e) => ({ el: e.id || e.getAttribute('data-dungeon') || e.tagName, b: e.getBoundingClientRect() }))
    .filter((x) => x.b.height > 0 && x.b.bottom > banner.top && x.b.top < innerHeight)
    .map((x) => `${x.el} ${Math.round(x.b.top)}-${Math.round(x.b.bottom)} (faixa a partir de ${Math.round(banner.top)})`);
}"""
_FAIXA = "() => { const b = document.querySelector('#accountExitBanner'); const r = b && b.getBoundingClientRect(); return r && {top: r.top, height: r.height}; }"
_FOCADO = "() => { const e = document.activeElement; const r = e.getBoundingClientRect(); return {id: e.id || e.tagName, alvo: e.hasAttribute('data-alvo-faixa'), top: r.top, bottom: r.bottom}; }"
_VARS = "() => ({h: document.documentElement.style.getPropertyValue('--exit-banner-h'), c: document.documentElement.style.getPropertyValue('--exit-banner-clear'), pad: getComputedStyle(document.body).paddingBottom})"

# Soma da altura visível do que fica preso à janela (fixed, fora o aviso passageiro), a posição da faixa e onde ela para no fim da rolagem.
_AREA_FIXA = """() => {
  const presos = [...document.querySelectorAll('body *')].filter((e) => e.checkVisibility() && getComputedStyle(e).position === 'fixed'
    && !e.closest('.vox-toast') &&!e.parentElement.closest('[data-preso]') && (e.setAttribute('data-preso', ''), true));
  const caixas = presos.map((e) => ({ el: e.id || e.className || e.tagName, b: e.getBoundingClientRect() }))
    .map((x) => ({ el: x.el, top: Math.max(0, x.b.top), bottom: Math.min(innerHeight, x.b.bottom), largura: x.b.width }))
    .filter((x) => x.bottom > x.top && x.largura > 0);
  presos.forEach((e) => e.removeAttribute('data-preso'));
  window.scrollTo(0, 1e6);
  const faixa = document.querySelector('#accountExitBanner');
  const r = faixa.getBoundingClientRect();
  const embaixo = caixas.filter((x) => x.top > innerHeight / 2).map((x) => x.top);
  return { posicao: getComputedStyle(faixa).position, pad: getComputedStyle(document.body).paddingBottom,
    fixa: caixas.reduce((s, x) => s + (x.bottom - x.top), 0), caixas, tetoLivre: Math.min(innerHeight, ...embaixo),
    faixaNoFim: { top: r.top, bottom: r.bottom } };
}"""


class ContaLocalBannerE2ETests(PlaywrightE2EHarness):
    """A faixa de conta local reserva o lugar dela no fim da página e deixa o campo focado visível."""

    def _nova_pagina(self):
        ctx, page, errors, _ = _new_isolated_page(self.browser, self.base_url, viewport={"width": 390, "height": 844})
        table_id = _onboard_and_campaign(page, self.base_url, "Faixa Local")
        page.locator("#accountExitBanner").wait_for(state="visible", timeout=15000)
        return ctx, page, errors, table_id

    def _ficha(self, page, aba):
        page.goto(f"{self.base_url}/#/dungeon/ficha/lyra", wait_until="domcontentloaded")
        page.locator(".dungeon-sanctum[data-dungeon-screen='ficha']").wait_for(state="visible", timeout=15000)
        page.locator("#accountExitBanner").wait_for(state="visible", timeout=15000)
        page.locator(f"label[for='sheet-tab-{aba}']").click()

    def test_40_acampamento_nada_atras_da_faixa_no_fim(self):
        ctx, page, errors, _ = self._nova_pagina()
        try:
            page.goto(f"{self.base_url}/#/dungeon", wait_until="domcontentloaded")
            page.locator(".dungeon-sanctum[data-dungeon-screen='acampamento']").wait_for(state="visible", timeout=15000)
            self.assertEqual(page.evaluate(_COBERTOS_NO_FIM), [])
            self.assertEqual(errors, [])
        finally:
            _close_ctx(ctx)

    def test_41_mesa_nada_atras_da_faixa_no_fim(self):
        ctx, page, errors, table_id = self._nova_pagina()
        try:
            _goto_mesa(page, self.base_url, table_id)
            self.assertEqual(page.evaluate(_COBERTOS_NO_FIM), [])
            self.assertEqual(errors, [])
        finally:
            _close_ctx(ctx)

    def test_42_ficha_sobre_nada_atras_da_faixa_no_fim(self):
        ctx, page, errors, _ = self._nova_pagina()
        try:
            self._ficha(page, "about")
            self.assertEqual(page.evaluate(_COBERTOS_NO_FIM), [])
            self.assertEqual(errors, [])
        finally:
            _close_ctx(ctx)

    def test_43_ficha_campo_focado_a_meio_da_faixa_rola_para_cima_dela(self):
        ctx, page, errors, _ = self._nova_pagina()
        try:
            self._ficha(page, "items")
            faixa = page.evaluate(_FAIXA)
            # Deixa o campo do nome do item bem onde a faixa fica (visível na janela, mas atrás dela) e o foca pelo teclado.
            page.evaluate("() => { const r = document.getElementById('dungeon-item-label').getBoundingClientRect(); window.scrollTo(0, scrollY + r.top - 690); }")
            antes = page.evaluate("() => document.getElementById('dungeon-item-label').getBoundingClientRect().top")
            self.assertGreater(antes, faixa["top"] - 44, "o campo começa à vista, na altura da faixa")
            page.evaluate("document.getElementById('dungeon-item-label').focus()")
            page.wait_for_timeout(300)
            foco = page.evaluate(_FOCADO)
            self.assertEqual(foco["id"], "dungeon-item-label")
            # O navegador só rola em pixel inteiro e o campo cai em posição fracionária: sobra menos de 1 px de arredondamento.
            self.assertLess(foco["bottom"] - faixa["top"], 1, "o campo focado fica acima da faixa")
            self.assertGreaterEqual(foco["top"], 0, "e à vista")
            self.assertEqual(errors, [])
        finally:
            _close_ctx(ctx)

    def test_44_agora_nao_devolve_o_espaco(self):
        ctx, page, errors, _ = self._nova_pagina()
        try:
            antes = page.evaluate(_VARS)
            self.assertTrue(antes["h"].endswith("px") and float(antes["h"][:-2]) > 0, f"altura medida: {antes}")
            self.assertEqual(antes["pad"], antes["h"], "o fim da página reserva a altura da faixa")
            page.locator("#btnAccountExitLater").click()
            page.locator("#accountExitBanner").wait_for(state="detached")
            depois = page.evaluate(_VARS)
            self.assertEqual(depois["h"], "")
            self.assertEqual(depois["c"], "")
            self.assertEqual(depois["pad"], "0px", "sem a faixa, nada fica reservado")
            self.assertEqual(errors, [])
        finally:
            _close_ctx(ctx)

    def _janela_baixa(self, largura, altura):
        """Encolhe a janela (como o zoom faz) e devolve a medida da faixa e da área presa à janela."""
        ctx, page, errors, _ = self._nova_pagina()
        try:
            page.goto(f"{self.base_url}/#/dungeon", wait_until="domcontentloaded")
            page.locator(".dungeon-sanctum[data-dungeon-screen='acampamento']").wait_for(state="visible", timeout=15000)
            page.set_viewport_size({"width": largura, "height": altura})
            page.wait_for_function("() => document.documentElement.style.getPropertyValue('--exit-banner-h') === '0px'", timeout=5000)
            medida = page.evaluate(_AREA_FIXA)
            self.assertEqual(medida["posicao"], "static", "em janela baixa a faixa entra no fluxo da página")
            self.assertEqual(medida["pad"], "0px", "e não reserva lugar no fim da página")
            self.assertLessEqual(medida["fixa"] / altura, 0.25, f"área presa à janela: {medida}")
            self.assertLessEqual(medida["faixaNoFim"]["bottom"], medida["tetoLivre"] + 1, f"no fim da rolagem a faixa fica à vista, fora das barras fixas: {medida}")
            page.locator("#btnAccountExitLater").focus()
            foco = page.evaluate(_FOCADO)
            self.assertGreaterEqual(foco["top"], 0, "o botão focado fica à vista")
            self.assertLessEqual(foco["bottom"], medida["tetoLivre"] + 1, f"e fora das barras fixas: {foco}")
            self.assertEqual(errors, [])
        finally:
            _close_ctx(ctx)

    def test_45_zoom_400_faixa_no_fluxo_e_area_fixa_ate_um_quarto(self):
        self._janela_baixa(320, 256)

    def test_46_zoom_200_faixa_no_fluxo_e_area_fixa_ate_um_quarto(self):
        self._janela_baixa(640, 360)
