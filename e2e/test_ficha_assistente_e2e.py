"""E2E Playwright — Assistente de criar ficha (SUB-05, docs/specs/assistente-ficha-v0.md §8, teste 13).

Prova no navegador o que o `node:test` não alcança: recarregar a página (F5) no meio do Guiado descarta o rascunho e
não deixa ficha nem estado parcial. Herda o servidor estático e o Chromium de `test_vox_e2e.py`.
Execução: `python -m unittest e2e.test_ficha_assistente_e2e`.
"""

import pathlib
import sys

from playwright.sync_api import expect

_E2E_DIR = pathlib.Path(__file__).resolve().parent
if str(_E2E_DIR) not in sys.path:
    sys.path.insert(0, str(_E2E_DIR))

from test_vox_e2e import PlaywrightE2EHarness, _close_ctx, _complete_onboarding, _new_isolated_page


def _goto_ficha(page, base_url):
    page.goto(f"{base_url}/#/dungeon/ficha/lyra", wait_until="domcontentloaded")
    page.locator(".dungeon-sanctum[data-dungeon-screen='ficha']").wait_for(state="visible", timeout=15000)


# O markup do campo com o envoltório (campo e erro dentro de div.dungeon-item-name-field), como a mochila passa a desenhar
# quando o aviso de nome vazio entra: só a classe, sem estilo em linha (que a folha não consegue vencer sem `!important`).
_COM_ENVOLTORIO = """() => {
  const campo = document.getElementById('dungeon-item-label');
  const w = document.createElement('div');
  w.className = 'dungeon-item-name-field';
  campo.parentNode.insertBefore(w, campo);
  w.appendChild(campo);
  const p = document.createElement('p');
  p.id = 'dungeon-item-error'; p.className = 'dungeon-alert-warn'; p.setAttribute('role', 'alert'); p.textContent = 'Digite o nome do item.';
  w.appendChild(p);
}"""


class FichaAssistentePlaywrightE2ETests(PlaywrightE2EHarness):
    """Assistente de criar ficha: abandono por recarregamento e criação pelo Rápido."""

    def test_20_f5_no_meio_do_guiado_descarta_o_rascunho(self):
        ctx, page, errors, _ = _new_isolated_page(self.browser, self.base_url)
        try:
            page.goto(f"{self.base_url}/#/", wait_until="domcontentloaded")
            _complete_onboarding(page, "Assistente F5", errors)
            _goto_ficha(page, self.base_url)
            page.locator("button[data-dungeon='wizard-open']").click()
            page.locator("button[data-dungeon='wizard-mode'][data-mode='guided']").click()
            page.locator("[data-dungeon-wizard] input[name='sheetName']").fill("Rascunho F5")
            page.locator("button[data-dungeon='wizard-step'][data-dir='next']").click()
            expect(page.locator("[data-dungeon-wizard] h3")).to_contain_text("Passo 2 de 7")
            page.reload(wait_until="domcontentloaded")
            _goto_ficha(page, self.base_url)
            self.assertEqual(page.locator("[data-dungeon-wizard]").count(), 0)
            self.assertNotIn("Rascunho F5", page.locator(".dungeon-sanctum").inner_text())
            self.assertEqual(errors, [])
        finally:
            _close_ctx(ctx)

    def test_21_rapido_cria_a_ficha_so_com_o_nome(self):
        ctx, page, errors, _ = _new_isolated_page(self.browser, self.base_url)
        try:
            page.goto(f"{self.base_url}/#/", wait_until="domcontentloaded")
            _complete_onboarding(page, "Assistente Rapido", errors)
            _goto_ficha(page, self.base_url)
            page.locator("button[data-dungeon='wizard-open']").click()
            page.locator("button[data-dungeon='wizard-mode'][data-mode='quick']").click()
            page.locator("[data-dungeon-wizard] input[name='sheetName']").fill("Bram Rapido")
            page.locator("button[data-dungeon='wizard-step'][data-dir='finish']").click()
            expect(page.locator(".dungeon-sanctum")).to_contain_text("Bram Rapido")
            self.assertEqual(page.locator("[data-dungeon-wizard]").count(), 0)
            self.assertEqual(errors, [])
        finally:
            _close_ctx(ctx)

    def _largura_do_nome_do_item(self, largura, envoltorio=False):
        ctx, page, errors, _ = _new_isolated_page(self.browser, self.base_url, viewport={"width": largura, "height": 900})
        try:
            page.goto(f"{self.base_url}/#/", wait_until="domcontentloaded")
            _complete_onboarding(page, "Largura Item", errors)
            _goto_ficha(page, self.base_url)
            page.locator("label[for='sheet-tab-items']").click()
            page.locator("#dungeon-item-label").wait_for(state="visible")
            if envoltorio:
                page.evaluate(_COM_ENVOLTORIO)
            medidas = page.evaluate(
                "() => { const f = document.getElementById('dungeon-item-label').getBoundingClientRect(); const r = document.querySelector(\"[data-dungeon='add-item-form'] .dungeon-input-row\").getBoundingClientRect(); return {campo: f.width, altura: f.height, erro: (document.getElementById('dungeon-item-error') || {getBoundingClientRect: () => ({width: null})}).getBoundingClientRect().width, linha: r.width, armadura: (document.getElementById('dungeon-item-armor-kind') || {getBoundingClientRect: () => ({width: null})}).getBoundingClientRect().width, estoura: r.scrollWidth > r.clientWidth + 1, pagina: document.documentElement.scrollWidth > innerWidth, rem: parseFloat(getComputedStyle(document.documentElement).fontSize)}; }"
            )
            self.assertEqual(errors, [])
            return medidas
        finally:
            _close_ctx(ctx)

    def test_22_nome_do_item_tem_largura_minima_em_1280_e_1024(self):
        for largura, envoltorio in [(1280, False), (1024, False), (1280, True), (1024, True)]:
            medidas = self._largura_do_nome_do_item(largura, envoltorio)
            self.assertGreaterEqual(medidas["campo"], 14 * medidas["rem"], f"a {largura} px (envoltório: {envoltorio}) o campo do nome do item tem 14 rem no mínimo ({medidas})")
            if envoltorio:
                self.assertAlmostEqual(medidas["erro"], medidas["campo"], delta=1, msg=f"o erro preenche a largura do campo, sem quebrar uma palavra por linha ({medidas})")
                self.assertLessEqual(medidas["altura"], 60, f"o campo não vira uma coluna alta ({medidas})")
            self.assertIsNotNone(medidas["armadura"], "a ficha de teste tem o seletor de armadura")
            self.assertGreaterEqual(medidas["armadura"], 9 * medidas["rem"], f"a {largura} px o seletor de armadura também não encolhe ({medidas})")
            self.assertFalse(medidas["estoura"], f"a {largura} px a linha do novo item não passa da própria largura ({medidas})")
            self.assertFalse(medidas["pagina"], f"a {largura} px a página não ganha rolagem lateral ({medidas})")

    def test_23_nome_do_item_ocupa_a_linha_toda_em_390(self):
        for envoltorio in (False, True):
            medidas = self._largura_do_nome_do_item(390, envoltorio)
            self.assertGreaterEqual(medidas["campo"], medidas["linha"] - 1, f"no celular a linha é uma coluna e o campo a preenche (envoltório: {envoltorio}, {medidas})")
            self.assertLessEqual(medidas["altura"], 60, f"e o campo não vira uma coluna alta ({medidas})")
