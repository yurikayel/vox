#!/usr/bin/env python3
"""
Vox Relay Desktop — Servidor proxy de cache e espelho local para o ecossistema Vox.
Roda em localhost (padrão 127.0.0.1:3920) e acelera consultas para clientes locais (PWA).
Dependências: Nenhuma (usa apenas a biblioteca padrão do Python 3).
"""

import argparse
import hashlib
import hmac
import json
import logging
import os
import re
import stat
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

_LOG = logging.getLogger(__name__)

from relay import (
    blind_relay,
    central_memory,
    inbox,
    mirror_validate,
    oauth_exchange,
    p2p_seeder,
    purge_schedule,
    rate_limit,
    request_guard,
    snapshot_auth,
    tx_guard,
    vault_store,
)
from relay.safe_path import SAFE_CHARS, child_of, only_chars

DEFAULT_PORT = 3920
DEFAULT_HOST = "127.0.0.1"
# Corpo que o cliente ainda manda depois de uma resposta antecipada (413, 429...):
# o relay lê até este teto, por no máximo REJECTED_BODY_DRAIN_SECONDS, antes de fechar.
# Fechar com bytes não lidos faz o TCP mandar RST e o cliente não chega a ler o status
# (no Windows, erro 10053). Acima do teto o reset continua valendo.
REJECTED_BODY_DRAIN_MAX = 1024 * 1024
REJECTED_BODY_DRAIN_SECONDS = 2.0
DEFAULT_SOCKET_TIMEOUT = 10.0
DEFAULT_MAX_CONNECTIONS = 64
LISTEN_BACKLOG = 128


def resolve_listen_port(env=None, default=DEFAULT_PORT):
    """Lê a porta de `VOX_RELAY_PORT`; usa `default` se ausente ou inválida."""
    raw = str((env if env is not None else os.environ).get("VOX_RELAY_PORT") or "").strip()
    return int(raw) if raw.isdigit() else default


def _positive_number(raw, default, cast):
    """Converte `raw` com `cast`; usa `default` se a conversão falhar ou o valor não for positivo."""
    try:
        value = cast(str(raw or "").strip())
    except ValueError:
        return default
    return value if value > 0 else default


def resolve_socket_timeout(env=None):
    """Segundos que uma leitura ou escrita no socket pode esperar (`VOX_RELAY_SOCKET_TIMEOUT`)."""
    raw = (env if env is not None else os.environ).get("VOX_RELAY_SOCKET_TIMEOUT")
    return _positive_number(raw, DEFAULT_SOCKET_TIMEOUT, float)


def resolve_max_connections(env=None):
    """Conexões atendidas ao mesmo tempo (`VOX_RELAY_MAX_CONNECTIONS`).

    As demais são fechadas na hora.
    """
    raw = (env if env is not None else os.environ).get("VOX_RELAY_MAX_CONNECTIONS")
    return _positive_number(raw, DEFAULT_MAX_CONNECTIONS, int)


def resolve_cache_dir(env=None):
    """Resolve o diretório de cache: `VOX_RELAY_CACHE_DIR` ou `.cache` ao lado do módulo."""
    raw = str((env if env is not None else os.environ).get("VOX_RELAY_CACHE_DIR") or "").strip()
    if raw:
        return Path(raw).resolve()
    return Path(__file__).resolve().parent / ".cache"


CACHE_DIR = resolve_cache_dir()


def set_cache_dir(path):
    """Troca o diretório de cache e, sem `VOX_CENTRAL_MEMORY_DIR`, acompanha a memória central."""
    global CACHE_DIR
    CACHE_DIR = Path(path).resolve()
    if not str(os.environ.get("VOX_CENTRAL_MEMORY_DIR") or "").strip():
        central_memory.set_memory_dir(CACHE_DIR / "central_memory")
    return CACHE_DIR


UPSTREAM_GATEWAYS = [
    "https://arweave.net",
    "https://turbo-gateway.com/raw",
]

# Validação por conjunto de caracteres e tamanho, sem regex: um `$` aceitaria `\n` final
# e regex sobre texto externo é alvo de `py/polynomial-redos`.
TX_ID_LENGTH = 43
INDEX_SLUG_CHARS = SAFE_CHARS | {"."}
INDEX_PREFIX = "index_"
INDEX_SUFFIX = ".json"


def is_tx_id(text):
    """True para id Arweave: 43 caracteres entre letras ASCII, dígitos, `_` e `-`."""
    return only_chars(text, SAFE_CHARS, TX_ID_LENGTH, TX_ID_LENGTH)


def is_index_name(text):
    """True para `index_<id>.json`, com id de 1 a 128 chars em letras, dígitos, `.`, `_`, `-`."""
    return (
        text.startswith(INDEX_PREFIX)
        and text.endswith(INDEX_SUFFIX)
        and only_chars(text[len(INDEX_PREFIX) : -len(INDEX_SUFFIX)], INDEX_SLUG_CHARS)
    )


CACHE_HASH_SUFFIX = ".sha256"
INTEGRITY_FAILURES = 0
_CACHE_WRITE_LOCK = threading.RLock()


def _count_integrity_failure():
    """Soma uma falha de integridade ao contador, sob o lock de escrita."""
    global INTEGRITY_FAILURES
    with _CACHE_WRITE_LOCK:
        INTEGRITY_FAILURES += 1


