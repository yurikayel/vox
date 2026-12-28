"""E2E Playwright — MVP da mesa presencial do Subversus: Atos 1 a 3 do roteiro de playtest.

Cobre o que o mestre faz num aparelho só (duas abas do mesmo navegador, via BroadcastChannel): criar a campanha
pelo roteiro "Primeira mesa", entrar na mesa, o sigilo da camada do Mestre, o mapa (névoa, porta, andares) e o
combate (iniciativa, condições, chip "Só para o Mestre"). Nenhuma flag `vox.lab.*` é ligada: a mesa em rede, o
Fairplay e o Diorama ficam fora do MVP. Passo que o código não cumprir ficar `skip` com o motivo e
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


_PROTOCOLO_JS = """async () => {
  const m = await import('/js/dungeon/dungeon-state.js');
  const st = m.getDungeonSession();
  const sc = st.campaignDoc?.scenesById?.[st.campaignDoc?.activeSceneId];
  const orc = (sc?.tokens || []).find((t) => t.id === 'orc') || {};
  return { orc: { hpCurrent: orc.hpCurrent ?? null, hpMax: orc.hpMax ?? null }, notes: st.campaignDoc?.notesById || {} };
}"""


def _despachar(page, tipo, payload):
    """Lança uma op de campanha pela mesma ponte que a UI usa (o jogador cai no par; o Mestre grava e reduz)."""
    page.evaluate(
        """async ([tipo, payload]) => {
          const st = (await import('/js/dungeon/dungeon-state.js')).getDungeonSession();
          const br = await import('/js/dungeon/dungeon-sync-bridge.js');
          await br.dispatchCampaignOp(st, tipo, payload);
        }""",
        [tipo, payload],
    )


def _aguardar_nota_intacta(test, gm):
    """O Mestre ainda tem a nota `gm_only` original depois da op forjada do jogador."""
    nota = gm.evaluate(_PROTOCOLO_JS)["notes"]["cofre"]
    test.assertEqual(nota["visibility"], "gm_only")
    test.assertNotEqual(nota["publicMarkdown"], "forjado")



_INITIATIVE_JS = """async () => {
  const st = (await import('/js/dungeon/dungeon-state.js')).getDungeonSession();
  const sc = st.campaignDoc?.scenesById?.[st.campaignDoc?.activeSceneId];
  const gmIds = new Set((sc?.tokens || []).filter((t) => t.layer === 'gm').map((t) => t.tokenId));
  const init = st.initiative || { active: false, round: 1, turnIndex: 0, entries: [] };
  return {
    active: Boolean(init.active), round: init.round, turnIndex: init.turnIndex,
    entries: (init.entries || []).map((e) => ({ name: e.name, roll: e.roll, secret: Boolean(e.hidden) || gmIds.has(e.tokenId) })),
  };
}"""


def _expected_initiative(gm_init):
    """Projeção esperada da iniciativa do Mestre na visão do jogador (sem combatentes ocultos)."""
    visible = [{"name": e["name"], "roll": e["roll"], "secret": False} for e in gm_init["entries"] if not e["secret"]]
    active = gm_init["entries"][gm_init["turnIndex"]] if gm_init["entries"] and 0 <= gm_init["turnIndex"] < len(gm_init["entries"]) else None
    turn_index = next((i for i, e in enumerate(visible) if active and e["name"] == active["name"] and e["roll"] == active["roll"]), -1) if visible else 0
    return {"active": gm_init["active"], "round": gm_init["round"], "turnIndex": turn_index, "entries": visible}


def _wait_gm_initiative_full(page, expected_count):
    """Espera o Mestre concluir o despacho de todas as entradas de iniciativa (uma op por token)."""
    for _ in range(60):
        init = page.evaluate(_INITIATIVE_JS)
        if init["active"] and len(init["entries"]) >= expected_count:
            return init
        page.wait_for_timeout(150)
    raise AssertionError(f"iniciativa do Mestre incompleta: {page.evaluate(_INITIATIVE_JS)} (esperado >= {expected_count})")


def _wait_initiative_match(page, expected):
    """Espera o estado de iniciativa do jogador bater com a projeção do Mestre (ordem, rolagens, rodada e vez)."""
    for _ in range(60):
        if page.evaluate(_INITIATIVE_JS) == expected:
            return
        page.wait_for_timeout(150)
    raise AssertionError(f"iniciativa do jogador divergiu: obtido={page.evaluate(_INITIATIVE_JS)} esperado={expected}")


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

    def test_04_ato_1_3_jogador_nao_edita_nota_nem_ve_pv_exato(self):
        ctx, gm, kael, errors, _ = _open_gm_and_player(self, "Mestre Protocolo")
        try:
            _despachar(gm, "NOTE_UPSERT", {"note": {
                "id": "cofre", "title": "Cofre", "visibility": "gm_only", "gmSecretMarkdown": "SENHA-DO-COFRE",
            }})
            _despachar(gm, "TOKEN_UPSERT", {"token": {
                "id": "orc", "name": "Orc da Cripta", "layer": "player", "hpVisible": "status",
                "hpCurrent": 7, "hpMax": 31, "gridX": 1, "gridY": 1,
            }})
            expect(kael.locator(".dungeon-token-roster")).to_contain_text("Orc da Cripta", timeout=SYNC_TIMEOUT)
            visto = kael.evaluate(_PROTOCOLO_JS)
            self.assertNotIn("SENHA-DO-COFRE", json.dumps(visto), "o segredo do Mestre não chega ao jogador")
            self.assertEqual(visto["orc"]["hpCurrent"], None, "PV exato fica com o Mestre")
            self.assertEqual(visto["orc"]["hpMax"], None)
            _despachar(kael, "NOTE_UPSERT", {"note": {
                "id": "cofre", "title": "Cofre", "visibility": "shared", "publicMarkdown": "forjado",
            }})
            # Marcador de ordem: a rolagem pública do Kael segue a op forjada pelo mesmo canal, então quando o
            # Mestre a registra a forjada já foi decidida (sem espera por tempo fixo).
            antes = len(_session(gm)["rolls"])
            _submit_roll(kael, "1d20")
            _aguardar(gm, lambda e: len(e["rolls"]) > antes)
            _aguardar_nota_intacta(self, gm)
            self.assertEqual(errors, [])
        finally:
            _close_ctx(ctx)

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
            gm_init = _wait_gm_initiative_full(gm, 3)  # Lyra (padrão) + Kael + Guardião da Cripta
            turno = painel.locator("li", has_text="TURNO").inner_text()
            esperada = _expected_initiative(gm_init)
            self.assertEqual(len(esperada["entries"]), 2)
            _wait_initiative_match(kael, esperada)
            painel_kael = kael.locator("[aria-label='Rastreador de Iniciativa']")
            expect(painel_kael).to_contain_text("2 combatente(s)")
            gm.locator("button[data-dungeon='next-turn']").click()
            expect(painel.locator("li", has_text="TURNO")).not_to_have_text(turno)  # a vez passou
            _wait_initiative_match(kael, _expected_initiative(gm.evaluate(_INITIATIVE_JS)))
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
            chip.click()  # arma o chip na ficha e rola a fórmula livre na Mesa (o chip armado vale lá também)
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

    def test_08_ato_3_3_pedido_de_teste_percepcao_cd_15(self):
        ctx, gm, kael, errors, _ = _open_gm_and_player(self, "Mestre Pedido")
        try:
            kael.evaluate(
                """async () => {
                  const st = (await import('/js/dungeon/dungeon-state.js')).getDungeonSession();
                  const br = await import('/js/dungeon/dungeon-sync-bridge.js');
                  const fs = await import('/js/dungeon/voxchar.js');
                  await br.dispatchCampaignOp(st, 'SHEET_UPSERT', { sheet: fs.freshSheet(st), setActive: false });
                }"""
            )
            gm.wait_for_function(
                "async () => Object.keys((await import('/js/dungeon/dungeon-state.js')).getDungeonSession()"
                ".campaignDoc?.sheetsById || {}).length > 1",
                timeout=SYNC_TIMEOUT,
            )
            painel = gm.locator("details[data-dungeon-details='check-request']")
            painel.evaluate("el => { el.open = true; }")
            form = painel.locator("form[data-dungeon='check-request-form']")
            form.wait_for(state="visible", timeout=SYNC_TIMEOUT)
            rota_kael = kael.evaluate(
                "async () => (await import('/js/dungeon/dungeon-state.js')).getDungeonSession().vttKeypair.routeId"
            )
            form.locator(f"input[name='checkTarget'][value='{rota_kael}']").check()
            form.locator("select[name='checkSkill']").select_option(label="Percepção")
            form.locator("input[name='checkDcHidden']").uncheck()
            form.locator("input[name='checkDc']").fill("15")
            form.locator("button[type='submit']").click()
            botao = kael.locator("button[data-dungeon='check-roll']")
            botao.wait_for(state="visible", timeout=SYNC_TIMEOUT)
            self.assertIn("O Mestre pede Percepção · CD 15", _player_memory(kael)["texts"])
            botao.click()
            _aguardar(gm, lambda e: any("Percepção" in r["label"] for r in e["rolls"]))
            self.assertEqual(errors, [])
        finally:
            _close_ctx(ctx)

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

    def test_10_f5_do_mestre_mantem_a_visao_mestre_e_o_jogador_segue_na_mesa(self):
        """#957: o Mestre que só gerou o convite (sem alternar o papel) continua Mestre após o F5; o jogador já está dentro."""
        ctx, gm, errors, _ = _new_isolated_page(self.browser, self.base_url)
        _watch_errors(gm, errors)
        try:
            table_id = _onboard_and_campaign(gm, self.base_url, "Mestre F5")
            invite = _generate_invite(gm, self.base_url, table_id)
            kael = ctx.new_page()
            _watch_errors(kael, errors)
            _join_as_player(kael, invite)
            _goto_mesa(gm, self.base_url, table_id)
            toggle = gm.locator("button[data-dungeon='toggle-viewer-role']")
            expect(toggle).to_contain_text("Mestre")
            gm.reload()
            gm.locator("#dungeon-vtt-canvas").wait_for(state="visible", timeout=15000)
            expect(gm.locator("button[data-dungeon='toggle-viewer-role']")).to_contain_text("Mestre")
            self.assertEqual(errors, [])
        finally:
            _close_ctx(ctx)


if __name__ == "__main__":
    unittest.main()
