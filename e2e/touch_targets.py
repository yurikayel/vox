"""Helper de E2E: mede alvos de toque pequenos e texto miúdo numa página do Playwright.

Percorre os elementos interativos visíveis (`button`, `a[href]`, `input`, `select`, `textarea`, `[role=button]` e
`[tabindex]` clicável) e devolve os que ficam abaixo de 44x44 px (`boundingBox()`), mais os textos com `font-size`
computado abaixo de 12 px. Ignora elementos ocultos, desabilitados, `input[type=hidden]`, tudo dentro de `<canvas>`,
caixas de até 2 px (`sr-only`) e o que fica todo fora da tela (como o atalho "Pular para o conteúdo").
Só Playwright: nenhuma dependência nova. Não decide nada sozinho: quem chama escolhe se a lista vira relatório ou falha.
Uso: `from touch_targets import medir_pagina` e `medir_pagina(page)` devolve `{"alvos": [...], "textos": [...]}`.
"""

ALVO_MIN_PX = 44
FONTE_MIN_PX = 12
_SELETOR = "button, a[href], input, select, textarea, [role=button], [tabindex]"
_TEXTO_MAX = 60

_COLETA_JS = """([seletor, fonteMin]) => {
  const visivel = (e) => e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
  const nomeDe = (e) => {
    const id = e.id ? `#${e.id}` : '';
    const cls = [...e.classList].slice(0, 2).map((c) => `.${c}`).join('');
    const dado = [...e.attributes].filter((a) => a.name.startsWith('data-') && a.name !== 'data-tt-i').slice(0, 1)
      .map((a) => `[${a.name}${a.value ? `="${a.value}"` : ''}]`).join('');
    return `${e.tagName.toLowerCase()}${id}${cls}${dado}`;
  };
  const textoDe = (e) => (e.innerText || e.value || e.getAttribute('aria-label') || e.getAttribute('title') || e.placeholder || '')
    .replace(/\\s+/g, ' ').trim();
  const interativo = (e) => {
    if (e.matches('[tabindex]') && !e.matches('button, a[href], input, select, textarea, [role=button]')) {
      return e.getAttribute('tabindex') !== '-1' || e.matches('[role]');
    }
    return true;
  };
  const util = (e) => !e.closest('canvas') && !e.disabled && !e.closest('fieldset:disabled')
    && e.getAttribute('aria-disabled') !== 'true' && e.type !== 'hidden' && visivel(e);
  const alvos = [...document.querySelectorAll(seletor)].filter((e) => util(e) && interativo(e)).map((e, i) => {
    const achado = { i, seletor: nomeDe(e), texto: textoDe(e) };
    e.setAttribute('data-tt-i', String(i));
    return achado;
  });
  const textos = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const pai = n.parentElement;
    if (!pai || !n.nodeValue.trim() || pai.closest('canvas, script, style, noscript') || !visivel(pai)) continue;
    const px = parseFloat(getComputedStyle(pai).fontSize);
    if (px < fonteMin) textos.push({ seletor: nomeDe(pai), texto: n.nodeValue.replace(/\\s+/g, ' ').trim(), fonte_px: px });
  }
  return { alvos, textos };
}"""


def _recorta(texto):
    """Texto do elemento limitado a `_TEXTO_MAX` caracteres, para a tabela do relatório não estourar."""
    return texto if len(texto) <= _TEXTO_MAX else texto[: _TEXTO_MAX - 1] + "…"


def _caixa_do_alvo(page, indice):
    """`boundingBox()` do elemento marcado com `data-tt-i=indice`, ou `None` se ele sumiu ou não tem caixa."""
    return page.locator(f"[data-tt-i='{indice}']").first.bounding_box()


def _fora_da_tela_ou_so_leitor(caixa):
    """Verdadeiro para o que ninguém toca: caixa de até 2 px (texto só para leitor de tela) ou toda fora da tela (atalho que só aparece com foco)."""
    minusculo = caixa["width"] <= 2 and caixa["height"] <= 2
    return minusculo or caixa["x"] + caixa["width"] <= 0 or caixa["y"] + caixa["height"] <= 0


def _limpa_marcas(page):
    """Tira o atributo temporário `data-tt-i` que a coleta pôs nos elementos (a página volta como estava)."""
    page.evaluate("() => document.querySelectorAll('[data-tt-i]').forEach((e) => e.removeAttribute('data-tt-i'))")


def medir_pagina(page, alvo_min=ALVO_MIN_PX, fonte_min=FONTE_MIN_PX):
    """Mede a página atual e devolve os alvos pequenos e os textos miúdos.

    `alvo_min`: lado mínimo em px (padrão 44). `fonte_min`: `font-size` mínimo em px (padrão 12).
    Devolve `{"alvos": [{"seletor", "texto", "largura", "altura"}], "textos": [{"seletor", "texto", "fonte_px"}]}`.
    Um alvo entra na lista quando a largura ou a altura medida fica abaixo de `alvo_min`.
    """
    achados = page.evaluate(_COLETA_JS, [_SELETOR, fonte_min])
    pequenos = []
    try:
        for item in achados["alvos"]:
            caixa = _caixa_do_alvo(page, item["i"])
            if not caixa or _fora_da_tela_ou_so_leitor(caixa):
                continue
            if caixa["width"] < alvo_min or caixa["height"] < alvo_min:
                pequenos.append({
                    "seletor": item["seletor"],
                    "texto": _recorta(item["texto"]),
                    "largura": round(caixa["width"], 1),
                    "altura": round(caixa["height"], 1),
                })
    finally:
        _limpa_marcas(page)
    textos = [{**t, "texto": _recorta(t["texto"])} for t in achados["textos"]]
    return {"alvos": pequenos, "textos": textos}
