"""E2E Playwright — F5 do Mestre com dois papéis (MVP-25): o dono da campanha recarrega a Mesa e segue Mestre de fato.

Duas abas do mesmo contexto (Mestre e jogador, via BroadcastChannel). Depois do recarregamento do Mestre, sem o jogador
recarregar: a chave e o convite são os mesmos, pausar e retomar chegam ao jogador, e expulsar grava no documento.
Execução: `python -m unittest e2e.test_mesa_f5_mestre_e2e -v` (ou `npm run test:e2e`).
"""

import pathlib
import sys
import unittest

from playwright.sync_api import expect

_E2E_DIR = pathlib.Path(__file__).resolve().parent
if str(_E2E_DIR) not in sys.path:
    sys.path.insert(0, str(_E2E_DIR))

from test_mesa_sync_e2e import _generate_invite, _watch_errors
from test_mesa_ttrpg_e2e import _goto_mesa, _join_as_player, _onboard_and_campaign, _set_viewer_gm
from test_vox_e2e import PlaywrightE2EHarness, _close_ctx, _new_isolated_page

SYNC_TIMEOUT = 12000

_ANFITRIAO_JS = """async () => {
  const st = (await import('/js/dungeon/dungeon-state.js')).getDungeonSession();
  return {
    route: st.vttKeypair?.routeId || '',
    gmRouteId: st.campaignDoc?.gmRouteId || '',
    invite: st.inviteHref || '',
    peer: Boolean(st.syncPeer),
    paused: st.campaignDoc?.safety?.paused === true,
    expelled: st.campaignDoc?.safety?.expelled || [],
  };
}"""


_MODO_JS = "async () => (await import('/js/dungeon/dungeon-state.js')).getDungeonSession().joinMode || ''"

_CHAVE_GUARDADA_JS = """async (tableId) => {
  const { VTT_DB_NAME } = await import('/js/dungeon/vtt-store.js');
  const todas = (banco, loja) => new Promise((ok, erro) => {
    const abre = indexedDB.open(banco);
    abre.onerror = () => erro(abre.error);
    abre.onsuccess = () => {
      const pede = abre.result.transaction(loja, 'readonly').objectStore(loja).getAll();
      pede.onerror = () => erro(pede.error);
      pede.onsuccess = () => { abre.result.close(); ok(pede.result); };
    };
  });
  const sessao = (await todas(VTT_DB_NAME, 'campaigns')).find((linha) => linha.id === tableId)?.hostSession || {};
  const cofre = (await todas('vox-keystore', 'vox-keystore')).filter((linha) => String(linha.id).startsWith('mesa:'));
  return {
    naLinha: 'privateKey' in sessao,
    conta: sessao.account || '',
    cofre: cofre.map((linha) => linha.id),
    extraivel: cofre.map((linha) => linha.key.extractable),
    emUso: (await import('/js/dungeon/dungeon-state.js')).getDungeonSession().vttKeypair.privateKey.extractable,
  };
}"""


def _anfitriao(page):
    """Sessão do anfitrião lida da memória da aba do Mestre."""
    return page.evaluate(_ANFITRIAO_JS)


