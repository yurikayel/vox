/**
 * @file Base de UI no CSS real: (1) nenhuma regra `:focus` tira o contorno (ele vence o `:focus-visible` global) e o anel
 * passa de 3:1 nos dois temas; (2) o token `--touch-min` vira 44 px em tela de toque e cobre os controles que mediam de
 * 18 a 40 px; (3) o modo de alto contraste do sistema tem bloco global com `Canvas`, `CanvasText` e `Highlight` e dá
 * borda ao botão-chave cujo campo fica em `opacity: 0`; (4) no cabeçalho da mídia do post (avatar, seguir, "⋯"), medido na
 * cascata real (`helpers/css-cascata.js`), o anel aparece e passa de 3:1 nos dois temas, sobre a foto escurecida e sobre o
 * cartão (layout foto). Os testes leem os arquivos de `client/css/` e reprovam por asserção.
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { buildChain, cascade, themeTokens } from "./helpers/css-cascata.js";
import { hexOf } from "./helpers/css-tema.js";

const lerCss = (nome) => fs.readFileSync(new URL(`../client/css/${nome}`, import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const AGORA = lerCss("agora.css");
const STYLE = lerCss("style.css");
const TOKENS = lerCss("sv-tokens.css");

/**
 * Devolve o corpo (entre chaves, aninhamento incluído) do primeiro bloco que começa com o prelúdio dado.
 * @param {string} css Folha sem comentários.
 * @param {string} preludio Texto antes da `{` (ex.: `@media (pointer: coarse)`).
 * @returns {string} Corpo do bloco, ou texto vazio se não existir.
 */
function blocoDe(css, preludio) {
  const ini = css.indexOf(preludio);
  if (ini < 0) return "";
  const abre = css.indexOf("{", ini);
  let fundo = 0;
  for (let i = abre; i < css.length; i += 1) {
    if (css[i] === "{") fundo += 1;
    if (css[i] === "}" && --fundo === 0) return css.slice(abre + 1, i);
  }
  return "";
}

/**
 * Lista as regras planas (sem aninhamento) de um texto CSS.
 * @param {string} css Texto com regras de um nível.
 * @returns {Array<{sel: string, corpo: string}>} Seletor e declarações de cada regra.
 */
const regras = (css) => [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ sel: m[1].trim(), corpo: m[2] }));

/**
 * Junta o corpo de todas as regras planas com exatamente este seletor (um arquivo pode ter vários `:root`).
 * @param {string} css Texto com regras de um nível.
 * @param {string} seletor Seletor exato.
 * @returns {string} Declarações concatenadas.
 */
const corposDe = (css, seletor) => regras(css).filter(({ sel }) => sel === seletor).map(({ corpo }) => corpo).join(" ");

