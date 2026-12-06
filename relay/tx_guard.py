"""Proteção da busca de transações nos gateways (`GET /tx/<id>` que erra o cache em disco).

Cada busca externa segura uma thread do relay por até alguns segundos por gateway. Três freios
impedem que um cliente use isso para esgotar as vagas de conexão:

- cache negativo: id que nenhum gateway entregou é lembrado por `NEGATIVE_TTL_SECONDS` e
  responde 404 sem nova busca;
- teto de buscas simultâneas (`MAX_CONCURRENT_FETCHES`): sem vaga, o relay responde 503;
- limite por IP (`tx_fetch`, em `rate_limit.py`), cobrado só quando a busca externa vai sair.

Acerto no cache em disco não passa por aqui.
"""

import threading
import time
from collections import OrderedDict

NEGATIVE_TTL_SECONDS = 60.0  # quanto tempo um id sem resposta nos gateways fica como ausente
MAX_NEGATIVE_ENTRIES = 1024  # ids ausentes guardados ao mesmo tempo (o mais antigo sai primeiro)
MAX_CONCURRENT_FETCHES = 8  # buscas externas ao mesmo tempo, somando todos os clientes


class TxFetchGuard:
    """Cache negativo com prazo e teto, mais o semáforo de buscas simultâneas."""

    def __init__(
        self,
        clock=time.monotonic,
        negative_ttl=NEGATIVE_TTL_SECONDS,
        max_negative=MAX_NEGATIVE_ENTRIES,
        max_concurrent=MAX_CONCURRENT_FETCHES,
    ):
        """Cria o guarda com o relógio, o prazo, o teto do cache negativo e o de buscas."""
        self._clock = clock
        self._ttl = negative_ttl
        self._max_negative = max_negative
        self._missing = OrderedDict()  # tx_id -> instante em que a lembrança expira
        self._lock = threading.Lock()
        self._slots = threading.BoundedSemaphore(max_concurrent)

    def known_missing(self, tx_id):
        """True se o id foi dado como ausente nos gateways e a lembrança ainda vale."""
        with self._lock:
            expires = self._missing.get(tx_id)
            if expires is None:
                return False
            if self._clock() >= expires:
                del self._missing[tx_id]
                return False
            return True

    def remember_missing(self, tx_id):
        """Lembra que nenhum gateway entregou o id, pelo prazo; renova se já estava."""
        with self._lock:
            self._missing.pop(tx_id, None)
            self._missing[tx_id] = self._clock() + self._ttl
            while len(self._missing) > self._max_negative:
                self._missing.popitem(last=False)

    def negative_size(self):
        """Quantos ids ausentes estão guardados."""
        with self._lock:
            return len(self._missing)

    def try_acquire(self):
        """Pega uma vaga de busca externa sem esperar; False se todas estão em uso."""
        return self._slots.acquire(blocking=False)

    def release(self):
        """Devolve a vaga tomada por `try_acquire`."""
        self._slots.release()


GUARD = TxFetchGuard()