def ensure_cache_dir():
    """Cria o diretório de cache e cuida dos sidecars de hash órfãos."""
    with _CACHE_WRITE_LOCK:
        CACHE_DIR.mkdir(parents=True, exist_ok=True)
        for sidecar in CACHE_DIR.glob(f"*{CACHE_HASH_SUFFIX}"):
            data_file = sidecar.with_name(sidecar.name[: -len(CACHE_HASH_SUFFIX)])
            if not data_file.is_file():
                try:
                    sidecar.unlink(missing_ok=True)
                except OSError:
                    pass


def count_cached_items():
    """Conta os itens em cache."""
    if not CACHE_DIR.exists():
        return 0
    return len(
        [
            f
            for f in CACHE_DIR.glob("*")
            if f.is_file()
            and not f.name.startswith(("index_", ".vox-"))
            and not f.name.endswith(CACHE_HASH_SUFFIX)
        ]
    )


def list_community_indexes():
    """Lista os slugs das comunidades com índice em cache, em ordem."""
    if not CACHE_DIR.exists():
        return []
    return sorted(
        f.stem.replace("index_", "", 1) for f in CACHE_DIR.glob("index_*.json") if f.is_file()
    )


def cache_dir_bytes():
    """Soma o tamanho em bytes dos arquivos do cache."""
    if not CACHE_DIR.exists():
        return 0
    total = 0
    for f in CACHE_DIR.glob("*"):
        if f.is_file():
            try:
                total += f.stat().st_size
            except OSError:
                pass
    return total


def max_cache_bytes():
    """Teto do cache em bytes (padrão 512 MB; `VOX_RELAY_MAX_CACHE_MB=0` explícito = sem teto)."""
    return purge_schedule.resolve_max_cache_bytes()


def _cache_child(name, is_valid):
    """Caminho dentro do cache, ou None se nome não serve (formato ou symlink externo)."""
    try:
        return child_of(CACHE_DIR, name, is_valid)
    except ValueError:
        return None


def cache_hash_path(cache_file):
    """Devolve o caminho do sidecar com o hash SHA-256 do arquivo de cache."""
    return cache_file.with_name(cache_file.name + CACHE_HASH_SUFFIX)


def atomic_write(path, content):
    """Grava o arquivo de forma atômica (temporário no cache e rename)."""
    temporary_path = None
    try:
        with tempfile.NamedTemporaryFile(
            dir=CACHE_DIR, prefix=".vox-", suffix=".tmp", delete=False
        ) as temporary:
            temporary.write(content)
            temporary_path = Path(temporary.name)
        os.replace(temporary_path, path)
    finally:
        if temporary_path and temporary_path.exists():
            temporary_path.unlink()


def write_cache_entry(cache_file, data):
    """Grava a entrada e o sidecar com o seu SHA-256."""
    digest = hashlib.sha256(data).hexdigest().encode("ascii")
    try:
        atomic_write(cache_file, data)
        atomic_write(cache_hash_path(cache_file), digest)
    except Exception:
        remove_cache_entry(cache_file)
        raise


def remove_cache_entry(cache_file):
    """Remove a entrada de cache e o sidecar, ignorando erros de disco."""
    for path in (cache_file, cache_hash_path(cache_file)):
        try:
            path.unlink(missing_ok=True)
        except OSError:
            pass


def _cache_file_identity(file_stat):
    """Devolve a tupla do `stat` que identifica o arquivo, para checar se ele mudou durante a leitura."""
    return (
        file_stat.st_dev,
        file_stat.st_ino,
        file_stat.st_size,
        getattr(file_stat, "st_mtime_ns", None),
    )


def _read_stable_cache_file(path):
    """Lê o arquivo sem seguir links e confere que ele não mudou durante a leitura."""
    flags = os.O_RDONLY | getattr(os, "O_BINARY", 0) | getattr(os, "O_NOFOLLOW", 0)
    before = path.lstat()
    reparse_flag = getattr(stat, "FILE_ATTRIBUTE_REPARSE_POINT", 0)
    if stat.S_ISLNK(before.st_mode) or getattr(before, "st_file_attributes", 0) & reparse_flag:
        raise OSError("cache path is a link or reparse point")
    descriptor = os.open(path, flags)
    try:
        opened = os.fstat(descriptor)
        if not stat.S_ISREG(opened.st_mode) or _cache_file_identity(before) != _cache_file_identity(
            opened
        ):
            raise OSError("cache file changed during open")
        chunks = []
        while True:
            chunk = os.read(descriptor, 1024 * 1024)
            if not chunk:
                break
            chunks.append(chunk)
        finished = os.fstat(descriptor)
        current_path = path.lstat()
        if _cache_file_identity(opened) != _cache_file_identity(finished) or _cache_file_identity(
            finished
        ) != _cache_file_identity(current_path):
            raise OSError("cache file changed during read")
        return b"".join(chunks)
    finally:
        os.close(descriptor)


def _is_allowed_cache_entry(cache_file, sidecar=False):
    """True se o caminho está dentro do cache e tem o formato de entrada (ou sidecar) permitido."""
    try:
        path = Path(cache_file)
        resolved = path.resolve()
        cache_root = CACHE_DIR.resolve()
        return (
            path.parent.absolute() == CACHE_DIR.absolute()
            and resolved.parent == cache_root
            and resolved == path.absolute()
            and (sidecar or not path.name.endswith(CACHE_HASH_SUFFIX))
            and not path.name.startswith(".vox-")
        )
    except (OSError, RuntimeError, TypeError, ValueError):
        return False


