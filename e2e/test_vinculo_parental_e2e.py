"""E2E Playwright — vínculo parental 13+ (MVP-26) e saída segura (E3), só em build de teste.

Dois aparelhos (contextos isolados) com o gancho de teste `__VOX_TEST_MINORS__` (só vale em localhost; a constante
`MINORS_ENABLED` segue `false`): pedido do adolescente -> aprovação do responsável -> aceite -> escrita liberada na
mesa -> vínculo vencido e revogado bloqueiam -> adolescente sai do vínculo sem aviso. Servidor estático local, sem
tráfego externo. Execução: `python -m unittest e2e.test_vinculo_parental_e2e`.
"""

import json
import pathlib
import sys

_E2E_DIR = pathlib.Path(__file__).resolve().parent
if str(_E2E_DIR) not in sys.path:
    sys.path.insert(0, str(_E2E_DIR))

from sinais import espera_registro, espera_texto
from test_vox_e2e import PlaywrightE2EHarness, _close_ctx, _goto_ready, _new_isolated_page

_FLAG = "window.__VOX_TEST_MINORS__ = true;"
_TIER_KEY = "vox-age-tier-v2"
_NAO_ESCREVE = "o vínculo com seu responsável venceu. você pode ler a mesa, mas não escrever"
_PEDIU_PAUSA = "Alguém pediu uma pausa"
_RESULTADO = r"() => document.body.innerText.match(/resultado atual: d20 = \d+/i)?.[0] || ''"


def _device(browser, base_url):
    """Aparelho novo com a flag de teste ligada antes de qualquer script da página."""
    ctx, page, errors, hits = _new_isolated_page(browser, base_url, viewport={"width": 390, "height": 844})
    ctx.add_init_script(_FLAG)
    return ctx, page, errors, hits


def _onboard(page, base_url, name, minor):
    """Entrada pelo pacto real: 13-17 (`#pact-age-minor`) ou 18+ (`#pact-age-18`)."""
    _goto_ready(page, f"{base_url}/#/")
    page.locator("#btn-read-first-enter").click()
    page.locator("#oauth-custom-name-input").fill(name)
    page.locator("#btn-oauth-save-name").click()
    page.locator("#pact-age-minor" if minor else "#pact-age-18").check()
    page.locator("#btn-pact-accept").click()
    espera_registro(page, _TIER_KEY, "tier", "13-17" if minor else "18+")


def _tier(page):
    return page.evaluate("() => JSON.parse(localStorage.getItem('vox-age-tier-v2') || 'null')")


def _frames(page):
    """Quadros do código mostrados na tela (a mesma carga que vai para o QR)."""
    box = page.locator(".guardian-test-code")
    box.wait_for(state="attached", timeout=15000)
    return box.input_value().split("\n")


def _feed_frames(page, field, frames):
    for frame in frames:
        page.locator(field).fill(frame)
        page.locator("[data-guardian-action='read-reply'], [data-guardian-action='read-request']").first.click()


