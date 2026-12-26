#!/usr/bin/env python3
"""
central_memory.py — Nó Zero-Central-Memory (Persistência Total de Estado Local)

Copia e persiste localmente todos os artefatos da malha Vox (posts, tópicos,
comunidades, respostas, ofertas, propostas, votos, cartões de perfil,
tombstones, manifestos de cache e blobs de mídia) com escrita atômica +
backup (.bak) + journal append-only para recuperação imediata pós-queda.
"""

from __future__ import annotations

import base64
import binascii
import functools
import hashlib
import json
import math
import os
import re
import tempfile
import threading
import time
from pathlib import Path
from typing import Any, Dict, List, Optional

from relay import genesis_guard
from relay.safe_path import child_of, only_chars

HASH_HEX_REGEX = re.compile(r"^[0-9a-fA-F]{64}$")
SAFE_ID_REGEX = re.compile(r"^[A-Za-z0-9._:-]{1,160}$")
MAX_ITEM_BYTES = 512 * 1024
_DATA_URL_REGEX = re.compile(r"data:[a-zA-Z0-9/+.-]+;base64,([A-Za-z0-9+/=\r\n]+)")
MAX_BLOB_BYTES = 2 * 1024 * 1024

_MEMORY_LOCK = threading.RLock()
_STATE_CACHE: Optional[Dict[str, Any]] = None


def resolve_memory_dir(env: Optional[Dict[str, str]] = None) -> Path:
    """Resolve o diretório da memória central: `VOX_CENTRAL_MEMORY_DIR`, senão `<cache>/central_memory`, senão o padrão local."""
    environ = env if env is not None else os.environ
    raw = str(environ.get("VOX_CENTRAL_MEMORY_DIR") or "").strip()
    if raw:
        return Path(raw).resolve()
    base = str(environ.get("VOX_RELAY_CACHE_DIR") or "").strip()
    if base:
        return Path(base).resolve() / "central_memory"
    return Path(__file__).resolve().parent / ".central_memory"


MEMORY_DIR = resolve_memory_dir()


def set_memory_dir(path: Path) -> Path:
    """Troca o diretório da memória central, descarta o cache em memória e devolve o novo caminho."""
    global MEMORY_DIR, _STATE_CACHE
    with _MEMORY_LOCK:
        MEMORY_DIR = Path(path).resolve()
        _STATE_CACHE = None
        return MEMORY_DIR


_HEX_CHARS = frozenset("0123456789abcdef")


def _is_blob_hash(text: str) -> bool:
    """True para 64 caracteres hexadecimais minúsculos (sha256), sem regex."""
    return only_chars(text, _HEX_CHARS, 64, 64)


def _is_blob_file_name(name: str) -> bool:
    """True para `<sha256 hex>.json`."""
    return name.endswith(".json") and _is_blob_hash(name[: -len(".json")])


def _blob_path(blob_hash: str) -> Path:
    """Arquivo do blob dentro de `blobs/`; `ValueError` se o hash não for sha256 hex."""
    _, _, _, blobs_dir = _state_paths()
    return child_of(blobs_dir, f"{blob_hash}.json", _is_blob_file_name)


def _empty_state() -> Dict[str, Any]:
    """Cria o estado vazio da memória central (revisão 0, sem posts, perfis, manifestos nem blobs)."""
    return {
        "version": 1,
        "mode": "zero-central-memory",
        "revision": 0,
        "updatedAt": int(time.time() * 1000),
        "posts": {},
        "tombstones": {},
        "profiles": {},
        "manifests": {},
        "blobs": {},
    }


def _state_paths() -> tuple[Path, Path, Path, Path]:
    """Devolve os caminhos de `state.json`, do backup, do journal de eventos e da pasta de blobs."""
    base = MEMORY_DIR
    return (
        base / "state.json",
        base / "state.json.bak",
        base / "events.jsonl",
        base / "blobs",
    )


def _ensure_dirs() -> None:
    """Garante que o diretório da memória e o de blobs existam."""
    MEMORY_DIR.mkdir(parents=True, exist_ok=True)
    (MEMORY_DIR / "blobs").mkdir(parents=True, exist_ok=True)


