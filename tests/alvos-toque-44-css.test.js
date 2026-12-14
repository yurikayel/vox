/**
 * @file Alvos de toque de 44 px e campos de 16 px no celular (QA ao vivo, achados de toque e legibilidade): parte da régua é
 * textual, sobre `client/css/sv-agora.css`; a de 16 px e a do alvo do autor conferem a cascata (especificidade e ordem das
 * folhas, na ordem de `client/index.html`) e o recorte por `overflow`. A medição no navegador fica no roteiro de QA ao vivo
 * (375 px); aqui só se trava o contrato do CSS.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import * as css from "./helpers/css-contrato.js";
import { TOQUE, blocoToque, compararEspecificidade, especificidade, regrasAchatadas, ultimoCompound } from "./helpers/css-regras-estaticas.js";

const sv = css.readCss("sv-agora.css");
const agora = css.readCss("agora.css");

const ORDEM_FOLHAS = ["style.css", "agora.css", "sv-tokens.css", "sv-agora.css", "sv-estados.css"];
const REM_PX = 16;
/** Altura de linha do nome do autor medida no navegador a 375 px. */
const LINHA_AUTOR_PX = 19.5;
/** Altura de linha do nome do autor sobre a foto (0.74rem x 1.1) e ancestrais imediatos que não podem recortar. */
const LINHA_FOTO_PX = 0.74 * REM_PX * 1.1;
const ANCESTRAIS = {
  ".post-author": [".post-author-line", ".post-header-meta"],
  ".post-media-header-username": [".post-media-header-name-row", ".post-media-header-text", ".post-media-header-left", ".post-ig-header"],
  ".avatar-link": [".post-media-header-left", ".post-header-meta"]
};
const CLASSES_DE_CAMPO = /\.agora-(?:inscription(?:--[\w-]+)?|reply-dock-field)(?![\w-])/;

/**
 * Tamanho de fonte em px (rem ou px); `NaN` para o que não dá para comparar (em, %, inherit).
 * @param {string} valor Valor sem `!important`.
 * @returns {number} Pixels, ou `NaN`.
 */
function fontePx(valor) {
  const m = /^([\d.]+)(rem|px)$/.exec(valor);
  return m ? Number.parseFloat(m[1]) * (m[2] === "rem" ? REM_PX : 1) : Number.NaN;
}

/**
 * Indica se o último compound mira um campo de formulário.
 * @param {string} seletor Seletor sem vírgula de nível zero.
 * @returns {boolean} Verdadeiro para input/select/textarea, `.form-control`, classe terminada em `-input`, `.agora-inscription` ou `.agora-reply-dock-field`.
 */
function miraCampo(seletor) {
  const c = ultimoCompound(seletor);
  return /^(?:input|select|textarea)(?![\w-])/i.test(c) || /\.form-control(?![\w-])/.test(c) || /\.[\w-]*-input(?![\w-])/.test(c) || CLASSES_DE_CAMPO.test(c);
}

/**
 * Confere a cascata do tamanho de fonte dos campos: cada regra concorrente com `font-size` diferente de 1rem tem de perder
 * para o bloco de toque de `sv-agora.css` (especificidade menor, ou igual com folha anterior).
 * @param {Record<string, string>} folhas Texto de cada folha, por nome.
 * @returns {{minima: number[], concorrentes: string[], violacoes: string[]}} Mínima do bloco de toque, seletores coletados e falhas.
 */
function avaliarFonteDosCampos(folhas) {
  const alvos = regrasAchatadas(blocoToque(folhas["sv-agora.css"])).filter((r) => r.corpo.get("font-size") === "1rem" && miraCampo(r.seletor));
  const minima = alvos.map((r) => especificidade(r.seletor)).sort(compararEspecificidade)[0] ?? [0, 0, 0];
  const concorrentes = [];
  const violacoes = [];
  const posToque = ORDEM_FOLHAS.indexOf("sv-agora.css");
  ORDEM_FOLHAS.forEach((nome, pos) => {
    for (const r of regrasAchatadas(folhas[nome])) {
      const bruto = r.corpo.get("font-size");
      if (bruto === undefined || !miraCampo(r.seletor)) continue;
      const importante = /!\s*important/i.test(bruto);
      const tamanho = bruto.replace(/!\s*important/i, "").trim();
      if (nome === "sv-agora.css" && tamanho === "1rem") continue;
      concorrentes.push(r.seletor);
      if (fontePx(tamanho) >= REM_PX) continue;
      const cmp = compararEspecificidade(especificidade(r.seletor), minima);
      if (!importante && (cmp < 0 || (cmp === 0 && pos < posToque))) continue;
      violacoes.push(`${nome}: ${r.seletor} { font-size: ${bruto} } (${especificidade(r.seletor)}) vence ou empata com ${minima}`);
    }
  });
  return { minima, concorrentes, violacoes };
}

