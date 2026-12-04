"""Corte da gênese no servidor: a memória central recusa o que o cliente não aceita.

Os aparelhos (v7.82+) apagam e recusam contas de teste e posts anteriores à gênese.
O servidor aplica a mesma regra na entrada e ao carregar o estado do disco.

- Cartão de perfil: recusado se a chave está na lista de contas de teste.
  A data do cartão não serve: cada aparelho regrava `updatedAt` ao receber.
- Post: recusado se o autor está na lista ou se a data de criação (`ts`, `timestamp`
  ou `createdAt`) é anterior à gênese. Sem data de criação, fica (regra de
  `isBeforeGenesisMs` no cliente).

A lista e data vêm de `relay/genesis_data.py` (de `scripts/gen-genesis-guard.mjs`).
"""

from __future__ import annotations

from typing import Any, Dict

from relay.genesis_data import GENESIS_MS, TEST_ROUTE_IDS

_CREATED_FIELDS = ("ts", "timestamp", "createdAt")

# Maior data aceita, em ms: o maior inteiro exato de um número JS (2**53, ano ~287000).
# O que passa disso (inteiro gigante, `1e400`/`Infinity`, NaN) não é relógio de ninguém e
# vale como "sem data". Comparar com este teto não converte o inteiro para float,
# então um inteiro de 400 dígitos não levanta `OverflowError`.
MAX_TIMESTAMP_MS = 2**53


def is_test_route_id(route_id: Any) -> bool:
    """Diz se a chave `vx_…` é de uma conta de teste anterior à rede viva."""
    return isinstance(route_id, str) and route_id.strip() in TEST_ROUTE_IDS


def positive_ms(val: Any) -> int:
    """Converte `val` em ms inteiros; 0 se não for número positivo até `MAX_TIMESTAMP_MS`."""
    if isinstance(val, bool) or not isinstance(val, (int, float)):
        return 0
    return int(val) if 0 < val <= MAX_TIMESTAMP_MS else 0


def _created_ms(item: Dict[str, Any]) -> int:
    """Devolve o primeiro campo de criação do item como milissegundos válidos, ou 0."""
    for field in _CREATED_FIELDS:
        ms = positive_ms(item.get(field))
        if ms:
            return ms
    return 0


def is_before_genesis_ms(ms: int) -> bool:
    """Timestamp em ms anterior à gênese. Zero (sem data) não conta como antigo."""
    return 0 < ms < GENESIS_MS


def refuses_post(item: Dict[str, Any]) -> bool:
    """Post de conta de teste ou criado antes da gênese."""
    author = item.get("author") or item.get("owner") or ""
    return is_test_route_id(author) or is_before_genesis_ms(_created_ms(item))


def refuses_profile(route_id: Any) -> bool:
    """Cartão de perfil de conta de teste."""
    return is_test_route_id(route_id)


def prune_state(state: Dict[str, Any]) -> int:
    """Tira do estado carregado os posts e cartões que a regra recusa.

    Args:
        state: Estado normalizado da memória central (dicionários `posts` e `profiles`).

    Returns:
        Quantos itens saíram.
    """
    removed = 0
    posts = state.get("posts")
    if isinstance(posts, dict):
        drop = [k for k, p in posts.items() if isinstance(p, dict) and refuses_post(p)]
        for key in drop:
            del posts[key]
        removed += len(drop)
    profiles = state.get("profiles")
    if isinstance(profiles, dict):
        drop = [k for k in profiles if refuses_profile(k)]
        for key in drop:
            del profiles[key]
        removed += len(drop)
    return removed
