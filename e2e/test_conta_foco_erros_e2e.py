"""E2E Playwright — fluxo de conta (criar e entrar): foco e erros acessíveis (WCAG 2.4.3, 3.3.1, 4.1.2).

Mede, a 390 px, na entrada do primeiro acesso: o foco não se perde ao enviar "Entrar" com campos vazios, o erro de campo
aponta o campo (aria-invalid e aria-describedby) e o botão de mostrar a senha mantém o nome estável (o estado vai em
aria-pressed). Servidor estático local, sem tráfego externo. Execução: `python -m unittest e2e.test_conta_foco_erros_e2e`.
"""

import pathlib
import sys

_E2E_DIR = pathlib.Path(__file__).resolve().parent
if str(_E2E_DIR) not in sys.path:
    sys.path.insert(0, str(_E2E_DIR))

from test_vox_e2e import PlaywrightE2EHarness, _close_ctx, _goto_ready, _new_isolated_page


class ContaFocoErrosE2ETests(PlaywrightE2EHarness):
    """Entrada de conta: o teclado e o leitor de tela acompanham o erro."""

    def _abrir_entrada(self):
        ctx, page, _errors, _ = _new_isolated_page(self.browser, self.base_url, viewport={"width": 390, "height": 800})
        _goto_ready(page, f"{self.base_url}/#/")
        page.locator("#btn-read-first-enter").click()
        page.locator("#oauth-custom-name-input").wait_for(state="visible", timeout=15000)
        return ctx, page

    def test_01_entrar_vazio_nao_perde_o_foco(self):
        ctx, page = self._abrir_entrada()
        try:
            page.locator("#modal-container").get_by_role("button", name="Já tenho conta").click()
            page.locator("#btn-oauth-restore-passphrase").click()
            page.locator("#oauth-enrich-error:not([hidden])").wait_for(timeout=5000)
            page.wait_for_function("() => document.activeElement && document.activeElement !== document.body", timeout=3000)
            ativo = page.evaluate("() => document.activeElement.id")
            self.assertIn(ativo, ("oauth-restore-email-input", "btn-oauth-restore-passphrase"))
        finally:
            _close_ctx(ctx)

    def test_02_nome_vazio_marca_o_campo_invalido(self):
        ctx, page = self._abrir_entrada()
        try:
            page.locator("#btn-oauth-save-name").click()
            page.locator("#oauth-enrich-error:not([hidden])").wait_for(timeout=5000)
            campo = page.locator("#oauth-custom-name-input")
            self.assertEqual(campo.get_attribute("aria-invalid"), "true")
            self.assertEqual(campo.get_attribute("aria-describedby"), "oauth-enrich-error")
            campo.fill("Ana")
            self.assertIsNone(campo.get_attribute("aria-invalid"))
        finally:
            _close_ctx(ctx)

    def test_03_mostrar_senha_mantem_o_nome_do_botao(self):
        ctx, page = self._abrir_entrada()
        try:
            page.locator("#oauth-entry-protect > summary").click()  # e-mail e senha nascem recolhidos: a pessoa abre antes
            btn = page.locator("#btn-oauth-toggle-pass")
            nome = btn.inner_text()
            btn.click()
            self.assertEqual(btn.inner_text(), nome)
            self.assertEqual(btn.get_attribute("aria-pressed"), "true")
            self.assertEqual(page.locator("#oauth-entry-pass-input").get_attribute("type"), "text")
        finally:
            _close_ctx(ctx)

    def test_04_campo_de_nome_tem_autocomplete(self):
        ctx, page = self._abrir_entrada()
        try:
            self.assertEqual(page.locator("#oauth-custom-name-input").get_attribute("autocomplete"), "nickname")
        finally:
            _close_ctx(ctx)


if __name__ == "__main__":
    import unittest

    unittest.main()