/**
 * Indica se a regra declara `overflow` que recorta um filho posicionado.
 * @param {Map<string, string>} corpo Declarações da regra.
 * @returns {boolean} Verdadeiro se algum `overflow*` for hidden, clip, auto ou scroll.
 */
function recorta(corpo) {
  return ["overflow", "overflow-x", "overflow-y"].some((p) => /\b(?:hidden|clip|auto|scroll)\b/.test(corpo.get(p) ?? ""));
}

test("ícones do topo e botão de ícone têm 44 px (a regra base de agora.css vinha depois da de toque)", () => {
  for (const seletor of [".agora-topbar-icon", ".agora-icon-btn"]) {
    css.assertMinTarget(sv, seletor, 44);
    assert.match(css.ruleBody(sv, seletor), /(?:^|;)\s*width:\s*2\.75rem/);
    assert.match(css.ruleBody(sv, seletor), /(?:^|;)\s*height:\s*2\.75rem/);
  }
});

test("logo, tema, botões de perfil e nota crescem a 44 px de altura", () => {
  for (const seletor of [".agora-wordmark", ".theme-mode-toggle", ".agora-ui .profile-grid-btn", ".agora-ui .profile-note-bubble"]) {
    assert.match(css.ruleBody(sv, seletor), /min-height:\s*2\.75rem/, `${seletor}: min-height de 44 px`);
  }
  assert.match(css.ruleBody(sv, ".agora-wordmark"), /min-width:\s*2\.75rem/);
});

test("avatar, nome e links de texto ganham área de 44 px por ::after invisível, sem mudar o desenho", () => {
  const alvo = css.ruleBody(sv, ".avatar-link::after");
  assert.match(alvo, /content:\s*""/);
  assert.match(alvo, /height:\s*max\(100%,\s*2\.75rem\)/);
  assert.match(css.ruleBody(sv, ".avatar-link::after"), /position:\s*absolute/);
  assert.match(css.ruleBody(sv, ".voxpedia-section .desc a"), /position:\s*relative/);
  assert.equal(css.ruleBody(sv, ".post-author::after"), "", ".post-author::after foi removido de propósito (o nome recorta o filho)");
});

test("especificidade(): ids, classes, tipos, :not/:is/:has, :where e :root", () => {
  assert.deepEqual(especificidade(":root:root:root select"), [0, 3, 1]);
  assert.deepEqual(especificidade(".agora-ui .agora-composer .form-control"), [0, 3, 0]);
  assert.deepEqual(especificidade('input:not([type="checkbox"]):not(.a.b)'), [0, 3, 1]);
  assert.deepEqual(especificidade("#a .b:is(.c, #d) > li::after"), [2, 1, 2]);
  assert.deepEqual(especificidade(":where(#x .y) a:has(> img.z)"), [0, 1, 2]);
});

test("campos de 16 px vencem a cascata em tela estreita ou toque (especificidade e ordem das folhas)", () => {
  assert.ok(sv.includes(TOQUE), "bloco de toque presente");
  const folhas = Object.fromEntries(ORDEM_FOLHAS.map((nome) => [nome, css.readCss(nome)]));
  const { minima, concorrentes, violacoes } = avaliarFonteDosCampos(folhas);
  assert.ok(minima[1] >= 3, `seletores de campo do bloco de toque: especificidade mínima ${minima}`);
  for (const esperado of [
    ".form-control",
    ".agora-ui .agora-composer .form-control",
    ".agora-ui .agora-composer .agora-diff-input",
    ".agora-ui .agora-composer .agora-inscription--title",
    ".agora-reply-dock-field",
    ".agora-ui .agora-wallet .wallet-import textarea"
  ]) assert.ok(concorrentes.includes(esperado), `concorrente não coletado: ${esperado}`);
  assert.deepEqual(violacoes, []);
  // Mutação em memória: voltar a `select, textarea` simples tem de reprovar.
  const mutada = sv.replace(":root:root:root select,", "select,").replace(":root:root:root textarea,", "textarea,");
  assert.notEqual(mutada, sv, "a mutação alterou a folha");
  assert.ok(avaliarFonteDosCampos({ ...folhas, "sv-agora.css": mutada }).violacoes.length > 0, "select/textarea simples deveria reprovar");
});