def _atomic_write_bytes(target: Path, data: bytes) -> None:
    """Grava bytes de forma atômica: arquivo temporário no mesmo diretório e troca por rename."""
    _ensure_dirs()
    tmp_path = None
    try:
        with tempfile.NamedTemporaryFile(
            dir=target.parent, prefix=".mem-", suffix=".tmp", delete=False
        ) as tmp:
            tmp.write(data)
            tmp.flush()
            os.fsync(tmp.fileno())
            tmp_path = Path(tmp.name)
        os.replace(tmp_path, target)
    finally:
        if tmp_path and tmp_path.exists():
            tmp_path.unlink(missing_ok=True)


def _read_json_file(path: Path) -> Optional[Dict[str, Any]]:
    """Lê um JSON-objeto do disco; devolve None se faltar, estiver corrompido ou não for objeto."""
    if not path.is_file():
        return None
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else None
    except (OSError, json.JSONDecodeError):
        return None


def _normalize_loaded_state(raw: Optional[Dict[str, Any]]) -> Dict[str, Any]:
    """Completa e saneia um estado lido do disco, descartando chaves de tipo errado."""
    state = _empty_state()
    if not isinstance(raw, dict):
        return state
    state["revision"] = int(raw.get("revision") or 0)
    state["updatedAt"] = int(raw.get("updatedAt") or state["updatedAt"])
    for key in ("posts", "tombstones", "profiles", "manifests", "blobs"):
        val = raw.get(key)
        if isinstance(val, dict):
            state[key] = dict(val)
    profiles = state.get("profiles")
    if isinstance(profiles, dict):
        seen_google = set()
        to_del = []
        for r_id, p in profiles.items():
            if isinstance(p, dict):
                av = str(p.get("avatarUrl") or "")
                if "lh3.googleusercontent.com/a/" in av:
                    if av in seen_google:
                        to_del.append(r_id)
                    else:
                        seen_google.add(av)
        for r_id in to_del:
            del profiles[r_id]
    if genesis_guard.prune_state(state) > 0:
        state["revision"] += 1
    return state


def _replay_journal(state: Dict[str, Any], journal_path: Path) -> bool:
    """Reaplica no estado os eventos do journal; devolve True se algum foi reaplicado."""
    if not journal_path.is_file():
        return False
    replayed = False
    try:
        lines = journal_path.read_text(encoding="utf-8").splitlines()
    except OSError:
        return False
    for line in lines:
        if not line.strip():
            continue
        try:
            event = json.loads(line)
            if _apply_event_to_state(state, event):
                replayed = True
        except json.JSONDecodeError:
            continue
    return replayed


def load_state(force_reload: bool = False) -> Dict[str, Any]:
    """Carrega o estado (cache, arquivo, backup e journal) e o devolve; `force_reload` ignora o cache."""
    global _STATE_CACHE
    with _MEMORY_LOCK:
        if _STATE_CACHE is not None and not force_reload:
            return _STATE_CACHE
        state_file, bak_file, journal_file, _ = _state_paths()
        raw = _read_json_file(state_file)
        used_backup = False
        if raw is None and bak_file.is_file():
            raw = _read_json_file(bak_file)
            used_backup = raw is not None
        state = _normalize_loaded_state(raw)
        replayed = _replay_journal(state, journal_file)
        _STATE_CACHE = state
        if used_backup or replayed:
            save_state()
        return _STATE_CACHE


def _append_journal(event: Dict[str, Any]) -> None:
    """Acrescenta um evento ao journal de eventos."""
    _ensure_dirs()
    _, _, journal_file, _ = _state_paths()
    line = json.dumps(event, ensure_ascii=False) + "\n"
    try:
        with journal_file.open("a", encoding="utf-8") as f:
            f.write(line)
            f.flush()
            os.fsync(f.fileno())
    except OSError:
        pass


def save_state() -> Dict[str, Any]:
    """Persiste o estado atual (mantendo backup) e devolve o estado salvo."""
    with _MEMORY_LOCK:
        state = load_state()
        state["updatedAt"] = int(time.time() * 1000)
        state_file, bak_file, journal_file, _ = _state_paths()
        encoded = json.dumps(state, ensure_ascii=False, indent=2).encode("utf-8")
        if state_file.is_file():
            try:
                _atomic_write_bytes(bak_file, state_file.read_bytes())
            except OSError:
                pass
        _atomic_write_bytes(state_file, encoded)
        if journal_file.is_file():
            try:
                journal_file.unlink(missing_ok=True)
            except OSError:
                pass
        return state


