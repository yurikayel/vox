"""E2E Playwright — Mesa entre aparelhos pela rede (SUB-08): Mestre e jogador em DOIS contextos (sem `BroadcastChannel`).

Os dois contextos têm armazenamento separado, então a mesa só atravessa pelo transporte de rede: sinalização do relay
local em loopback (`relay/signaling.py`) e `RTCDataChannel` entre os dois Chromium. Flags de laboratório ligadas por
contexto (`vox.lab.mesa-rede`, `.url`, `.ice` vazio = só candidatos locais, `vox.lab.fairplay`). App só local, sem tráfego externo.
Execução: `python -m unittest e2e.test_mesa_rede_e2e -v` (ou `npm run test:e2e`). Sem esperas fixas.
"""

import json
import pathlib
import sys
import unittest

from playwright.sync_api import expect

_E2E_DIR = pathlib.Path(__file__).resolve().parent
if str(_E2E_DIR) not in sys.path:
    sys.path.insert(0, str(_E2E_DIR))

from test_fairplay_e2e import _RECORD_JS, _SESSION, ROLL_ID, WAIT_MS, _admit_players, _wait_state
from test_mesa_sync_e2e import _add_token, _generate_invite, _watch_errors
from test_mesa_ttrpg_e2e import _goto_mesa, _join_as_player, _onboard_and_campaign, _set_viewer_gm
from test_vox_e2e import PlaywrightE2EHarness, _close_ctx, _complete_onboarding, _goto_ready, _new_isolated_page, _start_ws_signaling

CONNECTED = "Conectado à Mesa pela rede"


def _flags_js(ws_url):
    """Script de inicialização do contexto: liga a Mesa em rede, aponta para o relay local e liga o Fairplay."""
    return (
        "localStorage.setItem('vox.lab.mesa-rede', '1');"
        f"localStorage.setItem('vox.lab.mesa-rede.url', {json.dumps(ws_url)});"
        "localStorage.setItem('vox.lab.fairplay', '1');"
        "localStorage.setItem('vox.lab.mesa-rede.ice', '');"
    )


# Registra a configuração de cada `RTCPeerConnection` criada pela página (para provar que nenhum STUN externo é usado).
_RECORD_RTC_JS = """(() => {
  const Real = window.RTCPeerConnection;
  window.__rtcConfigs = [];
  window.RTCPeerConnection = function (cfg, ...rest) { window.__rtcConfigs.push(JSON.stringify(cfg || null)); return new Real(cfg, ...rest); };
  window.RTCPeerConnection.prototype = Real.prototype;
})();"""


# Guarda tudo que a página envia pelo canal de dados (é o que sai do aparelho do Mestre para o do jogador).
_RECORD_SENT_JS = """(() => {
  const real = RTCDataChannel.prototype.send;
  window.__rtcSent = [];
  RTCDataChannel.prototype.send = function (data) {
    window.__rtcSent.push(typeof data === 'string' ? data : new TextDecoder('latin1').decode(data));
    return real.call(this, data);
  };
})();"""

# Tudo que o aparelho tem: memória da Mesa, telas, `localStorage`, `sessionStorage`, todo o IndexedDB e a exportação.
_DEVICE_HOLDS_JS = """async () => {
  const dump = (v) => JSON.stringify(v, (_k, x) => (ArrayBuffer.isView(x) ? new TextDecoder().decode(x) : x));
  const req = (r) => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  const tables = [];
  for (const { name } of await indexedDB.databases()) {
    const db = await req(indexedDB.open(name));
    for (const store of db.objectStoreNames) tables.push([name, store, await req(db.transaction(store).objectStore(store).getAll())]);
    db.close();
  }
  const st = (await import('/js/dungeon/dungeon-state.js')).getDungeonSession();
  const { exportCampaignBackup } = await import('/js/dungeon/dungeon-persistence.js');
  const zip = await exportCampaignBackup(st, {});
  return {
    memoria: dump([st.campaignDoc, st.notes]),
    tela: document.documentElement.outerHTML,
    guardado: dump([tables, { ...localStorage }, { ...sessionStorage }]),
    exportado: new TextDecoder().decode(zip.bytes),
  };
}"""


def _save_note(page, title, text, secret, show):
    """Escreve e salva uma nota pelo formulário do Mestre (Escudo); `show` liga a chave "Mostrar para a mesa"."""
    form = page.locator("form[data-dungeon='note-form']")
    form.get_by_label("Nome da nota").fill(title)
    form.get_by_label("Para a mesa", exact=True).fill(text)
    form.get_by_label("Segredo do Mestre").fill(secret)
    form.get_by_role("switch", name="Mostrar para a mesa").set_checked(show)
    form.get_by_role("button", name="Salvar nota").click()
    expect(page.locator(".dungeon-lore-card h3").filter(has_text=title).first).to_be_visible()


def _rtc_configs(page):
    """Configurações com que a página criou conexões RTC."""
    return page.evaluate("() => window.__rtcConfigs")


