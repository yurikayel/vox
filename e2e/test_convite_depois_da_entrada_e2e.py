"""E2E Playwright — o convite da mesa só conecta depois que a pessoa conclui a entrada (nome e 18+).

Dois contextos isolados (Mestre e convidado) e o relay de sinalização local em 127.0.0.1; a rede de fora fica toda
bloqueada, WebSocket e STUN incluídos. Sem entrada completa, o convidado não abre WebSocket nem `RTCPeerConnection`,
o Mestre conta zero conectados e a tela não mostra dado da mesa. Concluída a entrada, a mesa conecta sozinha, sem
reabrir o link, e uma rolagem verificada chega. Execução: `python -m unittest e2e.test_convite_depois_da_entrada_e2e -v`.
Isolamento e ajudantes: docs/TESTES.md §3.1.0.
"""

import pathlib
import sys
import unittest

from playwright.sync_api import expect

_E2E_DIR = pathlib.Path(__file__).resolve().parent
if str(_E2E_DIR) not in sys.path:
    sys.path.insert(0, str(_E2E_DIR))

from test_fairplay_e2e import _RECORD_JS, _SESSION, ROLL_ID, WAIT_MS, _admit_players, _wait_state
from test_mesa_rede_e2e import CONNECTED, _RECORD_RTC_JS, _flags_js
from test_mesa_sync_e2e import _generate_invite, _watch_errors
from test_mesa_ttrpg_e2e import _finish_entry_if_asked, _goto_mesa, _onboard_and_campaign, _set_viewer_gm
from test_vox_e2e import PlaywrightE2EHarness, _close_ctx, _goto_ready, _new_isolated_page, _start_ws_signaling

_PEERS_JS = f"async () => {_SESSION}.connectedPeersCount || 0"
_SILENCE_MS = 4000  # janela em que nada pode sair; o positivo (conectar) espera por condição, sem prazo fixo