# Folga do relógio de quem publica: data além de agora + isto (ms) não vale como data. Sem esse limite, um item com data
# no futuro distante nunca perderia para a lápide do próprio autor, que carrega a hora de agora.
FUTURE_SKEW_MS = 24 * 3600 * 1000


def _item_timestamp(item: Dict[str, Any]) -> int:
    """Devolve o carimbo de tempo do item (edição, ts, timestamp ou criação), ou 0 se não houver válido.

    Data mais de `FUTURE_SKEW_MS` à frente do relógio do servidor não é válida e é ignorada.
    """
    limit = int(time.time() * 1000) + FUTURE_SKEW_MS
    for field in ("editedAt", "ts", "timestamp", "createdAt"):
        ms = genesis_guard.positive_ms(item.get(field))
        if ms and ms <= limit:
            return ms
    return 0


def _parse_nonneg_int(value: Any, field: str, default: int = 0) -> int:
    """Converte um campo para inteiro não negativo; usa `default` se vazio.\n\n    Raises:\n        ValueError: Se o valor não for inteiro finito não negativo."""
    if value is None or value == "":
        return default
    if isinstance(value, bool) or not isinstance(value, (int, float, str)):
        raise ValueError(f"Campo '{field}' deve ser inteiro não negativo")
    if isinstance(value, float) and not math.isfinite(value):
        raise ValueError(f"Campo '{field}' deve ser inteiro finito")
    try:
        number = int(value)
    except (ValueError, TypeError, OverflowError) as err:
        raise ValueError(f"Campo '{field}' deve ser inteiro não negativo") from err
    if number < 0:
        raise ValueError(f"Campo '{field}' deve ser inteiro não negativo")
    return number


def _item_author(item: Dict[str, Any]) -> str:
    """Autor do item (`author`, senão `owner`), ou texto vazio se não houver."""
    return str(item.get("author") or item.get("owner") or "")


def _is_valid_id(raw_id: Any) -> bool:
    """True se o id é uma string que casa com o formato seguro de ids."""
    return isinstance(raw_id, str) and bool(SAFE_ID_REGEX.match(raw_id.strip()))


def _item_within_limit(item: Dict[str, Any]) -> bool:
    """True se o item serializado cabe em `MAX_ITEM_BYTES`."""
    return len(json.dumps(item, ensure_ascii=False).encode("utf-8")) <= MAX_ITEM_BYTES


def _capped(apply_fn):
    """Faz `apply_fn(state, item)` recusar (False) item acima de `MAX_ITEM_BYTES`.

    Num lote (`/memory/sync`) o item grande é ignorado e os demais seguem.
    """

    @functools.wraps(apply_fn)
    def wrapper(state: Dict[str, Any], item: Dict[str, Any]) -> bool:
        """Aplica `apply_fn` só se o item couber no limite de tamanho; senão o descarta."""
        if isinstance(item, dict) and not _item_within_limit(item):
            return False
        return apply_fn(state, item)

    return wrapper


def _blob_sha256(data: str) -> Optional[str]:
    """SHA-256 do conteúdo, igual a `computeBlobHash` do cliente (media-blob.js).

    Data URL base64 -> hash dos bytes decodificados; qualquer outro texto -> hash do UTF-8.
    Devolve None se o base64 da data URL não decodifica ou o texto não é UTF-8 válido.
    """
    match = _DATA_URL_REGEX.fullmatch(data.strip())
    try:
        if match is None:
            return hashlib.sha256(data.encode("utf-8")).hexdigest()
        b64 = re.sub(r"[\r\n]", "", match.group(1))
        raw = base64.b64decode(b64 + "=" * (-len(b64) % 4), validate=True)
    except (binascii.Error, ValueError):
        return None
    return hashlib.sha256(raw).hexdigest()


