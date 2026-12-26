"""E2E Playwright — Mesa: atalho fixo "Denunciar" em 375 e 390 px, sem cobrir dock nem faixa de conta; guardar em 3 toques sem
escrever; e o percurso a 320 px pelo teclado, com o que sai pela rede anotado.

Execução: `python -m unittest e2e.test_mesa_denunciar_e2e`.
"""

import pathlib
import sys

from playwright.sync_api import expect

_E2E_DIR = pathlib.Path(__file__).resolve().parent
if str(_E2E_DIR) not in sys.path:
    sys.path.insert(0, str(_E2E_DIR))

from sinais import caixa_assentada
from test_mesa_sync_e2e import _generate_invite
from test_mesa_ttrpg_e2e import _goto_mesa, _join_as_player, _onboard_and_campaign, _set_viewer_gm
from test_vox_e2e import PlaywrightE2EHarness, _close_ctx, _complete_onboarding, _goto_ready, _new_isolated_page


def _sobrepoe(a, b):
    """Diz se dois retângulos {x,y,width,height} se cruzam."""
    return not (a["x"] + a["width"] <= b["x"] or b["x"] + b["width"] <= a["x"] or a["y"] + a["height"] <= b["y"] or b["y"] + b["height"] <= a["y"])


class MesaDenunciarE2ETests(PlaywrightE2EHarness):
    """Atalho fixo de denúncia (condição do piloto)."""

    def _mesa(self, width, height=812):
        ctx, page, errors, _ = _new_isolated_page(self.browser, self.base_url, viewport={"width": width, "height": height})
        _goto_ready(page, f"{self.base_url}/#/")
        _complete_onboarding(page, "Denuncia E2E", errors)
        _goto_mesa(page, self.base_url)
        _set_viewer_gm(page)
        return ctx, page, errors

    def test_01_fab_visivel_44px_sem_cobrir_dock_nem_faixa(self):
        for width in (375, 390):
            ctx, page, errors = self._mesa(width)
            try:
                fab = page.locator(".sv-report-fab:not(.sv-xcard-fab)")
                expect(fab).to_be_visible()
                for aberto in (False, True):
                    page.evaluate("(v) => { document.querySelector('details.sv-dock').open = v; }", aberto)
                    box = caixa_assentada(fab)
                    self.assertGreaterEqual(box["height"], 43.5)
                    self.assertGreaterEqual(box["width"], 43.5)
                    self.assertGreaterEqual(box["y"], 0)
                    self.assertFalse(_sobrepoe(box, caixa_assentada(page.locator("details.sv-dock"))), f"{width}px aberto={aberto}")
                    banner = page.locator(".account-exit-banner")
                    if banner.count() and banner.is_visible():
                        self.assertFalse(_sobrepoe(box, banner.bounding_box()), f"{width}px faixa")
                self.assertFalse(_sobrepoe(fab.bounding_box(), page.locator(".sv-xcard-fab").bounding_box()), f"{width}px Carta X fixa")
                self.assertEqual(errors, [])
            finally:
                _close_ctx(ctx)

    def test_03_carta_x_e_denunciar_sem_rolar(self):
        for width, height in ((375, 667), (390, 844)):
            ctx, page, errors = self._mesa(width, height)
            try:
                for sel in (".sv-xcard-fab", ".sv-report-fab:not(.sv-xcard-fab)"):
                    box = page.locator(sel).bounding_box()
                    self.assertGreaterEqual(box["height"], 43.5, sel)
                    self.assertGreaterEqual(box["width"], 43.5, sel)
                    self.assertTrue(0 <= box["y"] and box["y"] + box["height"] <= height, f"{sel} fora da tela a {width}x{height}")
                    self.assertTrue(0 <= box["x"] and box["x"] + box["width"] <= width, f"{sel} fora da tela a {width}x{height}")
                self.assertEqual(errors, [])
            finally:
                _close_ctx(ctx)

    def test_06_aviso_de_erro_fica_no_alto_e_nao_cobre_carta_x_nem_denunciar(self):
        """O erro só sai quando a pessoa fecha: ele não pode parar em cima das duas ações de segurança."""
        for width, height in ((320, 640), (375, 667)):
            ctx, page, errors = self._mesa(width, height)
            try:
                page.evaluate("async () => { const m = await import('/js/share.js'); m.showToast('Não deu para guardar neste aparelho. Libere espaço e tente de novo.', 'error'); m.showToast('Não deu para abrir a mensagem.', 'error'); }")
                page.wait_for_timeout(500)
                avisos = [b for b in (a.bounding_box() for a in page.locator(".vox-toast").all()) if b]
                self.assertEqual(len(avisos), 1, "no celular, um aviso por vez na Mesa")
                self.assertGreaterEqual(avisos[0]["y"], page.locator(".dungeon-segregation-strip").bounding_box()["y"], "abaixo do cabeçalho")
                for sel in (".sv-xcard-fab", ".sv-report-fab:not(.sv-xcard-fab)"):
                    self.assertFalse(_sobrepoe(avisos[0], page.locator(sel).bounding_box()), f"{sel} coberto a {width}x{height}")
                self.assertEqual(errors, [])
            finally:
                _close_ctx(ctx)

    def test_04_dock_nao_cobre_carta_x_denunciar_nem_guardar(self):
        """Dock fechada e aberta, no celular (folha) e no computador (pílula): o centro de cada botão responde ao toque."""
        fabs = (".sv-xcard-fab", ".sv-report-fab:not(.sv-xcard-fab)")
        topo = (
            "(sel) => { const e = document.querySelector(sel); const r = e.getBoundingClientRect();"
            " const t = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return t === e || e.contains(t); }"
        )
        for width, height in ((375, 667), (390, 844), (1280, 800)):
            ctx, page, errors = self._mesa(width, height)
            try:
                page.add_style_tag(content=".vox-toast { display: none; }")  # aviso passageiro, não é a dock
                for sel in fabs:
                    expect(page.locator(sel)).to_be_visible()
                for aberto in (False, True):
                    page.evaluate("(v) => { document.querySelector('details.sv-dock').open = v; }", aberto)
                    for sel in fabs:
                        self.assertTrue(page.evaluate(topo, sel), f"{sel} coberto a {width}x{height} dock aberta={aberto}")
                page.evaluate("() => { document.querySelector('details.sv-dock').open = true; }")
                page.locator(".sv-report-fab:not(.sv-xcard-fab)").click()
                guardar = "form[data-dungeon='safety-report-form'] button[type='submit']"
                expect(page.locator(guardar)).to_be_visible()
                self.assertTrue(page.evaluate(topo, guardar), f"Continuar coberto a {width}x{height}")
                self.assertEqual(errors, [])
            finally:
                _close_ctx(ctx)

    def test_05_zoom_400_dock_aberta_mantem_carta_x_e_denunciar_alcancaveis(self):
        """A 400% de zoom (320x256) a dock aberta não empurra Carta X e Denunciar para fora da tela; o corpo da dock rola por dentro."""
        ctx, page, errors = self._mesa(320, 256)
        try:
            page.add_style_tag(content=".vox-toast { display: none; }")  # aviso passageiro, não é a dock
            page.evaluate("() => { document.querySelector('details.sv-dock').open = true; }")
            topo = (
                "(sel) => { const e = document.querySelector(sel); const r = e.getBoundingClientRect();"
                " const t = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return t === e || e.contains(t); }"
            )
            for sel in (".sv-xcard-fab", ".sv-report-fab:not(.sv-xcard-fab)"):
                box = caixa_assentada(page.locator(sel))
                self.assertTrue(0 <= box["y"] and box["y"] + box["height"] <= 256, f"{sel} fora da tela: {box}")
                self.assertTrue(page.evaluate(topo, sel), f"{sel} coberto com a dock aberta a 320x256")
            self.assertEqual(errors, [])
        finally:
            _close_ctx(ctx)

    def test_02_denuncia_em_tres_toques_sem_escrever(self):
        ctx, page, errors = self._mesa(390)
        try:
            page.locator(".sv-report-fab:not(.sv-xcard-fab)").click()
            page.locator("form[data-dungeon='safety-report-form'] button[type='submit']").click()
            expect(page.locator("#mesa-report-detail")).to_be_visible()
            page.locator("form[data-dungeon='safety-report-form'] button[type='submit']").click()
            expect(page.locator("#mesa-report-done")).to_be_visible()
            self.assertEqual(errors, [])
        finally:
            _close_ctx(ctx)


