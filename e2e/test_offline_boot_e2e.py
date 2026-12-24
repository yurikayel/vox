"""E2E Playwright — o app abre sem rede, de verdade (F95).

Sobe o servidor estático de `client/`, deixa o Service Worker instalar e popular o precache, DERRUBA o servidor (fecha o
socket de escuta e todas as conexões abertas, não só "modo offline" do navegador) e recarrega a página. O `SHELL_ASSETS`
tem de bastar para o boot: sem `pageerror`, sem arquivo do shell que falhou, e com o `#app-root` desenhado. Um módulo
estático fora do precache aborta a avaliação de `app.js` inteira e o `#app-root` fica vazio.
Também abre, ainda sem servidor, as telas da lista offline (backup, guardiões, voltar, frase, status, perfil, carteira, votação); as telas sob demanda (Voxpédia,
ajuda/teste) mostram o aviso com "Tentar de novo", nunca a página vazia.
Também reabre a mesa (`#/dungeon`) sem servidor, por recarga e por navegação (módulos de `js/dungeon/` e folhas `sv-*.css`).
Execução: `python -m unittest e2e.test_offline_boot_e2e`.
"""

import functools
import pathlib
import socket
import sys
import threading
import time
import unittest

_E2E_DIR = pathlib.Path(__file__).resolve().parent
if str(_E2E_DIR) not in sys.path:
    sys.path.insert(0, str(_E2E_DIR))

from playwright.sync_api import sync_playwright

import test_vox_e2e as base
from navegador import abrir_navegador

# Telas que abrem sem rede (`OFFLINE_LAZY_ROOTS`) e telas que ficam sob demanda (precisam de rede na 1ª vez).
_TELAS_OFFLINE = ["#/backup", "#/guardioes", "#/voltar", "#/frase", "#/status", "#/perfil", "#/wallet", "#/vote"]
_TELAS_SOB_DEMANDA = ["#/voxpedia", "#/ajuda/teste"]


class _ServidorRastreado(base._QuietServer):
    """Servidor que guarda os sockets das conexões, para fechá-los todos ao derrubar (HTTP/1.1 mantém conexão aberta)."""

    def __init__(self, *args, **kwargs):
        self.conexoes = []
        super().__init__(*args, **kwargs)

    def get_request(self):
        sock, addr = super().get_request()
        self.conexoes.append(sock)
        return sock, addr

    def derruba(self):
        """Para de aceitar, fecha a escuta e corta as conexões abertas: a porta passa a recusar tudo."""
        self.shutdown()
        self.server_close()
        for sock in self.conexoes:
            try:
                sock.shutdown(socket.SHUT_RDWR)
            except OSError:
                pass
            sock.close()


class _SemCache(base._QuietHandler):
    """Sem `Cache-Control` o Chromium serve módulos do cache HTTP por frescor heurístico e esconde o buraco do precache."""

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()


def _sobe_servidor():
    handler = functools.partial(_SemCache, directory=str(base.CLIENT_DIR))
    httpd = _ServidorRastreado(("127.0.0.1", 0), handler)
    httpd.daemon_threads = True
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd, f"http://127.0.0.1:{httpd.server_address[1]}"