@_capped
def _apply_post(state: Dict[str, Any], item: Dict[str, Any]) -> bool:
    """Aplica um post (ou tombstone) ao estado; True se o estado mudou."""
    if not isinstance(item, dict):
        return False
    item_id = str(item.get("id") or "").strip()
    if not _is_valid_id(item_id):
        return False
    if item.get("type") in ("tombstone", "post-tombstone") or item.get("kind") == "post-tombstone":
        return _apply_tombstone(state, item)
    if item.get("type") == "profile-card":
        return _apply_profile(state, item)
    if item.get("type") == "cache-manifest":
        return _apply_manifest(state, item)
    if genesis_guard.refuses_post(item):
        return False

    incoming_ts = _item_timestamp(item)
    tomb = state["tombstones"].get(item_id)
    if isinstance(tomb, dict) and _item_timestamp(tomb) >= incoming_ts > 0:
        return False

    existing = state["posts"].get(item_id)
    if isinstance(existing, dict):
        # Post com autor só muda pela mão do mesmo autor: item sem autor não o sobrescreve.
        ex_author = _item_author(existing)
        if ex_author and ex_author != _item_author(item):
            return False
        if _item_timestamp(existing) > incoming_ts:
            return False
        if existing == item:
            return False

    state["posts"][item_id] = item
    state["revision"] += 1
    return True


@_capped
def _apply_tombstone(state: Dict[str, Any], tombstone: Dict[str, Any]) -> bool:
    """Aplica um tombstone ao estado; True se o estado mudou."""
    if not isinstance(tombstone, dict):
        return False
    item_id = str(tombstone.get("id") or "").strip()
    if not _is_valid_id(item_id):
        return False
    del_ts = _item_timestamp(tombstone) or int(time.time() * 1000)
    existing_post = state["posts"].get(item_id)
    if isinstance(existing_post, dict):
        # Só o autor apaga: lápide sem autor não remove post que tem autor.
        ex_author = _item_author(existing_post)
        if ex_author and ex_author != _item_author(tombstone):
            return False
        if del_ts < _item_timestamp(existing_post):
            return False

    existing_tomb = state["tombstones"].get(item_id)
    if isinstance(existing_tomb, dict) and _item_timestamp(existing_tomb) >= del_ts:
        return False

    normalized = {**tombstone, "id": item_id, "type": "tombstone", "editedAt": del_ts}
    state["tombstones"][item_id] = normalized
    state["posts"].pop(item_id, None)
    state["revision"] += 1
    return True


# Teto da data de um cartão assinado, em ms além de agora. É largo porque um aparelho com o relógio adiantado também
# precisa conseguir sair da busca, e os cartões dele só perdem para uma data ainda maior.
CARD_FUTURE_MS = 366 * 24 * 3600 * 1000


def _signed_card(entry: Dict[str, Any], route_id: str) -> Optional[Dict[str, Any]]:
    """Cartão assinado que a entrada carrega, ou None. Só confere a forma: a assinatura quem confere é o aparelho que lê."""
    signed = entry.get("signedCard")
    if not isinstance(signed, dict) or signed.get("routeId") != route_id:
        return None
    if signed.get("type") != "profile-card" or not signed.get("sig"):
        return None
    return signed if genesis_guard.positive_ms(signed.get("editedAt")) else None


def _signed_loses(old: Dict[str, Any], new: Dict[str, Any], entry: Dict[str, Any]) -> bool:
    """True se o cartão assinado `new` não pode entrar no lugar de `old`.

    Vale a data assinada. Na mesma data vale a retirada da busca (`discoverable: false`). A retirada só cede a uma
    entrada com a data também no topo: a v7.180 não a manda e, sem isso, reporia o cartão de quem saiu.
    """
    old_at, new_at = old["editedAt"], new["editedAt"]
    if old["sig"] == new["sig"] or new_at < old_at:
        return True
    if old.get("discoverable") is not False or new.get("discoverable") is False:
        return False
    return new_at == old_at or entry.get("editedAt") != new_at


def _is_account_top(entry: Dict[str, Any], route_id: str) -> bool:
    """True se o `routeId` do topo é o da conta: é por ele que o aparelho acha a própria entrada.

    Entrada sem `signedCard` pode vir sem `routeId`; ela sempre cede à assinada.
    """
    top = entry.get("routeId")
    return top == route_id or (not top and not entry.get("signedCard"))


