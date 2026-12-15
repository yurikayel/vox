"""E2E Playwright — post memento na Praça e perfil memento (`#/memento/<slug>`).

Em 375x812 e 1280x800: tocar no cartão abre o perfil do autor; tocar em Guardar não navega e liga o `aria-pressed`;
a citação encaixa sem corte (o miolo não transborda e a letra fica em 15 px ou mais); o hover pinta o nome de menta; a
última linha da citação tem pelo menos 3 palavras. Todo o acervo cabe num cartão de 280 px, nos dois temas, e o perfil
não corta nenhum cartão a 320 px de tela. Sem o encaixe (offline) o cartão cresce em vez de cortar, e abaixo do menor
cartão o encaixe tira a marca em vez de cortar. Execução: `python -m unittest e2e.test_memento_e2e`.
"""

import pathlib
import sys

_E2E_DIR = pathlib.Path(__file__).resolve().parent
if str(_E2E_DIR) not in sys.path:
    sys.path.insert(0, str(_E2E_DIR))

from test_vox_e2e import PlaywrightE2EHarness, _close_ctx, _complete_onboarding, _new_isolated_page

_MENTAS = ("rgb(120, 214, 207)", "rgb(0, 106, 101)")

_MEDIR = """() => {
  const card = document.querySelector('.sv-memento');
  const meio = card.querySelector('.sv-memento-meio');
  const texto = card.querySelector('.sv-memento-texto p');
  const no = texto.firstChild;
  const tops = [];
  const re = /[^\\s]+/g;  // \\s inclui o U+00A0: cada palavra conta, mesmo as presas
  let m;
  while ((m = re.exec(no.textContent))) {
    const r = document.createRange();
    r.setStart(no, m.index);
    r.setEnd(no, m.index + m[0].length);
    const rects = r.getClientRects();
    tops.push(Math.round(rects[rects.length - 1].top));
  }
  const ultima = Math.max(...tops);
  return {fit: card.hasAttribute('data-fit'), cabe: meio.scrollHeight <= meio.clientHeight,
          px: parseFloat(getComputedStyle(card.querySelector('.sv-memento-texto')).fontSize),
          palavrasNaUltima: tops.filter((t) => t === ultima).length, linhas: new Set(tops).size,
          quadrado: Math.abs(card.offsetWidth - card.offsetHeight) <= 1};
}"""

# Cartão cortado: com o encaixe, o miolo transborda; sem ele, o rodapé sai do cartão. Devolve os ids.
_CORTES = """((cards) => [...cards].filter((c) => {
  const meio = c.querySelector('.sv-memento-meio');
  const fundo = c.getBoundingClientRect().bottom;
  return meio.scrollHeight > meio.clientHeight || c.querySelector('.sv-memento-rodape').getBoundingClientRect().bottom > fundo + 0.5;
}).map((c) => c.dataset.mementoId))"""

_ACERVO = """async (encaixe) => {
  const [{ FRASES }, { renderMementoPost }, { observarMementos }] = await Promise.all([
    import('./js/data/frases-dominio-publico.js'), import('./js/render/frase-do-dia.js'), import('./js/render/memento-fit.js')]);
  const r = document.getElementById('r');
  r.innerHTML = FRASES.map((f) => renderMementoPost(f)).join('');
  await document.fonts.ready;
  if (encaixe) observarMementos(r);
  return """ + _CORTES + """(r.querySelectorAll('.sv-memento'));
}"""