/**
 * Regras de `style.css` e `agora.css` cujo último compound tem todas as classes do alvo e nenhuma pseudo-classe.
 * @param {Record<string, string>} folhas Texto de cada folha, por nome.
 * @param {string} alvo Seletor de classes (ex.: `.post-media-header-username`).
 * @returns {{seletor: string, corpo: Map<string, string>}[]} Regras que se aplicam ao elemento do alvo.
 */
function regrasDe(folhas, alvo) {
  const classes = alvo.split(".").filter(Boolean);
  const todas = [...regrasAchatadas(folhas["style.css"]), ...regrasAchatadas(folhas["agora.css"])];
  return todas.filter((r) => {
    const c = ultimoCompound(r.seletor);
    return !c.includes(":") && classes.every((k) => c.split(".").includes(k));
  });
}

/**
 * Confere que nem o host de cada `::after` do bloco de toque, nem o alvo do autor, nem os ancestrais imediatos deles recortam.
 * @param {Record<string, string>} folhas Texto de cada folha, por nome.
 * @returns {string[]} Falhas encontradas.
 */
function avaliarRecorte(folhas) {
  const falhas = [];
  const bloco = regrasAchatadas(blocoToque(folhas["sv-agora.css"]));
  const hosts = bloco.filter((r) => r.seletor.endsWith("::after") && r.corpo.get("position") === "absolute").map((r) => r.seletor.slice(0, -7));
  for (const host of hosts) {
    const partes = host.split(/\s+/);
    const proprio = partes.at(-1);
    const doSeletor = partes.slice(0, -1).filter((x) => x.startsWith("."));
    for (const alvo of [proprio, ...doSeletor, ...(ANCESTRAIS[proprio] ?? [])]) {
      for (const r of regrasDe(folhas, alvo)) if (recorta(r.corpo)) falhas.push(`${r.seletor}: overflow recorta o ::after de ${host}`);
    }
  }
  for (const alvo of [".post-media-header-username", ".post-author"]) {
    for (const anc of ANCESTRAIS[alvo]) for (const r of regrasDe(folhas, anc)) if (recorta(r.corpo)) falhas.push(`${r.seletor}: overflow recorta o nome ${alvo}`);
  }
  return falhas.concat(hosts.length < 2 ? [`hosts coletados: ${hosts}`] : []);
}

test("alvo do autor não é recortado: nem o host de ::after nem os ancestrais imediatos têm overflow que corta", () => {
  const folhas = Object.fromEntries(ORDEM_FOLHAS.map((nome) => [nome, css.readCss(nome)]));
  assert.deepEqual(avaliarRecorte(folhas), []);
  for (const [alvo, cls] of [[".post-media-header-name-row", "agora.css"], [".avatar-link", "style.css"], [".post-author-line", "agora.css"]]) {
    const mutada = { ...folhas, [cls]: `${folhas[cls]}\n${alvo} { overflow: hidden; }` };
    assert.ok(avaliarRecorte(mutada).length > 0, `overflow em ${alvo} deveria reprovar`);
  }
});

test("nome do autor ganha 44 px por padding, sem passar do topo do cartão (comum e sobre a foto)", () => {
  const bloco = regrasAchatadas(blocoToque(sv));
  const recorteAutor = regrasDe({ "style.css": css.readCss("style.css"), "agora.css": agora }, ".post-author").some((r) => /\bhidden\b/.test(r.corpo.get("overflow") ?? ""));
  assert.ok(recorteAutor, "style.css ainda tem overflow: hidden em .post-author (motivo do padding)");
  const autor = bloco.find((r) => r.seletor === ".post-author")?.corpo;
  assert.ok(autor, ".post-author no bloco de toque");
  const padding = Number.parseFloat(autor.get("padding-block")) * REM_PX;
  assert.ok(padding >= 0.8125 * REM_PX, `padding-block ${autor.get("padding-block")} < 0.8125rem`);
  assert.equal(Number.parseFloat(autor.get("margin-block")) * REM_PX, -padding, "margin-block é o negativo do padding");
  assert.ok(padding * 2 + LINHA_AUTOR_PX >= 44, `${padding * 2 + LINHA_AUTOR_PX} px < 44 px`);
  const foto = bloco.find((r) => r.seletor === ".post-ig-header .post-media-header-username")?.corpo;
  assert.ok(foto, "nome sobre a foto no bloco de toque");
  const [cima, baixo] = foto.get("padding-block").split(/\s+/).map((v) => Number.parseFloat(v) * REM_PX);
  const margens = foto.get("margin-block").split(/\s+/).map((v) => Number.parseFloat(v) * REM_PX);
  assert.deepEqual(margens, [-cima, -baixo], "margens negativas iguais ao padding (layout não muda)");
  assert.ok(cima + baixo + LINHA_FOTO_PX >= 44, `${cima + baixo + LINHA_FOTO_PX} px < 44 px sobre a foto`);
  const topoCabecalho = regrasDe({ "style.css": css.readCss("style.css"), "agora.css": agora }, ".post-ig-header").map((r) => r.corpo.get("padding")).filter(Boolean).at(-1);
  assert.ok(cima <= Number.parseFloat(topoCabecalho), `padding-top ${cima} px passa do padding do cabeçalho (${topoCabecalho}): o cartão recorta`);
});