class VinculoParentalE2ETests(PlaywrightE2EHarness):
    """Fluxo completo do vínculo com a flag ligada só no build de teste."""

    def _vincular(self):
        mctx, minor, merr, mhits = _device(self.browser, self.base_url)
        gctx, guard, gerr, ghits = _device(self.browser, self.base_url)
        _onboard(minor, self.base_url, "Menor Teste", minor=True)
        _onboard(guard, self.base_url, "Resp Teste", minor=False)
        self.assertEqual(_tier(minor)["tier"], "13-17")
        self.assertEqual(_tier(guard)["tier"], "18+")
        minor.goto(f"{self.base_url}/#/vinculo", wait_until="domcontentloaded")
        minor.locator("[data-guardian-action='request']").click()
        request = _frames(minor)
        guard.goto(f"{self.base_url}/#/vinculo", wait_until="domcontentloaded")
        _feed_frames(guard, "#guardian-request-code", request)
        guard.locator("#guardian-consent").check()
        guard.locator("[data-guardian-action='approve']").click()
        answer = _frames(guard)
        _feed_frames(minor, "#guardian-reply-code", answer)
        return (mctx, minor, merr, mhits), (gctx, guard, gerr, ghits)

    def _tenta_escrever(self, page):
        page.goto(f"{self.base_url}/#/dungeon", wait_until="domcontentloaded")
        page.locator(".dungeon-sanctum").first.wait_for(state="visible", timeout=15000)
        page.locator("#dungeon-campaign-name").fill("Mesa do Menor")
        page.locator("form[data-dungeon='create-campaign-form']").evaluate("f => f.requestSubmit()")

    def test_01_pedido_aceite_escrita_expira_e_revoga(self):
        (mctx, minor, merr, mhits), (gctx, guard, gerr, ghits) = self._vincular()
        try:
            minor.locator("text=termina em 90 dias").wait_for(state="visible", timeout=15000)
            self.assertEqual(_tier(minor)["link"]["guardianRouteId"], _tier(minor)["link"]["author"])
            self._tenta_escrever(minor)
            minor.get_by_text("Mesa do Menor").first.wait_for(state="attached", timeout=15000)
            # vínculo vencido -> bloqueio de escrita na mesa
            minor.evaluate("() => { const r = JSON.parse(localStorage.getItem('vox-age-tier-v2')); r.link.expiresAt = Date.now() - 1; localStorage.setItem('vox-age-tier-v2', JSON.stringify(r)); }")
            minor.goto(f"{self.base_url}/#/dungeon", wait_until="domcontentloaded")
            href = minor.locator(".dungeon-topnav a[href^='#/dungeon/mesa/']").first.get_attribute("href")
            minor.goto(f"{self.base_url}/{href}", wait_until="domcontentloaded")
            minor.locator("[data-dungeon='roll-d20']").first.wait_for(state="visible", timeout=15000)
            antes = minor.evaluate(_RESULTADO)
            minor.locator("[data-dungeon='roll-d20']").first.click()
            espera_texto(minor, _NAO_ESCREVE)
            self.assertEqual(antes, minor.evaluate(_RESULTADO), "a rolagem bloqueada não muda o dado")
            # novo vínculo, depois revogação pelo responsável
            minor.goto(f"{self.base_url}/#/vinculo", wait_until="domcontentloaded")
            minor.locator("[data-guardian-action='request']").click()
            guard.reload(wait_until="domcontentloaded")
            _feed_frames(guard, "#guardian-request-code", _frames(minor))
            guard.locator("#guardian-consent").check()
            guard.locator("[data-guardian-action='approve']").click()
            _feed_frames(minor, "#guardian-reply-code", _frames(guard))
            minor.locator("text=termina em 90 dias").wait_for(state="visible", timeout=15000)
            guard.reload(wait_until="domcontentloaded")
            guard.locator("[data-guardian-action='revoke']").first.click()
            minor.locator("[data-guardian-action='request']").click()
            _feed_frames(minor, "#guardian-reply-code", _frames(guard))
            espera_registro(minor, _TIER_KEY, "revoked", True)
            self.assertTrue(_tier(minor)["revoked"])
            self.assertIsNone(_tier(minor)["link"])
            self.assertEqual([], merr + gerr)
        finally:
            _close_ctx(mctx)
            _close_ctx(gctx)

    def test_02_adolescente_sai_do_vinculo_sem_aviso_e_a_ajuda_segue_acessivel(self):
        (mctx, minor, _, _), (gctx, guard, _, _) = self._vincular()
        try:
            minor.locator("text=termina em 90 dias").wait_for(state="visible", timeout=15000)
            antes = guard.evaluate("() => JSON.stringify(localStorage)")
            requests, sockets = [], []
            minor.on("request", lambda r: requests.append((r.method, r.url)))
            minor.on("websocket", lambda w: sockets.append(w.url))
            minor.evaluate("() => { window.__beacons = []; navigator.sendBeacon = (...a) => { window.__beacons.push(String(a[0])); return true; }; }")
            minor.locator("[data-guardian-action='leave']").click()
            minor.locator("[data-guardian-action='request']").wait_for(state="visible", timeout=15000)
            self.assertIsNone(_tier(minor)["link"])
            self.assertEqual([], [(m, u) for m, u in requests if m != "GET"], "sair do vínculo não envia nada (nenhum método além de GET)")
            self.assertEqual([], [u for _, u in requests if not u.startswith(self.base_url)], "nenhum pedido fora da origem")
            self.assertEqual([], sockets, "nenhum websocket")
            self.assertEqual([], minor.evaluate("() => window.__beacons"), "nenhum sendBeacon")
            self.assertEqual(antes, guard.evaluate("() => JSON.stringify(localStorage)"), "o aparelho do responsável não muda")
            minor.goto(f"{self.base_url}/#/ajuda-urgente", wait_until="domcontentloaded")
            minor.locator("[data-guardian-action='quick-exit']").wait_for(state="visible", timeout=15000)
            for sel in ("[data-guardian-action='quick-exit']", ".guardian-channels a"):
                for box in minor.locator(sel).evaluate_all("els => els.map(e => e.getBoundingClientRect().toJSON())"):
                    self.assertGreaterEqual(box["height"], 44, sel)
            minor.keyboard.press("Tab")
            self.assertIsNotNone(minor.evaluate("() => document.activeElement && document.activeElement.tagName"))
            self.assertEqual("null", json.dumps(minor.evaluate("() => localStorage.getItem('vox-help-visited')")))
        finally:
            _close_ctx(mctx)
            _close_ctx(gctx)

    def test_03_sem_vinculo_nao_cria_mesa_e_mostra_o_caminho(self):
        ctx, minor, errors, _ = _device(self.browser, self.base_url)
        try:
            _onboard(minor, self.base_url, "Menor Sem Vinculo", minor=True)
            self._tenta_escrever(minor)
            minor.locator("#guardian-wait-overlay a[href='#/vinculo']").wait_for(state="visible", timeout=15000)
            minor.locator("#guardian-wait-overlay a[href='#/ajuda-urgente']").wait_for(state="visible", timeout=15000)
            self.assertEqual(0, minor.get_by_text("Mesa do Menor").count(), "a campanha não foi criada")
            minor.evaluate("location.hash = '#/vinculo'")
            minor.locator("[data-guardian-action='request']").wait_for(state="visible", timeout=15000)
            self.assertEqual(0, minor.locator("#guardian-wait-overlay").count(), "o gate não cobre a rota de vínculo")
            self.assertEqual([], errors)
        finally:
            _close_ctx(ctx)

    def test_04_vinculo_vencido_recusa_a_escrita_mas_aceita_carta_x_e_denuncia(self):
        (mctx, minor, merr, _), (gctx, _, _, _) = self._vincular()
        try:
            minor.locator("text=termina em 90 dias").wait_for(state="visible", timeout=15000)
            self._tenta_escrever(minor)
            minor.get_by_text("Mesa do Menor").first.wait_for(state="attached", timeout=15000)
            minor.evaluate("() => { const r = JSON.parse(localStorage.getItem('vox-age-tier-v2')); r.link.expiresAt = Date.now() - 1; localStorage.setItem('vox-age-tier-v2', JSON.stringify(r)); }")
            minor.goto(f"{self.base_url}/#/dungeon", wait_until="domcontentloaded")
            href = minor.locator(".dungeon-topnav a[href^='#/dungeon/mesa/']").first.get_attribute("href")
            minor.goto(f"{self.base_url}/{href}", wait_until="domcontentloaded")
            # escrita comum: recusada
            minor.locator("[data-dungeon='roll-d20']").first.wait_for(state="visible", timeout=15000)
            antes = minor.evaluate(_RESULTADO)
            minor.locator("[data-dungeon='roll-d20']").first.click()
            espera_texto(minor, _NAO_ESCREVE)
            self.assertEqual(antes, minor.evaluate(_RESULTADO), "a rolagem bloqueada não muda o dado")
            # Carta X: aceita, e a operação chega ao estado da mesa
            self.assertEqual(0, minor.get_by_text(_PEDIU_PAUSA).count())
            minor.locator("#mesa-seguranca [data-dungeon='safety-xcard']").click()
            minor.get_by_text(_PEDIU_PAUSA).first.wait_for(state="visible", timeout=15000)
            # denúncia: abre e guarda
            minor.locator("#mesa-seguranca [data-dungeon='safety-report']").click()
            form = minor.locator("form[data-dungeon='safety-report-form']")
            form.wait_for(state="visible", timeout=15000)
            form.locator("button[type='submit']").click()  # motivo
            minor.locator("#mesa-report-detail").wait_for(state="visible", timeout=15000)
            form.locator("button[type='submit']").click()  # guardar, sem escrever nada
            minor.locator("#mesa-report-done").wait_for(state="visible", timeout=15000)
            self.assertEqual(0, minor.locator("#guardian-wait-overlay").count(), "denunciar não abre a tela de espera")
            self.assertEqual([], merr)
        finally:
            _close_ctx(mctx)
            _close_ctx(gctx)


if __name__ == "__main__":
    import unittest

    unittest.main()
