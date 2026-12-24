#!/usr/bin/env python3
"""Auditoria automatizável de acessibilidade (LAN-22, WCAG 2.2 AA básica) nas 10 rotas principais.

Roda num Chromium real (Playwright para Python, sem dependência nova), com uma conta local criada no onboarding e toda a
rede externa bloqueada, como o resto do e2e. Para cada rota mede, a 390 e a 1280 px: a árvore de acessibilidade (nome de
controles), a ordem de Tab (travas e foco visível, com contraste do foco), o contraste de texto e o alvo de toque de 24 px;
a 320 px o reflow, e a 640 px (1280 px a 200% de zoom) o reflow e o corte. Escreve um JSON; o relatório em `docs/a11y/` é
montado a partir dele.

Uso:
    python e2e/auditoria_a11y_rotas.py --out saida.json
Não roda no CI: serve para reexecutar a auditoria quando as telas mudarem.
"""
from __future__ import annotations

import argparse
import json
import pathlib
import sys
import time

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from navegador import abrir_navegador  # noqa: E402
from test_vox_e2e import (  # noqa: E402
    _close_ctx,
    _complete_onboarding,
    _goto_ready,
    _new_isolated_page,
    _start_static_server,
)
from playwright.sync_api import sync_playwright  # noqa: E402

ROTAS = [
    ("agora", "#/", "Ágora (feed)"),
    ("pessoas", "#/people", "Pessoas"),
    ("comunidade", "#/c/vox", "Comunidade"),
    ("topico", None, "Tópico (post aberto)"),
    ("compor", "#/compose/topic", "Novo tópico"),
    ("dm", "#/dm", "Mensagens diretas"),
    ("perfil", "#/perfil", "Perfil"),
    ("rede", "#/settings/network", "Configurar participação na rede"),
    ("status", "#/status", "Saúde da rede"),
    ("voxpedia", "#/voxpedia", "Voxpedia"),
    ("vote", "#/vote", "Vote"),
    ("comunidades", "#/communities", "Comunidades"),
    ("backup", "#/backup", "Backup da Senha Soberana"),
]

INTERATIVOS = "a[href], button, input:not([type=hidden]), select, textarea, summary, [role=button], [role=link], [role=tab], [role=checkbox], [role=switch], [tabindex]:not([tabindex='-1'])"

JS_CONTRASTE = r"""
() => {
  const parse = (c) => { const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(",").map(Number); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }; };
  const over = (top, bot) => ({ r: top.r * top.a + bot.r * (1 - top.a), g: top.g * top.a + bot.g * (1 - top.a), b: top.b * top.a + bot.b * (1 - top.a), a: 1 });
  const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); };
  const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const bgOf = (el) => {
    const stack = [];
    for (let n = el; n; n = n.parentElement) {
      const cs = getComputedStyle(n);
      if (cs.backgroundImage && cs.backgroundImage !== "none") return { indeterminado: true };
      const c = parse(cs.backgroundColor);
      if (c && c.a > 0) { stack.push(c); if (c.a === 1) break; }
    }
    let base = { r: 255, g: 255, b: 255, a: 1 };
    for (const c of stack.reverse()) base = over(c, base);
    return base;
  };
  const out = { falhas: [], indeterminados: 0, medidos: 0 };
  const seen = new Set();
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let t = walker.nextNode(); t; t = walker.nextNode()) {
    if (!t.nodeValue.trim()) continue;
    const el = t.parentElement;
    if (!el || ["SCRIPT", "STYLE", "NOSCRIPT"].includes(el.tagName)) continue;
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    if (r.width === 0 || r.height === 0 || cs.visibility === "hidden" || cs.display === "none" || parseFloat(cs.opacity) === 0) continue;
    const bg = bgOf(el);
    if (bg.indeterminado) { out.indeterminados++; continue; }
    const fgRaw = parse(cs.color);
    if (!fgRaw) continue;
    const fg = over(fgRaw, bg);
    const px = parseFloat(cs.fontSize);
    const bold = parseInt(cs.fontWeight, 10) >= 700;
    const grande = px >= 24 || (px >= 18.66 && bold);
    const min = grande ? 3 : 4.5;
    const rr = ratio(fg, bg);
    out.medidos++;
    if (rr < min) {
      const key = `${el.tagName}.${el.className}|${cs.color}|${cs.backgroundColor}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.falhas.push({ el: `${el.tagName.toLowerCase()}${el.id ? "#" + el.id : ""}${el.className && typeof el.className === "string" ? "." + el.className.trim().split(/\s+/).slice(0, 2).join(".") : ""}`, texto: t.nodeValue.trim().slice(0, 40), ratio: Math.round(rr * 100) / 100, minimo: min, fg: cs.color, bg: `rgb(${Math.round(bg.r)}, ${Math.round(bg.g)}, ${Math.round(bg.b)})` });
    }
  }
  return out;
}
"""

