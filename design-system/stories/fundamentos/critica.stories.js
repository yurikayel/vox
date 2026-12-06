/**
 * @file Crítica do sistema: achados medidos direto nos CSS reais (os números se atualizam sozinhos).
 */
import estilo from "../../../client/css/style.css?raw";
import agora from "../../../client/css/agora.css?raw";
import svTokens from "../../../client/css/sv-tokens.css?raw";
import { extrairTokens } from "./tokens.stories.js";

export default { title: "Fundamentos/Crítica", excludeStories: ["medirAchados"], parameters: { layout: "fullscreen" } };

const FAMILIA_BTN = new Set(["btn-primary", "btn-secondary", "btn-outline", "btn-danger", "btn-sm"]);

/**
 * Mede os achados nos CSS.
 * @param {{estilo: string, agora: string, svTokens: string}} css Textos dos CSS.
 * @returns {{foraDaFamilia: number, modalDuplicado: string[], alvo44: number, camadas: number, valoresRem: number}} Números dos achados.
 */
export function medirAchados(css) {
  const todos = [css.estilo, css.agora, css.svTokens].join("\n");
  const btns = new Set([...todos.matchAll(/\.(btn-[a-z0-9-]+)/g)].map((m) => m[1]));
  const foraDaFamilia = [...btns].filter((b) => !FAMILIA_BTN.has(b)).length;
  const classesModal = [...new Set([...todos.matchAll(/^\.(modal-(?:overlay|sheet|dialog|card)(?:--[a-z]+)?)\b/gm)].map((m) => m[1]))];
  const modalDuplicado = classesModal.filter((c) => [css.estilo, css.agora].every((f) => new RegExp(`^\\.${c}[\\s,{]`, "m").test(f)));
  const alvo44 = [...todos.matchAll(/min-(?:height|width):\s*44px/g)].length;
  const camadas = ["--sa-", "--sv-", "--bg|--surface|--text"].filter((p) => new RegExp(`(^|[\\s;{])(${p})`, "m").test(todos)).length;
  const valoresRem = new Set([...todos.matchAll(/padding:\s*([\d.]+rem)/g)].map((m) => m[1])).size;
  return { foraDaFamilia, modalDuplicado, alvo44, camadas, valoresRem };
}

/**
 * Story: lista de achados em ordem de impacto.
 * @returns {string} HTML com os achados.
 */
export const Achados = {
  render() {
    const a = medirAchados({ estilo, agora, svTokens });
    const tokens = extrairTokens({ "style.css": estilo, "agora.css": agora, "sv-tokens.css": svTokens });
    const aliases = [...tokens].filter(([, v]) => /^var\(--/.test(v.valores.at(-1))).length;
    return `<h2 class="ds-titulo">Achados do sistema (medidos nos CSS reais)</h2>
      <p class="ds-achado"><strong>1. Alvo de toque ≥44px não é garantido.</strong> Só ${a.alvo44} declarações <code>min-height/min-width: 44px</code> em todo o CSS; <code>.btn</code> (padding 0,45rem, fonte 0,88rem) fica perto de 33px e <code>.btn-sm</code> menor ainda; <code>.dungeon-exit-link</code> declara 40px. Ver o relatório "Alvo de toque" em cada story. Proposta: token <code>--touch-min: 44px</code> aplicado na base de botão e campo.</p>
      <p class="ds-achado"><strong>2. ${a.foraDaFamilia} variantes <code>.btn-*</code> fora da família</strong> (<code>.btn-primary/-secondary/-outline/-danger/-sm</code>). Cada uma redefine tamanho, cor e foco por conta própria, e o desativado só é uniforme porque <code>sv-tokens.css</code> lista os seletores um a um. Proposta: reduzir a modificadores da família e migrar os demais.</p>
      <p class="ds-achado"><strong>3. ${a.camadas} camadas de tokens para a mesma cor.</strong> <code>--sa-*</code> (canônicos), aliases históricos (<code>--emerald-*</code>…) e semânticos legados (<code>--bg/--surface/--text</code>), mais <code>--sv-*</code> da mesa. ${aliases} dos ${tokens.size} tokens são só alias de outro. Proposta: uma camada semântica única e deprecar os aliases com a página de Tokens como mapa de migração.</p>
      <p class="ds-achado"><strong>4. <code>.modal-*</code> definido em dois arquivos</strong> (${a.modalDuplicado.length ? a.modalDuplicado.map((c) => `<code>.${c}</code>`).join(", ") : "nenhuma classe repetida detectada"} em <code>style.css</code> e <code>agora.css</code>). A aparência final depende da ordem de carga. Proposta: consolidar em <code>agora.css</code>.</p>
      <p class="ds-achado"><strong>5. Sem escala de espaço.</strong> ${a.valoresRem} valores distintos de <code>padding</code> em rem soltos. Proposta: escala <code>--space-1…8</code> (4px de base) e migração gradual.</p>
      <p class="ds-rotulo">Cada story de componente traz o achado específico (estados, foco, contraste, alvo).</p>`;
  },
};
