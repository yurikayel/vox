/**
 * @file Compartilhar do post memento (spec do post memento, "Decisões do construtor"): usa o fluxo de sempre
 * (`share.shareOrCopy`) com o link `#/memento/<slug>?c=<id>`, sem navegar (o botão fica fora do link que cobre o
 * cartão). Guardar fica no boot (`app/init-social-actions.js`), porque é local e tem de funcionar sem rede.
 *
 * Carrega por `import()` no primeiro clique em Compartilhar (`app/init-social-actions.js`), fora do boot.
 * @module app/memento-actions
 */
import * as share from "../share.js";
import { FRASES, slugDoAutor } from "../data/frases-dominio-publico.js";
import { mementoSaveId } from "../render/frase-do-dia.js";

export { mementoSaveId };

/** Funções de compartilhar e de aviso (trocáveis nos testes). */
let deps = share;

/**
 * Troca, nos testes, as funções de `share.js` que este módulo usa.
 *
 * @param {Partial<typeof share>} over Funções que substituem as reais.
 * @returns {() => void} Volta às reais.
 */
export function __setShareForTests(over) {
  deps = { ...share, ...over };
  return () => {
    deps = share;
  };
}

/** Compartilha a citação: texto com o autor e link absoluto do perfil memento, com a citação marcada. */
function compartilhar(f) {
  const url = `${deps.formatShareBaseUrl()}#/memento/${slugDoAutor(f.autor)}?c=${encodeURIComponent(f.id)}`;
  return deps.shareOrCopy({ title: `${f.autor} | Vox`, text: `${f.texto} — ${f.autor}`, url });
}

/**
 * Trata o clique no botão compartilhar (`[data-memento-share]`) de um post memento.
 *
 * @param {MouseEvent} ev Clique delegado.
 * @returns {boolean} `true` quando o clique era de um botão de memento conhecido e foi tratado.
 */
export function handleMementoClick(ev) {
  const btn = ev.target?.closest?.("[data-memento-share]");
  const id = btn?.closest(".sv-memento")?.dataset.mementoId;
  const f = id && FRASES.find((x) => x.id === id);
  if (!f) return false;
  ev.preventDefault();
  void compartilhar(f);
  return true;
}