JS_ALVOS = r"""
(sel) => {
  const els = [...document.querySelectorAll(sel)].filter((el) => {
    const r = el.getBoundingClientRect(); const cs = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && cs.visibility !== "hidden" && cs.display !== "none" && !el.closest("[hidden]") && !el.disabled;
  });
  const rects = els.map((el) => el.getBoundingClientRect());
  const falhas = [];
  const cobertos = [];
  els.forEach((el, i) => {
    const r = rects[i];
    if (r.width >= 24 && r.height >= 24) return;
    const cs = getComputedStyle(el);
    const pai = el.parentElement;
    const emFluxo = pai && !/flex|grid/.test(getComputedStyle(pai).display) && pai.textContent.trim().length > el.textContent.trim().length;
    if ((el.tagName === "A" || el.tagName === "BUTTON") && emFluxo) return; // exceção do WCAG 2.5.8: controle dentro de frase (inline)
    const topo = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    if (r.top >= 0 && r.top < innerHeight && topo && topo !== el && !el.contains(topo) && !topo.contains(el)) { cobertos.push(`${el.tagName.toLowerCase()}${typeof el.className === "string" && el.className ? "." + el.className.trim().split(/\s+/)[0] : ""} coberto por ${topo.tagName.toLowerCase()}${typeof topo.className === "string" && topo.className ? "." + topo.className.trim().split(/\s+/)[0] : ""}`); return; }
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const conflita = rects.some((o, j) => {
      if (j === i) return false;
      const dx = Math.max(o.left - cx, 0, cx - o.right), dy = Math.max(o.top - cy, 0, cy - o.bottom);
      return Math.hypot(dx, dy) < 12; // círculo de 24 px de diâmetro centrado no alvo toca outro alvo
    });
    if (conflita) falhas.push({ el: `${el.tagName.toLowerCase()}${el.id ? "#" + el.id : ""}${typeof el.className === "string" && el.className ? "." + el.className.trim().split(/\s+/).slice(0, 2).join(".") : ""}`, texto: (el.getAttribute("aria-label") || el.textContent || "").trim().slice(0, 30), w: Math.round(r.width), h: Math.round(r.height) });
  });
  return { total: els.length, falhas, cobertos };
}
"""

JS_FOCO = r"""
() => {
  const el = document.activeElement;
  if (!el || el === document.body) return null;
  const parse = (c) => { const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(",").map(Number); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }; };
  const over = (top, bot) => ({ r: top.r * top.a + bot.r * (1 - top.a), g: top.g * top.a + bot.g * (1 - top.a), b: top.b * top.a + bot.b * (1 - top.a), a: 1 });
  const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); };
  const ratio = (a, b) => { const x = lum(a), y = lum(b); return Math.round(((Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)) * 100) / 100; };
  const bgOf = (n0) => { const st = []; for (let n = n0; n; n = n.parentElement) { const c = parse(getComputedStyle(n).backgroundColor); if (c && c.a > 0) { st.push(c); if (c.a === 1) break; } } let b = { r: 255, g: 255, b: 255, a: 1 }; for (const c of st.reverse()) b = over(c, b); return b; };
  const snap = () => { const cs = getComputedStyle(el); return { cs, outline: cs.outlineStyle !== "none" && parseFloat(cs.outlineWidth) > 0 ? parse(cs.outlineColor) : null, offset: parseFloat(cs.outlineOffset), sombra: cs.boxShadow && cs.boxShadow !== "none" ? cs.boxShadow : null, bordas: ["Top", "Right", "Bottom", "Left"].map((l) => ({ cor: parse(cs["border" + l + "Color"]), largura: parseFloat(cs["border" + l + "Width"]) })), bg: parse(cs.backgroundColor) }; };
  const f = snap();
  const fora = bgOf(el.parentElement || el);
  const dentro = bgOf(el);
  const foco = { outline: f.outline ? JSON.stringify(f.outline) : null, offset: f.offset, sombra: f.sombra, bg: f.bg };
  const candidatos = [];
  // contorno com offset >= 0 fica entre o elemento e a página: basta contrastar com um dos dois lados (o outro costuma ser a cor do próprio controle)
  if (f.outline) candidatos.push(["contorno", Math.max(ratio(over(f.outline, dentro), dentro), f.offset < 0 ? 0 : ratio(over(f.outline, fora), fora))]);
  const mc = f.sombra && f.sombra.match(/rgba?\([^)]+\)/); const sc = mc && parse(mc[0]);
  if (sc && sc.a > 0) candidatos.push(["sombra", ratio(over(sc, fora), fora)]);
  const r = el.getBoundingClientRect();
  const rect = { x: r.x, y: r.y, w: r.width, h: r.height };
  el.blur();
  const b = snap();
  el.focus();
  f.bordas.forEach((lado, i) => { if (lado.cor && b.bordas[i].cor && lado.largura > 0) candidatos.push(["borda", ratio(over(lado.cor, fora), over(b.bordas[i].cor, fora))]); });
  if (f.bg && b.bg) candidatos.push(["fundo", ratio(over(f.bg, fora), over(b.bg, fora))]);
  const melhor = candidatos.reduce((m, c) => (c[1] > m[1] ? c : m), ["nenhum", 0]);
  const cs = getComputedStyle(el);
  return { el: `${el.tagName.toLowerCase()}${el.id ? "#" + el.id : ""}${typeof el.className === "string" && el.className ? "." + el.className.trim().split(/\s+/).slice(0, 2).join(".") : ""}`, texto: (el.getAttribute("aria-label") || el.textContent || el.value || "").trim().slice(0, 30), ...rect, visivel: rect.w > 0 && rect.h > 0 && cs.visibility !== "hidden", indicador: melhor[0], contraste: melhor[1], gradiente: getComputedStyle(el).backgroundImage !== "none", candidatos, contorno: cs.outlineStyle + " " + cs.outlineWidth + " " + cs.outlineColor + " offset " + cs.outlineOffset, sombra: f.sombra };
}
"""