const luz = (hex) => {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const razao = (a, b) => (Math.max(luz(a), luz(b)) + 0.05) / (Math.min(luz(a), luz(b)) + 0.05);
const token = (bloco, nome) => bloco.match(new RegExp(`${nome}:\\s*(#[0-9a-f]{6})`, "i"))?.[1];

test("nenhuma regra :focus (sem -visible) tira o contorno em agora.css e style.css", () => {
  const ruins = [];
  for (const [arq, css] of [["agora.css", AGORA], ["style.css", STYLE]]) {
    for (const { sel, corpo } of regras(css)) {
      const soFocus = sel.split(",").some((s) => /:focus(?![-\w])/.test(s) && !/:focus-visible|:not\(:focus-visible\)/.test(s));
      if (soFocus && /\boutline\s*:\s*(none|0)\b/.test(corpo)) ruins.push(`${arq}: ${sel.replace(/\s+/g, " ")}`);
    }
  }
  assert.deepEqual(ruins, [], "outline:none em :focus vence o anel de :focus-visible; use :focus:not(:focus-visible)");
});

test("o anel de foco global usa o token e tem pelo menos 3:1 sobre as superfícies, nos dois temas", () => {
  assert.match(AGORA, /:focus-visible\s*\{\s*outline:\s*var\(--focus-ring-width[^;]*solid\s+var\(--focus-ring-color/);
  assert.match(TOKENS, /--focus-ring-color:\s*var\(--sa-primary\)/);
  const escuro = blocoDe(AGORA, ":root:not(#sa-brand)") + AGORA.slice(0, 4000);
  const claro = blocoDe(AGORA, ':root[data-color-mode="light"]');
  for (const [tema, bloco] of [["escuro", escuro], ["claro", claro]]) {
    const anel = token(bloco, "--sa-primary");
    assert.ok(anel, `${tema}: --sa-primary não achado`);
    for (const fundo of ["--sa-surface", "--sa-surface-container", "--sa-surface-high"]) {
      const cor = token(bloco, fundo);
      assert.ok(razao(anel, cor) >= 3, `${tema}: anel ${anel} sobre ${fundo} ${cor} = ${razao(anel, cor).toFixed(2)}:1`);
    }
  }
});

const CABECALHO = "div.post-media-header.post-ig-header";
const POST = "html > body > div.app-layout.agora-ui > main#app-main > article.post.insta-post";
const NO_CABECALHO = ["a.avatar-link.post-media-header-avatar", "button.btn-overlay-follow", "button.btn-post-more-menu"];

/**
 * Cor hexadecimal de um valor (`var(...)`, `#rrggbb` ou `rgba(...)`), com a transparência composta sobre `fundo`.
 * @param {string} valor Valor declarado (o contorno inteiro serve: a espessura e o estilo são ignorados).
 * @param {Map<string, string>} tokens Variáveis do tema.
 * @param {string} fundo Cor de fundo `#rrggbb` para compor a transparência.
 * @returns {string|null} `#rrggbb` ou `null` se não houver cor.
 */
function corComposta(valor, tokens, fundo) {
  const rgba = valor.match(/rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)/);
  if (rgba) {
    const a = rgba[4]?.endsWith("%") ? Number(rgba[4].slice(0, -1)) / 100 : Number(rgba[4] ?? 1);
    const f = parseInt(fundo.slice(1), 16);
    const canal = (i, c) => Math.round(a * Number(c) + (1 - a) * ((f >> (16 - 8 * i)) & 255));
    return `#${[rgba[1], rgba[2], rgba[3]].map((c, i) => canal(i, c).toString(16).padStart(2, "0")).join("")}`;
  }
  const ref = valor.match(/var\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\)|#[0-9a-f]{6}\b|#[0-9a-f]{3}\b/i)?.[0];
  return ref ? hexOf(tokens, ref) : null;
}

/**
 * Variáveis do tema mais as que o elemento herda dos ancestrais (a mais próxima vence), como o navegador faz.
 * @param {object[]} chain Árvore de `buildChain`.
 * @param {string} valor Valor que cita as variáveis.
 * @param {object} env Ambiente da cascata.
 * @returns {Map<string, string>} Variáveis para `hexOf`.
 */
function tokensHerdados(chain, valor, env) {
  const tokens = new Map(themeTokens(env));
  for (const [, nome] of valor.matchAll(/var\(\s*(--[\w-]+)/g)) {
    for (let i = chain.length; i > 0; i -= 1) {
      const achou = cascade(chain.slice(0, i), [nome], undefined, env)?.value;
      if (achou) { tokens.set(nome, achou); break; }
    }
  }
  return tokens;
}

/**
 * Fundo atrás do anel. No layout foto, o fundo da página (`--bg`: o cartão é transparente). Sobre a foto, o degradê
 * clareia até sumir embaixo, então o pior caso de um anel claro é a foto branca pura; o anel só passa se tiver atrás
 * um halo escuro (`box-shadow` de 4 px ou mais, que cobre o contorno de 2 px afastado 2 px), composto sobre o branco.
 * @param {boolean} layoutFoto Cabeçalho sobre o cartão (layout foto) ou sobre a mídia.
 * @param {Map<string, string>} tokens Variáveis do tema.
 * @param {(props: string[]) => string} vence Valor que vence no elemento focado, com a variável já resolvida.
 * @returns {string|null} `#rrggbb`.
 */
function fundoAtras(layoutFoto, tokens, vence) {
  if (layoutFoto) return hexOf(tokens, "--bg");
  const halo = vence(["box-shadow"]).match(/^\s*0\s+0\s+0\s+(\d+)px\s+(.+)$/);
  return halo && Number(halo[1]) >= 4 ? corComposta(halo[2], tokens, "#ffffff") : "#ffffff";
}

for (const [env, tema] of [[{ scheme: "dark" }, "escuro"], [{ scheme: "light" }, "claro"], [{ scheme: "light", mode: "dark" }, "escuro (escolhido)"]]) {
  for (const layoutFoto of [false, true]) {
    test(`cabeçalho da mídia (${layoutFoto ? "layout foto, sobre a página" : "sobre a foto, com halo"}): anel visível e >= 3:1, tema ${tema}`, () => {
      const tokens = themeTokens(env);
      const ruins = [];
      for (const el of NO_CABECALHO) {
        const chain = buildChain(`${POST}${layoutFoto ? ".post-layout-photo" : ""} > ${CABECALHO} > ${el}`, ["focus-visible"]);
        const vence = (props) => cascade(chain, props, undefined, env)?.value ?? "";
        const herdado = (props) => {
          const v = vence(props);
          const nome = v.match(/^var\(\s*(--[\w-]+)\s*\)$/)?.[1];
          return nome ? (tokensHerdados(chain, v, env).get(nome) ?? "") : v;
        };
        const fundo = fundoAtras(layoutFoto, tokens, herdado);
        const contorno = vence(["outline"]);
        const cor = vence(["outline-color"]) || contorno;
        if (/^\s*(0|none)\b/.test(contorno) || /^\s*0/.test(vence(["outline-width"]))) ruins.push(`${el}: sem contorno (${contorno})`);
        else if (vence(["mask", "-webkit-mask"])) ruins.push(`${el}: a máscara corta o contorno`);
        const hex = corComposta(cor, tokensHerdados(chain, cor, env), fundo);
        const r = hex ? razao(hex, fundo) : 0;
        if (r < 3) ruins.push(`${el}: anel ${cor} (${hex}) sobre ${fundo} = ${r.toFixed(2)}:1`);
      }
      assert.deepEqual(ruins, []);
    });
  }
}

test("folha de ações do post: o anel dos botões da grade passa de 3:1 sobre o painel, nos dois temas", () => {
  const chain = buildChain(`${POST} > div.explode-sheet.is-open > div.post-more-sheet-panel > button.explode-grid-btn`, ["focus-visible"]);
  for (const env of [{ scheme: "dark" }, { scheme: "light" }]) {
    const cor = cascade(chain, ["outline-color"], undefined, env)?.value ?? cascade(chain, ["outline"], undefined, env)?.value ?? "";
    const tokens = tokensHerdados(chain, cor, env);
    const fundo = hexOf(tokens, "--surface");
    const hex = corComposta(cor, tokens, fundo);
    assert.ok(hex && razao(hex, fundo) >= 3, `${env.scheme}: anel ${cor} (${hex}) sobre ${fundo} = ${hex ? razao(hex, fundo).toFixed(2) : "?"}:1`);
  }
});

test("--touch-min vale 24 px por padrão e 44 px com pointer: coarse", () => {
  assert.match(corposDe(TOKENS, ":root"), /--touch-min:\s*24px/);
  const coarse = blocoDe(TOKENS, "@media (pointer: coarse)");
  assert.match(corposDe(coarse, ":root"), /--touch-min:\s*44px/);
});

test("os controles de 18 a 40 px usam --touch-min como menor lado em tela de toque", () => {
  const coarse = regras(blocoDe(TOKENS, "@media (pointer: coarse)"));
  const alvos = [".vox-toast .vox-toast-undo", ".post-lightbox-close", ".explode-close-btn", ".civic-poll-remove", ".btn-rec-cancel",
    ".btn-remove-bsky-sub", ".btn-dm-draft-close", ".link-menu summary", ".dungeon-exit-link"];
  const faltam = alvos.filter((a) => !coarse.some(({ sel, corpo }) => sel.split(",").map((s) => s.trim()).includes(a)
    && /min-width:\s*var\(--touch-min\)/.test(corpo) && /min-height:\s*var\(--touch-min\)/.test(corpo)));
  assert.deepEqual(faltam, []);
  assert.match(coarse.find(({ sel }) => sel === ".link-menu-pop button")?.corpo ?? "", /min-height:\s*var\(--touch-min\)/);
  const chave = coarse.find(({ sel }) => sel === ".link-switch");
  assert.match(chave?.corpo ?? "", /width:\s*var\(--touch-min\)[\s\S]*height:\s*var\(--touch-min\)/);
  const marcar = coarse.find(({ sel }) => sel === ".pact-age-check");
  assert.match(marcar?.corpo ?? "", /min-height:\s*var\(--touch-min\)/);
});

test("forced-colors: bloco global com Canvas, CanvasText e Highlight", () => {
  const bloco = blocoDe(TOKENS, "@media (forced-colors: active)");
  assert.ok(bloco.length > 0, "falta @media (forced-colors: active)");
  for (const cor of ["Canvas", "CanvasText", "Highlight", "HighlightText", "ButtonText"]) {
    assert.match(bloco, new RegExp(`(?<![A-Za-z])${cor}(?![A-Za-z])`), `o bloco não usa ${cor}`);
  }
  assert.match(bloco, /--focus-ring-color:\s*Highlight/);
});

test("forced-colors: o botão-chave com campo em opacity:0 ganha borda visível", () => {
  assert.match(AGORA, /\.link-switch input\s*\{[^}]*opacity:\s*0/);
  const regra = regras(blocoDe(TOKENS, "@media (forced-colors: active)")).find(({ sel }) => sel === ".link-switch span");
  assert.match(regra?.corpo ?? "", /border:\s*\d+px\s+solid\s+CanvasText/);
});

const CASCATA = await import("./helpers/css-cascata.js");
const TEMA = await import("./helpers/css-tema.js");
/** Ordem de carga real: as três primeiras folhas `sv-*` vêm do `index.html`; as outras, sob demanda, depois. */
const NO_INDEX = ["sv-tokens.css", "sv-agora.css", "sv-estados.css"];
const FOLHAS = ["style.css", "agora.css", ...NO_INDEX, ...TEMA.SV_SHEETS.filter((f) => !NO_INDEX.includes(f))];

/**
 * Regras como o navegador as vê com o alto contraste do sistema ligado: o corpo de cada `@media (forced-colors: active)`
 * entra no lugar do bloco, na ordem das folhas (`helpers/css-cascata.js` lê o resto da cascata).
 * @returns {object[]} Regras de `parseRules`.
 */
function regrasForcadas() {
  const into = { rules: [], unsupported: [] };
  for (const folha of FOLHAS) {
    const css = TEMA.blocks(TEMA.readSheet(folha))
      .map((b) => (b.selector.startsWith("@media (forced-colors: active)") ? b.body : `${b.selector}{${b.body}}`))
      .join("\n");
    CASCATA.parseRules(css, folha, into);
  }
  return into.rules;
}

const APP_MAIN = "html > body > div.app-layout.agora-ui > main#app-main";
const vencedor = (rules, el, props) => CASCATA.cascadeIn(rules, CASCATA.buildChain(`${APP_MAIN} > ${el}`), props, { scheme: "dark" });
const semBorda = (v) => !v || /^\s*(none|0)\b|^\s*0px\b/.test(v.value);

test("forced-colors: botões, campos e cartões mantêm borda visível (o fundo vira Canvas e some)", () => {
  const rules = regrasForcadas();
  const elementos = [
    "button.btn.btn-primary", "a.btn.btn-primary", "button.btn.btn-outline", "button.agora-btn.agora-btn--primary",
    "button.dungeon-btn.dungeon-btn-primary", "textarea.compose-textarea-seamless", "textarea.inline-composer-textarea",
    "div.agora-directory-search > input", "div.compose-card > textarea", "input.compose-pill-input",
    "article.post.insta-post", "div.card", "div.compose-card", "article.dungeon-lore-card", "article.dungeon-table-card",
    "button.agora-btn.agora-btn--primary.btn-primary", 'div.compose-card > input[type="text"]',
    "div.agora-composer > input.agora-inscription", "div.agora-composer > input.form-control",
  ];
  const ruins = elementos.filter((el) => semBorda(vencedor(rules, el, ["border", "border-style", "border-width"])))
    .map((el) => `${el}: ${vencedor(rules, el, ["border", "border-style", "border-width"])?.value ?? "sem borda declarada"}`);
  assert.deepEqual(ruins, []);
});

test("forced-colors: a aba marcada se distingue com Highlight (a sombra e o fundo de cor somem no alto contraste)", () => {
  const rules = regrasForcadas();
  const abas = ["a.tab-btn.active", "a.profile-grid-tab.active", 'nav.sv-feedbar > div.sv-seg > a.sv-seg-btn[aria-current="page"]'];
  const ruins = [];
  for (const aba of abas) {
    const fundo = vencedor(rules, aba, ["background", "background-color"])?.value;
    const texto = vencedor(rules, aba, ["color"])?.value;
    const ajuste = vencedor(rules, aba, ["forced-color-adjust"])?.value;
    if (fundo !== "Highlight" || texto !== "HighlightText" || ajuste !== "none") ruins.push(`${aba}: fundo ${fundo}, texto ${texto}, ajuste ${ajuste}`);
  }
  assert.deepEqual(ruins, []);
});
