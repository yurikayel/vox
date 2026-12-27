"""E2E Playwright: o texto do post em escrita sobrevive a recarregar e a fechar a aba, por conta, em 320 e 375 px e nos dois temas.

Só teclado para abrir, guardar (Esc), reabrir e descartar. Cobre também a assembleia e o aviso de dado pessoal. Execução: `python -m unittest e2e.test_rascunho_post_e2e`.
"""

import os
import pathlib
import sys

_E2E_DIR = pathlib.Path(__file__).resolve().parent
if str(_E2E_DIR) not in sys.path:
    sys.path.insert(0, str(_E2E_DIR))

from sinais import espera_no_estavel, espera_texto
from test_vox_e2e import PlaywrightE2EHarness, _close_ctx, _complete_onboarding, _goto_ready, _new_isolated_page

_FAIXA = "#feed-inline-composer .inline-composer-collapsed"
_CAMPO = "#inline-topic-body"
_AVISO = "#inline-draft-status"
_DESCARTAR = "#btn-inline-draft-discard"
_GUARDADO = """(t) => Object.keys(localStorage).some((k) => k.startsWith('vox-post-drafts-v1:') && localStorage.getItem(k).includes(t))"""
_CABE = "() => document.documentElement.scrollWidth <= document.documentElement.clientWidth"
_CONTRASTE = """(sel) => {
  const lum = (c) => { const v = c.map((x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; });
    return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
  const cor = (s) => { const x = document.createElement('canvas').getContext('2d'); x.fillStyle = s; x.fillRect(0, 0, 1, 1);
    return [...x.getImageData(0, 0, 1, 1).data]; };
  let e = document.querySelector(sel); const texto = cor(getComputedStyle(e).color).slice(0, 3); let fundo = [255, 255, 255];
  for (; e; e = e.parentElement) { const f = cor(getComputedStyle(e).backgroundColor); if (f[3] === 255) { fundo = f.slice(0, 3); break; } }
  const [a, b] = [lum(texto), lum(fundo)].sort((x, y) => y - x); return (a + 0.05) / (b + 0.05);
}"""

_COMUNIDADE = """async () => {
  const id = await import('/js/identity/index.js'); const c = await import('/js/cache-node.js');
  await c.saveLocalPost(await id.signPayload({ id: 'c_teste', type: 'community', communityId: 'teste', title: 'Teste', category: 'bairro',
    description: 'd', visibility: 'public', language: 'Português', createdAt: Date.now() }));
  await c.saveLocalPost(await id.signPayload({ id: `mem_teste_${await id.getRouteId()}`, type: 'membership', communityId: 'teste', joinedAt: Date.now() }));
  location.hash = '#/c/teste?tab=governance'; }"""
_CHEGA_POST = """async (titulo) => { (await import('/js/peers-events.js')).dispatchGossipPost(
  { id: 'topic_x', type: 'topic', communityId: 'teste', title: titulo, body: 'Oi', author: 'vx_outra', ts: Date.now() }); }"""
_VOTOS = """async () => (await (await import('/js/cache-node.js')).getLocalPosts({ type: 'vote', communityId: 'teste' })).map((v) => [v.author, v.blockReason])"""
_DUAS_CONTAS = """async () => {
  const id = await import('/js/identity/index.js'); const c = await import('/js/cache-node.js'); const a = await import('/js/app/assembly-ui.js');
  const ana = await id.getRouteId();
  await a.publishAssemblyConvocacao({ communityId: 'teste', title: 'Assembleia de dezembro', assemblyAgenda: '1. Quadra', eventAt: Date.now() + 1e9 });
  const { routeId: bia } = await id.createAdditionalAccount({ displayName: 'Bia' });
  await c.saveLocalPost(await id.signPayload({ id: `mem_teste_${bia}`, type: 'membership', communityId: 'teste', joinedAt: Date.now() }));
  await id.switchActiveAccount(ana);
  window.__contas = [ana, bia]; }"""