JS_TABULAVEIS = r"""
(sel) => [...document.querySelectorAll(sel)].filter((el) => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== "hidden" && !el.closest("[hidden]") && !el.disabled && el.tabIndex >= 0; }).length
"""

JS_ROTULOS = r"""
() => {
  const campos = [...document.querySelectorAll("input:not([type=hidden]):not([type=button]):not([type=submit]):not([type=checkbox]):not([type=radio]), select, textarea")].filter((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== "hidden" && !el.closest("[hidden]"); });
  const sem = campos.filter((el) => {
    if (el.getAttribute("aria-label")?.trim() || el.getAttribute("aria-labelledby") || el.closest("label")) return false;
    return !(el.id && document.querySelector(`label[for="${CSS.escape(el.id)}"]`));
  }).map((el) => ({ el: `${el.tagName.toLowerCase()}${el.id ? "#" + el.id : ""}`, tipo: el.type, placeholder: el.getAttribute("placeholder") || "" }));
  return { campos: campos.length, semRotuloVisivel: sem };
}
"""

JS_REFLOW = r"""
() => {
  const doc = document.documentElement;
  const largura = doc.clientWidth;
  const largos = [...document.querySelectorAll("body *")].filter((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.right > largura + 1 && getComputedStyle(el).position !== "fixed"; }).slice(0, 6).map((el) => `${el.tagName.toLowerCase()}${el.id ? "#" + el.id : ""}${typeof el.className === "string" && el.className ? "." + el.className.trim().split(/\s+/).slice(0, 2).join(".") : ""} (${Math.round(el.getBoundingClientRect().right)}px)`);
  return { rolaLateral: doc.scrollWidth > largura + 1, scrollWidth: doc.scrollWidth, clientWidth: largura, largos };
}
"""


def arvore_sem_nome(ctx, page):
    """Controles na árvore de acessibilidade do Chromium sem nome acessível (CDP)."""
    cdp = ctx.new_cdp_session(page)
    nos = cdp.send("Accessibility.getFullAXTree")["nodes"]
    papeis = {"button", "link", "textbox", "checkbox", "radio", "combobox", "switch", "tab", "menuitem", "searchbox", "slider", "spinbutton", "listbox", "option"}
    sem_nome, total = [], 0
    for n in nos:
        papel = (n.get("role") or {}).get("value")
        if n.get("ignored") or papel not in papeis:
            continue
        total += 1
        nome = ((n.get("name") or {}).get("value") or "").strip()
        if nome:
            continue
        try:
            d = cdp.send("DOM.describeNode", {"backendNodeId": n["backendDOMNodeId"]})["node"]
            attrs = dict(zip(d.get("attributes", [])[0::2], d.get("attributes", [])[1::2]))
            desc = f"{d['localName']}{'#' + attrs['id'] if 'id' in attrs else ''}{'.' + attrs['class'].split()[0] if attrs.get('class') else ''}"
        except Exception:
            desc = "?"
        sem_nome.append({"papel": papel, "el": desc})
    cdp.detach()
    return {"controles": total, "semNome": sem_nome}


