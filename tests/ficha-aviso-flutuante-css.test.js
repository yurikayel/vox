/**
 * @file CSS do aviso flutuante da Ficha (`sv-ficha.css`): fixo na viewport e sem captura de toque, abaixo do dock; no celular
 * e no tablet no TOPO da janela (abaixo da área segura, acima da faixa de demonstração e abaixo da faixa de conta local); em
 * tela larga acima da faixa de conta local; `max-width` que nunca passa da janela; contraste AA nos dois temas e borda do erro
 * acima de 3:1; botão Fechar com alvo de 44 px. O comportamento (prazo de 8 s, erro com Fechar, foco) está em
 * `ficha-aviso-flutuante.test.js`.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { assertMinTarget, assertNoImportant, assertVarsDefined, contrastRatio, readCss, readSaTokens, resolveVar, ruleBody } from "./helpers/css-contrato.js";

const FLUTUANTE = "dungeon-notice-float";

const css = readCss("sv-ficha.css");
const regraBase = /\.dungeon-notice-float \{([^}]*)\}/.exec(css)?.[1] ?? "";
const mediaMobile = /@media \(max-width: 63\.99em\) \{([\s\S]*?)\n\}/.exec(css)?.[1] ?? "";
const REM = 16;

/** Avalia `calc(a + b)` de `px`/`rem` com `var(--x, fallback)` trocado pelos valores dados e `env(...)` valendo 0 (só o que a folha usa). */
function avaliaCalc(valor, vars) {
  const semVar = valor.replace(/var\((--[\w-]+),\s*([^)]+)\)/g, (_m, nome, fallback) => (nome in vars ? `${vars[nome]}px` : fallback));
  const soma = /calc\((.+)\)/.exec(semVar)?.[1] ?? semVar;
  return soma.split("+").reduce((total, t) => {
    const termo = t.trim();
    if (/^env\(/.test(termo)) return total;
    const n = /^(-?\d*\.?\d+)(px|rem)$/.exec(termo);
    assert.ok(n, `termo que o avaliador entende: ${termo}`);
    return total + Number(n[1]) * (n[2] === "rem" ? REM : 1);
  }, 0);
}
const bottomDe = (corpo) => /bottom: ([^;]+);/.exec(corpo)?.[1] ?? "";

test("f) CSS na folha da Ficha: fixo, sem captura de toque, abaixo do dock (z-index), sem prazo em CSS (o prazo é do JS, que a pessoa pode ver)", () => {
  assert.match(regraBase, /position: fixed;/);
  assert.match(regraBase, /pointer-events: none;/, "não bloqueia o toque no que está embaixo");
  const z = Number(/z-index: (\d+);/.exec(regraBase)?.[1]);
  const zDock = Number(/z-index: (\d+);/.exec(ruleBody(readCss("agora.css"), ".dungeon-mobile-dock"))?.[1]);
  assert.ok(z > 0 && z < zDock, `z-index ${z} fica abaixo do dock (${zDock}) e acima do conteúdo`);
  assert.doesNotMatch(css, /@keyframes dungeon-notice-float|animation:[^;]*dungeon-notice/, "nenhum sumiço automático por CSS");
  assert.equal(readCss("agora.css").includes("dungeon-notice-float"), false, "o CSS do aviso saiu da folha legada (agora.css)");
});

/** Avalia o `max-width` do aviso para a largura de janela `vw`: `min(a, b)` de `rem` e `calc(100vw - N rem)` (só o que a folha usa). */
function avaliaMax(valor, vw) {
  const termo = (t) => {
    const calc = /^calc\(100vw - (\d*\.?\d+)rem\)$/.exec(t.trim());
    if (calc) return vw - Number(calc[1]) * REM;
    const rem = /^(\d*\.?\d+)rem$/.exec(t.trim());
    assert.ok(rem, `termo que o avaliador entende: ${t}`);
    return Number(rem[1]) * REM;
  };
  const min = /^min\((.+?),\s*(calc\(.+\))\)$/.exec(valor.trim());
  return min ? Math.min(termo(min[1]), termo(min[2])) : termo(valor);
}