def read_verified_cache_entry(cache_file):
    """Lê a entrada e confere o SHA-256 do sidecar; devolve os bytes, ou None se faltar ou não bater."""
    try:
        cache_file = Path(cache_file)
    except (TypeError, ValueError):
        _count_integrity_failure()
        return None
    if not _is_allowed_cache_entry(cache_file):
        _count_integrity_failure()
        return None
    try:
        data = _read_stable_cache_file(cache_file)
        hash_file = cache_hash_path(cache_file)
        if not _is_allowed_cache_entry(hash_file, sidecar=True):
            raise OSError("cache sidecar path is outside the cache root")
        expected = _read_stable_cache_file(hash_file).decode("ascii")
        actual = hashlib.sha256(data).hexdigest()
        if (
            len(expected) != 64
            or re.fullmatch(r"[0-9a-f]{64}", expected) is None
            or not hmac.compare_digest(expected, actual)
        ):
            _count_integrity_failure()
            remove_cache_entry(cache_file)
            return None
        try:
            os.utime(cache_file, None)
        except FileNotFoundError:
            # TOCTOU: payload sumiu após o hash — trata como integridade.
            _count_integrity_failure()
            remove_cache_entry(cache_file)
            return None
        except OSError:
            # utime negado (permissão/lock) não é falha de integridade do conteúdo.
            pass
        return data
    except (OSError, UnicodeError, ValueError, TypeError):
        _count_integrity_failure()
        remove_cache_entry(cache_file)
        return None


def store_cache_entry_with_quota(cache_file, data):
    """Grava a entrada respeitando a cota do cache; devolve se gravou."""
    incoming_bytes = len(data) + len(hashlib.sha256(data).hexdigest())
    with _CACHE_WRITE_LOCK:
        ensure_cache_dir()
        hash_file = cache_hash_path(cache_file)
        existing_bytes = sum(
            path.stat().st_size for path in (cache_file, hash_file) if path.is_file()
        )
        additional_bytes = max(0, incoming_bytes - existing_bytes)
        evict_cache_if_needed(additional_bytes, protected_path=cache_file)
        limit = max_cache_bytes()
        if limit is not None and cache_dir_bytes() + additional_bytes > limit:
            return False
        write_cache_entry(cache_file, data)
        return True


def evict_cache_if_needed(incoming_bytes=0, protected_path=None):
    """Remove entradas antigas até caber `incoming_bytes` no teto, poupando `protected_path`."""
    with _CACHE_WRITE_LOCK:
        max_b = max_cache_bytes()
        if max_b is None or not CACHE_DIR.exists():
            return
        current_bytes = cache_dir_bytes()
        if current_bytes + incoming_bytes <= max_b:
            return
        _evict_cache_entries(
            _cache_candidates(), current_bytes, incoming_bytes, max_b, protected_path
        )


def _cache_candidates():
    """Lista as entradas do cache com tamanho e sidecar, para a eviction."""
    files = []
    for f in CACHE_DIR.glob("*"):
        if not f.is_file():
            continue
        try:
            if f.name.endswith(CACHE_HASH_SUFFIX):
                data_file = f.with_name(f.name[: -len(CACHE_HASH_SUFFIX)])
                if data_file.is_file():
                    continue
                files.append((f.stat().st_mtime, f.stat().st_size, f, None))
                continue
            hash_file = cache_hash_path(f)
            hash_size = hash_file.stat().st_size if hash_file.is_file() else 0
            files.append(
                (
                    f.stat().st_mtime,
                    f.stat().st_size + hash_size,
                    f,
                    hash_file if hash_file.is_file() else None,
                )
            )
        except OSError:
            pass
    files.sort(key=lambda x: x[0])
    return files


def _evict_cache_entries(files, current_bytes, incoming_bytes, max_bytes, protected_path=None):
    """Remove entradas, das mais antigas, até caber no teto; devolve o resultado da limpeza."""
    for _, size, f, hash_file in files:
        if current_bytes + incoming_bytes <= max_bytes:
            break
        if protected_path is not None and f == protected_path:
            continue
        try:
            f.unlink()
            if hash_file:
                hash_file.unlink(missing_ok=True)
            current_bytes -= size
        except OSError:
            pass


class _CountingReader:
    """Envolve `rfile` e conta bytes lidos com `read` (restante é drenado ao fechar)."""

    def __init__(self, raw):
        """Envolve o fluxo de leitura do pedido, contando os bytes lidos."""
        self._raw = raw
        self.consumed = 0

    def read(self, size=-1):
        """Lê do fluxo original e soma os bytes consumidos."""
        data = self._raw.read(size)
        self.consumed += len(data)
        return data

    def __getattr__(self, name):
        """Delega os demais atributos ao fluxo original."""
        return getattr(self._raw, name)


