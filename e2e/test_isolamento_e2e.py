"""E2E Playwright — o navegador dos E2E não alcança nada fora do teste.

Os "servidores de fora" são sockets deste teste em 127.0.0.1. O nome `fora.localhost` faz o papel de nome externo: o Chromium
o resolve para o loopback sem consultar DNS, então sem a regra de `navegador.py` o pedido chegaria ao socket.
Execução: `python -m unittest e2e.test_isolamento_e2e`.
"""

import pathlib
import socket
import socketserver
import sys
import threading
import unittest

_E2E_DIR = pathlib.Path(__file__).resolve().parent
if str(_E2E_DIR) not in sys.path:
    sys.path.insert(0, str(_E2E_DIR))

from navegador import SINALIZACAO_VAZIA
from test_vox_e2e import PlaywrightE2EHarness

_TENTA_JS = """async (alvo) => {
  await fetch(`http://${alvo}/`, { mode: 'no-cors' }).catch(() => {});
  await new Promise((pronto) => { const ws = new WebSocket(`ws://${alvo}/`); ws.onopen = ws.onerror = pronto; });
}"""


_STUN_JS = """async (urls) => {
  const pc = new RTCPeerConnection({ iceServers: [{ urls }] });
  pc.createDataChannel('x');
  const fim = new Promise((pronto) => { pc.onicegatheringstatechange = () => pc.iceGatheringState === 'complete' && pronto(); });
  await pc.setLocalDescription(await pc.createOffer());
  await Promise.race([fim, new Promise((r) => setTimeout(r, 1500))]);  // o socket não responde: o Chromium insistiria por segundos
  pc.close();
}"""


class _Conta(socketserver.BaseRequestHandler):
    def handle(self):
        self.server.pedidos += 1  # fecha sem responder: basta saber que a conexão chegou


def _escuta(porta=0):
    servidor = socketserver.TCPServer(("127.0.0.1", porta), _Conta)
    servidor.pedidos = 0
    threading.Thread(target=servidor.serve_forever, daemon=True).start()
    return servidor


class IsolamentoE2ETests(PlaywrightE2EHarness):
    """HTTP, WebSocket e STUN para fora não saem, e o app recebe a sinalização vazia."""

    def setUp(self):
        # Página em branco e com service worker permitido: o que barra aqui é o navegador, não o `ctx.route` nem a CSP.
        self.ctx = self.browser.new_context()
        self.page = self.ctx.new_page()
        self.addCleanup(self.ctx.close)

    def _tenta(self, porta, host):
        servidor = _escuta(porta)
        try:
            self.page.goto("about:blank")
            self.page.evaluate(_TENTA_JS, f"{host}:{servidor.server_address[1]}")
            return servidor.pedidos
        finally:
            servidor.shutdown()
            servidor.server_close()

    def test_01_nome_de_fora_nao_resolve(self):
        self.assertGreaterEqual(self._tenta(0, "127.0.0.1"), 2, "controle: o loopback do teste recebe HTTP e WebSocket")
        self.assertEqual(self._tenta(0, "fora.localhost"), 0, "um nome que não é 127.0.0.1 não pode sair do navegador")

    def test_02_no_da_vox_na_maquina_nao_recebe_nada(self):
        for porta in (3920, 3921):
            with self.subTest(porta=porta):
                try:
                    self.assertEqual(self._tenta(porta, "127.0.0.1"), 0, "a porta do nó local fica barrada")
                except OSError as erro:
                    self.skipTest(f"NOT RUN: porta {porta} em uso nesta máquina ({erro})")

    def _tenta_stun(self, host):
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as udp:
            udp.bind(("127.0.0.1", 0))
            udp.settimeout(0.5)
            self.page.goto("about:blank")
            self.page.evaluate(_STUN_JS, f"stun:{host}:{udp.getsockname()[1]}")
            try:
                return len(udp.recv(2048))
            except TimeoutError:
                return 0

    def test_04_stun_de_fora_nao_recebe_pacote(self):
        self.assertGreater(self._tenta_stun("127.0.0.1"), 0, "controle: o STUN do teste recebe o pedido")
        self.assertEqual(self._tenta_stun("fora.localhost"), 0, "o app tem um STUN público embutido: o nome não pode resolver")

    def test_03_servidor_do_teste_entrega_sinalizacao_vazia(self):
        resposta = self.ctx.request.get(f"{self.base_url}/config/signaling.json")
        self.assertEqual(resposta.json(), SINALIZACAO_VAZIA)
        self.assertIs(resposta.json()["nostrSignaling"]["enabled"], False, "lista vazia não desliga o Nostr")


if __name__ == "__main__":
    unittest.main()
