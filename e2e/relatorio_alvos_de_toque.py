#!/usr/bin/env python3
"""Relatório de alvos de toque (< 44 px) e texto miúdo (< 12 px) nas telas principais da Mesa, em modo relatório.

Sobe o cliente num servidor local, cria uma campanha com o papel Mestre e entra como jogador por convite, e mede,
em 390x844 e em 1280x800, o Acampamento, a Mesa, a Ficha e (só o Mestre) a tela do Mestre. A medição é do helper
`touch_targets.py`. Grava `alvos-de-toque.json` e `alvos-de-toque.md` na pasta de `--out` e imprime o resumo.
Em modo relatório termina sempre com código 0; com `VOX_TOUCH_STRICT=1` termina com 1 se houver algum alvo abaixo do mínimo.
Não é teste (o nome não começa com `test_`): fora do `test:e2e` e de qualquer check obrigatório.
Uso: `python e2e/relatorio_alvos_de_toque.py --out saida/`.
"""

import argparse
import json
import os
import pathlib
import sys
from collections import Counter

_E2E_DIR = pathlib.Path(__file__).resolve().parent
if str(_E2E_DIR) not in sys.path:
    sys.path.insert(0, str(_E2E_DIR))

from playwright.sync_api import sync_playwright

from test_mesa_sync_e2e import _generate_invite
from test_mesa_ttrpg_e2e import _goto_mesa, _join_as_player, _onboard_and_campaign, _set_viewer_gm
from test_vox_e2e import _close_ctx, _goto_ready, _new_isolated_page, _start_static_server
from touch_targets import ALVO_MIN_PX, FONTE_MIN_PX, medir_pagina

VIEWPORTS = [(390, 844), (1280, 800)]
_ESPERA_TELA_MS = 400


def _medir_tela(page, linhas, tela, papel, vp):
    """Mede a tela atual e acrescenta uma linha por achado em `linhas` (alvo ou texto miúdo)."""
    base = {"tela": tela, "papel": papel, "viewport": f"{vp[0]}x{vp[1]}"}
    page.wait_for_timeout(_ESPERA_TELA_MS)
    medido = medir_pagina(page)
    for a in medido["alvos"]:
        linhas.append({**base, "tipo": "alvo", "seletor": a["seletor"], "largura": a["largura"], "altura": a["altura"],
                       "texto": a["texto"]})
    for t in medido["textos"]:
        linhas.append({**base, "tipo": "texto", "seletor": t["seletor"], "fonte_px": t["fonte_px"], "texto": t["texto"]})


def _ir(page, url, tela):
    """Abre `url` e espera a tela `tela` da Dungeon aparecer."""
    page.goto(url, wait_until="domcontentloaded")
    page.locator(f".dungeon-sanctum[data-dungeon-screen='{tela}']").wait_for(state="visible", timeout=15000)


def _telas_do_mestre(gm, base, table_id, linhas, vp):
    """Telas do Mestre: Acampamento, Tela do Mestre, Mesa (visão de Mestre) e Ficha."""
    _ir(gm, f"{base}/#/dungeon", "acampamento")
    _medir_tela(gm, linhas, "acampamento", "mestre", vp)
    _ir(gm, f"{base}/#/dungeon/mestre/{table_id}", "mestre")
    _medir_tela(gm, linhas, "mestre", "mestre", vp)
    _goto_mesa(gm, base, table_id)
    _set_viewer_gm(gm)
    _medir_tela(gm, linhas, "mesa", "mestre", vp)
    _ir(gm, f"{base}/#/dungeon/ficha/lyra", "ficha")
    _medir_tela(gm, linhas, "ficha", "mestre", vp)


def _telas_do_jogador(kael, base, table_id, linhas, vp):
    """Telas do jogador que entrou pelo convite: Mesa, Acampamento e Ficha."""
    _medir_tela(kael, linhas, "mesa", "jogador", vp)
    _ir(kael, f"{base}/#/dungeon", "acampamento")
    _medir_tela(kael, linhas, "acampamento", "jogador", vp)
    _ir(kael, f"{base}/#/dungeon/ficha/lyra", "ficha")
    _medir_tela(kael, linhas, "ficha", "jogador", vp)