class MesaRedePlaywrightE2ETests(PlaywrightE2EHarness):
    """Mesa pela rede em dois navegadores isolados, com o Fairplay por cima."""

    def setUp(self):
        self.relay, ws_url = _start_ws_signaling()
        self.flags = _flags_js(ws_url)
        self.errors = []

    def tearDown(self):
        self.relay.terminate()
        self.relay.wait(timeout=5)

    def _open_pair(self, name, player_name=""):
        """Mestre com a mesa aberta e convite gerado; jogador em outro contexto entra pelo convite (com conta, se `player_name`)."""
        ctx_gm, gm, errors, _ = _new_isolated_page(self.browser, self.base_url)
        gm.add_init_script(self.flags)
        gm.add_init_script(_RECORD_RTC_JS)
        gm.add_init_script(_RECORD_SENT_JS)
        _watch_errors(gm, errors)
        table_id = _onboard_and_campaign(gm, self.base_url, name)
        invite = _generate_invite(gm, self.base_url, table_id)
        _goto_mesa(gm, self.base_url, table_id)
        _set_viewer_gm(gm)
        ctx_pl, player, errors_pl, _ = _new_isolated_page(self.browser, self.base_url)
        player.add_init_script(self.flags)
        player.add_init_script(_RECORD_RTC_JS)
        _watch_errors(player, errors_pl)
        if player_name:
            _goto_ready(player, f"{self.base_url}/#/")
            _complete_onboarding(player, player_name)
        _join_as_player(player, invite)
        self.errors = errors + errors_pl
        return ctx_gm, gm, ctx_pl, player

    def test_01_two_contexts_connect_and_gm_token_reaches_player_over_rtc(self):
        ctx_gm, gm, ctx_pl, player = self._open_pair("Rede Mesa")
        try:
            for page in (gm, player):
                expect(page.locator(".dungeon-vtt-connection")).to_contain_text(CONNECTED, timeout=WAIT_MS)
            _admit_players(gm, 1)
            for page in (gm, player):
                configs = _rtc_configs(page)
                self.assertTrue(configs, "a página criou conexão RTC")
                self.assertTrue(all(json.loads(c)["iceServers"] == [] for c in configs), f"sem STUN externo: {configs}")
            _add_token(gm, "SinalPelaRede", "player")
            expect(player.locator(".dungeon-token-roster")).to_contain_text("SinalPelaRede", timeout=WAIT_MS)
            self.assertEqual(self.errors, [])
        finally:
            _close_ctx(ctx_gm)
            _close_ctx(ctx_pl)

    def test_02_fairplay_verified_roll_over_the_network(self):
        ctx_gm, gm, ctx_pl, player = self._open_pair("Rede Fairplay")
        try:
            _admit_players(gm, 1)
            for page in (gm, player):
                _wait_state(page, "keys", 2)
            player.evaluate(f"async () => {_SESSION}.fairplayDriver.openRoll({{ rollId: '{ROLL_ID}', sides: 20, formula: '1d20', phaseMs: 5000 }})")
            for page in (gm, player):
                _wait_state(page, "phase", [ROLL_ID, "done"])
            result = player.evaluate(_RECORD_JS, {"rollId": ROLL_ID, "offset": 0})
            for page in (gm, player):
                seal = page.locator(".dungeon-fairplay-seal.is-verified")
                expect(seal).to_contain_text("✓ Verificada", timeout=WAIT_MS)
                self.assertIn(f"= {result['value']}", page.locator(".dungeon-chronicle-list").filter(has=seal).inner_text())
            self.assertEqual(self.errors, [])
        finally:
            _close_ctx(ctx_gm)
            _close_ctx(ctx_pl)

    def test_03_player_reads_whole_note_and_secret_never_leaves_gm_device(self):
        secret, text = "MARCA_SEGREDO_7Q", "Carta do prefeito.\n" * 180 + "FIM DA CARTA"
        ctx_gm, gm, ctx_pl, player = self._open_pair("Rede Notas", "Jogadora")
        try:
            _admit_players(gm, 1)
            gm.evaluate("location.hash = location.hash.replace('/mesa/', '/mestre/')")
            _save_note(gm, "Carta", text, f"{secret} na carta", True)
            _save_note(gm, "Plano oculto", f"{secret} no texto", secret, False)
            _save_note(gm, "Cartaz", "Procura-se o lobo.", secret, True)
            handouts = player.locator(".dungeon-handout-stack")
            expect(handouts).to_contain_text("Procura-se o lobo.", timeout=WAIT_MS)
            player.locator("details.dungeon-drawer-handouts").evaluate("el => { el.open = true; }")
            self.assertEqual(handouts.locator(".sv-nota-texto").first.inner_text(), text)
            held = player.evaluate(_DEVICE_HOLDS_JS)
            held["rede"] = "\n".join(gm.evaluate("() => window.__rtcSent"))
            for where, content in held.items():
                if where != "guardado":  # a mesa do convidado mora só na memória: nem a nota pública vai para o disco
                    self.assertIn("FIM DA CARTA", content, f"controle: a nota pública passou por {where}")
                for hidden in (secret, "Plano oculto"):
                    self.assertNotIn(hidden, content, f"{hidden} em {where}")
            gm.get_by_role("button", name="Editar a nota Carta", exact=True).click()
            expect(gm.get_by_label("Segredo do Mestre")).to_have_value(f"{secret} na carta")
            self.assertEqual(self.errors, [])
        finally:
            _close_ctx(ctx_gm)
            _close_ctx(ctx_pl)


if __name__ == "__main__":
    unittest.main()