# Aspa pendurada: o retângulo da aspa (o `::before` de `.sv-memento-texto`, medido pelo estilo calculado, que o
# navegador resolve em px) tem de ficar inteiro dentro do miolo, que corta o que sai dele com o encaixe ligado, e à
# esquerda da citação, sem cobrir o texto.
# Cada caso: a citação mais curta a 26 px e a mais longa a 15 px, com a marca `data-fit` e sem transbordar.
_ASPA = """async (px) => {
  const [{ FRASES }, { renderMementoPost }] = await Promise.all([
    import('./js/data/frases-dominio-publico.js'), import('./js/render/frase-do-dia.js')]);
  const porTamanho = [...FRASES].sort((a, b) => a.texto.length - b.texto.length);
  const f = px >= 26 ? porTamanho[0] : porTamanho[porTamanho.length - 1];
  const r = document.getElementById('r');
  r.innerHTML = renderMementoPost(f);
  await document.fonts.ready;
  const card = r.querySelector('.sv-memento');
  card.setAttribute('data-fit', '');
  const texto = card.querySelector('.sv-memento-texto');
  texto.style.fontSize = px + 'px';
  const meio = card.querySelector('.sv-memento-meio').getBoundingClientRect();
  const t = texto.getBoundingClientRect();
  const cs = getComputedStyle(texto, '::before');
  // Posicionada, a aspa sai do canto da citação pelo left/top; na coluna da grade, começa no canto.
  const solta = cs.position === 'absolute';
  const aspa = {left: t.left + (solta ? parseFloat(cs.left) : 0), top: t.top + (solta ? parseFloat(cs.top) : 0),
                width: parseFloat(cs.width), height: parseFloat(cs.height)};
  const inicioDoTexto = texto.querySelector('p').getBoundingClientRect().left;
  // Tinta do glifo dentro da própria caixa (que corta o que sai dela): linha de base = meia entrelinha + ascendente.
  const ctx = document.createElement('canvas').getContext('2d');
  ctx.font = `${cs.fontSize} ${cs.fontFamily}`;
  const g = ctx.measureText('\u201C');
  const base = (parseFloat(cs.lineHeight) - g.fontBoundingBoxAscent - g.fontBoundingBoxDescent) / 2 + g.fontBoundingBoxAscent;
  const tinta = {top: base - g.actualBoundingBoxAscent, bottom: base + g.actualBoundingBoxDescent,
                 left: -g.actualBoundingBoxLeft, right: g.actualBoundingBoxRight};
  const m = card.querySelector('.sv-memento-meio');
  return {id: f.id, cabe: m.scrollHeight <= m.clientHeight, cor: cs.color, fonte: parseFloat(cs.fontSize), inicioDoTexto, tinta,
          aspa, meio: {left: meio.left, top: meio.top, right: meio.right, bottom: meio.bottom}};
}"""