class MesaDenunciaGuardarVisivelTests(PlaywrightE2EHarness):
    """O botão principal da denúncia aparece sem rolar a 375x667."""

    def test_guardar_visivel_sem_rolar_375x667(self):
        ctx, page, errors, _ = _new_isolated_page(self.browser, self.base_url, viewport={"width": 375, "height": 667})
        try:
            _goto_ready(page, f"{self.base_url}/#/")
            _complete_onboarding(page, "Denuncia E2E", errors)
            _goto_mesa(page, self.base_url)
            _set_viewer_gm(page)
            page.locator(".sv-report-fab:not(.sv-xcard-fab)").click()
            box = caixa_assentada(page.locator("form[data-dungeon='safety-report-form'] button[type='submit']"))
            self.assertTrue(box["y"] >= 0 and box["y"] + box["height"] <= 667, f"Guardar fora da tela: {box}")
            self.assertGreaterEqual(box["height"], 43.5)
        finally:
            _close_ctx(ctx)


# Anota tudo que a aba manda para fora dela (outra aba, WebSocket, WebRTC, HTTP), em texto.
_ESPIAO_JS = """() => {
  window.__saidas = [];
  const txt = (v) => { try { return typeof v === 'string' ? v : JSON.stringify(v) ?? String(v); } catch { return String(v); } };
  const espia = (proto, nome) => { const f = proto?.[nome]; if (f) proto[nome] = function (...a) { window.__saidas.push(a.map(txt).join(' ')); return f.apply(this, a); }; };
  espia(window.BroadcastChannel?.prototype, 'postMessage');
  espia(window.WebSocket?.prototype, 'send');
  espia(window.RTCDataChannel?.prototype, 'send');
  espia(window.Navigator?.prototype, 'sendBeacon');
  espia(window.XMLHttpRequest?.prototype, 'send');
  espia(window, 'fetch');
}"""
_SESSAO_JS = """async () => {
  const s = (await import('/js/dungeon/dungeon-state.js')).getDungeonSession();
  return { par: Boolean(s.syncPeer), mesa: s.campaignId || '', modo: s.joinMode || '' };
}"""
_CABE_JS = """() => {
  const d = document.querySelector('#mesa-report-container .modal-dialog');
  const alvos = [...d.querySelectorAll('button, a[href], summary, label.report-reason')].filter((e) => e.getClientRects().length);
  return {
    sobra: Math.max(d.scrollWidth - d.clientWidth, document.documentElement.scrollWidth - innerWidth),
    baixos: alvos.filter((e) => e.getBoundingClientRect().height < 43.5).map((e) => e.textContent.trim()),
  };
}"""
_TEXTO = "TEXTO-SECRETO-DA-DENUNCIA"


