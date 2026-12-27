"""E2E Playwright — Mesa, lote 3: mapa primeiro (canvas alto, dock agrupado, alvos de toque no celular).

Execução: `python -m unittest e2e.test_mesa_mapa_e2e`.
"""

import pathlib
import sys

from playwright.sync_api import expect

_E2E_DIR = pathlib.Path(__file__).resolve().parent
if str(_E2E_DIR) not in sys.path:
    sys.path.insert(0, str(_E2E_DIR))

from test_mesa_ttrpg_e2e import _goto_mesa, _set_viewer_gm, _set_viewer_player
from test_vox_e2e import PlaywrightE2EHarness, _close_ctx, _complete_onboarding, _goto_ready, _new_isolated_page


class MesaMapaE2ETests(PlaywrightE2EHarness):
    """Interações do lote 3 de polimento da Mesa."""

    def _page(self, name, viewport):
        ctx, page, errors, _ = _new_isolated_page(self.browser, self.base_url)
        page.set_viewport_size(viewport)
        _goto_ready(page, f"{self.base_url}/#/")
        _complete_onboarding(page, name, errors)
        _goto_mesa(page, self.base_url)
        _set_viewer_gm(page)
        return ctx, page, errors

    def test_01_canvas_ocupa_mais_da_metade_da_janela_no_desktop(self):
        ctx, page, errors = self._page("Mapa Desktop", {"width": 1440, "height": 900})
        try:
            box = page.locator("#dungeon-vtt-canvas").bounding_box()
            self.assertGreaterEqual(box["height"], 450)
            groups = page.locator("[data-sv-tool-group]")
            self.assertGreaterEqual(groups.count(), 4)
            page.locator("button[data-tool='draw']").click()
            expect(page.locator("button[data-tool='draw']")).to_have_attribute("aria-pressed", "true")
            expect(page.locator("button[data-tool='select']")).to_have_attribute("aria-pressed", "false")
            self.assertEqual(errors, [])
        finally:
            _close_ctx(ctx)

    def test_02_ferramentas_com_alvo_44px_no_celular(self):
        ctx, page, errors = self._page("Mapa Celular", {"width": 390, "height": 844})
        try:
            page.locator("details.sv-dock > summary").click()
            small = page.evaluate(
                """() => [...document.querySelectorAll('.sv-tool')].map(b => b.getBoundingClientRect())
                    .filter(r => r.width < 44 || r.height < 44).length"""
            )
            self.assertEqual(small, 0)
            self.assertEqual(errors, [])
        finally:
            _close_ctx(ctx)

    def test_03_roster_com_avatar_e_iniciativa_com_selo_de_turno(self):
        ctx, page, errors = self._page("Roster", {"width": 1280, "height": 840})
        try:
            chips = page.locator(".dungeon-token-roster button[data-dungeon='select-token']")
            self.assertGreaterEqual(chips.count(), 1)
            expect(chips.first.locator(".sv-avatar")).to_be_visible()
            chips.first.click()
            expect(chips.first).to_have_attribute("aria-pressed", "true")
            page.locator("details[data-sv-initiative] > summary").click()
            expect(page.locator("[aria-label='Rastreador de Iniciativa'] li.dungeon-muted")).to_be_visible()
            page.locator("button[data-dungeon='roll-initiative']").click()
            expect(page.locator(".sv-turn-pill")).to_have_count(1)
            expect(page.locator("[aria-label='Rastreador de Iniciativa'] li .sv-avatar").first).to_be_visible()
            self.assertEqual(errors, [])
        finally:
            _close_ctx(ctx)

    def _assert_primeira_tela(self, page, quem):
        """Vez, mapa, campo de fala e Rolar inteiros acima da faixa de conta e da barra de baixo, sem rolar e sem nada por cima."""
        page.evaluate("() => scrollTo(0, 0)")
        found = page.evaluate(
            """() => {
              const tops = ['.account-exit-banner', '.dungeon-mobile-dock'].map(s => document.querySelector(s))
                .filter(e => e && e.checkVisibility()).map(e => e.getBoundingClientRect().top);
              const limit = Math.min(innerHeight, ...tops);
              const parts = {vez: '.sv-vez--linha', mapa: '#dungeon-vtt-canvas', fala: '#dungeon-action-input',
                falar: '.sv-fala [type=submit]', rolar: '.sv-primeira [data-dungeon="roll-d20"]'};
              const bad = [];
              for (const [name, sel] of Object.entries(parts)) {
                const el = document.querySelector(sel), r = el.getBoundingClientRect();
                const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
                const min = name === 'mapa' ? 120 : 44;
                if (r.top < 0 || r.bottom > limit || r.left < 0 || r.right > innerWidth || r.height < min || r.width < 44
                  || !(el === hit || el.contains(hit)) || parseFloat(getComputedStyle(el).fontSize) < 13) bad.push([name, r.top, r.bottom, limit, hit && (hit.id || hit.className || hit.tagName)]);
              }
              if (document.documentElement.scrollWidth > innerWidth) bad.push('estouro lateral');
              return bad;
            }"""
        )
        self.assertEqual(found, [], quem)

    def test_04_primeira_tela_do_celular_tem_vez_mapa_fala_e_rolar(self):
        for width, height in ((320, 568), (360, 640)):
            ctx, page, errors = self._page("Primeira Tela", {"width": width, "height": height})
            try:
                page.add_style_tag(content=".vox-toast { display: none; }")  # aviso passageiro: pousa no mapa e some
                self._assert_primeira_tela(page, f"{width} mestre sem combate")
                page.locator("#dungeon-turn-action").click()
                expect(page.locator("#dungeon-turn-action")).to_have_text("Passar a vez")
                expect(page.locator("#dungeon-turn-action")).to_be_focused()
                self._assert_primeira_tela(page, f"{width} mestre")
                page.locator("details.sv-dock > summary").click()
                vez, carta = (page.locator(sel).bounding_box() for sel in (".sv-vez--linha", ".sv-xcard-fab"))
                self.assertGreaterEqual(carta["y"], vez["y"] + vez["height"], "Ferramentas aberta: a Carta X não cobre a vez")
                page.locator("details.sv-dock > summary").click()
                _set_viewer_player(page)
                expect(page.locator("#dungeon-turn-action")).to_have_count(0)
                self._assert_primeira_tela(page, f"{width} jogadora")
                self.assertEqual(errors, [])
            finally:
                _close_ctx(ctx)
