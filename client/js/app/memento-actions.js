/**
 * @file Ações do post memento (spec do post memento, "Decisões do construtor"): compartilhar usa o fluxo de sempre
 * (`share.shareOrCopy`) com o link `#/memento/<slug>?c=<id>`; guardar usa a mesma lista local dos posts guardados, com o
 * id `memento:<id>`. Nenhuma das duas navega: os botões ficam fora do link que cobre o cartão.
 *
 * Carrega por `import()` no primeiro clique num botão de memento (`app/init-social-actions.js`), fora do boot.
 * @module app/memento-actions
 */
import * as share from "../share.js";
import * as social from "../social.js";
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

/** Alterna o memento na lista de guardados e atualiza o botão. */
function guardar(btn, f) {
  const saved = social.toggleSave(mementoSaveId(f.id));
  btn.setAttribute("aria-pressed", String(saved));
  btn.querySelector("svg")?.setAttribute("fill", saved ? "currentColor" : "none");
  deps.showToast(saved ? "Citação guardada." : "Citação tirada dos guardados.");
}

/**
 * Trata o clique nos botões compartilhar (`[data-memento-share]`) e guardar (`[data-memento-save]`) de um post memento.
 *
 * @param {MouseEvent} ev Clique delegado.
 * @returns {boolean} `true` quando o clique era de um botão de memento conhecido e foi tratado.
 */
export function handleMementoClick(ev) {
  const btn = ev.target?.closest?.("[data-memento-share], [data-memento-save]");
  const id = btn?.closest(".sv-memento")?.dataset.mementoId;
  const f = id && FRASES.find((x) => x.id === id);
  if (!f) return false;
  ev.preventDefault();
  if (btn.hasAttribute("data-memento-save")) guardar(btn, f);
  else void compartilhar(f);
  return true;
}