class MesaF5MestreE2ETests(PlaywrightE2EHarness):
    """O Mestre recarrega no meio da sessão; o jogador fica na mesa."""

    def test_01_f5_do_mestre_mantem_papel_chave_convite_e_moderacao(self):
        ctx, gm, errors, _ = _new_isolated_page(self.browser, self.base_url)
        _watch_errors(gm, errors)
        try:
            table_id = _onboard_and_campaign(gm, self.base_url, "Mestre F5")
            invite = _generate_invite(gm, self.base_url, table_id)
            kael = ctx.new_page()
            _watch_errors(kael, errors)
            _join_as_player(kael, invite)
            # A rota do Mestre é espelhada nas outras abas do perfil: a do jogador vai junto e tem de seguir jogador.
            _goto_mesa(gm, self.base_url, table_id)
            _set_viewer_gm(gm)
            kael.wait_for_function(
                "async () => (await import('/js/dungeon/dungeon-state.js')).getDungeonSession().joinMode === 'p2p_player' && location.hash.startsWith('#/dungeon/mesa/')",
                timeout=SYNC_TIMEOUT,
            )
            antes = _anfitriao(gm)
            self.assertTrue(antes["peer"])

            gm.reload()
            gm.locator("#dungeon-vtt-canvas").wait_for(state="visible", timeout=15000)
            expect(gm.locator("button[data-dungeon='toggle-viewer-role']")).to_contain_text("Mestre")
            gm.wait_for_function(
                "async () => Boolean((await import('/js/dungeon/dungeon-state.js')).getDungeonSession().syncPeer)",
                timeout=SYNC_TIMEOUT,
            )
            depois = _anfitriao(gm)
            self.assertEqual(depois["route"], antes["route"])
            self.assertEqual(depois["gmRouteId"], antes["route"])
            self.assertEqual(depois["invite"], antes["invite"])
            self.assertIn(depois["invite"], invite)

            # A chave privada do Mestre mora no cofre de chaves, sob a conta, e não é extraível nem em uso.
            chave = gm.evaluate(_CHAVE_GUARDADA_JS, table_id)
            self.assertFalse(chave["naLinha"])
            self.assertTrue(chave["conta"].startswith("vx_"))
            self.assertEqual(chave["cofre"], [f"mesa:{chave['conta']}:{table_id}"])
            self.assertEqual(chave["extraivel"], [False])
            self.assertFalse(chave["emUso"])

            pausa = gm.locator("button[data-dungeon='safety-pause']")
            pausa.click()
            expect(kael.get_by_text("Mesa em pausa.")).to_be_visible(timeout=SYNC_TIMEOUT)
            self.assertTrue(_anfitriao(gm)["paused"])
            gm.locator("button[data-dungeon='safety-pause']").click()
            expect(kael.get_by_text("Mesa em pausa.")).to_have_count(0, timeout=SYNC_TIMEOUT)

            expulsar = gm.locator("button[data-dungeon='safety-expel']").first
            expulsar.wait_for(state="visible", timeout=SYNC_TIMEOUT)
            expulsar.click()
            gm.locator("button[data-dungeon='safety-expel']").first.click()
            gm.wait_for_function(
                "async () => ((await import('/js/dungeon/dungeon-state.js')).getDungeonSession().campaignDoc?.safety?.expelled || []).length === 1",
                timeout=SYNC_TIMEOUT,
            )
            self.assertEqual(kael.evaluate(_MODO_JS), "p2p_player")
            self.assertEqual(errors, [])
        finally:
            _close_ctx(ctx)

    def test_02_rota_de_mesa_inexistente_nao_abre_outra_campanha(self):
        """#964: com uma campanha salva, a rota de um id que não existe mostra "Mesa não encontrada", com o título em foco."""
        ctx, gm, errors, _ = _new_isolated_page(self.browser, self.base_url)
        _watch_errors(gm, errors)
        try:
            _onboard_and_campaign(gm, self.base_url, "Mestre Rota", "Cripta Que Existe")
            gm.goto(f"{self.base_url}/#/dungeon/mesa/mesa-que-nao-existe", wait_until="domcontentloaded")
            gm.reload()
            titulo = gm.locator("#dungeon-table-missing")
            expect(titulo).to_have_text("Mesa não encontrada", timeout=15000)
            expect(titulo).to_be_focused()
            expect(gm.locator("#dungeon-vtt-canvas")).to_have_count(0)
            expect(gm.get_by_text("Cripta Que Existe")).to_have_count(0)
            gm.locator("a.sv-state-link[href='#/dungeon']").click()
            expect(gm.get_by_text("1 campanha(s) salva(s)")).to_be_visible(timeout=15000)
            self.assertEqual(errors, [])
        finally:
            _close_ctx(ctx)


if __name__ == "__main__":
    unittest.main()
