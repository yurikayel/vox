"""E2E Playwright: a peça da ficha de quem joga é dessa pessoa, com Mestre e jogadora em dois perfis de navegador.

A jogadora entra pelo convite e cria a ficha; a Mestre a põe no mapa pela bandeja; a jogadora move a própria peça com a seta
e arrastando, e a Mestre vê. A peça da Mestre não se move por ela, nem arrastando, nem com a operação enviada à mão. Uma
peça gravada como nas mesas antigas (em nome da Mestre) passa à jogadora pela bandeja, sem recriar. A peça não entra na
névoa: a jogadora lê o aviso e segue movendo. Relay em loopback como
em `test_mesa_rede_e2e.py`, sem tráfego externo e sem esperas fixas.
Execução: `python -m unittest e2e.test_peca_de_quem_joga_e2e -v`.
"""

import os
import pathlib
import sys
import unittest

from playwright.sync_api import expect

_E2E_DIR = pathlib.Path(__file__).resolve().parent
if str(_E2E_DIR) not in sys.path:
    sys.path.insert(0, str(_E2E_DIR))

from test_fairplay_e2e import WAIT_MS, _admit_players
from test_mesa_rede_e2e import _RECORD_RTC_JS, CONNECTED, _flags_js, _rtc_configs
from test_mesa_sync_e2e import _drag_cell, _generate_invite, _watch_errors
from test_mesa_ttrpg_e2e import _goto_mesa, _join_as_player, _onboard_and_campaign, _set_viewer_gm
from test_trocar_de_ficha_e2e import _create_sheet
from test_vox_e2e import PlaywrightE2EHarness, _close_ctx, _complete_onboarding, _goto_ready, _new_isolated_page, _start_ws_signaling

_ST = "(await import('/js/dungeon/dungeon-state.js')).getDungeonSession()"
_PIECE_JS = f"""async (name) => {{
  const doc = {_ST}.campaignDoc;
  const t = doc.scenesById[doc.activeSceneId].tokens.find((x) => x.name === name);
  return t ? {{ id: t.tokenId, x: t.x, y: t.y, owner: t.ownerRouteId }} : null;
}}"""
_AT_JS = f"async ([name, x, y]) => {{ const t = await ({_PIECE_JS})(name); return t?.x === x && t?.y === y; }}"
_REFUSED_JS = f"async () => String({_ST}.rollError || '').includes('recusada')"
_CLEAR_ERROR_JS = f"async () => {{ {_ST}.rollError = ''; }}"
# A operação montada à mão, assinada com a chave da própria jogadora e enviada pelo canal dela, sem passar pela tela.
_SEND_JS = f"async ([type, payload]) => {{ await {_ST}.syncPeer.dispatchOp({{ type, payload }}); }}"
# Grava a peça como as versões antigas gravavam: em nome de quem é o Mestre.
_OLD_PIECE_JS = f"""async (name) => {{
  const st = {_ST};
  const scene = st.campaignDoc.scenesById[st.campaignDoc.activeSceneId];
  const token = {{ ...scene.tokens.find((t) => t.name === name), ownerRouteId: st.campaignDoc.gmRouteId }};
  await st.syncPeer.dispatchOp({{ type: 'TOKEN_UPSERT', payload: {{ sceneId: scene.sceneId, token }} }});
}}"""


# Liga a névoa no andar e revela as colunas até a da peça, inclusive.
_FOG_JS = f"""async (lastX) => {{
  const st = {_ST};
  const scene = st.campaignDoc.scenesById[st.campaignDoc.activeSceneId];
  const floor = scene.floors.find((f) => f.z === scene.activeFloorZ);
  const revealRect = {{ x: 0, y: 0, w: (lastX + 1) * floor.grid.cellPx, h: floor.heightPx }};
  await st.syncPeer.dispatchOp({{ type: 'FOG_SET', payload: {{ sceneId: scene.sceneId, floorZ: floor.z, enabled: true, revealRect }} }});
}}"""
_FOG_ON_JS = f"async () => {{ const d = {_ST}.campaignDoc; return d.scenesById[d.activeSceneId].floors.some((f) => f.fog?.enabled); }}"
_FOG_NOTICE = "A névoa cobre esse lugar. A peça ficou onde estava."


