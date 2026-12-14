/**
 * @file Celular (QA em navegador a 375 px): a faixa fixa de conta local não pode cobrir o campo e o botão Enviar da DM, e os
 * alvos que mediam 41 a 43 px (voto da proposta, botões, abas, pílulas, Conectar, links de comunidade e Voxpedia) chegam a
 * 44 px. A régua é a cascata das folhas (ordem do `index.html`, especificidade, `!important`): `@media` é achatado, então um
 * competidor em bloco de mídia conta contra a regra nova de propósito. A medição em pixels fica no roteiro de QA.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import * as css from "./helpers/css-contrato.js";
import { compararEspecificidade, especificidade, regrasAchatadas, ultimoCompound } from "./helpers/css-regras-estaticas.js";

const ORDEM = ["style.css", "agora.css", "sv-tokens.css", "sv-agora.css", "sv-estados.css"];
const folhas = () => Object.fromEntries(ORDEM.map((n) => [n, css.readCss(n)]));
const REM_PX = 16;
const ESTREITA = "@media (max-width: 47.99em)";
const TOQUE = "@media (max-width: 47.99em), (pointer: coarse)";
const ALVOS = [".vote-btn", ".agora-btn", ".agora-citizen-actions .agora-btn", ".btn-link-connect", ".agora-ui .tab-btn", "a.agora-pill", ".agora-ui .community-vox-join-pill", ".agora-circle-row", ".agora-ui .agora-codex-toc .voxpedia-toc-list a", ".community-orkut-members-more"];

/**
 * Texto interno de todos os blocos `@media` com a consulta dada (chaves balanceadas), juntos.
 * @param {string} texto CSS.
 * @param {string} consulta Consulta exata, com `@media`.
 * @returns {string} Conteúdo dos blocos, ou vazio.
 */
function bloco(texto, consulta) {
  const limpo = texto.replace(/\/\*[\s\S]*?\*\//g, "");
  let saida = "";
  for (let ini = limpo.indexOf(`${consulta} {`); ini >= 0; ini = limpo.indexOf(`${consulta} {`, ini + 1)) {
    const abre = limpo.indexOf("{", ini);
    let nivel = 0;
    for (let i = abre; i < limpo.length; i++) {
      if (limpo[i] === "{") nivel++;
      if (limpo[i] === "}" && --nivel === 0) {
        saida += limpo.slice(abre + 1, i);
        break;
      }
    }
  }
  return saida;
}

const rem = (v) => (v?.endsWith("rem") ? Number.parseFloat(v) * REM_PX : v?.endsWith("px") ? Number.parseFloat(v) : Number.NaN);

/**
 * Competidores de `min-height`/`max-height` que vencem a regra de toque (mais específicos, ou `!important`) com valor que reprova.
 * @param {Record<string, string>} f Folhas por nome.
 * @param {string} alvo Seletor do alvo no bloco de toque.
 * @returns {string[]} Falhas.
 */
function competidores(f, alvo) {
  const meu = especificidade(alvo);
  const classes = ultimoCompound(alvo).split(".").filter(Boolean);
  const falhas = [];
  for (const nome of ORDEM) {
    const dentro = nome === "sv-agora.css" ? new Set(regrasAchatadas(bloco(f[nome], TOQUE)).map((r) => r.corpo)) : new Set();
    for (const r of regrasAchatadas(f[nome])) {
      const c = ultimoCompound(r.seletor);
      if (dentro.has(r.corpo) || (r.seletor !== alvo && ALVOS.includes(r.seletor)) || c.includes(":") || !classes.every((k) => c.split(".").includes(k))) continue;
      // Um competidor que é ele próprio alvo (mesmo seletor) é coberto pela regra de toque, que vem depois e tem a mesma especificidade.
      for (const [prop, v] of [["min-height", r.corpo.get("min-height")], ["max-height", r.corpo.get("max-height")]]) {
        if (v === undefined) continue;
        const imp = /!\s*important/i.test(v);
        const vence = imp || compararEspecificidade(especificidade(r.seletor), meu) > 0;
        const ruim = rem(v.replace(/!.*/, "").trim()) < 44;
        if (vence && ruim) falhas.push(`${nome}: ${r.seletor} { ${prop}: ${v} } vence ${alvo}`);
      }
    }
  }
  return falhas;
}

test("DM no celular: a tela da conversa cede à faixa fixa a altura medida (compositor fica acima dela)", () => {
  const f = folhas();
  const regras = regrasAchatadas(bloco(f["sv-agora.css"], ESTREITA));
  for (const seletor of [".app-layout:has(.dm-thread-container)", ".app-layout.in-dm-thread"]) {
    const r = regras.find((x) => x.seletor === seletor && /height/.test([...x.corpo.keys()].join()));
    assert.ok(r, `${seletor}: regra de altura no bloco estreito de sv-agora.css`);
    assert.match(r.corpo.get("height"), /^calc\(100dvh - var\(--exit-banner-h, 0px\)\)$/, `${seletor}: altura desconta a faixa`);
    const base = regrasAchatadas(f["style.css"]).filter((x) => x.seletor === seletor && x.corpo.has("height"));
    assert.ok(base.length > 0, `${seletor}: style.css ainda define height (motivo do ajuste)`);
    for (const b of base) assert.ok(compararEspecificidade(especificidade(seletor), especificidade(b.seletor)) >= 0);
  }
  assert.match(f["style.css"], /body\s*\{\s*padding-bottom:\s*var\(--exit-banner-h, 0px\);/, "a faixa continua medida em --exit-banner-h");
  assert.doesNotMatch(bloco(f["sv-agora.css"], ESTREITA), /!important/, "sem !important");
});

test("alvos: voto, botões, abas, pílulas, Conectar, comunidades e Voxpedia declaram 44 px no bloco de toque e nada mais específico os encolhe", () => {
  const f = folhas();
  const regras = regrasAchatadas(bloco(f["sv-agora.css"], TOQUE));
  for (const alvo of ALVOS) {
    const r = regras.find((x) => x.seletor === alvo && x.corpo.has("min-height"));
    assert.ok(r, `${alvo}: min-height no bloco de toque de sv-agora.css`);
    assert.ok(rem(r.corpo.get("min-height")) >= 44, `${alvo}: min-height ${r.corpo.get("min-height")} < 44 px`);
    assert.deepEqual(competidores(f, alvo), []);
  }
});

test("alvos: competidor mais específico ou !important com altura menor reprova (mutação em memória)", () => {
  const f = folhas();
  const mutar = (nome, regra) => competidores({ ...f, [nome]: `${f[nome]}\n${regra}` }, ".vote-btn").length;
  assert.equal(mutar("agora.css", ".agora-ui .agora-ballot .vote-btn { min-height: 2.5rem; }"), 1);
  assert.equal(mutar("agora.css", ".vote-btn { min-height: 2.5rem !important; }"), 1);
  assert.equal(mutar("agora.css", ".vote-btn { min-height: 2.75rem; }"), 0);
});
