"""E2E Playwright — na conversa de DM no celular a faixa "Esta conta só existe neste navegador" não cobre o botão Enviar.

Mede a 320x640 e a 375x820, com conta local recém-criada: abre a conversa, DIGITA no campo (o teclado e o foco mexem no
layout) e confere que o centro do botão Enviar e do campo pertencem a eles, e não à faixa. Servidor estático local, sem
tráfego externo (docs/TESTES.md §3.1.0). Execução: `python -m unittest e2e.test_conversa_enviar_livre_e2e`.
"""

import pathlib
import sys

_E2E_DIR = pathlib.Path(__file__).resolve().parent
if str(_E2E_DIR) not in sys.path:
    sys.path.insert(0, str(_E2E_DIR))

from test_vox_e2e import PlaywrightE2EHarness, _close_ctx, _complete_onboarding, _goto_ready, _new_isolated_page

_PAR = "vx_0000000000000000000000000000000000000000"

# Quem está no centro de cada controle: o próprio controle (ou filho) ou a faixa por cima.
_QUEM_COBRE = """() => {
  const quem = (sel) => {
    const el = document.querySelector(sel);
    const r = el.getBoundingClientRect();
    const topo = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return { alvo: sel, naFaixa: Boolean(topo && topo.closest('#accountExitBanner')), dentro: Boolean(topo && el.contains(topo)),
      bottom: Math.round(r.bottom), faixaTop: Math.round(document.querySelector('#accountExitBanner').getBoundingClientRect().top) };
  };
  return [quem('#btn-send-dm'), quem('#dm-message-input')];
}"""


class ConversaEnviarLivreE2ETests(PlaywrightE2EHarness):
    """O botão Enviar e o campo ficam livres da faixa de conta local, antes e depois de digitar."""

    def _medir(self, largura, altura):
        ctx, page, errors, _ = _new_isolated_page(self.browser, self.base_url, viewport={"width": largura, "height": altura})
        try:
            _goto_ready(page, f"{self.base_url}/#/")
            _complete_onboarding(page, "Conversa Livre", errors)
            page.locator("#accountExitBanner").wait_for(state="visible", timeout=15000)
            page.goto(f"{self.base_url}/#/dm/{_PAR}", wait_until="domcontentloaded")
            campo = page.locator("#dm-message-input")
            campo.wait_for(state="visible", timeout=15000)
            campo.focus()  # o clique real é barrado pela própria faixa; focar e digitar mexe no layout do mesmo jeito
            page.keyboard.type("oi, tudo bem por aí?")
            page.wait_for_timeout(300)
            # Avisos passageiros (par sem chave, rede) podem chegar a qualquer momento e ficar por cima do campo: some com eles, que o assunto aqui é a faixa.
            page.add_style_tag(content=".vox-toast{display:none !important}")
            page.wait_for_timeout(300)
            return page.evaluate(_QUEM_COBRE)
        finally:
            _close_ctx(ctx)

    def _confere(self, largura, altura):
        for item in self._medir(largura, altura):
            self.assertFalse(item["naFaixa"], f"{largura}x{altura}: o centro de {item['alvo']} cai na faixa: {item}")
            self.assertTrue(item["dentro"], f"{largura}x{altura}: {item['alvo']} não é o que está no centro dele: {item}")

    def test_50_320x640_enviar_e_campo_livres_depois_de_digitar(self):
        self._confere(320, 640)

    def test_51_375x820_enviar_e_campo_livres_depois_de_digitar(self):
        self._confere(375, 820)


if __name__ == "__main__":
    import unittest

    unittest.main()