test("campos de destaque: o piso não achata o título do compositor e !important ou classe de campo menor reprovam", () => {
  const folhas = Object.fromEntries(ORDEM_FOLHAS.map((nome) => [nome, css.readCss(nome)]));
  assert.match(css.ruleBody(agora, ".agora-ui .agora-composer .agora-inscription--title"), /font-size:\s*1\.25rem/);
  const pisos = regrasAchatadas(blocoToque(sv)).filter((r) => r.corpo.get("font-size") === "1rem" && /^(?:input|\.form-control)/.test(ultimoCompound(r.seletor.replace(/^(?::root)+\s*/, ""))));
  assert.ok(pisos.length >= 2 && pisos.every((r) => r.seletor.includes(":not(.agora-inscription--title)")), "pisos de input e .form-control excluem o título");
  const menor = (nome, regra) => avaliarFonteDosCampos({ ...folhas, [nome]: `${folhas[nome]}\n${regra}` }).violacoes.length;
  assert.equal(menor("agora.css", ".form-control { font-size: 0.8rem; }"), 0, "controle: regra fraca sem !important perde");
  assert.ok(menor("agora.css", ".form-control { font-size: 0.8rem !important; }") > 0, "!important menor reprova");
  assert.ok(menor("agora.css", ".agora-ui.agora-ui.agora-ui.agora-ui.agora-ui .agora-inscription { font-size: 0.8rem; }") > 0, ".agora-inscription forte reprova");
  assert.ok(menor("agora.css", ".agora-reply-dock-field { font-size: 0.8rem !important; }") > 0, ".agora-reply-dock-field com !important reprova");
  assert.equal(menor("agora.css", ".agora-reply-dock-field { font-size: 1.25rem !important; }"), 0, "destaque maior que 16 px não reprova");
});

test("Pessoas e Voxpedia: a aba aberta aparece na barra do celular; as outras seguem na gaveta", () => {
  const corpo = css.ruleBody(agora, ".agora-ui .tab-item--secondary:not(.active)");
  assert.match(corpo, /display:\s*none/);
  assert.equal(css.ruleBody(agora, ".agora-ui .tab-item--secondary").includes("display: none"), false);
});

test("Vote: filtros de pauta e compositor recolhido têm 44 px, sem regra concorrente que os ganhe", () => {
  const bloco = regrasAchatadas(blocoToque(sv));
  for (const seletor of [".agora-filter-btn", ".inline-composer-collapsed"]) {
    const regra = bloco.find((r) => r.seletor === seletor);
    assert.ok(regra, `${seletor}: regra no bloco de toque`);
    assert.equal(regra.corpo.get("min-height"), "2.75rem", `${seletor}: min-height de 44 px`);
  }
  assert.equal(bloco.find((r) => r.seletor === ".agora-filter-btn").corpo.get("min-width"), "2.75rem");
  const folhas = { "style.css": css.readCss("style.css"), "agora.css": agora };
  for (const [seletor, folha] of [[".agora-filter-btn", "agora.css"], [".inline-composer-collapsed", "style.css"]]) {
    const concorrentes = regrasAchatadas(folhas[folha]).filter((r) => r.seletor === seletor && /^(?:max-)?height$/.test([...r.corpo.keys()].find((k) => /^(?:max-)?height$/.test(k)) ?? ""));
    assert.deepEqual(concorrentes.map((r) => r.seletor), [], `${seletor}: height/max-height fixo venceria o piso`);
  }
});

test("a folha continua sem !important", () => {
  css.assertNoImportant(sv, "sv-agora.css");
});