def _piece(page, name):
    return page.evaluate(_PIECE_JS, name)


def _wait_at(pages, name, x, y):
    """Espera a peça estar na casa nos dois aparelhos."""
    for page in pages:
        page.wait_for_function(_AT_JS, arg=[name, x, y], timeout=WAIT_MS)


def _wait_refused(page):
    page.wait_for_function(_REFUSED_JS, timeout=WAIT_MS)
    page.evaluate(_CLEAR_ERROR_JS)


def _shot(page, name):
    """Captura para revisão, só quando `VOX_E2E_SHOTS` aponta uma pasta."""
    if os.environ.get("VOX_E2E_SHOTS"):
        page.screenshot(path=str(pathlib.Path(os.environ["VOX_E2E_SHOTS"]) / f"{name}.png"))


class PecaDeQuemJogaE2ETests(PlaywrightE2EHarness):
    """Mestre e jogadora pela rede local; `base_gm` e `base_pl` podem servir versões diferentes do app."""

    base_gm = base_pl = ""

    def setUp(self):
        self.relay, self.ws_url = _start_ws_signaling()
        self.ctxs, self.errors = [], []
        self.addCleanup(self._stop)

    def _stop(self):
        for ctx in self.ctxs:
            _close_ctx(ctx)
        self.relay.terminate()
        self.relay.wait(timeout=5)

    def _page(self, base):
        ctx, page, errors, _ = _new_isolated_page(self.browser, base)
        self.ctxs.append(ctx)
        page.add_init_script(_flags_js(self.ws_url))
        page.add_init_script(_RECORD_RTC_JS)
        _watch_errors(page, errors)
        self.errors.append(errors)
        return page

    def _table_with_sheet(self):
        """Mesa aberta, jogadora admitida e a ficha "Tuca" dela no aparelho da Mestre; as duas na tela da Mesa."""
        base_gm, base_pl = self.base_gm or self.base_url, self.base_pl or self.base_url
        gm, player = self._page(base_gm), self._page(base_pl)
        table_id = _onboard_and_campaign(gm, base_gm, "Mestra")
        invite = _generate_invite(gm, base_gm, table_id).replace(base_gm, base_pl)
        _goto_mesa(gm, base_gm, table_id)
        _set_viewer_gm(gm)
        _goto_ready(player, f"{base_pl}/#/")
        _complete_onboarding(player, "Jogadora")
        _join_as_player(player, invite)
        expect(player.locator(".dungeon-vtt-connection")).to_contain_text(CONNECTED, timeout=WAIT_MS)
        _admit_players(gm, 1)
        mesa = player.evaluate("location.hash")
        player.evaluate("location.hash = '#/dungeon/ficha/lyra'")
        _create_sheet(player, "Tuca")
        gm.wait_for_function(f"async () => Object.values({_ST}.campaignDoc.sheetsById).some((s) => s.attributes_lww.name === 'Tuca')", timeout=WAIT_MS)
        player.evaluate("(h) => { location.hash = h; }", mesa)
        player.locator("#dungeon-vtt-canvas").wait_for(state="visible")
        for page in (gm, player):
            self.assertTrue(all('"iceServers":[]' in c for c in _rtc_configs(page)), "sem STUN")
        return gm, player

    def _tray(self, gm, label):
        """Abre a bandeja, se fechada, e toca no botão de nome acessível `label`."""
        gm.locator("[data-token-tray]").evaluate("el => { el.open = true; }")
        button = gm.locator("[data-token-tray]").get_by_role("button", name=label, exact=True)
        expect(button).to_be_visible(timeout=WAIT_MS)
        _shot(gm, label.split(" ")[0].lower())
        button.click()

    def _put_on_map(self, gm, player):
        self._tray(gm, "Adicionar ao mapa: Tuca")
        expect(player.locator(".dungeon-token-roster")).to_contain_text("Tuca", timeout=WAIT_MS)

    def _drag_own(self, player):
        """Arrasta a Tuca uma casa para a esquerda e devolve a casa de destino."""
        at = _piece(player, "Tuca")
        to = (at["x"] - 1, at["y"])
        _drag_cell(player, (at["x"], at["y"]), to)
        return to

    def test_01_player_moves_own_piece_and_only_it(self):
        gm, player = self._table_with_sheet()
        self._put_on_map(gm, player)
        to = self._drag_own(player)
        _wait_at((gm, player), "Tuca", *to)
        player.locator("#dungeon-vtt-canvas").focus()
        player.keyboard.press("ArrowDown")
        _wait_at((gm, player), "Tuca", to[0], to[1] + 1)
        _shot(player, "jogadora-moveu")
        lyra = _piece(player, "Lyra")
        self.assertNotEqual(lyra["owner"], _piece(player, "Tuca")["owner"])
        _drag_cell(player, (lyra["x"], lyra["y"]), (lyra["x"], lyra["y"] + 1))
        _wait_refused(player)
        player.evaluate(_SEND_JS, ["TOKEN_MOVE", {"tokenId": lyra["id"], "x": 0, "y": 0}])
        _wait_refused(player)
        player.evaluate(_SEND_JS, ["TOKEN_UPSERT", {"token": {"tokenId": lyra["id"], "name": "Lyra", "layer": "player", "x": 0, "y": 0, "ownerRouteId": _piece(player, "Tuca")["owner"]}}])
        _wait_refused(player)
        for page in (gm, player):
            self.assertEqual(_piece(page, "Lyra"), lyra)
        self.assertEqual(self.errors, [[], []])

    def test_02_old_piece_is_given_without_recreating(self):
        gm, player = self._table_with_sheet()
        self._put_on_map(gm, player)
        gm.evaluate(_OLD_PIECE_JS, "Tuca")
        player.wait_for_function(f"async () => (await ({_PIECE_JS})('Tuca')).owner === {_ST}.campaignDoc.gmRouteId", timeout=WAIT_MS)
        self._drag_own(player)
        _wait_refused(player)
        before = _piece(gm, "Tuca")
        self._tray(gm, "Dar a peça Tuca a quem joga com ela")
        player.wait_for_function(f"async () => (await ({_PIECE_JS})('Tuca')).owner === {_ST}.vttKeypair.routeId", timeout=WAIT_MS)
        after = _piece(gm, "Tuca")
        self.assertEqual([after[k] for k in ("id", "x", "y")], [before[k] for k in ("id", "x", "y")])
        _wait_at((gm, player), "Tuca", *self._drag_own(player))
        self.assertEqual(self.errors, [[], []])

    def test_03_piece_does_not_get_stuck_in_the_fog(self):
        gm, player = self._table_with_sheet()
        self._put_on_map(gm, player)
        at = _piece(player, "Tuca")
        gm.evaluate(_FOG_JS, at["x"])
        player.wait_for_function(_FOG_ON_JS, timeout=WAIT_MS)
        _drag_cell(player, (at["x"], at["y"]), (at["x"] + 1, at["y"]))
        expect(player.get_by_role("alert").filter(has_text=_FOG_NOTICE)).to_be_visible()
        _shot(player, "nevoa")
        # À mão, sem passar pela tela: o Mestre recusa também.
        player.evaluate(_CLEAR_ERROR_JS)
        player.evaluate(_SEND_JS, ["TOKEN_MOVE", {"tokenId": at["id"], "x": at["x"] + 1, "y": at["y"]}])
        _wait_refused(player)
        for page in (gm, player):
            self.assertEqual(_piece(page, "Tuca"), at)
        _wait_at((gm, player), "Tuca", *self._drag_own(player))
        self.assertEqual(self.errors, [[], []])


if __name__ == "__main__":
    unittest.main()