def _profile_loses(existing: Dict[str, Any], card: Dict[str, Any], route_id: str) -> bool:
    """True se a entrada `card` não pode entrar no lugar de `existing`: sem assinatura nunca substitui assinada.

    Uma guardada que hoje seria recusada (topo de outra conta ou data absurda, de um servidor antigo) não segura a nova.
    """
    old, new = _signed_card(existing, route_id), _signed_card(card, route_id)
    if old and (not _is_account_top(existing, route_id) or old["editedAt"] > int(time.time() * 1000) + CARD_FUTURE_MS):
        old = None
    if old and new:
        return _signed_loses(old, new, card)
    if old or new:
        return new is None
    same = {k: v for k, v in existing.items() if k != "receivedAt"} == card
    return same or _item_timestamp(existing) > _item_timestamp(card)


def _drop_same_photo(state: Dict[str, Any], card: Dict[str, Any], route_id: str) -> None:
    """Tira as entradas de outras contas com a mesma foto do Google; uma sem assinatura não tira uma assinada."""
    avatar = str(card.get("avatarUrl") or "")
    if "lh3.googleusercontent.com/a/" not in avatar:
        return
    signed = _signed_card(card, route_id) is not None
    for key, other in list(state["profiles"].items()):
        if key == route_id or not isinstance(other, dict) or other.get("avatarUrl") != avatar:
            continue
        if signed or _signed_card(other, key) is None:
            del state["profiles"][key]


@_capped
def _apply_profile(state: Dict[str, Any], card: Dict[str, Any]) -> bool:
    """Aplica um cartão de perfil (ou a retirada da busca) ao estado; True se mudou.

    `receivedAt` é a hora em que a entrada chegou: uma retirada assinada sem internet chega com data antiga e, sem
    essa marca, não iria para quem já tinha sincronizado depois daquela data.
    """
    if not isinstance(card, dict):
        return False
    route_id = str(card.get("author") or card.get("routeId") or card.get("id") or "").strip()
    if not _is_valid_id(route_id) or genesis_guard.refuses_profile(route_id):
        return False
    if not _is_account_top(card, route_id):
        return False
    now = int(time.time() * 1000)
    signed = _signed_card(card, route_id)
    if signed and signed["editedAt"] > now + CARD_FUTURE_MS:
        return False
    card = {k: v for k, v in card.items() if k != "receivedAt"}
    existing = state["profiles"].get(route_id)
    if isinstance(existing, dict) and _profile_loses(existing, card, route_id):
        return False
    _drop_same_photo(state, card, route_id)
    state["profiles"][route_id] = {**card, "receivedAt": now}
    state["revision"] += 1
    return True


@_capped
def _apply_manifest(state: Dict[str, Any], manifest: Dict[str, Any]) -> bool:
    """Aplica um manifesto de comunidade ao estado; True se mudou."""
    if not isinstance(manifest, dict):
        return False
    comm_id = str(manifest.get("communityId") or manifest.get("id") or "").strip()
    if not _is_valid_id(comm_id):
        return False
    incoming_ts = _item_timestamp(manifest)
    existing = state["manifests"].get(comm_id)
    if isinstance(existing, dict):
        if _item_timestamp(existing) > incoming_ts:
            return False
        if existing == manifest:
            return False
    state["manifests"][comm_id] = manifest
    state["revision"] += 1
    return True


def _apply_blob(state: Dict[str, Any], blob: Dict[str, Any]) -> bool:
    """Valida o hash do blob, grava-o em disco e o registra no estado; True se mudou."""
    if not isinstance(blob, dict):
        return False
    blob_hash = str(blob.get("hash") or "").strip().lower()
    data = blob.get("data")
    if not HASH_HEX_REGEX.match(blob_hash) or not isinstance(data, str) or not data:
        return False
    if _blob_sha256(data) != blob_hash:
        return False
    try:
        byte_length = _parse_nonneg_int(blob.get("byteLength"), "byteLength", len(data)) or len(
            data
        )
    except ValueError:
        return False
    mime = str(blob.get("mime") or "application/octet-stream")
    raw_bytes = json.dumps(
        {
            "hash": blob_hash,
            "mime": mime,
            "byteLength": byte_length,
            "data": data,
        },
        ensure_ascii=False,
    ).encode("utf-8")
    if len(raw_bytes) > MAX_BLOB_BYTES:
        return False

    try:
        blob_file = _blob_path(blob_hash)
    except ValueError:
        return False
    if blob_file.is_file() and blob_hash in state["blobs"]:
        return False
    _atomic_write_bytes(blob_file, raw_bytes)
    state["blobs"][blob_hash] = {
        "hash": blob_hash,
        "mime": mime,
        "byteLength": byte_length,
        "storedAt": int(time.time() * 1000),
    }
    state["revision"] += 1
    return True


