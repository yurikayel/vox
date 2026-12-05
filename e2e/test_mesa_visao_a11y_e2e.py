"""E2E Playwright — o botão "Visão: Jogador/Mestre" da Mesa diz a ação, não um estado de marcação (WCAG 4.1.2).

O texto do botão já nomeia a visão atual; com `aria-pressed` o leitor de tela anunciava "Visão: Jogador, não pressionado",
o que lê como o contrário do que a tela mostra. Agora o botão não tem `aria-pressed` e o nome acessível termina dizendo o que
o toque faz. Servidor estático local, sem tráfego externo. Execução: `python -m unittest e2e.test_mesa_visao_a11y_e2e`.
"""

import pathlib
import sys

_E2E_DIR = pathlib.Path(__file__).resolve().parent
if str(_E2E_DIR) not in sys.path:
    sys.path.insert(0, str(_E2E_DIR))

from test_mesa_ttrpg_e2e import _goto_mesa, _onboard_and_campaign, _set_viewer
from test_vox_e2e import PlaywrightE2EHarness, _close_ctx, _new_isolated_page

_BOTAO = "button[data-dungeon='toggle-viewer-role']"


class MesaVisaoA11yE2ETests(PlaywrightE2EHarness):
    """Botão de troca de visão da Mesa."""

    def test_01_botao_de_visao_nao_usa_aria_pressed_e_diz_a_acao(self):
        ctx, page, _errors, _ = _new_isolated_page(self.browser, self.base_url, viewport={"width": 390, "height": 844})
        try:
            table_id = _onboard_and_campaign(page, self.base_url, "Visao A11y")
            _goto_mesa(page, self.base_url, table_id)
            botao = page.locator(_BOTAO)
            for visao, outra in (("Jogador", "Mestre"), ("Mestre", "Jogador")):
                _set_viewer(page, visao)
                self.assertIsNone(botao.get_attribute("aria-pressed"))
                self.assertIn(f"Visão: {visao}", botao.get_attribute("aria-label"))
                self.assertIn(f"trocar para {outra}", botao.get_attribute("aria-label"))
        finally:
            _close_ctx(ctx)


if __name__ == "__main__":
    import unittest

    unittest.main()
