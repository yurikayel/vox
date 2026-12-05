"""E2E Playwright — MVP da mesa presencial do Subversus: Atos 1 a 3 do roteiro de playtest.

Cobre o que o mestre faz num aparelho só (duas abas do mesmo navegador, via BroadcastChannel): criar a campanha
pelo roteiro "Primeira mesa", entrar na mesa, o sigilo da camada do Mestre, o mapa (névoa, porta, andares) e o
combate (iniciativa, condições, chip "Só para o Mestre"). Nenhuma flag `vox.lab.*` é ligada: a mesa em rede, o
Fairplay e o Diorama ficam fora do MVP. Os passos que o código ainda não cumpre ficam `skip` com o motivo e
o arquivo:linha, para o relatório não mentir verde.
Execução: `python -m unittest e2e.test_mesa_mvp_atos_1_3_e2e -v` (ou `npm run test:e2e`).
"""

import base64
import json
import pathlib
import re
import sys
import unittest

from playwright.sync_api import expect

_E2E_DIR = pathlib.Path(__file__).resolve().parent
if str(_E2E_DIR) not in sys.path:
    sys.path.insert(0, str(_E2E_DIR))

from test_mesa_sync_e2e import _add_token, _generate_invite, _player_memory, _submit_roll, _watch_errors
from test_mesa_ttrpg_e2e import _goto_mesa, _join_as_player, _onboard_and_campaign, _set_viewer_gm
from test_vox_e2e import PlaywrightE2EHarness, _close_ctx, _goto_ready, _new_isolated_page

SYNC_TIMEOUT = 12000
# PNG 1x1 válido: o mapa só precisa existir para o passo "Pôr um mapa" marcar.
_PNG_1X1 = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="
)

_SESSION_JS = """async () => {
  const m = await import('/js/dungeon/dungeon-state.js');
  const st = m.getDungeonSession();
  const sc = st.campaignDoc?.scenesById?.[st.campaignDoc?.activeSceneId];
  return {
    flags: Object.keys(localStorage).filter((k) => k.startsWith('vox.lab.')),
    rolls: (st.campaignDoc?.rolls || []).map((r) => ({ v: r.visibility, label: r.label || r.note || '' })),
    tokens: (sc?.tokens || []).map((t) => ({ name: t.name, layer: t.layer, z: t.floorZ, cond: t.conditions || [] })),
    floors: (sc?.floors || []).map((f) => ({ z: f.z, fog: Boolean(f.fog?.enabled), doors: (f.doors || []).length })),
    err: st.rollError || '',
  };
}"""


def _session(page):
    """Estado lido da memória da aba: flags `vox.lab.*` gravadas, rolagens (visibilidade), tokens e andares."""
    return page.evaluate(_SESSION_JS)


def _aguardar(page, condicao, tentativas=60):
    """Repete `condicao(_session(page))` a cada 150 ms até ser verdadeira (o despacho da op é assíncrono)."""
    for _ in range(tentativas):
        if condicao(_session(page)):
            return
        page.wait_for_timeout(150)
    raise AssertionError(f"estado não chegou lá: {_session(page)}")


def _enviar_ate_crescer(page, enviar, medir, rodadas=5):
    """Roda `enviar()` e espera `medir(estado)` crescer; se a tela redesenhou no meio e o envio se perdeu, reenvia.

    O formulário é refeito a cada redesenho assíncrono (mapa, névoa, rolagem anterior): um `fill`/`requestSubmit`
    que cai nessa janela some sem erro. Só reenvia quando o valor não mudou, então um envio perdido não duplica.
    """
    antes = medir(_session(page))
    for _ in range(rodadas):
        enviar()
        for _ in range(40):  # até 6 s por rodada
            if medir(_session(page)) > antes:
                return
            page.wait_for_timeout(150)
    raise AssertionError(f"o envio não surtiu efeito após {rodadas} tentativas: {_session(page)}")


def _open_gm_and_player(test, name):
    """Mestre na mesa em visão de Mestre + aba do Kael já dentro (convite gerado na tela do Mestre)."""
    ctx, gm, errors, _ = _new_isolated_page(test.browser, test.base_url)
    _watch_errors(gm, errors)
    table_id = _onboard_and_campaign(gm, test.base_url, name)
    invite = _generate_invite(gm, test.base_url, table_id)
    _goto_mesa(gm, test.base_url, table_id)
    _set_viewer_gm(gm)
    kael = ctx.new_page()
    _watch_errors(kael, errors)
    _join_as_player(kael, invite)
    return ctx, gm, kael, errors, table_id