class VoxRelayHandler(BaseHTTPRequestHandler):
    # Prazo de cada leitura/escrita no socket:
    # cliente que para de falar perde a conexão em vez de prendê-la.
    """Handler HTTP do relay: cache de transações, espelho, memória central, relay cego, caixa de entrada e P2P."""
    timeout = resolve_socket_timeout()
    _response_started = False

    def setup(self):
        """Prepara a conexão, contando os bytes lidos do corpo."""
        super().setup()
        self.rfile = _CountingReader(self.rfile)

    def handle_one_request(self):
        """Atende um pedido e descarta o corpo que o handler não leu."""
        self._response_started = False
        super().handle_one_request()
        self._drain_unread_body()

    def send_response(self, code, message=None):
        """Marca que a resposta começou e delega à classe base."""
        self._response_started = True
        super().send_response(code, message)

    def end_headers(self):
        """Toda resposta fecha a conexão (HTTP/1.0): o cliente sabe que não deve reaproveitá-la."""
        self.send_header("Connection", "close")
        super().end_headers()

    def _drain_unread_body(self):
        """Depois de resposta antecipada, lê (até teto/prazo) o corpo pendente.

        Sem isso, fechar socket com bytes pendentes vira RST e cliente perde o status.
        """
        headers = getattr(self, "headers", None)
        if not self._response_started or headers is None:
            return
        pending = min(self._get_content_length() - self.rfile.consumed, REJECTED_BODY_DRAIN_MAX)
        deadline = time.monotonic() + REJECTED_BODY_DRAIN_SECONDS
        try:
            while pending > 0 and time.monotonic() < deadline:
                self.connection.settimeout(max(0.05, deadline - time.monotonic()))
                chunk = self.rfile.read1(min(pending, 64 * 1024))
                if not chunk:
                    return
                pending -= len(chunk)
        except OSError:
            return

    def _set_cors_headers(self):
        """CORS por origem (T32): reflete origem do app, loopback ou permitidas.

        Origem estranha/ausente não recebe Allow-Origin nem Allow-Private-Network.
        `Vary: Origin` evita que um cache sirva a resposta de uma origem a outra.
        """
        self.send_header("Vary", "Origin")
        self.send_header("Access-Control-Expose-Headers", "Retry-After")
        origin = request_guard.cors_allow_origin(self.headers.get("Origin"))
        if origin is None:
            return
        self.send_header("Access-Control-Allow-Origin", origin)
        self.send_header("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS")
        self.send_header(
            "Access-Control-Allow-Headers",
            (
                "Content-Type, Authorization, X-Requested-With, "
                "X-Vox-Delete-Token, X-Vox-Snapshot-Proof"
            ),
        )
        self.send_header("Access-Control-Allow-Private-Network", "true")

    def _rejected(self, method):
        """PM-94: validação de Host, Origin e Content-Type e limite por IP."""
        reason = request_guard.reject_reason(method, self.headers, self.server.server_address[0])
        if not reason:
            ip = rate_limit.client_ip(self.client_address[0], self.headers.get("X-Forwarded-For"))
            reason = rate_limit.http_rejection(method, self.path, ip)
        if reason:
            retry = {"Retry-After": str(reason[2])} if len(reason) > 2 else None
            self._send_json({"error": reason[1]}, reason[0], retry)
        return bool(reason)

    def _get_content_length(self):
        """Devolve o Content-Length como inteiro não negativo (0 se ausente ou inválido)."""
        try:
            cl = int(self.headers.get("Content-Length", 0))
            return max(0, cl)
        except (ValueError, TypeError):
            return 0

    def do_OPTIONS(self):
        """Responde ao preflight CORS com 204."""
        self.send_response(204)
        self._set_cors_headers()
        self.end_headers()

    def do_GET(self):
        """Roteia os GET do relay."""
        if self._rejected("GET"):
            return
        path = self.path.split("?")[0].rstrip("/")
        if path in ("/health", ""):
            self._handle_health()
        elif path.startswith("/tx/"):
            self._handle_transaction(path[4:])
        elif path.startswith("/vox/index/") and path.endswith(".json"):
            self._handle_index(path[len("/vox/index/") : -5])
        elif path.startswith("/inbox/"):
            self._handle_inbox_get(path[len("/inbox/") :].split("/")[0])
        elif path.startswith("/relay/"):
            self._handle_relay_get(path)
        elif path.startswith("/memory"):
            self._handle_memory_get(path)
        elif path.startswith("/p2p/") or path == "/peer/beacon":
            self._handle_p2p_get(path)
        else:
            self._reply_not_found(b"Rota nao encontrada no Vox Relay")

    def _handle_relay_get(self, path):
        """Atende os GET do relay cego (`/relay/...`)."""
        if path.startswith("/relay/envelope/"):
            channel_id = path[len("/relay/envelope/") :].split("/")[0]
            since_ts = self._get_query_param_int("since", 0)
            since_serial = self._get_query_param_int("since_serial", 0)
            self._send_json(
                blind_relay.list_envelopes(channel_id, since_ts=since_ts, since_serial=since_serial)
            )
            return
        if path.startswith("/relay/snapshot/"):
            channel_id = path[len("/relay/snapshot/") :].split("/")[0]
            snap = blind_relay.get_latest_snapshot(channel_id)
            if snap is not None:
                self._send_json(snap)
            else:
                self._reply_not_found(b"Snapshot nao encontrado")
            return
        self._reply_not_found(b"Rota nao encontrada no Vox Relay")

    def _handle_p2p_get(self, path):
        """Atende os GET de P2P (`/p2p/...`)."""
        if path == "/p2p/status":
            self._send_json(p2p_seeder.get_p2p_summary())
        elif path == "/p2p/blobs":
            self._send_json({"seeds": p2p_seeder.SEEDER_MANAGER.list_seeds()})
        elif path.startswith("/p2p/seed/"):
            blob_hash = path[len("/p2p/seed/") :].split("/")[0]
            seed = p2p_seeder.SEEDER_MANAGER.get_seed(blob_hash)
            if seed:
                self._send_json(seed)
            else:
                self._reply_not_found(b"Seed P2P nao encontrado")
        elif path in ("/peer/beacon", "/p2p/peers"):
            self._send_json({"peers": p2p_seeder.PEER_DISCOVERY.list_peers()})
        else:
            self._reply_not_found(b"Rota nao encontrada no Vox Relay")

    def _handle_memory_get(self, path):
        """Atende os GET da memória central (`/memory/...`)."""
        if path in ("/memory", "/memory/status"):
            self._send_json(central_memory.get_status_summary())
            return
        if path == "/memory/state":
            since = self._get_query_param_int("since", 0)
            include_blobs = self._get_query_param_int("includeBlobs", 1) != 0
            self._send_json(central_memory.export_state(since=since, include_blobs=include_blobs))
            return
        if path.startswith("/memory/blob/"):
            blob = central_memory.get_blob(path[len("/memory/blob/") :].split("/")[0])
            if blob is not None:
                self._send_json(blob)
            else:
                self._reply_not_found(b"Blob nao encontrado na memoria central")
            return
        if path.startswith("/memory/vault/"):
            key = path[len("/memory/vault/") :].split("/")[0]
            rec = vault_store.get_vault(key)
            if rec is not None:
                self._send_json({"status": "ok", "vaultKey": key, "record": rec})
            else:
                self._reply_not_found(b"Vault nao encontrado")
            return
        self._reply_not_found(b"Rota de memoria nao encontrada")

    def _get_query_param_int(self, param_name, default=0):
        """Lê um parâmetro inteiro da query string; devolve `default` se ausente ou inválido."""
        try:
            if "?" in self.path:
                query = self.path.split("?", 1)[1]
                for part in query.split("&"):
                    if part.startswith(f"{param_name}="):
                        return int(part.split("=", 1)[1])
        except (ValueError, IndexError):
            pass
        return default

    def _handle_health(self):
        """Responde ao health check com o JSON de saúde."""
        self._send_json(self._health_payload())

    def _health_payload(self):
        """Monta o JSON de saúde do relay."""
        indexes = list_community_indexes()
        return {
            "status": "ok",
            "app": "vox-relay",
            "version": "0.2.1",
            "cachedCount": count_cached_items(),
            "communityIndexes": indexes,
            "communityIndexCount": len(indexes),
            "cacheBytes": cache_dir_bytes(),
            "maxCacheBytes": max_cache_bytes(),
            "cacheDir": str(CACHE_DIR),
            "cacheIntegrity": {
                "algorithm": "sha256",
                "verifiedReads": True,
                "failures": INTEGRITY_FAILURES,
            },
            "centralMemory": central_memory.get_status_summary(),
            "p2p": p2p_seeder.get_p2p_summary(),
        }

    def _handle_transaction(self, tx_id):
        """Serve uma transação Arweave do cache ou, se faltar, do gateway."""
        if not is_tx_id(tx_id):
            self._reply_not_found(b"TX ID invalido", 400)
            return

        ensure_cache_dir()
        # None quando já é symlink para fora: trata como ausente e não grava por cima.
        cache_file = _cache_child(tx_id, is_tx_id)
        data = (
            read_verified_cache_entry(cache_file)
            if cache_file is not None and cache_file.is_file()
            else None
        )
        if data is not None:
            self._reply_transaction(data, "HIT")
            return

        data = self._guarded_fetch(tx_id)
        if data is TX_BUSY:
            return
        if data is TX_TOO_LARGE:
            self._reply_not_found(b"Transacao acima do teto do relay", 413)
            return
        if data is None:
            self._reply_not_found(b"Transacao nao encontrada nos gateways upstream")
            return
        if cache_file is not None:
            self._cache_transaction(cache_file, data)
        self._reply_transaction(data, "MISS")

    def _guarded_fetch(self, tx_id):
        """Busca no gateway sob os freios de `tx_guard`; responde 404/429/503 e devolve `TX_BUSY` se negou."""
        guard = tx_guard.GUARD
        if guard.known_missing(tx_id):
            self._reply_not_found(b"Transacao nao encontrada nos gateways upstream")
            return TX_BUSY
        ip = rate_limit.client_ip(self.client_address[0], self.headers.get("X-Forwarded-For"))
        wait = rate_limit.LIMITER.check("tx_fetch", ip)
        if wait:
            self._send_json({"error": rate_limit.LIMITED_MESSAGE}, 429, {"Retry-After": str(wait)})
            return TX_BUSY
        if not guard.try_acquire():
            self._send_json({"error": "relay ocupado"}, 503, {"Retry-After": "1"})
            return TX_BUSY
        try:
            data = self._fetch_transaction(tx_id)
        finally:
            guard.release()
        if data is None:
            guard.remember_missing(tx_id)
        return data

    def _fetch_transaction(self, tx_id):
        """Busca a transação nos gateways, respeitando o teto de bytes; None se nenhum entregar."""
        if not is_tx_id(tx_id):
            return None
        limit = purge_schedule.resolve_max_tx_bytes()
        for gateway in UPSTREAM_GATEWAYS:
            try:
                request = urllib.request.Request(
                    f"{gateway}/{tx_id}", headers={"User-Agent": "VoxRelay/0.2"}
                )
                with urllib.request.urlopen(request, timeout=8) as response:
                    if response.status == 200:
                        return _read_capped(response, limit)
            except Exception:
                continue
        return None

    def _cache_transaction(self, cache_file, data):
        """Guarda a transação no cache; falha de cache não impede a resposta."""
        try:
            store_cache_entry_with_quota(cache_file, data)
        except Exception:
            pass

    def _reply_transaction(self, data, cache_state):
        """Responde 200 com a transação e o estado do cache em `X-Vox-Cache`."""
        self.send_response(200)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("X-Vox-Cache", cache_state)
        self._set_cors_headers()
        self.end_headers()
        self.wfile.write(data)

    def _handle_index(self, comm_slug):
        """Serve o índice em cache da comunidade."""
        ensure_cache_dir()
        index_file = _cache_child(f"index_{comm_slug}.json", is_index_name)
        if index_file is not None and index_file.is_file():
            data = read_verified_cache_entry(index_file)
            if data is not None:
                self.send_response(200)
                self.send_header("Content-Type", "application/json; charset=utf-8")
                self.send_header("X-Vox-Cache", "HIT")
                self._set_cors_headers()
                self.end_headers()
                self.wfile.write(data)
                return
        self._send_json({"error": "Espelho de comunidade nao encontrado"}, 404)

    def _handle_inbox_get(self, to_addr):
        """Responde com os envelopes da caixa do endereço."""
        self._send_json({"envelopes": inbox.get_envelopes(to_addr)})

    def _send_json(self, payload, status=200, extra_headers=None):
        """Responde com `payload` em JSON, no status e com os cabeçalhos extras indicados."""
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        for name, value in (extra_headers or {}).items():
            self.send_header(name, value)
        self._set_cors_headers()
        self.end_headers()
        self.wfile.write(body)

    def _send_internal_error(self, error):
        """Responde 500 genérico e registra o detalhe só no log interno (sem vazar path/exceção)."""
        _LOG.exception("relay internal_error: %s", error)
        self._send_json({"error": "internal_error"}, 500)

    def _reply_not_found(self, message=b"Rota nao encontrada no Vox Relay", status=404):
        """Responde com status de erro (404 por padrão) e a mensagem em bytes."""
        self.send_response(status)
        self.send_header("Content-Length", str(len(message)))
        self._set_cors_headers()
        self.end_headers()
        self.wfile.write(message)

    def do_POST(self):
        """Roteia os POST do relay."""
        if self._rejected("POST"):
            return
        path = self.path.split("?")[0].rstrip("/")
        if path == "/vox/mirror":
            self._handle_mirror_post()
        elif path.startswith("/inbox/"):
            self._handle_inbox_post(path[len("/inbox/") :].split("/")[0])
        elif path.startswith("/relay/envelope/"):
            self._handle_blind_envelope_post(path[len("/relay/envelope/") :].split("/")[0])
        elif path.startswith("/relay/snapshot/"):
            self._handle_blind_snapshot_post(path[len("/relay/snapshot/") :].split("/")[0])
        elif path in ("/memory/ingest", "/memory/sync") or path.startswith("/memory/vault/"):
            self._handle_memory_post(path)
        elif path == "/peer/beacon":
            self._handle_peer_beacon_post()
        elif path == "/p2p/seed":
            self._handle_p2p_seed_post()
        elif path == "/oauth/exchange":
            self._handle_oauth_exchange_post()
        else:
            self._reply_not_found(b"")

    def _handle_oauth_exchange_post(self):
        """Código OAuth -> @usuário (o token da rede é descartado; nada é salvo)."""
        content_length = self._get_content_length()
        if content_length <= 0 or content_length > 8192:
            status = 413 if content_length > 8192 else 400
            self._send_json({"error": "Payload inválido"}, status)
            return
        try:
            payload = json.loads(self.rfile.read(content_length).decode("utf-8"))
            self._send_json(oauth_exchange.exchange(payload), 200)
        except (UnicodeDecodeError, json.JSONDecodeError):
            self._send_json({"error": "JSON inválido."}, 400)
        except oauth_exchange.OAuthError as err:
            self._send_json({"error": str(err)}, err.status)
        except Exception:
            self._send_json({"error": "Falha ao concluir o login."}, 502)

    def _handle_memory_post(self, path):
        """Recebe o POST da memória central, com teto de tamanho."""
        content_length = self._get_content_length()
        max_bytes = central_memory.MAX_BLOB_BYTES * 2
        if content_length <= 0 or content_length > max_bytes:
            status = 413 if content_length > max_bytes else 400
            self._reply_not_found(b"Payload invalido ou excede limite da memoria central", status)
            return
        try:
            payload = json.loads(self.rfile.read(content_length).decode("utf-8"))
            if path.startswith("/memory/vault/"):
                key = path[len("/memory/vault/") :].split("/")[0]
                status = vault_store.save_vault(key, payload)
                self._send_json(
                    {"status": status}, {"saved": 200, "forbidden": 403}.get(status, 400)
                )
                return
            if path == "/memory/ingest":
                result = central_memory.ingest_event(payload)
                self._send_json(result, 201 if result.get("changed") else 200)
            else:
                self._send_json(central_memory.sync_bundle(payload), 200)
        except ValueError as err:
            self._send_json({"error": str(err)}, 400)
        except Exception as error:
            self._send_internal_error(error)

    def _handle_blind_envelope_post(self, channel_id):
        """Recebe o envelope do relay cego do canal, com teto de tamanho."""
        content_length = self._get_content_length()
        if content_length > blind_relay.MAX_ENVELOPE_SIZE:
            self._reply_not_found(b"Envelope excede limite maximo de 64 KB", 413)
            return
        try:
            body = self.rfile.read(content_length)
            envelope = json.loads(body.decode("utf-8"))
            record = blind_relay.store_envelope(channel_id, envelope)
            self._send_json(record, 201)
        except ValueError as err:
            self._send_json({"error": str(err)}, 400)
        except Exception as error:
            self._send_internal_error(error)

    def _handle_blind_snapshot_post(self, channel_id):
        """Recebe o snapshot do relay cego do canal, com teto de tamanho."""
        content_length = self._get_content_length()
        if content_length > blind_relay.MAX_SNAPSHOT_SIZE:
            self._reply_not_found(b"Snapshot excede limite maximo de 512 KB", 413)
            return
        try:
            body = self.rfile.read(content_length)
            snap_data = json.loads(body.decode("utf-8"))
            proof = self.headers.get(snapshot_auth.PROOF_HEADER)
            record = blind_relay.store_snapshot(
                channel_id, snap_data, prune_older=True, proof=proof
            )
            self._send_json(record, 200 if record.get("idempotent") else 201)
        except snapshot_auth.SnapshotForbidden as err:
            self._send_json({"error": str(err)}, 403)
        except snapshot_auth.SnapshotConflict as err:
            conflict = {
                "error": str(err),
                "currentEpoch": err.current_epoch,
                "currentCoveredSerial": err.current_covered_serial,
            }
            self._send_json(conflict, 409)
        except ValueError as err:
            self._send_json({"error": str(err)}, 400)
        except Exception as error:
            self._send_internal_error(error)

    def _handle_mirror_post(self):
        """Recebe o espelho de índice de comunidade: valida o corpo e o guarda no cache."""
        content_length = self._get_content_length()
        if content_length > mirror_validate.MAX_MIRROR_BODY_BYTES:
            err = {"code": "mirror.body_too_large", "error": "Corpo excede 256 KiB."}
            self._send_json(err, 413)
            return
        try:
            body = self.rfile.read(content_length)
        except Exception as error:
            self._send_internal_error(error)
            return
        ok, payload, error, status = mirror_validate.validate_mirror_body(body)
        if not ok:
            self._send_json(error, status)
            return
        self._store_mirror(body, str(payload.get("communityId", "")).strip())

    def _store_mirror(self, body, comm_id):
        """Grava o índice espelhado da comunidade e responde conforme o resultado."""
        try:
            ensure_cache_dir()
            index_file = child_of(CACHE_DIR, f"index_{comm_id}.json", is_index_name)
            if not store_cache_entry_with_quota(index_file, body):
                self._send_json({"error": "quota de cache excedida"}, 507)
                return
            self._send_json({"status": "mirrored", "communityId": comm_id})
        except Exception as error:
            self._send_internal_error(error)

    def _handle_inbox_post(self, to_addr):
        """Recebe um envelope cifrado para a caixa do endereço, com teto de tamanho."""
        content_length = self._get_content_length()
        if content_length > inbox.MAX_ENVELOPE_SIZE:
            self._reply_not_found(b"Envelope excede limite maximo de 32 KB", 413)
            return
        try:
            body = self.rfile.read(content_length)
            envelope = json.loads(body.decode("utf-8"))
            self._send_json(inbox.store_envelope(to_addr, envelope))
        except inbox.InboxFull as error:
            self._send_json({"error": str(error)}, 507)
        except inbox.InboxConflict as error:
            self._send_json({"error": str(error)}, 409)
        except Exception as error:
            self._send_json({"error": str(error)}, 400)

    def _handle_peer_beacon_post(self):
        """Recebe o beacon de um par, com teto de tamanho."""
        content_length = self._get_content_length()
        if content_length <= 0 or content_length > 16 * 1024:
            status = 413 if content_length > 16 * 1024 else 400
            self._reply_not_found(b"Payload do beacon invalido", status)
            return
        try:
            body = self.rfile.read(content_length)
            payload = json.loads(body.decode("utf-8"))
            record = p2p_seeder.PEER_DISCOVERY.register_peer(payload)
            self._send_json(record, 201)
        except ValueError as err:
            self._send_json({"error": str(err)}, 400)
        except Exception as error:
            self._send_internal_error(error)

    def _handle_p2p_seed_post(self):
        """Recebe o pedido de seed P2P, com teto de tamanho."""
        content_length = self._get_content_length()
        if content_length <= 0 or content_length > 16 * 1024:
            status = 413 if content_length > 16 * 1024 else 400
            self._reply_not_found(b"Payload de seed invalido", status)
            return
        try:
            payload = json.loads(self.rfile.read(content_length).decode("utf-8"))
            self._send_json(p2p_seeder.register_seed_request(payload, central_memory.get_blob), 201)
        except (ValueError, PermissionError) as err:
            self._send_json({"error": str(err)}, 400)
        except OverflowError as err:
            self._send_json({"error": str(err)}, 413)
        except Exception as error:
            self._send_internal_error(error)

    def do_DELETE(self):
        """Roteia os DELETE do relay."""
        if self._rejected("DELETE"):
            return
        path = self.path.split("?")[0].rstrip("/")
        if path.startswith("/p2p/seed/"):
            blob_hash = path[len("/p2p/seed/") :].split("/")[0]
            if p2p_seeder.SEEDER_MANAGER.unregister_blob_seed(blob_hash):
                self._send_json({"status": "unseeded", "hash": blob_hash}, 200)
            else:
                self._reply_not_found(b"Seed P2P nao encontrado")
            return
        if path.startswith("/inbox/"):
            parts = path[len("/inbox/") :].split("/")
            to_addr = parts[0] if len(parts) > 0 else ""
            msg_id = parts[1] if len(parts) > 1 else ""
            status = inbox.delete_envelope(to_addr, msg_id, self.headers.get("X-Vox-Delete-Token"))
            replies = {inbox.DELETED: 200, inbox.FORBIDDEN: 403}
            self._send_json({"status": status, "id": msg_id}, replies.get(status, 404))
            return

        self.send_response(404)
        self._set_cors_headers()
        self.end_headers()