class MesaDenunciaAcolheTests(PlaywrightE2EHarness):
    """Jogador a 320 px, só com o teclado: guarda um caso grave, sai da mesa e nada do que escreveu sai do aparelho."""

    def _confere_folha(self, page):
        caixa_assentada(page.locator("#mesa-report-container .modal-dialog"))
        medida = page.evaluate(_CABE_JS)
        self.assertLessEqual(medida["sobra"], 0, "rolagem lateral na folha")
        self.assertEqual(medida["baixos"], [], "alvo abaixo de 44 px")

    def _tab_ate(self, page, seletor, limite=20):
        for _ in range(limite):
            if page.evaluate("(s) => document.activeElement?.matches(s)", seletor):
                return
            page.keyboard.press("Tab")
            self.assertTrue(page.evaluate("() => document.querySelector('#mesa-report-container').contains(document.activeElement)"), "o foco saiu da folha")
        self.fail(f"o Tab não chegou a {seletor}")

    def _abre(self, page):
        page.locator(".sv-report-fab:not(.sv-xcard-fab)").focus()
        page.keyboard.press("Enter")
        expect(page.locator("#mesa-report-title")).to_be_focused()

    def _caso_grave(self, page):
        self._abre(page)
        sair = page.locator("[data-dungeon='safety-report-leave']")
        self.assertTrue(0 <= caixa_assentada(sair)["y"] <= 568 - 44, "Sair da mesa aparece sem rolar")
        self._confere_folha(page)
        page.keyboard.press("Shift+Tab")
        expect(page.locator("[data-dungeon='safety-report-close']")).to_be_focused()
        self._tab_ate(page, "input[name='mesa-report-reason']")
        page.keyboard.press("ArrowUp")
        page.keyboard.press("ArrowUp")  # de "Outro motivo" para "Abuso ou exploração sexual"
        self.assertTrue(page.locator("input[value='crianca']").is_checked())
        self._tab_ate(page, "button[type='submit']")
        page.keyboard.press("Enter")

    def _guarda(self, page):
        expect(page.locator("#mesa-report-title")).to_have_text("Peça ajuda agora")
        self.assertTrue(caixa_assentada(page.locator("[data-dungeon='safety-report-leave']"))["y"] < caixa_assentada(page.locator("#mesa-report-detail"))["y"])
        self._confere_folha(page)
        self._tab_ate(page, "#mesa-report-detail")
        page.keyboard.type(_TEXTO)
        self._tab_ate(page, "button[type='submit']")
        page.keyboard.press("Enter")
        expect(page.locator("#mesa-report-done")).to_be_focused()
        self._confere_folha(page)

    def test_jogador_a_320_pelo_teclado_guarda_sai_e_nada_vaza(self):
        ctx, gm, errors, _ = _new_isolated_page(self.browser, self.base_url)
        try:
            ctx.add_init_script(f"({_ESPIAO_JS})()")
            pedidos = []
            ctx.on("request", lambda r: pedidos.append(f"{r.url} {r.post_data or ''}"))
            table_id = _onboard_and_campaign(gm, self.base_url, "Denuncia acolhe")
            invite = _generate_invite(gm, self.base_url, table_id)
            page = ctx.new_page()
            page.on("pageerror", lambda err: errors.append(str(err)))
            page.set_viewport_size({"width": 320, "height": 568})
            _join_as_player(page, invite)
            page.wait_for_function("async () => { const s = (await import('/js/dungeon/dungeon-state.js')).getDungeonSession(); return s.joinMode === 'p2p_player' && Boolean(s.campaignDoc); }", timeout=15000)
            self.assertTrue(page.evaluate("() => window.__saidas.length > 0"), "o espião vê a entrada na mesa")
            self._caso_grave(page)
            self._guarda(page)
            page.keyboard.press("Escape")
            self.assertEqual("safety-report", page.evaluate("() => document.activeElement?.dataset?.dungeon || document.activeElement?.outerHTML.slice(0, 80)"), "o foco volta a um botão Denunciar")
            self.assertIn(_TEXTO, page.evaluate("() => localStorage.getItem('vox-reports-v1')"))
            for aba in (page, gm):
                saidas = " ".join(aba.evaluate("() => window.__saidas"))
                self.assertNotIn(_TEXTO, saidas)
                self.assertNotIn("crianca", saidas)
                self.assertNotIn("rep_", saidas)
            self._abre(page)
            page.keyboard.press("Tab")
            expect(page.locator("[data-dungeon='safety-report-leave']")).to_be_focused()
            page.keyboard.press("Enter")
            page.wait_for_url("**/#/dungeon")
            expect(page.locator(".dungeon-sanctum[data-dungeon-screen='acampamento']")).to_be_visible()
            expect(page.get_by_text("Você saiu da mesa.").first).to_be_visible()
            self.assertEqual("", page.locator("#mesa-report-container").inner_html())
            self.assertNotEqual("p2p_player", page.evaluate(_SESSAO_JS)["modo"])
            page.reload(wait_until="domcontentloaded")
            page.locator(".dungeon-sanctum[data-dungeon-screen='acampamento']").wait_for(state="visible", timeout=15000)
            self.assertNotEqual("p2p_player", page.evaluate(_SESSAO_JS)["modo"], "recarregar não volta à mesa")
            self.assertEqual([], errors)
            # O app tenta rotinas de fundo (nó local, gateways); o ajudante as barra. Nenhuma pode levar a denúncia.
            for trecho in (_TEXTO, "crianca", "rep_"):
                self.assertNotIn(trecho, " ".join(p for p in pedidos if not p.startswith(self.base_url)))
        finally:
            _close_ctx(ctx)
