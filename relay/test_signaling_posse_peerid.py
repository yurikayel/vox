#!/usr/bin/env python3
"""Sinalização: um `peerId` ativo não é tomado sem prova de posse, e o `peer-joined` não repassa identidade alheia.

Mesmo contrato do relay em Rust (`rust/vox-node/tests/posse_peer_id.rs`) e do relay de borda
(`tests/relay-deno-registro-conexao-viva.test.js`).
"""

import unittest

from relay.signaling import PeerRegistry, WebSocketHandler, registry

PUB_DONO = {"kty": "EC", "crv": "P-256", "x": "dono", "y": "dono"}
PUB_ALHEIA = {"kty": "EC", "crv": "P-256", "x": "alheia", "y": "alheia"}


class Handler:
    """Conexão falsa que só guarda o que receberia."""

    def __init__(self):
        self.messages = []

    def send_json(self, msg):
        self.messages.append(msg)


def conexao():
    """Manipulador real de sinalização, sem socket: só o envio é capturado."""
    h = WebSocketHandler.__new__(WebSocketHandler)
    h.peer_id = None
    h.closed = False
    h.sent = []
    h.send_json = h.sent.append
    return h


class TestPosseDoPeerId(unittest.TestCase):
    def setUp(self):
        self.registry = PeerRegistry()
        self.dono = Handler()
        self.registry.register("alvo", self.dono, address="vx_a", dm_pub=PUB_DONO)
        self.token = self.registry.token_for("alvo")

    def test_outra_conexao_nao_sobrescreve_peer_ativo(self):
        intruso = Handler()
        self.assertIsNone(self.registry.register("alvo", intruso, address="vx_x", dm_pub=PUB_ALHEIA))
        self.assertIs(self.registry.get("alvo"), self.dono)

    def test_token_errado_nao_vale(self):
        self.assertIsNone(self.registry.register("alvo", Handler(), resume_token="chute"))
        self.assertIs(self.registry.get("alvo"), self.dono)

    def test_dono_retoma_com_o_token(self):
        novo = Handler()
        self.assertIsNotNone(self.registry.register("alvo", novo, address="vx_a", dm_pub=PUB_DONO, resume_token=self.token))
        self.assertIs(self.registry.get("alvo"), novo)
        self.assertNotEqual(self.registry.token_for("alvo"), self.token, "o token roda a cada registro")

    def test_token_nao_ascii_e_recusado_sem_excecao(self):
        self.assertIsNone(self.registry.register("alvo", Handler(), resume_token="chave-ção"))
        self.assertIs(self.registry.get("alvo"), self.dono)

    def test_token_antigo_nao_vale_depois_da_retomada(self):
        self.registry.register("alvo", Handler(), resume_token=self.token)
        self.assertIsNone(self.registry.register("alvo", Handler(), resume_token=self.token))

    def test_peer_que_saiu_pode_ser_registrado_por_outro(self):
        self.registry.unregister("alvo", self.dono)
        self.assertIsNotNone(self.registry.register("alvo", Handler()))

    def test_mesma_conexao_pode_registrar_de_novo(self):
        self.assertIsNotNone(self.registry.register("alvo", self.dono, address="vx_a", dm_pub=PUB_DONO))


class TestPeerJoinedVerificado(unittest.TestCase):
    def setUp(self):
        self.criados = []
        self.addCleanup(self.limpar)

    def limpar(self):
        for pid, h in self.criados:
            registry.unregister(pid, handler=h)

    def entrar(self, peer_id, address="", dm_pub=None, token=None):
        h = conexao()
        h.on_register(peer_id, address, dm_pub, token)
        self.criados.append((peer_id, h))
        return h

    def test_peer_joined_nao_repassa_endereco_de_dono_vivo(self):
        dono = self.entrar("dono_pj", "vx_pj", PUB_DONO)
        self.entrar("intruso_pj", "vx_pj", PUB_ALHEIA)
        joined = [m for m in dono.sent if m.get("type") == "peer-joined"][0]
        self.assertEqual(joined["peerId"], "intruso_pj")
        self.assertEqual(joined["address"], "")
        self.assertIsNone(joined["dmPub"])

    def test_peer_joined_leva_a_identidade_aceita(self):
        dono = self.entrar("obs_pj")
        self.entrar("livre_pj", "vx_livre_pj", PUB_DONO)
        joined = [m for m in dono.sent if m.get("type") == "peer-joined"][0]
        self.assertEqual(joined["address"], "vx_livre_pj")
        self.assertEqual(joined["dmPub"], PUB_DONO)

    def test_registro_de_peer_ativo_recebe_erro_e_nao_derruba_o_dono(self):
        dono = self.entrar("ativo_pj", "vx_at", PUB_DONO)
        token = [m for m in dono.sent if m["type"] == "registered"][0]["resumeToken"]
        intruso = self.entrar("ativo_pj", "vx_at", PUB_ALHEIA)
        self.assertEqual(intruso.sent[0]["error"], "peer_id_in_use")
        self.assertIsNone(intruso.peer_id)
        self.assertIs(registry.get("ativo_pj"), dono)
        retomada = self.entrar("ativo_pj", "vx_at", PUB_DONO, token)
        self.assertEqual(retomada.sent[0]["type"], "registered")
        self.assertIs(registry.get("ativo_pj"), retomada)


if __name__ == "__main__":
    unittest.main()
