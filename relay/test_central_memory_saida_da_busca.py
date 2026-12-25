"""Sair da busca: a retirada assinada vale no servidor e nada mais velho, sem assinatura ou de app antigo a desfaz."""

import tempfile
import time
import unittest
from pathlib import Path

from relay import central_memory

ANA = "vx_autora"
DAY = 24 * 3600 * 1000


def signed(at, visible=True, route=ANA, sig=None):
    """Cartão como o aparelho assina (a assinatura aqui é só um texto: o servidor não a confere)."""
    return {
        "id": f"pc_{route}",
        "type": "profile-card",
        "routeId": route,
        "displayName": "Ana" if visible else "",
        "bio": "Mestra" if visible else "",
        "discoverable": visible,
        "editedAt": at,
        "sig": sig or f"s{at}{visible}",
    }


def entry(card, **extra):
    """Entrada que o app novo manda: a data do cartão assinado vai também no topo."""
    return {
        "routeId": card["routeId"],
        "name": card["displayName"],
        "discoverable": card["discoverable"],
        "editedAt": card["editedAt"],
        "signedCard": card,
        **extra,
    }


def old_app_entry(card, **extra):
    """Entrada que a v7.180 manda: sem data no topo, só `updatedAt`."""
    out = entry(card, updatedAt=int(time.time() * 1000), **extra)
    del out["editedAt"]
    return out


