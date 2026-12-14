/**
 * @file Frase do dia da Praça (cartão-homenagem): retrato do autor e citação, sem rótulo visível.
 * Marcação de `client/js/render/frase-do-dia.js` (`renderFraseDoDia`); CSS em `client/css/sv-agora.css` (bloco
 * `.sv-frase`, a partir da linha 304). Os retratos vêm de `client/images/autores/` (a galeria os serve em
 * `/images/autores/`, ver `.storybook/main.js`).
 */
import { FRASES, FOTOS_AUTORES } from "../../../client/js/data/frases-dominio-publico.js";
import { vitrine, ladoALado } from "../_lib.js";

export default { title: "Componentes/Frase do dia" };

/** Item do acervo pelo id. */
const item = (id) => FRASES.find((f) => f.id === id);

/**
 * Cartão da Frase do dia, com a mesma marcação do app.
 * @param {string} id Id da frase no acervo.
 * @param {string} monograma Letras do monograma (o app calcula; aqui vem pronto).
 * @param {"foto"|"sem-foto"|"foto-falhou"} estado Foto no lugar, só monograma, ou foto que não carregou.
 * @returns {string} HTML do cartão.
 */
function cartao(id, monograma, estado = "foto") {
  const f = item(id);
  const arq = FOTOS_AUTORES[f.autor];
  const estiloFoto = estado === "foto-falhou" ? ` style="display:none"` : "";
  const estiloMono = estado === "foto-falhou" ? ` style="display:flex"` : "";
  const img = arq && estado !== "sem-foto"
    ? `<img class="sv-frase-foto" src="images/autores/${arq}.webp" alt="Retrato de ${f.autor}" width="100" height="125" loading="lazy" decoding="async" data-fallback-next${estiloFoto}>`
    : "";
  const nota = f.traducao ? " Tradução própria." : "";
  const base = f.ano < 0 ? `${-f.ano} a.C.` : String(f.ano);
  const ano = f.aprox ? `c. ${base}` : base;
  return `<aside class="sv-frase" aria-labelledby="sv-frase-titulo-${id}">
    <h2 id="sv-frase-titulo-${id}" class="sr-only">Frase do dia, de ${f.autor}</h2>
    <figure class="sv-frase-figura">
      <div class="sv-frase-retrato">${img}<span class="sv-frase-monograma" aria-hidden="true"${estiloMono}>${monograma}</span></div>
      <blockquote class="sv-frase-texto"><p>${f.texto}</p></blockquote>
      <figcaption class="sv-frase-fonte"><span class="sv-frase-autor">${f.autor}</span><span class="sr-only">, </span><span class="sv-frase-obra"><cite>${f.obra}</cite>, ${ano}${ano.endsWith(".") ? "" : "."}${nota}</span></figcaption>
    </figure></aside>`;
}

/** Com retrato: só a frase, a foto em preto e branco e o nome do autor. */
export const Padrao = { render: () => cartao("machado-marcela", "MA") };

/** Sem retrato: autor sem foto livre (monograma) e texto oficial (§). */
export const SemFoto = {
  render: () => vitrine([
    ["autor sem foto livre", cartao("aristoteles-animal-politico", "A", "sem-foto")],
    ["texto oficial", cartao("dudh-art1", "§", "sem-foto")],
  ]),
};

/** A foto não carregou (aparelho offline): o ouvinte de erro do app esconde a foto e mostra o monograma. */
export const FotoNaoCarregou = { render: () => cartao("machado-marcela", "MA", "foto-falhou") };

/** Citação longa: o cartão cresce em altura, a foto não muda de tamanho. */
export const CitacaoLonga = { render: () => cartao("rui-triunfar-nulidades", "RB") };

/** Viewport 375×667. */
export const Mobile375 = { render: () => cartao("pasteur-espirito-preparado", "LP"), globals: { viewport: { value: "mobile375" } } };

/** Claro e escuro lado a lado (o cartão tem paleta própria, igual nos dois temas). */
export const ClaroEEscuro = { render: () => ladoALado("componentes-frase-do-dia--mobile-375") };
