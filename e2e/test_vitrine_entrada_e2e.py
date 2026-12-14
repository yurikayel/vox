"""E2E Playwright — vitrine de boas-vindas (3 portas) na Praça e no modal de entrada, para quem ainda não tem conta.

Confere: o cartão aparece para visitante, "Continuar sem conta" o tira e ele não volta ao recarregar, "Criar conta" e
"Já tenho conta" abrem a entrada existente na porta certa, o cartão não aparece para quem já tem conta, um link direto de
leitura não mostra o cartão nem é bloqueado, no celular ele não empurra a Praça para fora da 1ª dobra, o modal de entrada
traz as mesmas 3 portas e sai sem criar nada (botão e Esc), e os sóis ficam parados com `prefers-reduced-motion`.
Execução: `python -m unittest e2e.test_vitrine_entrada_e2e`.
"""

import pathlib
import sys

_E2E_DIR = pathlib.Path(__file__).resolve().parent
if str(_E2E_DIR) not in sys.path:
    sys.path.insert(0, str(_E2E_DIR))

from test_vox_e2e import PlaywrightE2EHarness, _close_ctx, _complete_onboarding, _goto_ready, _new_isolated_page

CARTAO = "#vitrine-entrada"


class VitrineEntradaE2ETests(PlaywrightE2EHarness):
    """Cartão de boas-vindas: aparece, dispensa, abre a entrada e nunca bloqueia a leitura."""

    def _pagina(self, largura=1280, altura=840):
        ctx, page, _errors, _ = _new_isolated_page(self.browser, self.base_url, viewport={"width": largura, "height": altura})
        _goto_ready(page, f"{self.base_url}/#/")
        return ctx, page

    def test_01_aparece_para_visitante_com_as_tres_portas(self):
        ctx, page = self._pagina()
        try:
            page.locator(CARTAO).wait_for(state="visible", timeout=15000)
            for nome in ("Criar conta", "Já tenho conta", "Continuar sem conta"):
                self.assertEqual(page.locator(CARTAO).get_by_role("button", name=nome).count(), 1, nome)
        finally:
            _close_ctx(ctx)

    def test_02_continuar_sem_conta_dispensa_e_persiste(self):
        ctx, page = self._pagina()
        try:
            page.locator(CARTAO).get_by_role("button", name="Continuar sem conta").click()
            page.locator(CARTAO).wait_for(state="detached", timeout=5000)
            self.assertEqual(page.locator("#oauth-enrich-overlay").count(), 0, "não abre a entrada")
            page.reload(wait_until="domcontentloaded")
            page.locator(".sv-feedbar").wait_for(state="visible", timeout=15000)
            self.assertEqual(page.locator(CARTAO).count(), 0, "dispensada não volta")
        finally:
            _close_ctx(ctx)

    def test_03_criar_conta_e_ja_tenho_conta_abrem_a_entrada(self):
        ctx, page = self._pagina()
        try:
            page.locator(CARTAO).get_by_role("button", name="Criar conta").click()
            page.locator("#oauth-custom-name-input").wait_for(state="visible", timeout=15000)
        finally:
            _close_ctx(ctx)
        ctx, page = self._pagina()
        try:
            page.locator(CARTAO).get_by_role("button", name="Já tenho conta").click()
            page.locator("#btn-oauth-restore-passphrase").wait_for(state="visible", timeout=15000)
        finally:
            _close_ctx(ctx)

    def test_04_nao_aparece_para_quem_ja_tem_conta(self):
        ctx, page = self._pagina()
        try:
            _complete_onboarding(page, "Vitrine Conta")
            page.reload(wait_until="domcontentloaded")
            page.locator("#feed-inline-composer").wait_for(state="visible", timeout=15000)
            self.assertEqual(page.locator(CARTAO).count(), 0)
        finally:
            _close_ctx(ctx)

    def test_05_link_direto_de_leitura_nao_e_bloqueado_nem_mostra_o_cartao(self):
        ctx, page, _e, _ = _new_isolated_page(self.browser, self.base_url, viewport={"width": 390, "height": 800})
        try:
            _goto_ready(page, f"{self.base_url}/#/voxpedia")
            self.assertEqual(page.locator(CARTAO).count(), 0)
            self.assertEqual(page.locator("#oauth-enrich-overlay").count(), 0, "nenhum modal bloqueia a leitura")
        finally:
            _close_ctx(ctx)

    def test_06_celular_cabe_na_primeira_dobra(self):
        ctx, page = self._pagina(390, 844)
        try:
            page.locator(CARTAO).wait_for(state="visible", timeout=15000)
            m = page.evaluate(
                """() => {
                  const c = document.querySelector('#vitrine-entrada').getBoundingClientRect();
                  const alvos = [...document.querySelectorAll('#vitrine-entrada button')].map((b) => b.getBoundingClientRect().height);
                  return {fundo: c.bottom, largura: document.documentElement.scrollWidth, alvos};
                }"""
            )
            self.assertLessEqual(m["fundo"], 844 * 0.6, f"o cartão ocupa mais que 60% da dobra: {m}")
            self.assertLessEqual(m["largura"], 390, f"rolagem horizontal: {m}")
            self.assertTrue(all(h >= 44 for h in m["alvos"]), f"alvo menor que 44 px: {m}")
        finally:
            _close_ctx(ctx)

    def test_07_entrada_tem_as_tres_portas_e_sai_sem_criar_nada(self):
        ctx, page, _e, _ = _new_isolated_page(self.browser, self.base_url, viewport={"width": 390, "height": 800})
        try:
            _goto_ready(page, f"{self.base_url}/#/voxpedia")
            for sair in ("botao", "esc"):
                page.locator("#btn-read-first-enter").click()
                portas = page.locator("#modal-container .genesis-portas")
                portas.wait_for(state="visible", timeout=15000)
                for nome in ("Criar conta", "Já tenho conta", "Continuar sem conta"):
                    self.assertEqual(portas.get_by_role("button", name=nome).count(), 1, nome)
                self.assertTrue(all(h >= 44 for h in portas.locator("button").evaluate_all("els => els.map(e => e.getBoundingClientRect().height)")))
                portas.get_by_role("button", name="Já tenho conta").click()
                page.locator("#btn-oauth-restore-passphrase").wait_for(state="visible", timeout=5000)
                self.assertEqual(portas.get_by_role("button", name="Já tenho conta").get_attribute("aria-pressed"), "true")
                portas.get_by_role("button", name="Criar conta").click()
                page.locator("#oauth-custom-name-input").wait_for(state="visible", timeout=5000)
                if sair == "botao":
                    portas.get_by_role("button", name="Continuar sem conta").click()
                else:
                    page.keyboard.press("Escape")
                page.locator("#oauth-enrich-overlay").wait_for(state="detached", timeout=5000)
                page.locator("#btn-read-first-enter").wait_for(state="visible", timeout=5000)
                estado = page.evaluate("() => ({pacto: localStorage.getItem('vox-pact-accepted'), entrou: localStorage.getItem('vox-cantina-v1'), pulou: localStorage.getItem('vox-oauth-skipped')})")
                self.assertEqual(estado, {"pacto": None, "entrou": None, "pulou": None}, f"sair por {sair} não cria nem marca nada")
                self.assertIn("#/voxpedia", page.url, "continua na página que estava lendo")
        finally:
            _close_ctx(ctx)

    def test_08_sois_parados_com_movimento_reduzido(self):
        medir = "() => getComputedStyle(document.querySelector('#vitrine-entrada .vitrine-cena__sol')).animationName"
        for esquema, esperado in (("reduce", "none"), ("no-preference", "vitrine-sol-brilho")):
            ctx, page = self._pagina()
            try:
                page.emulate_media(reduced_motion=esquema)
                page.locator(CARTAO).wait_for(state="visible", timeout=15000)
                self.assertEqual(page.evaluate(medir), esperado, esquema)
            finally:
                _close_ctx(ctx)