class TestSaidaDaBusca(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self._previous = central_memory.MEMORY_DIR
        central_memory.set_memory_dir(Path(self._tmp.name) / "mem")
        self.now = int(time.time() * 1000)

    def tearDown(self):
        central_memory.set_memory_dir(self._previous)
        self._tmp.cleanup()

    def send(self, item, **cursor):
        return central_memory.sync_bundle({"profiles": [item], **cursor})

    def kept(self, route=ANA):
        return central_memory.load_state()["profiles"].get(route, {}).get("signedCard")

    def test_retirada_troca_o_cartao_e_quem_chega_depois_so_ve_a_retirada(self):
        self.send(old_app_entry(signed(self.now - 5000)))
        out = signed(self.now, visible=False)
        self.send(entry(out))
        profiles = central_memory.sync_bundle({})["profiles"]
        self.assertEqual([p["signedCard"] for p in profiles], [out])

    def test_app_antigo_nao_repoe_o_cartao_nem_com_assinatura_mais_nova(self):
        out = signed(self.now, visible=False)
        self.send(entry(out))
        for card in (signed(self.now - 5000), signed(self.now + 5000)):
            self.send(old_app_entry(card))
            self.assertEqual(self.kept(), out)

    def test_sem_assinatura_nao_substitui_assinado_nem_retirada(self):
        for card in (signed(self.now), signed(self.now + 1, visible=False)):
            self.send(entry(card))
            self.send({"routeId": ANA, "name": "Ana", "editedAt": self.now + 9000})
            self.assertEqual(self.kept(), card)

    def test_assinado_substitui_o_sem_assinatura(self):
        self.send({"routeId": ANA, "name": "Ana", "editedAt": self.now + 9000})
        self.send(entry(signed(self.now)))
        self.assertEqual(self.kept(), signed(self.now))

    def test_mais_velho_nao_substitui_mais_novo_e_a_data_que_vale_e_a_assinada(self):
        new = signed(self.now)
        self.send(entry(new))
        self.send(entry(signed(self.now - 5000), editedAt=self.now + 5000))
        self.assertEqual(self.kept(), new)

    def test_data_do_topo_forjada_nao_desfaz_a_retirada(self):
        out = signed(self.now, visible=False)
        self.send(entry(out))
        self.send(entry(signed(self.now + 5000), editedAt=self.now + 6000))
        self.assertEqual(self.kept(), out)

    def test_na_mesma_data_vale_a_retirada(self):
        out = signed(self.now, visible=False)
        self.send(entry(signed(self.now)))
        self.send(entry(out))
        self.assertEqual(self.kept(), out)
        self.send(entry(signed(self.now)))
        self.assertEqual(self.kept(), out)

    def test_quem_volta_com_cartao_mais_novo_aparece_de_novo(self):
        self.send(entry(signed(self.now, visible=False)))
        back = signed(self.now + 5000)
        self.send(entry(back))
        self.assertEqual(self.kept(), back)

    def test_relogio_adiantado_consegue_sair_e_o_cartao_antigo_nao_volta(self):
        ahead = self.now + 3 * DAY
        self.send(old_app_entry(signed(ahead)))
        out = signed(ahead + 1, visible=False)
        self.send(entry(out))
        self.assertEqual(self.kept(), out)
        self.send(entry(signed(ahead)))
        self.assertEqual(self.kept(), out)

    def test_data_absurda_e_recusada(self):
        self.send(entry(signed(self.now)))
        self.send(entry(signed(self.now + 800 * DAY, visible=False)))
        self.assertEqual(self.kept(), signed(self.now))

    def store(self, item):
        """Põe a entrada direto no estado, como ficou de um servidor antigo que a aceitou."""
        central_memory.load_state()["profiles"][ANA] = item

    def test_topo_com_conta_diferente_ou_sem_conta_e_recusado(self):
        fake = signed(self.now + 100 * DAY)
        for item in (
            entry(fake, routeId="vx_outra", author=ANA),
            {k: v for k, v in entry(fake, author=ANA).items() if k != "routeId"},
            {"routeId": "vx_outra", "author": ANA, "name": "Falsa"},
        ):
            self.send(item)
            self.assertEqual(central_memory.load_state()["profiles"], {})

    def test_falsa_que_o_servidor_antigo_guardou_cede_a_assinada(self):
        ahead = signed(self.now + 100 * DAY)
        absurd = signed(self.now + 4000 * DAY)
        for fake in (
            entry(ahead, routeId="vx_outra", author=ANA),
            entry(absurd),
            entry(absurd, routeId="vx_outra", author=ANA),
        ):
            for real in (signed(self.now), signed(self.now, visible=False)):
                self.store(dict(fake))
                self.send(entry(real))
                self.assertEqual(self.kept(), real)

    def test_entrada_guardada_com_o_topo_de_outra_conta_nao_e_entregue(self):
        self.store(entry(signed(self.now), routeId="vx_outra", author=ANA))
        self.assertEqual(central_memory.sync_bundle({})["profiles"], [])

    def test_retirada_atrasada_chega_a_quem_ja_tinha_sincronizado(self):
        self.send(entry(signed(self.now - 9000)))
        reader = central_memory.sync_bundle({})
        time.sleep(0.005)
        # Assinada sem internet, antes da última leitura do outro aparelho; só chega agora.
        out = signed(self.now - 8000, visible=False)
        self.send(entry(out))
        again = central_memory.sync_bundle(
            {"clientRevision": reader["revision"], "since": reader["updatedAt"]}
        )
        self.assertEqual([p["signedCard"] for p in again["profiles"]], [out])

    def test_reenvio_da_mesma_assinatura_nao_muda_o_estado(self):
        out = signed(self.now, visible=False)
        first = self.send(entry(out))
        again = self.send(entry(out, updatedAt=1, receivedAt=1), clientRevision=first["revision"])
        self.assertTrue(again.get("upToDate"))

    def test_foto_repetida_sem_assinatura_nao_apaga_cartao_assinado(self):
        photo = "https://lh3.googleusercontent.com/a/x"
        self.send(entry(signed(self.now), avatarUrl=photo))
        self.send({"routeId": "vx_outra", "name": "Outra", "avatarUrl": photo})
        self.assertEqual(self.kept(), signed(self.now))

    def test_retirada_sobrevive_a_recarga_do_disco(self):
        out = signed(self.now, visible=False)
        central_memory.ingest_event({"type": "PROFILE_CARD", "card": entry(out)})
        central_memory.load_state(force_reload=True)
        self.assertEqual(self.kept(), out)


if __name__ == "__main__":
    unittest.main()