def _rodar_viewport(browser, base, vp, linhas):
    """Cria a campanha, o convite e mede as telas dos dois papéis num viewport."""
    ctx, gm, _, _ = _new_isolated_page(browser, base, viewport={"width": vp[0], "height": vp[1]})
    try:
        table_id = _onboard_and_campaign(gm, base, "Mestre Alvos", "Mesa Alvos")
        invite = _generate_invite(gm, base, table_id)
        kael = ctx.new_page()
        _join_as_player(kael, invite)
        _telas_do_jogador(kael, base, table_id, linhas, vp)
        _telas_do_mestre(gm, base, table_id, linhas, vp)
    finally:
        _close_ctx(ctx)


def coletar():
    """Sobe servidor e Chromium, mede os dois viewports e devolve a lista de achados (dicts)."""
    httpd, base = _start_static_server()
    linhas = []
    with sync_playwright() as pw:
        kw = {"headless": True, "args": ["--no-sandbox"]}
        if os.environ.get("CHROMIUM_EXECUTABLE_PATH"):
            kw["executable_path"] = os.environ["CHROMIUM_EXECUTABLE_PATH"]
        browser = pw.chromium.launch(**kw)
        try:
            for vp in VIEWPORTS:
                _rodar_viewport(browser, base, vp, linhas)
        finally:
            browser.close()
            httpd.shutdown()
            httpd.server_close()
    return linhas


def _celula(valor):
    """Texto seguro para célula de tabela Markdown (sem `|` nem quebra de linha)."""
    return str(valor).replace("|", "\\|").replace("\n", " ")


def tabela_markdown(linhas):
    """Relatório em Markdown: resumo por tela/papel/viewport e uma tabela de alvos e outra de texto miúdo."""
    alvos = [l for l in linhas if l["tipo"] == "alvo"]
    textos = [l for l in linhas if l["tipo"] == "texto"]
    out = [f"# Alvos de toque (< {ALVO_MIN_PX} px) e texto miúdo (< {FONTE_MIN_PX} px)", "", f"Alvos abaixo do mínimo: {len(alvos)}. Textos miúdos: {len(textos)}.", ""]
    resumo = Counter((l["tela"], l["papel"], l["viewport"], l["tipo"]) for l in linhas)
    out += ["| tela | papel | viewport | alvos | textos |", "|---|---|---|---|---|"]
    for tela, papel, vp in sorted({k[:3] for k in resumo}):
        out.append(f"| {tela} | {papel} | {vp} | {resumo[(tela, papel, vp, 'alvo')]} | {resumo[(tela, papel, vp, 'texto')]} |")
    out += ["", "## Alvos", "", "| tela | papel | viewport | seletor | tamanho | texto |", "|---|---|---|---|---|---|"]
    out += [f"| {l['tela']} | {l['papel']} | {l['viewport']} | `{_celula(l['seletor'])}` | {l['largura']}x{l['altura']} | {_celula(l['texto'])} |" for l in alvos]
    out += ["", "## Texto miúdo", "", "| tela | papel | viewport | seletor | fonte | texto |", "|---|---|---|---|---|---|"]
    out += [f"| {l['tela']} | {l['papel']} | {l['viewport']} | `{_celula(l['seletor'])}` | {l['fonte_px']} px | {_celula(l['texto'])} |" for l in textos]
    return "\n".join(out) + "\n"


def main(argv=None):
    """Roda a coleta, grava o JSON e o Markdown em `--out` e devolve o código de saída (0 em modo relatório)."""
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--out", default=".", help="pasta onde gravar alvos-de-toque.json e alvos-de-toque.md")
    args = ap.parse_args(argv)
    linhas = coletar()
    pasta = pathlib.Path(args.out)
    pasta.mkdir(parents=True, exist_ok=True)
    (pasta / "alvos-de-toque.json").write_text(json.dumps(linhas, ensure_ascii=False, indent=1), encoding="utf-8")
    md = tabela_markdown(linhas)
    (pasta / "alvos-de-toque.md").write_text(md, encoding="utf-8")
    print(md.split("## Alvos")[0])
    estrito = os.environ.get("VOX_TOUCH_STRICT") == "1"
    return 1 if estrito and any(l["tipo"] == "alvo" for l in linhas) else 0


if __name__ == "__main__":
    sys.exit(main())
