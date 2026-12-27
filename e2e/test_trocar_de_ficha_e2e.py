"""E2E Playwright: trocar de ficha. O endereço decide a ficha aberta, e a mudança grava nela, também depois de recarregar.

No aparelho do Mestre: três fichas, "-1 Vida" em cada uma, recarregar e conferir as três, a 320 px nos dois temas. Pela
rede local (relay em loopback, como em `test_mesa_rede_e2e.py`): o jogador muda só as fichas dele e, no endereço da ficha
do Mestre, vê o resumo, sem botão que grave. Sem tráfego externo e sem esperas fixas.
Execução: `python -m unittest e2e.test_trocar_de_ficha_e2e -v`.
"""

import os
import pathlib
import sys

from playwright.sync_api import expect

_E2E_DIR = pathlib.Path(__file__).resolve().parent
if str(_E2E_DIR) not in sys.path:
    sys.path.insert(0, str(_E2E_DIR))

from test_fairplay_e2e import WAIT_MS, _admit_players
from test_mesa_rede_e2e import CONNECTED, _flags_js
from test_mesa_sync_e2e import _generate_invite, _watch_errors
from test_mesa_ttrpg_e2e import _goto_mesa, _join_as_player, _onboard_and_campaign, _overflow_report, _set_viewer_gm
from test_vox_e2e import PlaywrightE2EHarness, _close_ctx, _complete_onboarding, _goto_ready, _new_isolated_page, _start_ws_signaling

# Nome e quantidade de mudanças de cada ficha da campanha aberta, como a sessão as tem.
_LEDGERS_JS = """async () => {
  const st = (await import('/js/dungeon/dungeon-state.js')).getDungeonSession();
  return Object.fromEntries(Object.values(st.campaignDoc?.sheetsById || {}).map((s) => [s.attributes_lww.name, (s.delta_ledger || []).length]));
}"""
_SWITCHER = "nav[aria-label='Fichas da campanha']"


def _title(page, name):
    expect(page.locator(".dungeon-sanctum h1")).to_have_text(name, timeout=WAIT_MS)


def _create_sheet(page, name):
    """Cria uma ficha pelo modo Rápido, na tela da ficha."""
    page.locator("[data-dungeon='wizard-open']").click()
    page.locator("[data-dungeon='wizard-mode'][data-mode='quick']").click()
    page.locator("[data-dungeon-wizard] [name=sheetName]").fill(name)
    page.locator("[data-dungeon='wizard-step'][data-dir='finish']").click()
    expect(page.locator("[data-dungeon-wizard]")).to_have_count(0)


def _minus_one(page):
    """Um toque em "-1 Vida" e a espera do registro aparecer no histórico da ficha mostrada."""
    rows = page.locator(".dungeon-panel", has_text="Histórico da Mesa").locator("li")
    before = rows.count()
    page.locator("[data-dungeon='hp-minus']").click()
    expect(rows).to_have_count(before + 1)


def _shot(page, name):
    """Captura para revisão, só quando `VOX_E2E_SHOTS` aponta uma pasta."""
    if os.environ.get("VOX_E2E_SHOTS"):
        page.screenshot(path=str(pathlib.Path(os.environ["VOX_E2E_SHOTS"]) / f"{name}.png"))


