"""Sinais de estado para os E2E: esperar o que a tela ou o armazenamento já mostram, em vez de um tempo fixo.

Medir um elemento logo depois do clique pega a animação de entrada no meio (o `modalPop` começa em `scale(0.96)`: um botão
de 44 px mede 42 px), e ler o `localStorage` logo depois de uma ação que assina ou confere assinatura pega o valor antigo.
Estes helpers esperam o sinal certo: animações finitas terminadas, o registro no estado pedido, ou o nó que parou de ser trocado.
"""

import uuid

_ASSENTOU = """async (el) => {
  const afeta = (a) => { const alvo = a.effect && a.effect.target; return !!alvo && (alvo === el || alvo.contains(el) || el.contains(alvo)); };
  const finita = (a) => Number.isFinite(a.effect.getComputedTiming().endTime);
  for (;;) {
    const vivas = document.getAnimations().filter((a) => afeta(a) && finita(a) && a.playState !== "finished" && a.playState !== "idle");
    if (!vivas.length) break;
    await Promise.allSettled(vivas.map((a) => a.finished));
  }
  await new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)));
  return el.getBoundingClientRect().toJSON();
}"""

_REGISTRO = """([chave, campo, valor]) => {
  let rec = null;
  try { rec = JSON.parse(localStorage.getItem(chave) || "null"); } catch { rec = null; }
  return !!rec && rec[campo] === valor;
}"""


_MESMO_NO = """([seletor, ms, chave]) => {
  const no = document.querySelector(seletor);
  const visto = window[chave];
  if (!no || !visto || visto.no !== no) { window[chave] = { no, desde: performance.now() }; return false; }
  if (performance.now() - visto.desde < ms) return false;
  delete window[chave];
  return true;
}"""


def caixa_assentada(locator, timeout=15000):
    """Retângulo `{x, y, width, height}` do elemento depois de terminarem as animações e transições finitas que o afetam.

    Conta as do próprio elemento, as dos ancestrais e as dos descendentes; animação infinita (um indicador girando) não
    segura a espera. Espera o elemento ficar visível antes de medir.
    """
    locator.wait_for(state="visible", timeout=timeout)
    return locator.evaluate(_ASSENTOU, timeout=timeout)


def espera_registro(page, chave, campo, valor, timeout=15000):
    """Espera o registro JSON em `localStorage[chave]` ter `campo` igual a `valor` (o estado gravado, não a tela)."""
    page.wait_for_function(_REGISTRO, arg=[chave, campo, valor], timeout=timeout)


def espera_texto(page, trecho, timeout=15000):
    """Espera o texto visível da página conter `trecho`, sem diferenciar maiúsculas de minúsculas."""
    page.wait_for_function("(t) => document.body.innerText.toLowerCase().includes(t)", arg=trecho.lower(), timeout=timeout)


def espera_no_estavel(page, seletor, ms=500, timeout=15000):
    """Espera `seletor` apontar para o mesmo nó do DOM durante `ms` seguidos; se a tela o troca ou o tira, a conta recomeça.

    Serve para tela que se redesenha depois de já estar visível. Só enxerga trocas mais próximas que `ms`: quando a ação
    dá um sinal de que terminou, espere esse sinal antes.
    """
    page.wait_for_function(_MESMO_NO, arg=[seletor, ms, f"__noEstavel{uuid.uuid4().hex}"], timeout=timeout)