_MARCA = "(e) => { window.__campo = e; window.__painel = e.closest('[data-assembly-slot]'); }"
_CAMPO_FICOU = "() => window.__campo.isConnected && window.__campo === document.activeElement"
_PAINEL_NOVO = "() => !window.__painel.isConnected && !!document.querySelector('.assembly-composer')"
_CURSOR = "(e) => [e.selectionStart, e.selectionEnd]"


class RascunhoDoPostE2ETests(PlaywrightE2EHarness):
    """O que a pessoa escreveu e ainda não publicou não se perde nem passa a outra conta."""

    def _abrir(self, largura=375, tema="light"):
        ctx, page, erros, _ = _new_isolated_page(
            self.browser, self.base_url, viewport={"width": largura, "height": 720}, color_scheme=tema)
        self.addCleanup(_close_ctx, ctx)
        _goto_ready(page, f"{self.base_url}/#/")
        _complete_onboarding(page, "Ana Rascunho")
        # Aceitar o pacto redesenha a Ágora com o compositor já à vista: o aviso sai logo antes, e o nó novo fica.
        espera_texto(page, "Bem-vindo à Vox!")
        espera_no_estavel(page, "#feed-inline-composer")
        return ctx, page, erros

    def _escrever(self, page, texto):
        page.locator(_FAIXA).focus()
        page.keyboard.press("Enter")
        page.keyboard.type(texto)

    def _esperar_rascunho(self, page, texto):
        page.locator(_FAIXA, has_text=f"Rascunho: {texto}").wait_for(state="visible", timeout=15000)

    def _percurso_pelo_teclado(self, largura, tema):
        _ctx, page, erros = self._abrir(largura, tema)
        self._escrever(page, "Mutirão sábado na praça, às nove")
        page.reload(wait_until="domcontentloaded")
        self._esperar_rascunho(page, "Mutirão sábado")
        page.locator(_FAIXA).focus()
        page.keyboard.press("Enter")
        self.assertEqual(page.locator(_CAMPO).input_value(), "Mutirão sábado na praça, às nove")
        self.assertIn("guardado neste aparelho", page.locator(_AVISO).inner_text())
        self.assertTrue(page.evaluate(_CABE), "sem rolagem lateral")
        self.assertGreaterEqual(page.evaluate(_CONTRASTE, _AVISO), 4.5)
        self.assertGreaterEqual(page.locator(_DESCARTAR).bounding_box()["height"], 43.5)
        if os.environ.get("VOX_CAPTURAS"):
            page.locator("#feed-inline-composer").screenshot(path=os.path.join(os.environ["VOX_CAPTURAS"], f"aberto-{largura}-{tema}.png"))
        page.keyboard.press("Escape")
        self.assertTrue(page.locator(_FAIXA).evaluate("(e) => e === document.activeElement"), "o foco volta à faixa")
        self.assertTrue(page.evaluate(_CABE), "sem rolagem lateral com a faixa recolhida")
        if os.environ.get("VOX_CAPTURAS"):
            page.locator("#feed-inline-composer").screenshot(path=os.path.join(os.environ["VOX_CAPTURAS"], f"faixa-{largura}-{tema}.png"))
        page.keyboard.press("Enter")
        page.keyboard.press("Tab")
        self.assertTrue(page.locator(_DESCARTAR).evaluate("(e) => e === document.activeElement"), "Descartar vem logo depois do texto")
        page.keyboard.press("Enter")
        self.assertEqual(page.locator(_CAMPO).input_value(), "")
        self.assertFalse(page.evaluate(_GUARDADO, "Mutirão"))
        self.assertEqual(erros, [])

    def test_01_teclado_320_claro(self):
        self._percurso_pelo_teclado(320, "light")

    def test_02_teclado_320_escuro(self):
        self._percurso_pelo_teclado(320, "dark")

    def test_03_teclado_375_claro(self):
        self._percurso_pelo_teclado(375, "light")

    def test_04_teclado_375_escuro(self):
        self._percurso_pelo_teclado(375, "dark")

    def test_05_aba_morta_sem_aviso(self):
        ctx, page, _erros = self._abrir()
        page.evaluate("() => addEventListener('pagehide', (e) => e.stopImmediatePropagation(), true)")
        self._escrever(page, "aba morta")
        page.wait_for_function(_GUARDADO, arg="aba morta", timeout=5000)
        page.close()
        nova = ctx.new_page()
        _goto_ready(nova, f"{self.base_url}/#/")
        self._esperar_rascunho(nova, "aba morta")

    def test_06_publicar_apaga_e_desfazer_devolve(self):
        _ctx, page, erros = self._abrir()
        self._escrever(page, "feira livre no domingo")
        page.locator("#btn-inline-submit").click()
        artigo = page.locator("article", has_text="feira livre no domingo")
        artigo.wait_for(state="visible", timeout=15000)
        self.assertFalse(page.evaluate(_GUARDADO, "feira livre"))
        page.locator(".vox-toast-undo").click()
        self._esperar_rascunho(page, "feira livre no domingo")
        artigo.wait_for(state="detached", timeout=15000)
        page.reload(wait_until="domcontentloaded")
        self._esperar_rascunho(page, "feira livre no domingo")
        self.assertEqual(page.locator("article", has_text="feira livre no domingo").count(), 0)
        self.assertEqual(erros, [])

    def test_07_outra_conta_nao_ve(self):
        _ctx, page, _erros = self._abrir()
        ana = page.evaluate("async () => (await import('/js/identity/index.js')).getCachedRouteIdSync()")
        self._escrever(page, "segredo da Ana")
        page.evaluate("async () => { await (await import('/js/identity/index.js')).createAdditionalAccount({ displayName: 'Bia' }); }")
        self.assertEqual(page.locator(_CAMPO).input_value(), "", "o texto sai da tela já aberta")
        page.reload(wait_until="domcontentloaded")
        page.locator(_FAIXA).wait_for(state="visible", timeout=15000)
        self.assertNotIn("segredo", page.locator("#feed-inline-composer").inner_text())
        self.assertEqual(page.locator(_CAMPO).input_value(), "")
        page.evaluate("async (id) => { await (await import('/js/identity/index.js')).switchActiveAccount(id); }", ana)
        page.reload(wait_until="domcontentloaded")
        self._esperar_rascunho(page, "segredo da Ana")

    def test_08_armazenamento_cheio(self):
        _ctx, page, erros = self._abrir(320)
        self._escrever(page, "sem ")
        page.evaluate("() => { Storage.prototype.setItem = () => { throw new DOMException('cheio', 'QuotaExceededError'); }; }")
        page.keyboard.type("espaço")
        page.locator(_AVISO, has_text="Não deu para guardar").wait_for(state="visible", timeout=5000)
        self.assertEqual(page.locator(_CAMPO).input_value(), "sem espaço")
        self.assertTrue(page.evaluate(_CABE))
        self.assertEqual(erros, [])

    def test_09_sair_da_tela_avisa(self):
        _ctx, page, _erros = self._abrir()
        self._escrever(page, "volto depois")
        page.evaluate("() => { location.hash = '#/communities'; }")
        page.locator(".vox-toast", has_text="Rascunho guardado").wait_for(state="visible", timeout=5000)
        page.evaluate("() => { location.hash = '#/'; }")
        self._esperar_rascunho(page, "volto depois")

    def _assembleia(self, largura, tema):
        _ctx, page, erros = self._abrir(largura, tema)
        page.evaluate(_COMUNIDADE)
        page.locator(".assembly-composer summary").click()
        return page, erros

    def _escrever_com_post_chegando(self, page, campo, inicio, resto):
        """Escreve com o cursor no meio do texto; no meio da frase chega um post de outra pessoa."""
        campo.focus()
        page.keyboard.type(inicio)
        page.keyboard.press("ArrowLeft")
        campo.evaluate(_MARCA)
        antes = campo.evaluate(_CURSOR)
        page.evaluate(_CHEGA_POST, "Feira de troca")
        page.locator(".vox-toast", has_text="Feira de troca").first.wait_for(state="visible", timeout=5000)
        espera_no_estavel(page, "[data-assembly-slot]")
        self.assertTrue(page.evaluate(_CAMPO_FICOU), "o mesmo campo, com o foco")
        self.assertEqual(campo.evaluate(_CURSOR), antes)
        page.keyboard.type(resto)
        self.assertEqual(campo.input_value(), inicio[:-1] + resto + inicio[-1])

    def _acoes_com_o_segundo_item_em_escrita(self, page, voto, motivo):
        """Assina o 1º item, marca presença e muda o andamento: o motivo do 2º fica; ao assinar o 2º, a tela que esperava se atualiza."""
        segundo = voto.nth(1).locator("[name=blockReason]")
        segundo.fill("feira sem licença")
        voto.nth(0).locator("[name=choice]").select_option("block")
        for acao, pronto in (
            (voto.nth(0).locator("button[type=submit]"), "Voto assinado"),
            (page.locator('[data-assembly-action="rsvp"][data-choice="vou"]'), "Presença (RSVP) assinada"),
            (page.locator('[data-assembly-action="checkin"]'), "Check-in de presença"),
            (page.locator('[data-assembly-action="status"][data-status="em_andamento"]'), "Status pós-decisão"),
        ):
            page.evaluate("() => { window.__cartao = document.querySelector('[data-assembly-card]'); }")
            acao.click()
            page.locator(".vox-toast", has_text=pronto).first.wait_for(state="visible", timeout=15000)
            page.wait_for_function("() => !window.__cartao.isConnected", timeout=15000)
            self.assertEqual(segundo.input_value(), "feira sem licença", pronto)
        self.assertEqual(motivo.input_value(), "falta orçamento!", "o voto assinado volta com o motivo")
        page.evaluate("() => { window.__painel = document.querySelector('[data-assembly-slot]'); }")
        voto.nth(1).locator("[name=choice]").select_option("block")
        voto.nth(1).locator("button[type=submit]").click()
        page.wait_for_function(_PAINEL_NOVO, timeout=15000)

    def _percurso_da_assembleia(self, largura, tema):
        page, erros = self._assembleia(largura, tema)
        self._escrever_com_post_chegando(page, page.locator("#assembly-title"), "Assembleia de dezembr!", "o")
        page.locator("#assembly-agenda").fill("1. Quadra\n2. Feira")
        page.locator("#assembly-event-at").fill("2126-01-10T10:00")
        page.locator('[data-assembly-form="publish"] button[type=submit]').click()
        voto = page.locator('[data-assembly-form="vote"]')
        motivo = voto.nth(0).locator("[name=blockReason]")
        page.wait_for_function(_PAINEL_NOVO, timeout=15000)
        motivo.wait_for(state="visible", timeout=15000)
        espera_no_estavel(page, "[data-assembly-form=vote]", ms=1000)
        self._escrever_com_post_chegando(page, motivo, "falta orçament!", "o")
        self.assertTrue(page.evaluate(_CABE), "sem rolagem lateral")
        self._acoes_com_o_segundo_item_em_escrita(page, voto, motivo)
        self.assertEqual(erros, [])

    def test_10_assembleia_320_claro(self):
        self._percurso_da_assembleia(320, "light")

    def test_11_assembleia_320_escuro(self):
        self._percurso_da_assembleia(320, "dark")

    def test_15_quem_comeca_a_escrever_durante_a_carga_nao_perde_o_campo(self):
        page, _erros = self._assembleia(320, "light")
        page.wait_for_function("() => !!document.querySelector('#assembly-title')")
        titulo = page.locator("#assembly-title")
        titulo.evaluate(_MARCA)
        # No mesmo passo: o post chega, a tela começa a carregar os dados e a pessoa põe o foco no campo.
        page.evaluate(f"async (t) => {{ await ({_CHEGA_POST})(t); window.__campo.focus(); }}", "Feira de troca")
        page.keyboard.type("Assembleia")
        espera_no_estavel(page, "[data-assembly-slot]", ms=1500)
        self.assertTrue(page.evaluate(_CAMPO_FICOU))
        self.assertEqual(titulo.input_value(), "Assembleia")

    def test_16_texto_sem_foco_durante_a_carga_fica_e_a_troca_de_aba_funciona(self):
        page, _erros = self._assembleia(320, "light")
        titulo = page.locator("#assembly-title")
        titulo.wait_for(state="visible", timeout=15000)
        titulo.evaluate(_MARCA)
        page.evaluate(f"async (t) => {{ await ({_CHEGA_POST})(t); window.__campo.value = 'Assembleia'; }}", "Feira de troca")
        espera_no_estavel(page, "[data-assembly-slot]", ms=1500)
        self.assertTrue(page.evaluate("() => window.__campo.isConnected"))
        self.assertEqual(titulo.input_value(), "Assembleia")
        page.locator('.community-vox-page [role=tab]', has_text="Membros").click()
        page.wait_for_function("() => !window.__campo.isConnected", timeout=15000)

    def test_17_outra_aba_muda_a_conta_ou_o_nome(self):
        """O nome muda em outra aba: texto, foco e rolagem ficam. A conta vai de A a B e volta: o texto de uma não aparece na outra."""
        page, outra, motivo, ana, bia = self._assembleia_com_duas_contas(320)
        for conta, texto in ((bia, "texto de B"), (ana, "texto de A")):
            self._trocar_conta(page, outra, motivo, conta)
            self._escrever_e_mudar_o_nome(page, outra, motivo, texto)
        self._trocar_conta(page, outra, motivo, bia)

    def test_18_carteira_no_aparelho_nao_mistura_as_contas(self):
        """A cria uma carteira enquanto escreve e o texto fica. Com ela guardada, B não vê o texto de A, e o voto de B sai na primeira tentativa."""
        page, outra, motivo, ana, bia = self._assembleia_com_duas_contas(375)
        criar = "async () => { await (await import('/js/wallet.js')).generateNewWallet(); }"
        self._escrever_e_mudar_o_nome(page, outra, motivo, "texto de A", antes_do_nome=lambda: outra.evaluate(criar))
        self._trocar_conta(page, outra, motivo, bia)
        page.locator('[data-assembly-form="vote"] [name=choice]').select_option("block")
        motivo.fill("motivo de B")
        page.locator('[data-assembly-form="vote"] [type=submit]').click()
        page.wait_for_function(f"async () => ({_VOTOS})().then((v) => v.length > 0)", timeout=15000)
        self.assertEqual(page.evaluate(_VOTOS), [[bia, "motivo de B"]])
        self._trocar_conta(page, outra, motivo, ana)

    def _assembleia_com_duas_contas(self, largura):
        """Governança aberta pela conta A numa aba, e outra aba do navegador para mexer na conta."""
        ctx, page, _erros = self._abrir(largura)
        page.evaluate(_COMUNIDADE)
        page.evaluate(_DUAS_CONTAS)
        motivo = page.locator('[data-assembly-form="vote"] [name=blockReason]')
        outra = ctx.new_page()
        _goto_ready(outra, f"{self.base_url}/#/")
        ana, bia = page.evaluate("() => window.__contas")
        page.reload(wait_until="domcontentloaded")
        motivo.wait_for(state="visible", timeout=15000)
        return page, outra, motivo, ana, bia

    def _trocar_conta(self, page, outra, motivo, conta):
        """A conta muda pela outra aba, e o campo que aparece é novo e vazio."""
        motivo.evaluate("(e) => { window.__campo = e; }")
        outra.evaluate("async (id) => { await (await import('/js/identity/index.js')).switchActiveAccount(id); }", conta)
        page.wait_for_function("() => !window.__campo.isConnected", timeout=15000)
        motivo.wait_for(state="visible", timeout=15000)
        espera_no_estavel(page, "[data-assembly-form=vote]")
        self.assertEqual(motivo.input_value(), "")

    def _escrever_e_mudar_o_nome(self, page, outra, motivo, texto, antes_do_nome=lambda: None):
        """O nome muda pela outra aba enquanto a pessoa escreve: texto, foco e rolagem ficam."""
        motivo.focus()
        page.keyboard.type(texto)
        motivo.evaluate(_MARCA)
        antes = page.evaluate("() => scrollY")
        self.assertGreater(antes, 0, "o campo fica abaixo da dobra")
        antes_do_nome()
        outra.evaluate("async (n) => { (await import('/js/identity/index.js')).setDisplayName(n); }", f"Nome {texto[-1]}")
        page.wait_for_function("async (n) => (await import('/js/identity/index.js')).getDisplayName() === n", arg=f"Nome {texto[-1]}", timeout=15000)
        espera_no_estavel(page, "[data-assembly-slot]", ms=1500)
        self.assertTrue(page.evaluate(_CAMPO_FICOU), f"{texto}: o mesmo campo, com o foco")
        self.assertEqual(motivo.input_value(), texto)
        self.assertEqual(page.evaluate("() => scrollY"), antes, f"{texto}: a rolagem fica")

    def _percurso_do_aviso(self, largura, tema):
        _ctx, page, erros = self._abrir(largura, tema)
        self._escrever(page, "me liga joao@exemplo.org")
        page.locator("#btn-inline-submit").focus()
        page.keyboard.press("Enter")
        aviso = page.locator("#feed-inline-composer .vox-local-advisory")
        aviso.wait_for(state="visible", timeout=8000)
        self.assertTrue(page.locator('[data-advisory-action="review"]').evaluate("(e) => e === document.activeElement"), "o foco vai para o aviso")
        self.assertTrue(page.evaluate(_CABE), "sem rolagem lateral")
        self.assertIn("Seu texto parece ter um e-mail. Quem ler vai poder ver.", aviso.inner_text())
        for alvo in (".vox-local-advisory-heading", ".vox-advisory-review", ".vox-advisory-ignore"):
            self.assertGreaterEqual(page.evaluate(_CONTRASTE, alvo), 4.5, alvo)
        for botao in ("review", "publish-anyway"):
            self.assertGreaterEqual(page.locator(f'[data-advisory-action="{botao}"]').bounding_box()["height"], 43.5)
        if os.environ.get("VOX_CAPTURAS"):
            page.locator("#feed-inline-composer").screenshot(path=os.path.join(os.environ["VOX_CAPTURAS"], f"aviso-{largura}-{tema}.png"))
        page.locator(_CAMPO).focus()
        page.keyboard.press("Control+End")
        page.keyboard.type(" depois das 18h")
        page.wait_for_function(_GUARDADO, arg="depois das 18h", timeout=5000)
        page.locator('[data-advisory-action="publish-anyway"]').click()
        page.locator("article", has_text="joao@exemplo.org depois das 18h").wait_for(state="visible", timeout=15000)
        page.wait_for_function(f"(t) => !({_GUARDADO})(t)", arg="joao@exemplo.org", timeout=5000)
        page.reload(wait_until="domcontentloaded")
        page.locator(_FAIXA).wait_for(state="visible", timeout=15000)
        espera_no_estavel(page, "#feed-inline-composer")
        self.assertEqual(page.locator(_CAMPO).input_value(), "", "o rascunho do post publicado não volta")
        self.assertEqual(erros, [])

    def test_12_aviso_de_dado_pessoal_320_claro(self):
        self._percurso_do_aviso(320, "light")

    def test_13_aviso_de_dado_pessoal_320_escuro(self):
        self._percurso_do_aviso(320, "dark")

    def test_14_descartar_o_rascunho_leva_o_aviso_junto(self):
        _ctx, page, _erros = self._abrir(320)
        self._escrever(page, "me liga joao@exemplo.org")
        page.locator("#btn-inline-submit").click()
        aviso = page.locator("#feed-inline-composer .vox-local-advisory")
        aviso.wait_for(state="visible", timeout=8000)
        page.locator(_DESCARTAR).click()
        self.assertEqual(aviso.count(), 0)