class MesaMvpAtos1a3E2ETests(PlaywrightE2EHarness):
    """Roteiro "A Cripta do Selo Quebrado", Atos 1 a 3, sem flags de laboratório."""

    def test_01_primeira_mesa_guia_e_marca_os_passos(self):
        ctx, gm, errors, _ = _new_isolated_page(self.browser, self.base_url)
        _watch_errors(gm, errors)
        try:
            table_id = _onboard_and_campaign(gm, self.base_url, "Mestre Primeira Mesa", "Cripta do Selo")
            _goto_ready(gm, f"{self.base_url}/#/dungeon/mestre/{table_id}")
            painel = gm.locator("[data-first-table]")
            painel.wait_for(state="visible", timeout=10000)
            expect(painel).to_contain_text("Primeira mesa")
            expect(painel.locator("li", has_text="Criar a campanha")).to_contain_text("✓")
            expect(painel.locator("li", has_text="Gerar o convite")).to_contain_text("○")
            gm.locator("button[data-dungeon='generate-invite']").click()
            expect(painel.locator("li", has_text="Gerar o convite")).to_contain_text("✓")
            self.assertEqual(_session(gm)["flags"], [], "o MVP não liga flag vox.lab.*")
            self.assertEqual(errors, [])
        finally:
            _close_ctx(ctx)

    def test_02_ato_1_1_kael_entra_e_papel_atual_alterna(self):
        ctx, gm, kael, errors, table_id = _open_gm_and_player(self, "Mestre Convite")
        try:
            expect(kael.locator(".dungeon-sanctum")).to_have_class(re.compile(r"\bis-session-player\b"))
            self.assertEqual(kael.locator(".dungeon-topnav a[href^='#/dungeon/mestre/']").count(), 0)
            _goto_ready(gm, f"{self.base_url}/#/dungeon/mestre/{table_id}")
            papel = gm.locator("button[data-dungeon='toggle-viewer-role']")
            expect(papel).to_contain_text("Papel atual: Mestre")
            papel.click()
            expect(papel).to_contain_text("Papel atual: Prévia Jogador")
            papel.click()
            expect(papel).to_contain_text("Papel atual: Mestre")
            self.assertEqual(errors, [])
        finally:
            _close_ctx(ctx)

    def test_03_ato_1_2_npc_do_mestre_nao_chega_a_kael(self):
        ctx, gm, kael, errors, _ = _open_gm_and_player(self, "Mestre Sigilo")
        try:
            _add_token(gm, "Guardião da Cripta", "gm")
            _add_token(gm, "Kael", "player")
            expect(kael.locator(".dungeon-token-roster")).to_contain_text("Kael", timeout=SYNC_TIMEOUT)
            tokens = _player_memory(kael)["tokens"]
            self.assertNotIn("Guardião da Cripta", tokens)
            self.assertNotIn("Guardião da Cripta", kael.content())
            self.assertEqual(errors, [])
        finally:
            _close_ctx(ctx)

    @unittest.skip(
        "BLOQUEADO por #897 (NOTE_UPSERT fora de GM_ONLY_OPS em vtt-reducer.js:62) e #896 (PV exato no delta de "
        "TOKEN_UPSERT, vtt-sync-filter.js:30): o passo 1.3 é protocolo (um jogador forja a op), a UI não o expõe."
    )
    def test_04_ato_1_3_jogador_nao_edita_nota_nem_ve_pv_exato(self):
        """Não contornado: reativar quando os PRs #896 e #897 entrarem em `develop`."""

    def test_05_ato_2_mapa_nevoa_porta_e_andares(self):
        ctx, gm, kael, errors, _ = _open_gm_and_player(self, "Mestre Mapa")
        try:
            gm.locator("#dungeon-map-upload").set_input_files(
                {"name": "cripta.png", "mimeType": "image/png", "buffer": _PNG_1X1}
            )
            gm.locator("button[data-dungeon='toggle-fog']").click()
            expect(gm.locator("button[data-dungeon='toggle-fog']")).to_contain_text("Névoa: ON")
            gm.locator("button[data-dungeon='reset-fog']").click()

            def _enviar_porta():
                gm.locator("details[data-dungeon-details='add-door']").evaluate("el => { el.open = true; }")
                gm.locator("form[data-dungeon='add-door-form']").evaluate("f => f.requestSubmit()")

            _enviar_ate_crescer(gm, _enviar_porta, lambda e: e["floors"][0]["doors"])
            _add_token(gm, "Kael", "player")
            gm.locator("button[data-dungeon='add-floor']").click()
            expect(gm.locator("button[data-dungeon='select-floor']")).to_have_count(2)
            gm.locator("button[data-dungeon='select-floor'][data-floor-z='0']").click()  # + Andar já abre o novo piso
            gm.locator("button[data-dungeon='select-token']", has_text="Kael").click()
            gm.locator("details[data-sv-initiative]").evaluate("el => { el.open = true; }")
            gm.locator("button[data-dungeon='move-token-floor']").first.click()
            _aguardar(gm, lambda e: any(t["name"] == "Kael" and t["z"] == 1 for t in e["tokens"]))
            snap = _session(gm)
            _aguardar(kael, lambda e: e["floors"][0]["fog"])  # a névoa chega à visão do jogador
            self.assertEqual(len(snap["floors"]), 2)
            self.assertEqual(next(t["z"] for t in snap["tokens"] if t["name"] == "Kael"), 1)
            self.assertEqual(snap["flags"], [])
            self.assertEqual(errors, [])
        finally:
            _close_ctx(ctx)

    def test_06_ato_3_1_iniciativa_turno_e_condicao_nao_vaza(self):
        ctx, gm, kael, errors, _ = _open_gm_and_player(self, "Mestre Combate")
        try:
            _add_token(gm, "Kael", "player")
            _add_token(gm, "Guardião da Cripta", "gm")
            gm.locator("details[data-sv-initiative] > summary").click()
            gm.locator("button[data-dungeon='roll-initiative']").click()
            painel = gm.locator("[aria-label='Rastreador de Iniciativa']")
            turno = painel.locator("li", has_text="TURNO").inner_text()
            gm.locator("button[data-dungeon='next-turn']").click()
            expect(painel.locator("li", has_text="TURNO")).not_to_have_text(turno)  # a vez passou
            for nome in ("Kael", "Guardião da Cripta"):
                gm.locator("button[data-dungeon='select-token']", has_text=nome).click()
                botao = gm.locator("button[data-dungeon='toggle-condition']", has_text="Envenenado")
                botao.click()
                expect(botao).to_have_attribute("aria-pressed", "true")
            conds = {t["name"]: t["cond"] for t in _session(gm)["tokens"]}
            self.assertTrue(conds["Kael"] and conds["Guardião da Cripta"])
            _aguardar(kael, lambda e: any(t["name"] == "Kael" and t["cond"] for t in e["tokens"]))
            visto = json.dumps(_player_memory(kael))
            self.assertNotIn("Guardião", visto)
            self.assertNotIn("Guardião", kael.locator(".dungeon-sanctum").inner_text())
            gm.locator("button[data-dungeon='reset-initiative']").click()
            gm.locator("button[data-dungeon='clear-aoes']").click()
            gm.locator("button[data-dungeon='clear-drawings']").click()
            self.assertEqual(errors, [])
        finally:
            _close_ctx(ctx)

    def test_07_ato_3_2_chip_so_para_o_mestre_nas_rolagens(self):
        ctx, gm, kael, errors, table_id = _open_gm_and_player(self, "Mestre Segredo")
        try:
            _goto_ready(gm, f"{self.base_url}/#/dungeon/ficha/lyra")
            gm.locator(".dungeon-sanctum[data-dungeon-screen='ficha']").wait_for(state="visible", timeout=10000)
            chip = gm.locator("button[data-dungeon='roll-secret']")
            chip.click()
            expect(chip).to_have_attribute("aria-pressed", "true")
            gm.locator("button[data-dungeon='roll-ability']").first.click()
            expect(chip).to_have_attribute("aria-pressed", "false")  # o chip vale uma rolagem só
            chip.click()
            gm.locator("button[data-dungeon='roll-action']:visible").first.click()  # ataque + dano: duas rolagens
            chip.click()  # arma o chip na ficha e rola a fórmula livre na Mesa (o chip não aparece lá)
            _goto_mesa(gm, self.base_url, table_id)
            _set_viewer_gm(gm)
            for formula in ("1d20 # Livre", "/gmroll 1d20 # Segredo"):
                _enviar_ate_crescer(gm, lambda f=formula: _submit_roll(gm, f), lambda e: len(e["rolls"]))
            rolls = _session(gm)["rolls"]
            self.assertTrue(all(r["v"] == "gm" for r in rolls), rolls)
            self.assertEqual(
                [r for r in _player_memory(kael)["texts"].split("visibility") if "Segredo" in r and '"gm"' not in r],
                [],
            )
            self.assertEqual(errors, [])
        finally:
            _close_ctx(ctx)

    @unittest.skip(
        "BLOQUEADO por #895 (checkRequestsById descartado em createCampaign, vtt-schema.js:321) e SEM UI: nenhum "
        "botão do Mestre envia CHECK_REQUEST (buildCheckRequestOp só existe em vtt-check-request.js:44, sem "
        "chamador na UI); só o botão `check-roll` do jogador está ligado (check-roll-ui.js:31)."
    )
    def test_08_ato_3_3_pedido_de_teste_percepcao_cd_15(self):
        """Não contornado: depende do #895 e de uma tela do Mestre para pedir o teste."""

    def test_09_celular_390_sem_estouro_horizontal(self):
        ctx, page, errors, _ = _new_isolated_page(
            self.browser, self.base_url, viewport={"width": 390, "height": 844}
        )
        try:
            table_id = _onboard_and_campaign(page, self.base_url, "Mestre Celular")
            _goto_mesa(page, self.base_url, table_id)
            _set_viewer_gm(page)
            overflow = page.evaluate("document.documentElement.scrollWidth - window.innerWidth")
            self.assertLessEqual(overflow, 4)
            self.assertEqual(errors, [])
        finally:
            _close_ctx(ctx)


if __name__ == "__main__":
    unittest.main()
