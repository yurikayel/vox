"""E2E Playwright — alvos de toque de 44px no celular (390x844) nas telas gerais: Início, Mensagens, Rede, Backup e Perfil.

Mede botões, campos de texto, resumos e links do rodapé; ignora campos ocultos só para leitor de tela e caixas de marcar
(o rótulo delas é o alvo). Servidor estático local, sem tráfego externo. Execução: `python -m unittest e2e.test_ui_alvos_44_e2e`.
"""

import pathlib
import sys

_E2E_DIR = pathlib.Path(__file__).resolve().parent
if str(_E2E_DIR) not in sys.path:
    sys.path.insert(0, str(_E2E_DIR))

from test_vox_e2e import PlaywrightE2EHarness, _close_ctx, _complete_onboarding, _new_isolated_page

_ROTAS = ["#/", "#/dm", "#/settings/network", "#/backup", "#/perfil"]
_PEQUENOS = """() => [...document.querySelectorAll('button, a.btn, a.profile-grid-btn, .app-footer a, summary, input[type=text], input[type=password], input[type=number], input[type=search], input:not([type])')]
  .filter((e) => e.checkVisibility() && !e.classList.contains('sr-only') && !e.closest('.sr-only'))
  .map((e) => ({e, r: e.getBoundingClientRect()}))
  .filter((x) => x.r.width > 1 && x.r.height < 43.5)
  .map((x) => `${x.e.tagName.toLowerCase()}#${x.e.id} ${Math.round(x.r.width)}x${Math.round(x.r.height)} ${(x.e.innerText || '').trim().slice(0, 20)}`)"""


class UiAlvos44E2ETests(PlaywrightE2EHarness):
    """Nenhum controle medido fica abaixo de 44px de altura em 390px."""

    def test_01_celular_390_sem_alvo_menor_que_44(self):
        ctx, page, _errors, _ = _new_isolated_page(self.browser, self.base_url, viewport={"width": 390, "height": 844})
        try:
            page.goto(f"{self.base_url}/#/", wait_until="domcontentloaded")
            _complete_onboarding(page, "Alvos UI")
            falhas = {}
            for rota in _ROTAS:
                page.goto(f"{self.base_url}/{rota}", wait_until="domcontentloaded")
                page.wait_for_timeout(700)
                achados = page.evaluate(_PEQUENOS)
                if achados:
                    falhas[rota] = achados
            self.assertEqual(falhas, {})
        finally:
            _close_ctx(ctx)