def ordem_de_tab(page, limite=60):
    """Percorre o Tab; mede travas, foco visível (comparando pixels) e contraste do foco."""
    page.evaluate("() => { document.activeElement && document.activeElement.blur(); window.scrollTo(0, 0); }")
    tabulaveis = page.evaluate(JS_TABULAVEIS, INTERATIVOS)
    vistos, sequencia, sem_indicador, atencao, parados = {}, [], [], [], 0
    anterior = None
    for _ in range(min(limite, tabulaveis + 5)):
        page.keyboard.press("Tab")
        info = page.evaluate(JS_FOCO)
        if info is None:
            sequencia.append(None)
            continue
        chave = f"{info['el']}|{info['texto']}"
        parados = parados + 1 if chave == anterior else 0
        anterior = chave
        sequencia.append(chave)
        if chave in vistos:
            continue
        vistos[chave] = info
        if not info["visivel"]:
            sem_indicador.append({**info, "motivo": "foco em elemento sem caixa visível"})
            continue
        if info["contraste"] < 3 and info["gradiente"]:
            atencao.append({**info, "motivo": "fundo em gradiente: o contraste do contorno com o fundo do controle não é calculável aqui; conferir a olho"})
        elif info["contraste"] < 3:
            sem_indicador.append({**info, "motivo": f"melhor indicador de foco: {info['indicador']} com contraste {info['contraste']}:1 (< 3:1); candidatos {info['candidatos']}"})
    unicos = len(vistos)
    return {"tabulaveis": tabulaveis, "pressionados": len(sequencia), "unicos": unicos, "parouNoMesmo": parados >= 3, "foraDoDocumento": sum(1 for s in sequencia if s is None), "semIndicador": sem_indicador, "focoAConferir": atencao, "foco": list(vistos.values())}


def medir_rota(ctx, page, ro, largura, altura):
    page.set_viewport_size({"width": largura, "height": altura})
    page.wait_for_timeout(300)
    return {
        "arvore": arvore_sem_nome(ctx, page),
        "contraste": page.evaluate(JS_CONTRASTE),
        "alvos": page.evaluate(JS_ALVOS, INTERATIVOS),
        "rotulos": page.evaluate(JS_ROTULOS),
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", required=True)
    args = ap.parse_args()
    httpd, base = _start_static_server()
    resultado = {"quando": time.strftime("%Y-%m-%d"), "rotas": {}}
    with sync_playwright() as pw:
        browser = abrir_navegador(pw)
        ctx, page, erros, _ = _new_isolated_page(browser, base, viewport={"width": 1280, "height": 840})
        try:
            _goto_ready(page, f"{base}/#/")
            _complete_onboarding(page, "Auditoria A11y")
            page.locator("#feed-inline-composer .inline-composer-collapsed").click()
            page.locator("#inline-topic-body").fill("Mutirão na praça para a auditoria de acessibilidade #bairro")
            page.locator("#btn-inline-submit").click()
            mesh = page.locator("#btn-permanence-mesh")
            if mesh.is_visible():
                mesh.click()
            page.locator("article", has_text="auditoria de acessibilidade").first.wait_for(state="visible", timeout=15000)
            link = page.locator("article a[href^='#/t/']").first
            hash_topico = link.get_attribute("href") if link.count() else None
            for chave, hash_, nome in ROTAS:
                destino = hash_ or hash_topico
                r = {"nome": nome, "hash": destino, "viewports": {}}
                if not destino:
                    r["naoRodou"] = "não achei o link do tópico no feed"
                    resultado["rotas"][chave] = r
                    continue
                for (w, h) in ((390, 844), (1280, 840)):
                    page.set_viewport_size({"width": w, "height": h})
                    page.goto(f"{base}/{destino}", wait_until="domcontentloaded")
                    page.wait_for_timeout(1200)
                    medidas = medir_rota(ctx, page, r, w, h)
                    medidas["tab"] = ordem_de_tab(page)
                    r["viewports"][str(w)] = medidas
                for (w, h, rotulo) in ((320, 640, "reflow320"), (640, 420, "zoom200")):
                    page.set_viewport_size({"width": w, "height": h})
                    page.goto(f"{base}/{destino}", wait_until="domcontentloaded")
                    page.wait_for_timeout(1200)
                    r[rotulo] = page.evaluate(JS_REFLOW)
                resultado["rotas"][chave] = r
                print(f"{chave}: ok", flush=True)
            resultado["errosDePagina"] = erros
            resultado["viewportMeta"] = page.evaluate("() => document.querySelector('meta[name=viewport]')?.content || null")
        finally:
            _close_ctx(ctx)
            browser.close()
            httpd.shutdown()
    pathlib.Path(args.out).write_text(json.dumps(resultado, ensure_ascii=False, indent=1), encoding="utf8")


if __name__ == "__main__":
    main()