class ConviteDepoisDaEntradaE2ETests(PlaywrightE2EHarness):
    """O convite espera a entrada completa e, concluída, conecta sem reabrir o link."""

    def setUp(self):
        self.relay, ws_url = _start_ws_signaling()
        self.flags = _flags_js(ws_url)
        self.ws_url = ws_url

    def tearDown(self):
        self.relay.terminate()
        self.relay.wait(timeout=5)

    def _open_gm(self):
        ctx, gm, errors, _ = _new_isolated_page(self.browser, self.base_url)
        gm.add_init_script(self.flags)
        _watch_errors(gm, errors)
        table_id = _onboard_and_campaign(gm, self.base_url, "Convite Espera")
        invite = _generate_invite(gm, self.base_url, table_id)
        _goto_mesa(gm, self.base_url, table_id)
        _set_viewer_gm(gm)
        return ctx, gm, invite

    def _open_guest(self, invite):
        ctx, guest, errors, _ = _new_isolated_page(self.browser, self.base_url)
        guest.add_init_script(self.flags)
        guest.add_init_script(_RECORD_RTC_JS)
        sockets = []
        guest.on("websocket", lambda ws: sockets.append(ws.url))
        _watch_errors(guest, errors)
        _goto_ready(guest, invite)
        return ctx, guest, sockets, errors

    def test_50_entrada_aberta_nada_conecta_e_depois_da_entrada_conecta_sozinha(self):
        ctx_gm, gm, invite = self._open_gm()
        ctx_gu, guest, sockets, errors = self._open_guest(invite)
        try:
            guest.locator("#oauth-custom-name-input").wait_for(state="visible", timeout=15000)
            guest.wait_for_timeout(_SILENCE_MS)
            # O boot do app tenta o endereço padrão (porta 3921, que o isolamento recusa) em qualquer tela; o que não pode
            # aparecer é o servidor de encontro da mesa, que aqui é o relay local.
            self.assertEqual([u for u in sockets if u.rstrip("/") == self.ws_url], [], "nenhum WebSocket ao servidor de encontro com a entrada aberta")
            self.assertEqual(guest.evaluate("() => window.__rtcConfigs.length"), 0, "nenhuma conexão RTC/STUN")
            self.assertEqual(gm.evaluate(_PEERS_JS), 0, "o Mestre não conta ninguém conectado")
            self.assertNotIn("Convite Espera", guest.locator("#app-root").inner_text(), "nome da mesa fora da tela")
            self.assertNotIn(CONNECTED, guest.locator("#app-root").inner_text())
            _finish_entry_if_asked(guest, "Convidada")
            for page in (gm, guest):
                expect(page.locator(".dungeon-vtt-connection")).to_contain_text(CONNECTED, timeout=WAIT_MS)
            self.assertEqual(guest.evaluate("() => location.hash").split("?")[0].startswith("#/dungeon/entrar/"), True, "sem reabrir o link")
            _admit_players(gm, 1)
            for page in (gm, guest):
                _wait_state(page, "keys", 2)
            guest.evaluate(f"async () => {_SESSION}.fairplayDriver.openRoll({{ rollId: '{ROLL_ID}', sides: 20, formula: '1d20', phaseMs: 5000 }})")
            for page in (gm, guest):
                _wait_state(page, "phase", [ROLL_ID, "done"])
            result = guest.evaluate(_RECORD_JS, {"rollId": ROLL_ID, "offset": 0})
            self.assertTrue(result["value"] >= 1)
        finally:
            _close_ctx(ctx_gm)
            _close_ctx(ctx_gu)

    def _assert_quiet(self, gm, guest, sockets, why):
        """Nada saiu do convidado (encontro nem RTC/STUN), o Mestre não conta ninguém e a tela não tem dado da mesa."""
        guest.wait_for_timeout(_SILENCE_MS)
        self.assertEqual([u for u in sockets if u.rstrip("/") == self.ws_url], [], f"{why}: WebSocket ao encontro")
        self.assertEqual(guest.evaluate("() => (window.__rtcConfigs || []).length"), 0, f"{why}: RTC/STUN")
        self.assertEqual(gm.evaluate(_PEERS_JS), 0, f"{why}: o Mestre contou alguém")
        self.assertNotIn("Convite Espera", guest.locator("body").inner_text(), f"{why}: nome da mesa na tela")

    def test_51_recarregar_voltar_e_cancelar_nao_conectam_e_o_aviso_orienta(self):
        ctx_gm, gm, invite = self._open_gm()
        ctx_gu, guest, sockets, _ = self._open_guest(invite)
        try:
            guest.locator("#oauth-custom-name-input").wait_for(state="visible", timeout=15000)
            expect(guest.locator(".dungeon-table-notice, .dungeon-inline-status").first).to_contain_text("conclua primeiro a sua entrada")
            guest.reload(wait_until="domcontentloaded")
            guest.locator("#oauth-custom-name-input").wait_for(state="visible", timeout=15000)
            self._assert_quiet(gm, guest, sockets, "recarregar")
            guest.evaluate("() => { location.hash = '#/'; }")
            guest.go_back()
            guest.locator("#oauth-custom-name-input").wait_for(state="visible", timeout=15000)
            self._assert_quiet(gm, guest, sockets, "voltar e avançar")
            guest.locator("#btn-genesis-continuar").click()
            expect(guest.locator(".vox-toast").filter(has_text="O convite continua valendo").first).to_be_visible(timeout=15000)
            self._assert_quiet(gm, guest, sockets, "cancelar")
        finally:
            _close_ctx(ctx_gm)
            _close_ctx(ctx_gu)

    def _connects(self, gm, guest):
        for page in (gm, guest):
            expect(page.locator(".dungeon-vtt-connection")).to_contain_text(CONNECTED, timeout=WAIT_MS)

    def _accept_age(self, guest):
        guest.locator("#oauth-custom-name-input").fill("Convidada")
        guest.locator("#btn-oauth-save-name").click()
        guest.locator("#pact-age-18").wait_for(state="visible", timeout=15000)
        guest.locator("#pact-age-18").check()

    def test_52_ajustar_rede_depois_guarda_o_convite_e_voltar_conecta(self):
        ctx_gm, gm, invite = self._open_gm()
        ctx_gu, guest, sockets, _ = self._open_guest(invite)
        try:
            self._accept_age(guest)
            guest.locator("#btn-pact-settings").click()
            expect(guest.locator(".vox-toast").filter(has_text="O convite da mesa continua valendo").first).to_be_visible(timeout=15000)
            self.assertIn("#/settings/network", guest.evaluate("() => location.hash"))
            self.assertEqual([u for u in sockets if u.rstrip("/") == self.ws_url], [], "a mesa não conecta fora do convite")
            guest.go_back()
            self._connects(gm, guest)
        finally:
            _close_ctx(ctx_gm)
            _close_ctx(ctx_gu)

    def test_53_sem_pular_sem_envio_do_nome_antes_da_idade_e_contato_antigo_nao_desvia(self):
        ctx_gm, gm, invite = self._open_gm()
        ctx_gu, guest, sockets, _ = self._open_guest(invite)
        memory = []
        guest.on("request", lambda r: memory.append(r.url) if "/memory/" in r.url else None)
        try:
            guest.locator("#oauth-custom-name-input").wait_for(state="visible", timeout=15000)
            self.assertEqual(guest.locator("#btn-oauth-skip").count(), 0, "convite de mesa pede nome e idade: sem Pular")
            guest.evaluate("() => localStorage.setItem('vox-convite-chegada-v1', JSON.stringify({ inviter: 'vx_amiga', token: 'AbCdEfGhIjKlMnOpQrStUv', at: Date.now() }))")
            guest.locator("#oauth-custom-name-input").fill("Convidada")
            guest.locator("#btn-oauth-save-name").click()
            guest.locator("#pact-age-18").wait_for(state="visible", timeout=15000)
            guest.wait_for_timeout(_SILENCE_MS)
            self.assertEqual(memory, [], "o nome não vai ao servidor de memória antes de confirmar a idade")
            guest.locator("#pact-age-18").check()
            guest.locator("#btn-pact-accept").click()
            self._connects(gm, guest)
            self.assertTrue(guest.evaluate("() => location.hash").startswith("#/dungeon/entrar/"), "continua na mesa, não vai à tela do contato")
            self.assertIsNone(guest.evaluate("() => localStorage.getItem('vox-convite-chegada-v1')"), "o convite de contato foi usado")
        finally:
            _close_ctx(ctx_gm)
            _close_ctx(ctx_gu)


    def test_54_entrada_completa_sem_nome_pede_so_o_nome_e_conecta_em_seguida(self):
        ctx_gm, gm, invite = self._open_gm()
        ctx_gu, guest, sockets, _ = self._open_guest("%s/" % self.base_url)
        try:
            # quem usou "Pular" na Praça: pacto aceito e idade confirmada, nome vazio
            guest.evaluate("""async () => {
              localStorage.setItem('vox-cantina-v1', 'true'); localStorage.setItem('vox-pact-accepted', 'true');
              localStorage.removeItem('vox-display-name');
              (await import('/js/age-gate.js')).confirmAdult();
            }""")
            guest.goto(invite, wait_until="domcontentloaded")
            guest.locator("#oauth-custom-name-input").wait_for(state="visible", timeout=15000)
            self.assertEqual(guest.locator("#btn-oauth-skip").count(), 0, "sem Pular")
            self.assertFalse(guest.locator("#pact-age-18").is_visible(), "a idade não é pedida de novo")
            self._assert_quiet(gm, guest, sockets, "sem nome")
            guest.locator("#oauth-custom-name-input").fill("Convidada")
            guest.locator("#btn-oauth-save-name").click()
            self._connects(gm, guest)
        finally:
            _close_ctx(ctx_gm)
            _close_ctx(ctx_gu)


if __name__ == "__main__":
    unittest.main()