class TrocarDeFichaE2ETests(PlaywrightE2EHarness):
    """Endereço, tela e gravação falam sempre da mesma ficha."""

    def _three_sheets(self, scheme):
        ctx, page, errors, _ = _new_isolated_page(self.browser, self.base_url, viewport={"width": 320, "height": 640}, color_scheme=scheme)
        try:
            _onboard_and_campaign(page, self.base_url, "Mestra")
            page.locator(".dungeon-sanctum a[href^='#/dungeon/ficha/']:visible").first.click()
            for name in ("Nina das Sombras", "Bento"):
                _create_sheet(page, name)
                _title(page, name)
            names = page.locator(f"{_SWITCHER} a").all_inner_texts()
            self.assertEqual(len(names), 3, names)
            hrefs = {}
            for name in names:
                page.locator(_SWITCHER).get_by_role("link", name=name, exact=True).click()
                _title(page, name)
                expect(page.locator(f"{_SWITCHER} [aria-current=page]")).to_have_text(name)
                _minus_one(page)
                hrefs[name] = page.evaluate("location.hash")
            self.assertEqual(len(set(hrefs.values())), 3, hrefs)
            for name, href in hrefs.items():
                page.goto(f"{self.base_url}/{href}")
                page.reload(wait_until="domcontentloaded")
                _title(page, name)
                self.assertEqual(page.evaluate("location.hash"), href)
                self.assertEqual(page.evaluate(_LEDGERS_JS), dict.fromkeys(names, 1))
            self.assertLessEqual(page.evaluate("document.documentElement.scrollWidth"), 320, _overflow_report(page))
            for box in (link.bounding_box() for link in page.locator(f"{_SWITCHER} a").all()):
                self.assertGreaterEqual(box["height"], 44)
            page.locator(_SWITCHER).scroll_into_view_if_needed()
            _shot(page, f"ficha-{scheme}")
            page.goto(f"{self.base_url}/#/dungeon")
            row = page.locator(".sv-party-row", has_text="Nina das Sombras").get_by_role("link")
            page.wait_for_function("() => !document.getAnimations().some((a) => a.playState === 'running')")
            row.scroll_into_view_if_needed()
            self.assertGreaterEqual(row.bounding_box()["height"], 44)
            _shot(page, f"grupo-{scheme}")
            row.click()
            _title(page, "Nina das Sombras")
            page.goto(f"{self.base_url}/#/dungeon")
            page.locator(".sv-party-row").first.wait_for()
            page.evaluate("location.hash = '#/dungeon/ficha'")  # sem id: a ficha em uso, não a de exemplo
            _title(page, "Nina das Sombras")
            self.assertEqual(page.evaluate("location.hash"), hrefs["Nina das Sombras"])
            self.assertEqual(errors, [])
        finally:
            _close_ctx(ctx)

    def test_01_three_sheets_light(self):
        self._three_sheets("light")

    def test_02_three_sheets_dark(self):
        self._three_sheets("dark")

    def test_03_player_changes_only_own_sheets(self):
        relay, ws_url = _start_ws_signaling()
        ctx_gm, gm, errors, _ = _new_isolated_page(self.browser, self.base_url)
        ctx_pl, player, errors_pl, _ = _new_isolated_page(self.browser, self.base_url, viewport={"width": 320, "height": 640})
        try:
            for page, errs in ((gm, errors), (player, errors_pl)):
                page.add_init_script(_flags_js(ws_url))
                _watch_errors(page, errs)
            table_id = _onboard_and_campaign(gm, self.base_url, "Mestra")
            invite = _generate_invite(gm, self.base_url, table_id)
            _goto_mesa(gm, self.base_url, table_id)
            _set_viewer_gm(gm)
            gm_sheet = next(iter(gm.evaluate(_LEDGERS_JS)))
            _goto_ready(player, f"{self.base_url}/#/")
            _complete_onboarding(player, "Jogadora")
            _join_as_player(player, invite)
            expect(player.locator(".dungeon-vtt-connection")).to_contain_text(CONNECTED, timeout=WAIT_MS)
            _admit_players(gm, 1)
            player.evaluate("location.hash = '#/dungeon/ficha/lyra'")
            for name in ("Lia", "Leo"):
                _create_sheet(player, name)
                _title(player, name)
            links = player.locator(_SWITCHER)
            for name in ("Lia", "Leo"):
                links.get_by_role("link", name=name, exact=True).click()
                _title(player, name)
                _minus_one(player)
            links.get_by_role("link", name=gm_sheet, exact=True).click()
            _title(player, gm_sheet)
            expect(player.locator("[data-dungeon='hp-minus'], [data-dungeon='level-up-open'], form[data-dungeon='edit-sheet-form']")).to_have_count(0)
            _shot(player, "jogador-resumo")
            links.get_by_role("link", name="Lia", exact=True).click()
            player.reload(wait_until="domcontentloaded")
            _title(player, "Lia")
            gm.wait_for_function(f"async () => {{ const l = await ({_LEDGERS_JS})(); return l.Lia === 1 && l.Leo === 1; }}", timeout=WAIT_MS)
            self.assertEqual(gm.evaluate(_LEDGERS_JS), {gm_sheet: 0, "Lia": 1, "Leo": 1})
            self.assertEqual(errors + errors_pl, [])
        finally:
            _close_ctx(ctx_gm)
            _close_ctx(ctx_pl)
            relay.terminate()
            relay.wait(timeout=5)