TX_TOO_LARGE = object()
TX_BUSY = object()  # `_guarded_fetch` já respondeu (404 lembrado, 429 ou 503)


def _read_capped(response, limit):
    """Corpo do gateway, ou `TX_TOO_LARGE` se passar de `limit` bytes; lê no máximo `limit + 1`."""
    declared = (
        response.headers.get("Content-Length") if getattr(response, "headers", None) else None
    )
    if declared and declared.isdigit() and int(declared) > limit:
        return TX_TOO_LARGE
    data = response.read(limit + 1)
    return TX_TOO_LARGE if len(data) > limit else data


class VoxRelayServer(ThreadingHTTPServer):
    """Uma thread por conexão (daemon), com teto de conexões simultâneas.

    Cliente lento só prende a própria thread. Passou do teto, a conexão nova é fechada:
    o relay segue atendendo as que já estão dentro em vez de acumular threads.
    """

    daemon_threads = True
    request_queue_size = LISTEN_BACKLOG

    def __init__(self, server_address, handler_class, max_connections=None):
        """Cria o servidor com o limite de conexões simultâneas."""
        self._slots = threading.BoundedSemaphore(max_connections or resolve_max_connections())
        super().__init__(server_address, handler_class)

    def process_request(self, request, client_address):
        """Aceita a conexão se houver vaga; senão a fecha sem atender."""
        if not self._slots.acquire(blocking=False):
            self.shutdown_request(request)
            return
        try:
            super().process_request(request, client_address)
        except BaseException:
            self._slots.release()
            raise

    def process_request_thread(self, request, client_address):
        """Atende a conexão na thread e libera a vaga ao final."""
        try:
            super().process_request_thread(request, client_address)
        finally:
            self._slots.release()

    def handle_error(self, request, client_address):
        """Cliente que some no meio da resposta não é falha do relay: sem traceback."""
        if isinstance(sys.exc_info()[1], (ConnectionError, TimeoutError)):
            return
        super().handle_error(request, client_address)


