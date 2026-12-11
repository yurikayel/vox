/**
 * @file Lote 1 da crítica de design (LD-01 a LD-06): faixa de conta fina, aviso (toast) fora do conteúdo e com ×, pedido de
 * teste com um campo de CD por vez, "Excluir" armado em estilo destrutivo e "Jogar na Mesa" como ação principal.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readCss, ruleBody } from "./helpers/css-contrato.js";
import { renderCheckRequestForm, syncCheckRequestForm } from "../client/js/dungeon/check-request-ui.js";
import { renderCampScreen } from "../client/js/dungeon/screen-camp.js";
import { createDungeonSessionState } from "../client/js/dungeon/dungeon-state.js";

const sheet = (id, name, owner) => ({ character_id: id, owner_pubkey_p256: owner, attributes_lww: { name } });
const state = {
  campaignDoc: { gmRouteId: "gm", sheetsById: { a: sheet("a", "Lyra", "p1"), b: sheet("b", "Kora", "p2"), c: sheet("c", "Vell", "p2") } },
  sheet: { system: { id: "t20", version: 1 }, attributes_lww: {}, pools_base: {} },
};

test("LD-03/04: um checkbox por rota, 'Todos' com mais de uma, e CD pública nasce desativada com CD oculta marcada", () => {
  const html = renderCheckRequestForm(state, true);
  assert.equal((html.match(/name="checkTarget"/g) || []).length, 2);
  assert.match(html, /data-check-all/);
  assert.match(html, /2 fichas na mesma conta/);
  assert.match(html, /name="checkDc"[^>]*disabled/);
});

test("LD-04: marcar/desmarcar 'CD oculta' liga/desliga o campo de CD; 'Todos' marca cada jogador", () => {
  const dc = { disabled: true };
  const boxes = [{ checked: false }, { checked: false }];
  const form = { querySelector: () => dc, querySelectorAll: () => boxes };
  const el = (props) => ({ closest: () => form, dataset: {}, ...props });
  assert.equal(syncCheckRequestForm(el({ name: "checkDcHidden", checked: false })), true);
  assert.equal(dc.disabled, false);
  syncCheckRequestForm(el({ name: "checkDcHidden", checked: true }));
  assert.equal(dc.disabled, true);
  syncCheckRequestForm(el({ name: "", dataset: { checkAll: "" }, checked: true }));
  assert.deepEqual(boxes.map((b) => b.checked), [true, true]);
  assert.equal(syncCheckRequestForm({ closest: () => null }), false);
});

test("LD-05/06: 'Jogar na Mesa' tem destaque próprio (o primário único do Acampamento segue sendo o Entrar) e 'Confirmar exclusão' é destrutivo, com aviso", () => {
  const st = createDungeonSessionState({ viewerRole: "gm", campaignId: "", syncPeer: null });
  st.campaigns = [{ id: "c1", name: "Mesa" }];
  const idle = renderCampScreen(st, { lab: false });
  st.pendingDeleteId = "c1";
  const armed = renderCampScreen(st, { lab: false });
  assert.match(idle, /dungeon-btn-play" href="#\/dungeon\/mesa\/c1">Jogar na Mesa/);
  assert.match(armed, /dungeon-btn-danger" data-dungeon="confirm-delete-campaign"/);
  assert.equal((idle.match(/dungeon-btn-primary/g) || []).length, (armed.match(/dungeon-btn-primary/g) || []).length);
  assert.match(armed, /apaga a campanha neste aparelho/);
  assert.match(readCss("sv-camp.css"), /\.dungeon-btn-danger \{[^}]*var\(--sa-error-container\)/);
});

test("LD-02: o aviso da Ficha (mochila) fica no canto superior, limitado a 22 rem e 6,5 rem de altura, com × que o dispensa", () => {
  const css = readCss("sv-ficha.css");
  const body = /\.dungeon-notice-float \{([^}]*)\}/.exec(css)[1];
  assert.match(body, /top: 9rem;/);
  assert.doesNotMatch(body.replace(/\/\*[\s\S]*?\*\//g, ""), /bottom:|left: 50%/);
  assert.match(body, /max-width: min\(22rem/);
  assert.match(body, /max-height: 6\.5rem;/);
  assert.match(css, /\.dungeon-notice-float:not\(\.dungeon-notice-erro\) \{[^}]*pointer-events: auto;/);
  assert.match(readFileSync(new URL("../client/js/dungeon/dungeon-controller.js", import.meta.url), "utf8"), /contains\?\.\("dungeon-notice-float"\)/);
});

test("LD-02: o toast sai do centro de baixo, tem largura máxima, corta o excesso e tem ×", () => {
  const css = readCss("style.css");
  const body = /\.vox-toast \{([^}]*)\}/.exec(css)[1]; // regra base (desktop); o celular sobe para a base em `--toast-bottom`
  assert.match(body, /top: 4\.5rem;/);
  assert.doesNotMatch(body, /bottom:/);
  assert.match(body, /max-width: min\(24rem/);
  assert.match(body, /max-height:/);
  assert.match(css, /\.vox-toast-close \{/);
  assert.ok(css.includes('.vox-toast-close::before { content: "\\00d7"; }'), "o × do toast é o caractere U+00D7, sem byte nulo");
  assert.ok(!css.includes(String.fromCharCode(0)), "style.css sem byte nulo");
  assert.match(readFileSync(new URL("../client/js/share.js", import.meta.url), "utf8"), /vox-toast-close/);
});

test("LD-01: a faixa de conta é fina no desktop (uma linha) e segue reservando o lugar no fim da página", () => {
  const css = readCss("style.css");
  assert.match(ruleBody(css, ".account-exit-banner"), /padding: 0\.3rem 1rem/);
  assert.match(css, /\.account-exit-banner \.banner-text \{ overflow: hidden; text-overflow: ellipsis; white-space: nowrap; \}/);
  assert.match(css, /body \{ padding-bottom: var\(--exit-banner-h, 0px\); \}/);
});
