/**
 * @file Superfícies da nova pele: vidro fosco, botão em gradiente, fundo suave e sombras em camadas (utilitários `.sa-*` de agora.css).
 */
import "../../../client/css/agora.css";

export default { title: "Fundamentos/Superfícies", parameters: { layout: "padded" } };

/**
 * Monta uma amostra com fundo texturizado para o vidro ter o que desfocar.
 * @param {string} miolo HTML interno da amostra.
 * @returns {string} HTML da amostra.
 */
function amostra(miolo) {
  return `<div class="sa-wash" style="padding:2rem;display:grid;gap:1rem;max-width:480px">${miolo}</div>`;
}

/** Vidro fosco: com `@supports` e sem `prefers-reduced-transparency` desfoca; senão fica sólido. */
export const Vidro = {
  render: () => amostra(`<div class="sa-glass sa-elev-2" style="padding:1rem;border-radius:var(--radius-lg);color:var(--sa-on-surface)">Cartão de vidro com sombra em duas camadas.</div>`),
};

/** Botão em gradiente (alvo de 44px; texto com contraste de pelo menos 4,5:1 nos dois temas). */
export const BotaoGradiente = {
  render: () => amostra(`<button type="button" class="sa-cta sa-elev-1" style="min-height:44px;padding:0 1.25rem;border:0;border-radius:var(--radius);font:600 1rem var(--font-sans)">Entrar</button>`),
};

/** As três elevações lado a lado. */
export const Sombras = {
  render: () => amostra([1, 2, 3].map((n) => `<div class="sa-glass sa-elev-${n}" style="padding:1rem;border-radius:var(--radius)">Elevação ${n}</div>`).join("")),
};