class MementoE2ETests(PlaywrightE2EHarness):
    """Post memento: navegação, guardar, encaixe, hover e última linha."""

    def _praca(self, largura, altura):
        ctx, page, _e, _ = _new_isolated_page(self.browser, self.base_url, viewport={"width": largura, "height": altura})
        page.goto(f"{self.base_url}/#/", wait_until="domcontentloaded")
        _complete_onboarding(page, "Memento E2E")
        page.locator(".sv-memento").first.wait_for(state="visible", timeout=15000)
        page.wait_for_function("() => document.querySelector('.sv-memento')?.hasAttribute('data-fit')", timeout=15000)
        return ctx, page

    def _confere(self, largura, altura):
        ctx, page = self._praca(largura, altura)
        try:
            m = page.evaluate(_MEDIR)
            self.assertTrue(m["fit"] and m["cabe"], f"citação transborda: {m}")
            self.assertGreaterEqual(m["px"], 15, m)
            self.assertLessEqual(m["px"], 26, m)
            self.assertTrue(m["quadrado"], m)
            if m["linhas"] > 1:
                self.assertGreaterEqual(m["palavrasNaUltima"], 3, f"última linha curta: {m}")

            card = page.locator(".sv-memento").first
            card.hover()
            cor = page.evaluate("() => getComputedStyle(document.querySelector('.sv-memento-nome')).color")
            self.assertIn(cor, _MENTAS, "o hover pinta o texto de menta")

            salvar = card.locator("[data-memento-save]")
            salvar.click()
            page.wait_for_function("() => document.querySelector('[data-memento-save]').getAttribute('aria-pressed') === 'true'", timeout=10000)
            self.assertIn(page.evaluate("() => location.hash"), ("", "#/"), "Guardar não navega")

            card.click()  # o centro é a citação, coberta pelo link do cartão
            page.wait_for_function("() => location.hash.startsWith('#/memento/')", timeout=10000)
            page.locator(".sv-mp-cabeca h1").wait_for(state="visible", timeout=15000)
            self.assertGreaterEqual(page.locator(".sv-mp-lista .sv-memento").count(), 1)
            self.assertIn("· Vox", page.title())
        finally:
            _close_ctx(ctx)

    def test_01_celular(self):
        self._confere(375, 812)

    def test_02_desktop(self):
        self._confere(1280, 800)

    def test_09_salvos_mostra_citacoes_guardadas(self):
        ctx, page = self._praca(375, 812)
        try:
            card = page.locator(".sv-memento").first
            mid = card.get_attribute("data-memento-id")
            card.locator("[data-memento-save]").click()
            page.wait_for_function("() => document.querySelector('[data-memento-save]').getAttribute('aria-pressed') === 'true'", timeout=10000)
            page.evaluate("""async () => {
              const me = await (await import('./js/identity/index.js')).getRouteId();
              location.hash = `#/u/${encodeURIComponent(me)}?tab=saved`;
            }""")
            secao = page.locator("#profile-tab-content .sv-memento-salvos")
            secao.wait_for(state="visible", timeout=15000)
            self.assertEqual(secao.get_by_role("heading", name="Citações guardadas").count(), 1)
            self.assertEqual(secao.locator(f'.sv-memento[data-memento-id="{mid}"]').count(), 1)
            primeiro = page.evaluate("() => document.querySelector('#profile-tab-content').firstElementChild.className")
            self.assertIn("sv-memento-salvos", primeiro, "a seção vem acima dos posts")
            page.wait_for_function("() => document.querySelector('.sv-memento-salvos .sv-memento')?.hasAttribute('data-fit')", timeout=15000)
        finally:
            _close_ctx(ctx)

    def test_10_compartilhar_offline_copia_o_link(self):
        # Sem o módulo de compartilhar (offline antes de entrar no cache): o clique copia o link e avisa.
        ctx, page = self._praca(375, 812)
        try:
            ctx.grant_permissions(["clipboard-read", "clipboard-write"], origin=self.base_url)
            page.route("**/js/app/memento-actions.js", lambda r: r.abort())
            card = page.locator(".sv-memento").first
            mid = card.get_attribute("data-memento-id")
            slug = card.locator(".sv-memento-link").get_attribute("href")
            card.locator("[data-memento-share]").click()
            page.locator(".vox-toast").filter(has_text="Link copiado.").wait_for(state="attached", timeout=10000)
            copiado = page.evaluate("() => navigator.clipboard.readText()")
            self.assertTrue(copiado.endswith(f"{slug}?c={mid}"), copiado)
            self.assertTrue(copiado.startswith(self.base_url), copiado)
            self.assertIn(page.evaluate("() => location.hash"), ("", "#/"), "compartilhar não navega")
        finally:
            _close_ctx(ctx)

    def test_03_slug_inexistente(self):
        ctx, page = self._praca(375, 812)
        try:
            page.evaluate("() => { location.hash = '#/memento/xyz'; }")
            page.get_by_role("heading", name="Perfil não encontrado").wait_for(state="visible", timeout=15000)
            self.assertEqual(page.locator("a[href='#/']").filter(has_text="Ir para a Praça").count(), 1)
        finally:
            _close_ctx(ctx)

    def _pagina_isolada(self, largura, tema="dark", altura=800):
        """Página com o CSS do app e um `#r` da largura da tela, sem o app em volta."""
        ctx, page, _e, _ = _new_isolated_page(self.browser, self.base_url, viewport={"width": largura, "height": altura})
        css = "".join(f'<link rel="stylesheet" href="css/{f}.css">' for f in ("style", "agora", "sv-tokens", "sv-agora"))
        html = f'<!doctype html><html data-color-mode="{tema}"><head>{css}</head><body style="margin:0"><div id="r"></div></body></html>'
        ctx.route(f"{self.base_url}/__isolada.html", lambda r: r.fulfill(status=200, content_type="text/html", body=html))
        page.goto(f"{self.base_url}/__isolada.html", wait_until="load")
        return ctx, page

    def test_08_aspa_inteira_dentro_do_miolo(self):
        bronzes = ("rgb(231, 194, 107)", "rgb(133, 79, 11)")
        for largura in (280, 375, 1280):
            ctx, page = self._pagina_isolada(largura)
            try:
                for px in (15, 26):
                    m = page.evaluate(_ASPA, px)
                    caso = f"{largura} px de tela, citação de {px} px: {m}"
                    self.assertTrue(m["cabe"], f"pré-condição, a citação cabe: {caso}")
                    a, meio = m["aspa"], m["meio"]
                    self.assertGreater(a["width"], 0, caso)
                    self.assertGreaterEqual(a["left"], meio["left"] - 0.5, f"aspa cortada à esquerda: {caso}")
                    self.assertGreaterEqual(a["top"], meio["top"] - 0.5, f"aspa cortada em cima: {caso}")
                    self.assertLessEqual(a["left"] + a["width"], meio["right"] + 0.5, caso)
                    self.assertLessEqual(a["top"] + a["height"], meio["bottom"] + 0.5, f"aspa cortada embaixo: {caso}")
                    self.assertLessEqual(a["left"] + a["width"], m["inicioDoTexto"] + 0.5, f"aspa sobre a citação: {caso}")
                    tinta = m["tinta"]
                    self.assertTrue(tinta["top"] >= 0 and tinta["bottom"] <= a["height"], f"glifo cortado pela caixa: {caso}")
                    self.assertTrue(tinta["left"] >= 0 and tinta["right"] <= a["width"], f"glifo cortado pela caixa: {caso}")
                    self.assertGreaterEqual(m["fonte"], 40, f"aspa grande: {caso}")
                    self.assertIn(m["cor"], bronzes, f"aspa em bronze: {caso}")
            finally:
                _close_ctx(ctx)

    def _acervo_em(self, largura, tema, encaixe=True):
        """Todas as citações numa página isolada com o CSS do app, em cartões de `largura` px, com o encaixe ligado."""
        ctx, page, _e, _ = _new_isolated_page(self.browser, self.base_url)
        css = "".join(f'<link rel="stylesheet" href="css/{f}.css">' for f in ("style", "agora", "sv-tokens", "sv-agora"))
        html = f'<!doctype html><html data-color-mode="{tema}"><head>{css}</head><body><div id="r" style="width:{largura}px"></div></body></html>'
        ctx.route(f"{self.base_url}/__acervo.html", lambda r: r.fulfill(status=200, content_type="text/html", body=html))
        try:
            page.goto(f"{self.base_url}/__acervo.html", wait_until="load")
            return page.evaluate(_ACERVO, encaixe), ctx
        except Exception:
            _close_ctx(ctx)
            raise

    def test_04_acervo_cabe_no_menor_cartao(self):
        # O menor cartão real: 288 px no perfil a 320 px de tela; 280 px dá folga para a serifa de cada aparelho.
        for tema in ("dark", "light"):
            falhas, ctx = self._acervo_em(280, tema)
            _close_ctx(ctx)
            self.assertEqual(falhas, [], f"{tema}: citações que não cabem em 280 px")

    def test_06_sem_encaixe_o_cartao_cresce(self):
        # Offline sem `memento-fit.js` (ou no 3G até o import chegar): nenhum rodapé sai do cartão, mesmo em 240 px.
        for largura in (320, 280, 240):
            falhas, ctx = self._acervo_em(largura, "dark", encaixe=False)
            _close_ctx(ctx)
            self.assertEqual(falhas, [], f"{largura} px sem encaixe: rodapé fora do cartão")

    def test_07_encaixe_nunca_corta(self):
        # Abaixo do menor cartão, o que não cabe com 15 px perde a marca do encaixe e o cartão cresce.
        falhas, ctx = self._acervo_em(200, "dark")
        _close_ctx(ctx)
        self.assertEqual(falhas, [], "200 px com encaixe: citação cortada")

    def test_05_perfil_a_320(self):
        ctx, page = self._praca(320, 740)
        try:
            page.evaluate("() => { location.hash = '#/memento/texto-oficial'; }")
            page.locator(".sv-mp-cabeca h1").wait_for(state="visible", timeout=15000)
            page.wait_for_function("() => [...document.querySelectorAll('.sv-mp-lista .sv-memento')].every((c) => c.hasAttribute('data-fit'))", timeout=15000)
            falhas = page.evaluate(_CORTES + "(document.querySelectorAll('.sv-mp-lista .sv-memento'))")
            self.assertEqual(falhas, [], "cartões do perfil cortados a 320 px")
        finally:
            _close_ctx(ctx)
