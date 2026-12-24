"""Abre o Chromium dos E2E sem saída para a rede: o único lugar de `e2e/` que pode chamar `launch`.

O navegador só resolve 127.0.0.1; qualquer outro nome falha, em HTTP, WebSocket e service worker (o `ctx.route` do
Playwright não pega WebSocket). As portas 3920 e 3921 também são barradas: o app aberto em loopback procura nelas um nó da
Vox e publicaria nele. A regra e a sinalização vazia ficam em `isolamento.json`, que `scripts/e2e-lib.mjs` também lê.
"""

import json
import os
import pathlib

_ISOLAMENTO = json.loads((pathlib.Path(__file__).resolve().parent / "isolamento.json").read_text("utf-8"))

# `nostrSignaling.enabled: false` é obrigatório: com `nostrRelays` vazio o app usa os relays embutidos no código.
SINALIZACAO_VAZIA = _ISOLAMENTO["sinalizacao"]


def abrir_navegador(pw, args=(), headless=True):
    """Chromium isolado. `args` soma opções; `CHROMIUM_EXECUTABLE_PATH` troca o binário."""
    opcoes = {"headless": headless, "args": ["--no-sandbox", *args, f"--host-resolver-rules={_ISOLAMENTO['regrasDeNome']}"]}
    if os.environ.get("CHROMIUM_EXECUTABLE_PATH"):
        opcoes["executable_path"] = os.environ["CHROMIUM_EXECUTABLE_PATH"]
    return pw.chromium.launch(**opcoes)
