"""E2E Playwright — expulsão que corta de verdade, com três papéis (M1, admissão manual).

Mestre, jogadora que fica e jogador expulso, em abas do mesmo contexto (BroadcastChannel). Depois da expulsão:
a jogadora que fica segue recebendo; o expulso que recarrega a mesma aba mantém a identidade e segue recusado; o
expulso que abre o convite em aba nova nasce com outra identidade, fica esperando sem receber a mesa e aparece na fila
do Mestre; só depois de "Deixar entrar" ele recebe a mesa.
Execução: `python -m unittest e2e.test_mesa_expulsao_admissao_e2e -v` (ou `npm run test:e2e`).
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

_SESSAO_JS = """async () => {
  const st = (await import('/js/dungeon/dungeon-state.js')).getDungeonSession();
  return {
    route: st.vttKeypair?.routeId || '',
    access: st.tableAccess || '',
    temMesa: Boolean(st.campaignDoc),
    admission: st.campaignDoc?.safety?.admission || '',
    admitted: st.campaignDoc?.safety?.admitted || [],
    fila: (st.tablePendingPeers || []).map((p) => p.routeId),
  };
}"""

_PAUSA = "Mesa em pausa."
_ESPERA = "Aguardando o Mestre deixar você entrar"


def _sessao(page):
    """Sessão da Mesa lida da memória da aba."""
    return page.evaluate(_SESSAO_JS)


def _espera_sessao(page, condicao, timeout=SYNC_TIMEOUT):
    """Relê a sessão até `condicao(sessao)` valer e a devolve; estourado o prazo, devolve a última leitura para o assert explicar.

    A leitura usa `import()` (assíncrono), e `wait_for_function` não espera a promessa de um predicado assíncrono:
    daria por satisfeita uma condição que ainda não vale.
    """
    restante = timeout
    sessao = _sessao(page)
    while not condicao(sessao) and restante > 0:
        page.wait_for_timeout(100)
        restante -= 100
        sessao = _sessao(page)
    return sessao


def _entra(ctx, errors, invite):
    """Abre o convite numa aba nova do mesmo perfil."""
    page = ctx.new_page()
    _watch_errors(page, errors)
    _join_as_player(page, invite)
    return page


def _alterna_pausa(gm):
    gm.locator("button[data-dungeon='safety-pause']").click()


class MesaExpulsaoAdmissaoE2ETests(PlaywrightE2EHarness):
    """Quem foi expulso não volta a ler nem a escrever sem uma ação do Mestre."""

    def test_01_expulso_fica_na_porta_ate_o_mestre_deixar_entrar(self):
        ctx, gm, errors, _ = _new_isolated_page(self.browser, self.base_url)
        _watch_errors(gm, errors)
        try:
            table_id = _onboard_and_campaign(gm, self.base_url, "Mestre Porta")
            invite = _generate_invite(gm, self.base_url, table_id)
            # O Mestre vai para a Mesa antes de os jogadores entrarem: a rota dele é espelhada nas abas do perfil.
            _goto_mesa(gm, self.base_url, table_id)
            _set_viewer_gm(gm)

            fica = _entra(ctx, errors, invite)
            expulso = _entra(ctx, errors, invite)
            na_mesa = [_espera_sessao(jogador, lambda s: s["temMesa"]) for jogador in (fica, expulso)]
            self.assertEqual([s["temMesa"] for s in na_mesa], [True, True])
            rota_fica, rota_expulso = na_mesa[0]["route"], na_mesa[1]["route"]
            self.assertNotEqual(rota_fica, rota_expulso)

            botao = f"button[data-dungeon='safety-expel'][data-route-id='{rota_expulso}']"
            gm.locator(botao).wait_for(state="visible", timeout=SYNC_TIMEOUT)
            gm.locator(botao).click()
            gm.locator(botao).click()
            fechada = _espera_sessao(gm, lambda s: s["admission"] == "manual")
            self.assertEqual(fechada["admission"], "manual")
            self.assertEqual(fechada["admitted"], [rota_fica])
            expect(gm.get_by_text("Pedindo para entrar")).to_be_visible(timeout=SYNC_TIMEOUT)

            # Quem fica segue recebendo; o expulso não.
            _alterna_pausa(gm)
            expect(fica.get_by_text(_PAUSA)).to_be_visible(timeout=SYNC_TIMEOUT)
            expect(expulso.get_by_text(_PAUSA)).to_have_count(0)
            _alterna_pausa(gm)
            expect(fica.get_by_text(_PAUSA)).to_have_count(0, timeout=SYNC_TIMEOUT)

            # Recarregar a mesma aba não dá identidade nova ao expulso.
            expulso.reload()
            depois = _espera_sessao(expulso, lambda s: s["access"] == "refused")
            self.assertEqual(depois["access"], "refused")
            self.assertEqual(depois["route"], rota_expulso)
            self.assertFalse(depois["temMesa"])
            self.assertEqual(_sessao(gm)["fila"], [])

            # Em aba nova a identidade é outra: fica na porta, sem a mesa, e aparece na fila do Mestre.
            volta = _entra(ctx, errors, invite)
            esperando = _espera_sessao(volta, lambda s: s["access"] == "waiting")
            self.assertEqual(esperando["access"], "waiting")
            rota_volta = esperando["route"]
            self.assertNotIn(rota_volta, (rota_fica, rota_expulso))
            self.assertFalse(esperando["temMesa"])
            expect(volta.locator(".dungeon-table-notice")).to_contain_text(_ESPERA, timeout=SYNC_TIMEOUT)
            deixar = gm.locator(f"button[data-dungeon='safety-admit'][data-route-id='{rota_volta}']")
            deixar.wait_for(state="visible", timeout=SYNC_TIMEOUT)

            _alterna_pausa(gm)
            expect(fica.get_by_text(_PAUSA)).to_be_visible(timeout=SYNC_TIMEOUT)
            expect(volta.get_by_text(_PAUSA)).to_have_count(0)
            self.assertFalse(_sessao(volta)["temMesa"])
            _alterna_pausa(gm)
            expect(fica.get_by_text(_PAUSA)).to_have_count(0, timeout=SYNC_TIMEOUT)

            # Só a ação do Mestre devolve a mesa.
            deixar.click()
            dentro = _espera_sessao(volta, lambda s: s["temMesa"])
            self.assertTrue(dentro["temMesa"])
            self.assertEqual(dentro["access"], "ok")
            self.assertEqual(sorted(_sessao(gm)["admitted"]), sorted([rota_fica, rota_volta]))
            _alterna_pausa(gm)
            expect(volta.get_by_text(_PAUSA)).to_be_visible(timeout=SYNC_TIMEOUT)
            self.assertEqual(errors, [])
        finally:
            _close_ctx(ctx)


if __name__ == "__main__":
    unittest.main()