def get_blob(blob_hash: str) -> Optional[Dict[str, Any]]:
    """Devolve o blob pelo hash SHA-256, ou None se o hash for inválido ou o blob não existir."""
    clean = str(blob_hash or "").strip().lower()
    if not HASH_HEX_REGEX.match(clean):
        return None
    with _MEMORY_LOCK:
        try:
            return _read_json_file(_blob_path(clean))
        except ValueError:
            return None


def _apply_event_to_state(state: Dict[str, Any], payload: Dict[str, Any]) -> bool:
    """Despacha um evento para a função de aplicação do seu tipo; True se o estado mudou."""
    if not isinstance(payload, dict):
        return False
    etype = str(payload.get("type") or "").upper()
    if etype in ("GOSSIP", "GOSSIP_UPDATE") and isinstance(payload.get("item"), dict):
        return _apply_post(state, payload["item"])
    if etype == "GOSSIP_DELETE":
        target = payload.get("tombstone") or payload.get("item")
        return _apply_tombstone(state, target) if isinstance(target, dict) else False
    if etype in ("PROFILE_CARD_HELLO", "PROFILE_CARD"):
        card = payload.get("card") or payload.get("item") or payload
        return _apply_profile(state, card) if isinstance(card, dict) else False
    if etype == "CACHE_MANIFEST":
        manifest = payload.get("item") or payload.get("manifest") or payload
        return _apply_manifest(state, manifest) if isinstance(manifest, dict) else False
    if etype == "MEDIA_BLOB":
        blob = payload.get("blob") or payload
        return _apply_blob(state, blob) if isinstance(blob, dict) else False
    if "hash" in payload and "data" in payload:
        return _apply_blob(state, payload)
    if "id" in payload:
        return _apply_post(state, payload)
    return False


def ingest_event(payload: Dict[str, Any]) -> Dict[str, Any]:
    """Aplica um evento ao estado, registra no journal e salva se mudou; devolve o resumo do resultado."""
    with _MEMORY_LOCK:
        state = load_state()
        changed = _apply_event_to_state(state, payload)
        if changed:
            _append_journal(payload)
            save_state()
        return {
            "status": "saved" if changed else "unchanged",
            "changed": changed,
            "revision": state["revision"],
            "counts": _state_counts(state),
        }


def _ingest_collection(state: Dict[str, Any], items: Any, apply_fn) -> int:
    """Aplica `apply_fn` a cada item de uma lista e devolve quantos mudaram o estado."""
    if not isinstance(items, list):
        return 0
    changed_count = 0
    for item in items:
        if isinstance(item, dict) and apply_fn(state, item):
            changed_count += 1
    return changed_count


def sync_bundle(payload: Dict[str, Any]) -> Dict[str, Any]:
    """Sincroniza com um cliente: ingere o que ele enviou e devolve o que mudou desde `since`.\n\n    Raises:\n        ValueError: Se o payload não for um objeto JSON ou os campos numéricos forem inválidos."""
    if not isinstance(payload, dict):
        raise ValueError("Payload de sincronização deve ser um objeto JSON")
    with _MEMORY_LOCK:
        state = load_state()
        client_rev = _parse_nonneg_int(payload.get("clientRevision"), "clientRevision")
        since = _parse_nonneg_int(payload.get("since"), "since")
        changes = 0
        changes += _ingest_collection(state, payload.get("tombstones"), _apply_tombstone)
        changes += _ingest_collection(state, payload.get("posts"), _apply_post)
        changes += _ingest_collection(state, payload.get("profiles"), _apply_profile)
        changes += _ingest_collection(state, payload.get("manifests"), _apply_manifest)
        changes += _ingest_collection(state, payload.get("blobs"), _apply_blob)
        if changes > 0:
            save_state()
        if changes == 0 and client_rev > 0 and client_rev == state["revision"]:
            return {
                "status": "ok",
                "mode": "zero-central-memory",
                "upToDate": True,
                "revision": state["revision"],
                "updatedAt": state["updatedAt"],
                "ingestedCount": 0,
                "counts": _state_counts(state),
                "posts": [],
                "tombstones": [],
                "profiles": [],
                "manifests": [],
                "blobs": [],
            }
        include_blobs = bool(payload.get("includeBlobs", True))
        raw_known = payload.get("knownBlobs")
        known_blobs = (
            {str(h).strip().lower() for h in raw_known} if isinstance(raw_known, list) else set()
        )
        exported = export_state(since=since, include_blobs=include_blobs, known_blobs=known_blobs)
        exported["ingestedCount"] = changes
        return exported


