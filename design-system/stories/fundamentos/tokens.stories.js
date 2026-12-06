/**
 * @file Página de tokens: lê os CSS reais (`?raw`) e mostra cada token, o alias para o qual aponta e a cor resolvida no tema atual.
 */
import estiloBase from "../../../client/css/style.css?raw";
import agora from "../../../client/css/agora.css?raw";
import svTokens from "../../../client/css/sv-tokens.css?raw";

export default { title: "Fundamentos/Tokens", excludeStories: ["extrairTokens", "luminancia", "contraste", "ehCor"], parameters: { layout: "fullscreen" } };

const ARQUIVOS = { "style.css": estiloBase, "agora.css": agora, "sv-tokens.css": svTokens };
const ALIAS = /^var\(\s*(--[\w-]+)\s*(?:,[^)]*)?\)$/;

/**
 * Extrai as declarações `--nome: valor;` de um CSS, agrupando por nome.
 * @param {Record<string, string>} arquivos Mapa nome do arquivo → texto CSS.
 * @returns {Map<string, {arquivo: string, valores: string[]}>} Tokens com todos os valores declarados.
 */
export function extrairTokens(arquivos) {
  const mapa = new Map();
  for (const [arquivo, css] of Object.entries(arquivos)) {
    const semComentario = css.replace(/\/\*[\s\S]*?\*\//g, "");
    for (const m of semComentario.matchAll(/(--[\w-]+)\s*:\s*([^;{}]+);/g)) {
      const atual = mapa.get(m[1]) ?? { arquivo, valores: [] };
      atual.valores.push(m[2].trim());
      mapa.set(m[1], atual);
    }
  }
  return mapa;
}

/**
 * Diz se um token é cor, seguindo a cadeia de aliases (evita pintar raio, fonte e sombra com a cor herdada).
 * @param {Map<string, {valores: string[]}>} tokens Tokens extraídos.
 * @param {string} nome Nome do token.
 * @param {number} [fundo] Profundidade restante da cadeia.
 * @returns {boolean} Verdadeiro se algum valor declarado é cor.
 */
export function ehCor(tokens, nome, fundo = 6) {
  const valores = tokens.get(nome)?.valores ?? [];
  return valores.some((v) => {
    if (/^(#[0-9a-f]{3,8}|rgba?\(|hsla?\()/i.test(v)) return true;
    const alvo = v.match(ALIAS)?.[1];
    return Boolean(alvo) && fundo > 0 && ehCor(tokens, alvo, fundo - 1);
  });
}

/**
 * Resolve um token para `rgb()` usando um elemento sonda (reflete o tema ativo).
 * @param {HTMLElement} sonda Elemento de teste.
 * @param {string} nome Nome do token.
 * @returns {string} Cor resolvida ou vazio se o token não é cor.
 */
function resolverCor(sonda, nome) {
  sonda.style.color = "";
  sonda.style.color = `var(${nome})`;
  const cor = getComputedStyle(sonda).color;
  return cor.startsWith("rgb") ? cor : "";
}

/**
 * Luminância relativa WCAG de uma cor `rgb()`.
 * @param {string} rgb Texto `rgb(r, g, b)` ou `rgba(...)`.
 * @returns {number} Luminância de 0 a 1.
 */
export function luminancia(rgb) {
  const [r, g, b] = rgb.match(/[\d.]+/g).slice(0, 3).map((v) => {
    const c = Number(v) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/**
 * Razão de contraste WCAG entre duas cores `rgb()`.
 * @param {string} a Primeira cor.
 * @param {string} b Segunda cor.
 * @returns {number} Razão (1 a 21).
 */
export function contraste(a, b) {
  const [x, y] = [luminancia(a), luminancia(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

const PARES = [
  ["--sa-on-surface", "--sa-surface"],
  ["--sa-on-surface-variant", "--sa-surface"],
  ["--sa-primary", "--sa-surface"],
  ["--sa-secondary", "--sa-surface"],
  ["--sa-error", "--sa-surface"],
  ["--sv-on-primary", "--sa-primary"],
  ["--sv-on-civic", "--sa-secondary"],
  ["--sv-disabled-text", "--sv-disabled-bg"],
  ["--text", "--bg"],
  ["--muted", "--bg"],
];

/**
 * Story: tabela de todos os tokens `--sa-*`, `--sv-*` e semânticos, com alias e cor resolvida.
 * @returns {HTMLElement} Página de tokens.
 */
export const TokensEAliases = {
  render() {
    const tokens = extrairTokens(ARQUIVOS);
    const sonda = document.createElement("span");
    const raiz = document.createElement("div");
    raiz.append(sonda);
    const grupos = [
      ["Canônicos (--sa-*)", /^--sa-/],
      ["Mesa (--sv-*)", /^--sv-/],
      ["Aliases históricos", /^--(obsidian|slate|surface-(monolith|column)|travertine|emerald|cobalt|cyan|bronze|entablature|aurora|presence|on-gradient)/],
      ["Semânticos legados", /^--(bg|surface|surface-\d|surface-soft|text|muted|border|accent|accent-glow|danger|danger-soft|success|on-accent|outline|brand-[\w-]+|theme-chrome)$/],
      ["Raio e tipografia", /^--(radius|font)/],
    ];
    requestAnimationFrame(() => {
      raiz.innerHTML = grupos.map(([titulo, regex]) => {
        const linhas = [...tokens].filter(([n]) => regex.test(n)).map(([nome, { arquivo, valores }]) => {
          const ultimo = valores.at(-1);
          const alias = ultimo.match(ALIAS)?.[1] ?? "";
          const cor = ehCor(tokens, nome) ? resolverCor(sonda, nome) : "";
          return `<tr><td>${nome}</td><td>${alias ? `→ ${alias}` : ultimo.slice(0, 40)}</td>
            <td>${cor ? `<span class="ds-amostra" style="background:var(${nome})"></span> ${cor}` : ""}</td>
            <td>${arquivo}${valores.length > 1 ? ` · ${valores.length} declarações (temas)` : ""}</td></tr>`;
        });
        return `<h3 class="ds-titulo">${titulo} (${linhas.length})</h3><table class="ds-tabela"><thead><tr><th>Token</th><th>Valor ou alias</th><th>Resolvido no tema atual</th><th>Origem</th></tr></thead><tbody>${linhas.join("")}</tbody></table>`;
      }).join("");
      raiz.prepend(sonda);
    });
    return raiz;
  },
};

/**
 * Story: contraste dos pares texto/fundo do sistema, calculado no tema ativo.
 * @returns {HTMLElement} Tabela de contraste.
 */
export const ContrasteDosPares = {
  render() {
    const sonda = document.createElement("span");
    const raiz = document.createElement("div");
    raiz.append(sonda);
    requestAnimationFrame(() => {
      const linhas = PARES.map(([fg, bg]) => {
        const a = resolverCor(sonda, fg);
        const b = resolverCor(sonda, bg);
        if (!a || !b) return `<tr><td>${fg} / ${bg}</td><td colspan="2">token ausente neste tema</td></tr>`;
        const r = contraste(a, b);
        return `<tr><td>${fg} sobre ${bg}</td><td>${r.toFixed(2)}:1</td><td class="${r >= 4.5 ? "ds-ok" : "ds-falha"}">${r >= 4.5 ? "✔ AA texto" : r >= 3 ? "só AA grande/UI" : "✖ abaixo de 3:1"}</td></tr>`;
      });
      raiz.innerHTML = `<h3 class="ds-titulo">Contraste dos pares (tema atual)</h3><table class="ds-tabela"><tbody>${linhas.join("")}</tbody></table>`;
    });
    return raiz;
  },
};

/**
 * Story: tipografia e raios reais.
 * @returns {string} HTML de amostras.
 */
export const TipografiaERaios = {
  render: () => `<h3 class="ds-titulo">Tipografia</h3>
    <p style="font-family:var(--font-epigraphic);font-size:1.6rem;margin:0">Domine · epigráfica (--font-epigraphic)</p>
    <p style="font-family:var(--font-telemetry);margin:0.25rem 0">Work Sans · prosa e protocolo (--font-telemetry)</p>
    <p style="font-family:var(--font-hash);margin:0 0 1rem">ui-monospace · hash (--font-hash)</p>
    <h3 class="ds-titulo">Raios</h3>
    <div class="ds-grade">${["--radius-sm", "--radius", "--radius-md", "--radius-lg"].map((r) => `<div class="ds-celula"><span class="ds-rotulo">${r}</span><div style="width:80px;height:50px;border:2px solid var(--accent);border-radius:var(${r})"></div></div>`).join("")}</div>
    <p class="ds-rotulo">Fontes não são hospedadas: a galeria mostra o mesmo fallback do app.</p>`,
};