test("f2) CSS (K11): o aviso nunca passa da largura da janela menos 2 rem, de 280 a 1920 px, e o teto em tela larga é 22 rem", () => {
  const max = /max-width: ([^;]+);/.exec(regraBase)?.[1];
  assert.equal(max, "min(22rem, calc(100vw - 2rem))", "teto de 22 rem ou a largura da tela menos 2 rem, o que for menor");
  for (const vw of [280, 320, 360, 390, 768, 1024, 1280, 1920]) {
    const largura = avaliaMax(max, vw);
    assert.ok(largura <= vw - 2 * REM, `${vw} px: ${largura}px cabem com 1 rem de cada lado`);
    assert.ok(largura <= 22 * REM, `${vw} px: ${largura}px não passam do teto de 22 rem`);
  }
  assert.equal(avaliaMax(max, 320), 288, "a 320 px sobram 16 px de cada lado");
  assert.equal(avaliaMax(max, 1920), 352, "em tela larga vale o teto de 22 rem");
});

test("g) CSS no celular e no tablet: o aviso fica no TOPO da janela (abaixo da área segura), acima da faixa do modo demonstração e abaixo da faixa de conta local", () => {
  assert.equal(/top: ([^;]+);/.exec(mediaMobile)?.[1], "calc(env(safe-area-inset-top, 0px) + 0.5rem)");
  assert.equal(avaliaCalc("calc(env(safe-area-inset-top, 0px) + 0.5rem)", {}), 8, "sem entalhe, 0,5 rem da borda de cima");
  assert.match(mediaMobile, /bottom: auto;/, "no topo: o bottom da tela larga sai");
  const z = Number(/z-index: (\d+);/.exec(mediaMobile)?.[1]);
  const zDemo = Number(/z-index: (\d+);/.exec(ruleBody(readCss("style.css"), ".demo-mode-banner"))?.[1]);
  const zConta = Number(/z-index: (?:var\(--z-faixa, )?(\d+)/.exec(ruleBody(readCss("style.css"), ".account-exit-banner"))?.[1]);
  assert.ok(z > zDemo && z < zConta, `z-index ${z}: acima da faixa de demonstração (${zDemo}), abaixo da faixa de conta (${zConta})`);
  assert.doesNotMatch(mediaMobile, /--exit-banner-clear/, "o aviso do celular não depende mais da distância da faixa de baixo");
});

test("g2) CSS em tela larga: o aviso fica no canto superior direito, abaixo das barras do topo, sem cobrir o formulário nem a faixa de baixo", () => {
  assert.equal(/top: ([^;]+);/.exec(regraBase)?.[1], "9rem");
  assert.equal(/right: ([^;]+);/.exec(regraBase)?.[1], "1rem");
  assert.equal(bottomDe(regraBase), "", "sem bottom: não encosta na faixa de conta de baixo");
  assert.match(regraBase, /max-height: [\d.]+rem;\s*overflow: hidden;/, "texto longo é cortado, não cresce sobre a tela");
  assert.match(css, /\.dungeon-notice-float:not\(\.dungeon-notice-erro\)::after \{\s*content: "\\00d7";/, "× de dispensa no aviso informativo");
});

test("h) CSS: texto e fundo do aviso têm contraste AA nos dois temas, e a borda do erro passa de 3:1 (componente de interface)", () => {
  const cor = /(?:^|[\s;])color: ([^;]+);/.exec(regraBase)?.[1];
  const fundo = /background: ([^;]+);/.exec(regraBase)?.[1];
  assert.ok(cor && fundo, "a regra declara cor e fundo");
  const borda = /border-left-color: ([^;]+);/.exec(ruleBody(css, ".dungeon-notice-erro"))?.[1];
  assert.equal(borda?.trim(), "var(--sa-error)", "o erro tem a cor de erro do tema na borda, diferente da do aviso informativo");
  for (const tema of ["dark", "light"]) {
    const tokens = readSaTokens(tema);
    const razao = contrastRatio(resolveVar(cor, tokens), resolveVar(fundo, tokens));
    assert.ok(razao >= 4.5, `${tema}: contraste ${razao.toFixed(2)} >= 4.5`);
    const razaoBorda = contrastRatio(resolveVar(borda, tokens), resolveVar(fundo, tokens));
    assert.ok(razaoBorda >= 3, `${tema}: borda do erro ${razaoBorda.toFixed(2)} >= 3`);
  }
});

test("l) CSS: o botão Fechar tem alvo de 44 px e recebe toque mesmo com o aviso sem captura; a folha respeita o contrato (sem !important, vars do tema)", () => {
  assertMinTarget(css, ".dungeon-notice-close", 44);
  assert.match(ruleBody(css, ".dungeon-notice-close"), /pointer-events: auto;/);
  assertNoImportant(css, "sv-ficha.css");
  assertVarsDefined(css, "sv-ficha.css");
});