def _profiles_since(profiles: Dict[str, Dict[str, Any]], since: int) -> List[Dict[str, Any]]:
    """Perfis que chegaram ou mudaram desde `since` (hora de chegada ou data do cartão); sem `since`, todos.

    A guardada com o topo de outra conta não sai: enganaria o aparelho da conta citada nele.
    """

    def exported_at(card: Dict[str, Any]) -> int:
        """Maior entre a hora de chegada e a data do cartão."""
        return max(genesis_guard.positive_ms(card.get("receivedAt")), _item_timestamp(card))

    kept = (c for route_id, c in profiles.items() if _is_account_top(c, route_id))
    return sorted((c for c in kept if exported_at(c) >= since), key=exported_at)


def _filter_since(mapping: Dict[str, Dict[str, Any]], since: int) -> List[Dict[str, Any]]:
    """Filtra os itens com carimbo >= `since` (se positivo) e os ordena por tempo."""
    items = list(mapping.values())
    if since > 0:
        items = [it for it in items if _item_timestamp(it) >= since]
    items.sort(key=_item_timestamp)
    return items


def _load_blobs_for_export(
    state: Dict[str, Any], include_blobs: bool, known_blobs: Optional[set[str]] = None
) -> List[Dict[str, Any]]:
    """Lista os blobs a exportar, com ou sem o conteúdo, omitindo os que o cliente já conhece."""
    excluded = known_blobs or set()
    if not include_blobs:
        return [v for k, v in state["blobs"].items() if k not in excluded]
    loaded = []
    for blob_hash in state["blobs"]:
        if blob_hash in excluded:
            continue
        blob_obj = get_blob(blob_hash)
        if blob_obj:
            loaded.append(blob_obj)
    return loaded


def _state_counts(state: Dict[str, Any]) -> Dict[str, int]:
    """Conta posts, tombstones, perfis, manifestos e blobs do estado."""
    return {
        "posts": len(state["posts"]),
        "tombstones": len(state["tombstones"]),
        "profiles": len(state["profiles"]),
        "manifests": len(state["manifests"]),
        "blobs": len(state["blobs"]),
    }


def export_state(
    since: int = 0, include_blobs: bool = True, known_blobs: Optional[set[str]] = None
) -> Dict[str, Any]:
    """Exporta o estado (itens desde `since`, blobs opcionais) para um cliente que sincroniza."""
    with _MEMORY_LOCK:
        state = load_state()
        return {
            "status": "ok",
            "mode": "zero-central-memory",
            "revision": state["revision"],
            "updatedAt": state["updatedAt"],
            "memoryDir": str(MEMORY_DIR),
            "counts": _state_counts(state),
            "posts": _filter_since(state["posts"], since),
            "tombstones": _filter_since(state["tombstones"], since),
            "profiles": _profiles_since(state["profiles"], since),
            "manifests": _filter_since(state["manifests"], since),
            "blobs": _load_blobs_for_export(state, include_blobs, known_blobs),
        }


def get_status_summary() -> Dict[str, Any]:
    """Devolve o resumo de status da memória central (revisão, contagens e arquivos)."""
    with _MEMORY_LOCK:
        state = load_state()
        state_file, bak_file, _, _ = _state_paths()
        return {
            "status": "ok",
            "mode": "zero-central-memory",
            "revision": state["revision"],
            "updatedAt": state["updatedAt"],
            "memoryDir": str(MEMORY_DIR),
            "persistedOnDisk": state_file.is_file(),
            "backupOnDisk": bak_file.is_file(),
            "counts": _state_counts(state),
        }
