/**
 * @file A Vox não promete comunidade fechada: qualquer pessoa entra e lê, e a tela de criar, a lista e a capa dizem isso.
 * A opção `closed` continua gravada como antes e só tira os posts da Ágora de quem não participa.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import * as render from "../client/js/render/community.js";
import { renderComposeCommunity } from "../client/js/render/profile-compose-wizards.js";

const PROMESSA = /moderada|aprovação|fechada|privada|restrita/i;
const COMUNIDADE = { id: "centro", title: "Moradores do Centro", description: "Avisos da quadra.", owner: "vx_dona" };

/** HTML que `desenha` escreve num contêiner vazio. */
function htmlDe(desenha) {
  const main = { innerHTML: "", querySelector: () => null, querySelectorAll: () => [] };
  desenha(main);
  return main.innerHTML;
}

test("criar comunidade: nenhuma opção promete aprovação, e a tela diz quem entra e quem lê", () => {
  const html = htmlDe(renderComposeCommunity);
  const campo = html.slice(html.indexOf('<label for="comm-type"'), html.indexOf('id="comm-new-key-quarantine"'));
  assert.doesNotMatch(campo, PROMESSA);
  assert.match(campo, /Qualquer pessoa na Vox pode entrar e ler os tópicos, mesmo sem participar\./);
  assert.match(campo, /<option value="closed">Pública, fora da Ágora<\/option>/, "cabe inteira no campo em 320 px");
  assert.match(campo, /Fora da Ágora: os tópicos só aparecem lá para quem participa\./);
  assert.match(campo, /<select[^>]*aria-describedby="comm-type-note"/);
  assert.match(campo, /id="comm-type-note"/);
  assert.deepEqual([...campo.matchAll(/<option value="(\w+)">/g)].map((m) => m[1]), ["open", "closed"], "o valor gravado não muda");
});

test("comunidade gravada como fechada: a capa e a lista dizem Aberta", () => {
  const meta = { ...COMUNIDADE, visibility: "closed" };
  const capa = htmlDe((main) => render.renderCommunity(main, "centro", [], meta, { activeTab: "posts" }));
  const lista = htmlDe((main) => render.renderHome(main, [{ ...meta }, { ...COMUNIDADE, id: "antiga", type: "closed" }]));
  assert.match(capa, /community-vox-meta[^>]*>[^<]*Aberta/);
  assert.equal(lista.match(/agora-pill">Aberta</g)?.length, 2);
  for (const html of [capa, lista]) assert.doesNotMatch(html, PROMESSA);
});
