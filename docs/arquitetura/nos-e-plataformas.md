# Nós e plataformas

> **Status:** canônico · **Owner:** mantenedor · **Revisado:** 2026-12-06

[← Raiz](../../README.md) · [← Arquitetura](./README.md)

- **Relay completo** (`relay/server.py`, porta 3920): cache, inbox de DM e espelho. Endpoints em [relay/README.md](../../relay/README.md).
- **Sinalização** (`relay/signaling.py`, porta 3921): ajuda a achar pares; roda em paralelo ao caminho Nostr.
- **Nós locais**, um por aparelho e só em `127.0.0.1`: **Vox Populi** (apoio leve) e **Vox Memoria** (memória perene). Taxonomia: [ADR-011](../adr/011-taxonomia-tripartite-produtos-vox.md).
- **Kit steward:** implanta o nó Vox Memoria em VPS: [steward-relay-kit.md](../operations/steward-relay-kit.md).
- **Android:** wrapper nativo em [android/](../../android/README.md).
- Hoje a gravação no Arweave está desligada; a preservação passa pela rede de seguidores.
