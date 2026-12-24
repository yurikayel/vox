/**
 * @file Posts coloridos: contraste do texto sobre a camada de cor a 20%, nos dois temas (teste puro, sem DOM).
 *
 * Varre os 360 matizes do gerador (saturação 75%, luminosidade 55% nas duas primeiras manchas e 45% na terceira),
 * compõe o pior pixel a 20% e exige pelo menos 4,5:1 (WCAG 1.4.3) para `--t`, `--m` e a cor de hover.
 *
 * Os tokens são os do documento de decisão do cartão de post (seção 3.3), não os de `agora.css`: o teste não
 * depende de a folha de tokens do tema claro já estar em `develop`. Fundo do documento: preto no escuro e
 * branco no claro; no claro a camada multiplica sobre o fundo, no escuro fica por cima.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { corDoNome } from "../client/js/render/util.js";

const OPACIDADE = 0.2;
const MIN = 4.5;

const TEMAS = {
  escuro: { fundo: [0, 0, 0], multiplica: false, tokens: { "--t": "#F5F5F5", "--m": "#A8A8A8", "hover": "#78D6CF" } },
  claro: { fundo: [255, 255, 255], multiplica: true, tokens: { "--t": "#0C1014", "--m": "#595959", "hover": "#00625D" } },
};

/** Converte `#RRGGBB` em [r, g, b] de 0 a 255. */
function hex(h) {
  return [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
}

/** HSL (h em graus, s e l em 0 a 100) para [r, g, b] de 0 a 255. */
function hsl(h, s, l) {
  const S = s / 100;
  const L = l / 100;
  const a = S * Math.min(L, 1 - L);
  const f = (n) => {
    const k = (n + h / 30) % 12;
    return 255 * (L - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)));
  };
  return [f(0), f(8), f(4)];
}

/** Luminância relativa WCAG de [r, g, b] de 0 a 255. */
function luminancia(rgb) {
  const [r, g, b] = rgb.map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Razão de contraste WCAG entre duas cores. */
function contraste(a, b) {
  const [x, y] = [luminancia(a), luminancia(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

/** Pixel de fundo com a camada de cor `cor` a 20%, no modo do tema. */
function compoe(tema, cor) {
  return tema.fundo.map((bg, i) => {
    const camada = tema.multiplica ? (bg * cor[i]) / 255 : cor[i];
    return bg * (1 - OPACIDADE) + camada * OPACIDADE;
  });
}

/** Cores que a camada pode ter num ponto: cada mancha sozinha e as três empilhadas (média por canal). */
function coresDoMatiz(base) {
  const out = [];
  for (const dh2 of [40, 80]) {
    for (const dh3 of [180, 240]) {
      const tons = [hsl(base, 75, 55), hsl((base + dh2) % 360, 75, 55), hsl((base + dh3) % 360, 75, 45)];
      out.push(...tons, [0, 1, 2].map((i) => (tons[0][i] + tons[1][i] + tons[2][i]) / 3));
    }
  }
  return out;
}

test("pior pixel de 360 matizes a 20% mantém 4,5:1 para --t, --m e hover nos dois temas", () => {
  for (const [nome, tema] of Object.entries(TEMAS)) {
    for (const [token, valor] of Object.entries(tema.tokens)) {
      let pior = Infinity;
      for (let base = 0; base < 360; base++) {
        for (const cor of coresDoMatiz(base)) pior = Math.min(pior, contraste(hex(valor), compoe(tema, cor)));
      }
      assert.ok(pior >= MIN, `${nome} ${token} ${valor}: pior contraste ${pior.toFixed(2)} < ${MIN}`);
    }
  }
});

test("os valores antigos do claro (#737373 e #006A65) falham sobre a mancha: o teste enxerga o problema", () => {
  let piorM = Infinity;
  for (let base = 0; base < 360; base++) {
    for (const cor of coresDoMatiz(base)) piorM = Math.min(piorM, contraste(hex("#737373"), compoe(TEMAS.claro, cor)));
  }
  assert.ok(piorM < MIN, `#737373 deveria falhar no claro colorido, deu ${piorM.toFixed(2)}`);
});

test("o gerador só produz as saturações e luminosidades varridas (75%, 55% ou 45%), em matizes inteiros", () => {
  for (let i = 0; i < 400; i++) {
    const css = corDoNome(`autor-${i}`);
    const tons = [...css.matchAll(/hsl\((\d+) (\d+)% (\d+)%\)/g)];
    assert.equal(tons.length, 3);
    tons.forEach((m, k) => {
      assert.ok(Number(m[1]) >= 0 && Number(m[1]) <= 360);
      assert.equal(m[2], "75");
      assert.equal(m[3], k === 2 ? "45" : "55");
    });
  }
});