def run_server(host=DEFAULT_HOST, port=DEFAULT_PORT):
    """Sobe o relay HTTP no host e porta indicados e atende até ser interrompido."""
    ensure_cache_dir()
    httpd = VoxRelayServer((host, port), VoxRelayHandler)
    print("======================================================")
    print("  Vox Relay Desktop — Nó Local de Espelho & Cache")
    print(f"  Escutando em: http://{host}:{port}")
    print(f"  Verificação de status: http://{host}:{port}/health")
    print(f"  Diretório de cache: {CACHE_DIR}")
    print("  Pressione Ctrl+C para encerrar.")
    print("======================================================")
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\nEncerrando Vox Relay Desktop...")
        httpd.server_close()


if __name__ == "__main__":
    default_port = resolve_listen_port()
    parser = argparse.ArgumentParser(description="Vox Relay Desktop Server")
    parser.add_argument(
        "--host", default=DEFAULT_HOST, help="Host/IP para escutar (padrão 127.0.0.1)"
    )
    parser.add_argument("--bind", dest="host", help="Alias retrocompatível para --host")
    parser.add_argument(
        "--port", type=int, default=default_port, help=f"Porta para escutar (padrão {default_port})"
    )
    parser.add_argument(
        "--cache-dir", default=None, help="Diretório de cache (sobrescreve VOX_RELAY_CACHE_DIR)"
    )
    args = parser.parse_args()
    if args.cache_dir:
        os.environ["VOX_RELAY_CACHE_DIR"] = str(args.cache_dir)
        set_cache_dir(args.cache_dir)
    run_server(host=args.host, port=args.port)