class BootOfflineE2ETests(unittest.TestCase):
    """O shell abre e as telas essenciais navegam com o servidor desligado."""

    def setUp(self):
        self.httpd, self.url = _sobe_servidor()
        self.pw = sync_playwright().start()
        self.browser = abrir_navegador(self.pw)
        self.ctx = self.browser.new_context(viewport={"width": 1280, "height": 840})
        self.page = self.ctx.new_page()
        self.erros, self.falhas = [], []
        self.page.on("pageerror", lambda e: self.erros.append(str(e)))
        self.page.on("requestfailed", lambda r: self.falhas.append(r.url))

    def tearDown(self):
        try:
            self.ctx.close()
            self.browser.close()
        finally:
            self.pw.stop()
            self.httpd.derruba()

    def _espera_texto(self, timeout=15.0):
        """Espera o `#app-root` ter texto, olhando de fora (a CSP da página barra `wait_for_function` com texto)."""
        limite = time.time() + timeout
        while time.time() < limite:
            if self.page.evaluate("document.getElementById('app-root').innerText.trim().length") > 0:
                return
            self.page.wait_for_timeout(200)

    def _deixa_so_o_precache(self):
        """Tira do cache do SW tudo o que não está no `SHELL_ASSETS`: o que o SW cacheou ao servir a página (cache em
        execução) não conta, porque quem atualiza o app vai offline logo depois de o SW novo instalar, antes de abrir telas."""
        restante = self.page.evaluate(
            """async () => {
              const src = await (await fetch('/sw.js', { cache: 'no-store' })).text();
              const lista = src.match(/const SHELL_ASSETS = \[([\s\S]*?)\];/)[1];
              const permitidos = new Set([...lista.matchAll(/["'](\.\/[^"']*)["']/g)].map((m) => new URL(m[1], location.origin + '/').pathname));
              const nomes = (await caches.keys()).filter((k) => k.startsWith('vox-pwa-'));
              let apagados = 0;
              for (const nome of nomes) {
                const cache = await caches.open(nome);
                for (const req of await cache.keys()) {
                  if (!permitidos.has(new URL(req.url).pathname)) { await cache.delete(req); apagados += 1; }
                }
              }
              return { permitidos: permitidos.size, apagados };
            }"""
        )
        self.assertGreater(restante["permitidos"], 100, "o SHELL_ASSETS foi lido do sw.js")

    def _instala_e_derruba(self):
        """Carrega online, espera o SW instalar (precache completo) e controlar a página, e derruba o servidor."""
        self.page.goto(f"{self.url}/", wait_until="load")
        self.page.evaluate("navigator.serviceWorker.ready.then(() => true)")
        if not self.page.evaluate("Boolean(navigator.serviceWorker.controller)"):
            self.page.reload(wait_until="load")
        self.page.wait_for_function("Boolean(navigator.serviceWorker.controller)", timeout=15000)
        self._deixa_so_o_precache()
        self.httpd.derruba()
        # Sem isto, no Windows uma requisição ao servidor derrubado leva ~2 min para falhar; offline ela falha na hora.
        self.ctx.set_offline(True)
        self.erros.clear()
        self.falhas.clear()

    def test_70_recarregar_sem_servidor_desenha_o_app(self):
        self._instala_e_derruba()
        self.page.reload(wait_until="load")
        self.page.wait_for_timeout(2500)
        self.assertEqual(self.erros, [], "o boot offline não lança erro (um módulo ausente do precache aborta app.js)")
        # `/config/*.json` é só rede por desenho (flags, sinalização), e o retrato da frase do dia (`/images/autores/`)
        # fica fora do precache e cai no monograma: falhar offline é o esperado nos dois.
        do_shell = [u for u in self.falhas if u.startswith(self.url) and "/config/" not in u and "/images/autores/" not in u]
        self.assertEqual(do_shell, [], "nenhum arquivo do próprio shell falhou ao carregar")
        desenhado = self.page.evaluate("document.getElementById('app-root').innerText.trim().length")
        self.assertGreater(desenhado, 0, "o #app-root foi desenhado: a página não ficou vazia sem a rede")

    def _titulos(self, telas):
        """Primeiro título (h1/h2) de cada tela, navegando pela rota."""
        titulos = {}
        for tela in telas:
            self.page.evaluate("(h) => { location.hash = h; }", tela)
            self.page.wait_for_timeout(1500)
            titulos[tela] = self.page.evaluate("(document.querySelector('#app-root h1, #app-root h2') || {}).innerText || ''").strip()
        return titulos

    def _espera_aviso(self, timeout=15.0):
        """Espera o aviso com "Tentar de novo" aparecer no miolo da tela (a falha do `import()` sem servidor não é imediata)."""
        limite = time.time() + timeout
        while time.time() < limite:
            if self.page.evaluate("Boolean(document.querySelector('#app-main [data-lazy-retry]'))"):
                return
            self.page.wait_for_timeout(250)

    def _recarrega_offline(self):
        """Instala o SW, derruba o servidor e recarrega: devolve a página no boot offline."""
        self._instala_e_derruba()
        self.page.reload(wait_until="load")
        self._espera_texto()
        self.page.wait_for_timeout(1500)
        self.erros.clear()

    def test_71_telas_offline_abrem_sem_servidor(self):
        """Backup, guardiões, voltar, frase, status, perfil, carteira e votação fazem parte do que abre sem rede (`OFFLINE_LAZY_ROOTS`): mesmo título que com a rede."""
        self.page.goto(f"{self.url}/", wait_until="load")
        self._espera_texto()
        online = self._titulos(_TELAS_OFFLINE)
        for tela, titulo in online.items():
            self.assertTrue(titulo, f"{tela}: tem título com a rede (referência da comparação)")
        self._recarrega_offline()
        offline = self._titulos(_TELAS_OFFLINE)
        self.assertEqual(self.erros, [], "telas offline: sem erro de página")
        self.assertEqual(offline, online, "cada tela da lista offline abre sem servidor com o mesmo título que tem com a rede")

    def test_72_telas_sob_demanda_avisam_em_vez_de_ficar_vazias(self):
        """Voxpédia e ajuda/teste ficam sob demanda: sem rede na 1ª vez, o certo é o aviso com "Tentar de novo", nunca a
        página vazia. A falha do `import()` pode levar alguns segundos, por isso o aviso é esperado, não lido de imediato."""
        self.page.goto(f"{self.url}/", wait_until="load")
        self._espera_texto()
        self._recarrega_offline()
        for tela in _TELAS_SOB_DEMANDA:
            self.page.evaluate("(h) => { location.hash = h; }", tela)
            self._espera_aviso()
            texto = self.page.evaluate("document.getElementById('app-root').innerText.trim().length")
            self.assertGreater(texto, 0, f"{tela}: a página não ficou vazia sem a rede")
            aviso = self.page.evaluate("Boolean(document.querySelector('#app-main [data-lazy-retry]'))")
            self.assertTrue(aviso, f"{tela}: sem rede mostra o aviso com o botão \"Tentar de novo\"")

    def _espera_mesa(self, timeout=15.0):
        """Espera a mesa desenhada (barra de navegação da Dungeon): ela vem de `screens-labs.js` e dos módulos de `js/dungeon/`."""
        limite = time.time() + timeout
        while time.time() < limite:
            if self.page.evaluate("Boolean(document.querySelector('#app-root .dungeon-topnav, #app-root [data-dungeon]'))"):
                return True
            self.page.wait_for_timeout(250)
        return False

    def _folhas_da_mesa(self):
        """Folhas de estilo da mesa linkadas e de fato carregadas (com regras), olhando de fora da página."""
        return self.page.evaluate(
            """() => [...document.querySelectorAll('link[rel=stylesheet]')]
              .filter((l) => /dungeon-layout|sv-(camp|ficha|rolagens|primeira-mesa|mesa-)/.test(l.href))
              .map((l) => ({ href: l.getAttribute('href'), regras: (() => { try { return l.sheet.cssRules.length; } catch (e) { return -1; } })() }))"""
        )

    def test_73_mesa_reabre_sem_servidor_apos_recarga(self):
        """A mesa (`#/dungeon`) reabre depois de recarregar sem rede: módulos de `js/dungeon/` e folhas `sv-*.css` vêm do
        precache. Sem eles no `SHELL_ASSETS` o `import()` da rota falha e a tela fica no aviso, sem a mesa."""
        self.page.goto(f"{self.url}/#/dungeon", wait_until="load")
        self._espera_texto()
        self.assertTrue(self._espera_mesa(), "com a rede a mesa desenha (referência da comparação)")
        self._instala_e_derruba()
        self.page.evaluate("() => { history.replaceState(null, '', '/#/dungeon'); }")  # o `goto("/")` da instalação apagou o hash
        self.page.reload(wait_until="load")
        self.assertTrue(self._espera_mesa(), "sem servidor, recarregada em #/dungeon, a mesa desenha")
        self.page.wait_for_timeout(1500)
        self.assertEqual(self.erros, [], "mesa offline: sem erro de página")
        # Só JS e CSS: as fotos de `images/welcome/` são da tela de boas-vindas (`render/welcome-pact.js`), não da mesa.
        do_shell = [u for u in self.falhas if u.startswith(self.url) and ("/js/" in u or "/css/" in u)]
        self.assertEqual(do_shell, [], "mesa offline: nenhum módulo nem folha de estilo falhou ao carregar")
        folhas = self._folhas_da_mesa()
        self.assertGreaterEqual(len(folhas), 8, "as folhas da mesa foram linkadas")
        self.assertEqual([f["href"] for f in folhas if f["regras"] <= 0], [], "toda folha da mesa carregou com regras, sem rede")
        self.assertEqual(self.page.evaluate("Boolean(document.querySelector('#app-main [data-lazy-retry]'))"), False, "sem aviso de falha de carregamento")

    def test_74_mesa_abre_por_navegacao_sem_servidor(self):
        """Com o app já aberto no feed e a rede caída, ir para `#/dungeon` abre a mesa (o `import()` da rota vem do precache)."""
        self.page.goto(f"{self.url}/", wait_until="load")
        self._espera_texto()
        self._recarrega_offline()
        self.page.evaluate("() => { location.hash = '#/dungeon'; }")
        self.assertTrue(self._espera_mesa(), "a mesa abre pela navegação, sem servidor")
        self.assertEqual(self.erros, [], "navegação offline até a mesa: sem erro de página")


if __name__ == "__main__":
    unittest.main()
