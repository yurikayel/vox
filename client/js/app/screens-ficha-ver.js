/**
 * @file Rota `#/ficha/ver#voxchar=…`: mostra, só para leitura, uma ficha recebida por link (docs/specs/voxchar-v0.md §9).
 * O dado é de outra pessoa: passa pelo mesmo `checkVoxchar`, é escapado na tela e nada é gravado ao abrir.
 * Só "Usar como modelo" cria uma ficha (com id novo), a pedido da pessoa. Carregado por `import()`.
 *
 * @module app/screens-ficha-ver
 */
import * as render from "../render.js";
import { escapeHtml } from "../shared/html.js";
import { getActiveUser, makeShellProps } from "./context.js";

const esc = (v) => escapeHtml(String(v ?? ""));

function abilitiesHtml(abilities = {}) {
  const rows = Object.entries(abilities).map(([k, v]) => `<li><strong>${esc(k)}</strong> ${esc(v)}</li>`).join("");
  return rows ? `<ul class="ficha-ver-abilities">${rows}</ul>` : "";
}

function itemsHtml(inventory = {}) {
  const rows = Object.values(inventory).map((i) => `<li>${esc(i.label)}${i.qty > 1 ? ` ×${esc(i.qty)}` : ""}</li>`).join("");
  return rows ? `<h3>Itens</h3><ul>${rows}</ul>` : "";
}

/**
 * HTML da ficha só de leitura (texto sempre escapado; nenhum campo vira marcação).
 * @param {object} doc Documento `.voxchar` já validado por `checkVoxchar`.
 * @returns {string} HTML da visualização, com os botões "Usar como modelo" e "Baixar .voxchar".
 */
export function renderFichaView(doc) {
  const a = doc.sheet?.attributes_lww || {};
  const notes = doc.sheet?.sheet_meta?.notes_public;
  return `
    <section class="card guided-card" data-ficha-ver>
      <h2>${esc(a.name)}</h2>
      <p class="compose-step-lead" role="note">Esta ficha veio de um link e ninguém a conferiu. Você só está vendo; nada foi salvo.</p>
      <p>${esc(a.class_name)} ${esc(a.ancestry)} · nível ${esc(a.level)} · CA ${esc(a.armor_class)} · Deslocamento ${esc(a.speed_ft)} pés</p>
      ${abilitiesHtml(a.abilities)}
      ${itemsHtml(doc.sheet?.inventory_orset)}
      ${notes ? `<h3>Notas públicas</h3><p>${esc(notes)}</p>` : ""}
      <button type="button" class="btn btn-primary" data-ficha="use-template">Usar como modelo</button>
      <button type="button" class="btn" data-ficha="download">Baixar .voxchar</button>
      <p id="ficha-ver-status" role="alert"></p>
    </section>`;
}

/**
 * HTML do erro de um link recusado.
 * @param {string[]} issues Motivos em português.
 * @returns {string} Cartão com os motivos em `role="alert"`.
 */
export function renderFichaError(issues) {
  const items = issues.map((m) => `<li>${esc(m)}</li>`).join("");
  return `<section class="card guided-card"><h2>Ficha não aberta</h2><div role="alert"><ul>${items}</ul></div></section>`;
}

function download(bytes, name) {
  const href = URL.createObjectURL(new Blob([bytes], { type: "application/json;charset=utf-8" }));
  const a = Object.assign(document.createElement("a"), { href, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 1500);
}

/** Nome da campanha criada para guardar a ficha quando a conta ainda não tem nenhuma. */
const TEMPLATE_CAMPAIGN_NAME = "Minhas fichas";

/**
 * Sessão da Mesa pronta para receber a ficha, por qualquer porta de entrada: registra a conta ativa (o link pode ser a
 * primeira rota da aba), abre a campanha salva se a sessão ainda não leu o aparelho e, se a conta não tem campanha
 * nenhuma, cria uma, para a ficha ser gravada em vez de ficar só na memória e sumir ao recarregar. Sem onde gravar
 * (sem IndexedDB, sem conta) ou falhando o disco, segue com a sessão como está.
 * @param {object} [store] `VttStore` (teste); sem ele, o padrão da aba.
 * @returns {Promise<object>} Estado da sessão da Mesa.
 */
export async function sessionForTemplate(store) {
  await import("./screens-labs.js"); // a fachada da Mesa registra a conta ativa ao carregar (e a rota seguinte é a Mesa)
  const [{ getDungeonSession }, persistence, { currentVttAccount }] = await Promise.all([
    import("../dungeon/dungeon-state.js"), import("../dungeon/dungeon-persistence.js"), import("../dungeon/vtt-store.js"),
  ]);
  const state = getDungeonSession();
  const hasBackend = Boolean(store || typeof globalThis.indexedDB?.open === "function");
  if (state.joinMode === "p2p_player" || !hasBackend) return state;
  try {
    if (!state.persistenceReady) await persistence.bootstrapDungeonPersistence(state, store);
    if (!state.campaignId && currentVttAccount()) await persistence.createAndSelectCampaign(state, TEMPLATE_CAMPAIGN_NAME, { store });
  } catch { /* sem disco gravável: a ficha fica na sessão, como antes */ }
  return state;
}

/**
 * "Usar como modelo": cria a ficha nova (id novo; campanha e dono desta instalação) pelo mesmo import do arquivo e vai para o endereço dela.
 * @param {Uint8Array} bytes Conteúdo `.voxchar` já validado.
 * @param {{textContent: string}} status Região de aviso para os motivos de uma recusa.
 * @param {{store?: object}} [deps] Substitutos para teste (`VttStore`).
 * @returns {Promise<void>} Conclui após criar a ficha e trocar o hash, ou após mostrar os motivos.
 */
export async function useAsTemplate(bytes, status, deps = {}) {
  const [{ importVoxchar }, state] = await Promise.all([import("../dungeon/voxchar.js"), sessionForTemplate(deps.store)]);
  const out = await importVoxchar(state, { bytes }, { store: deps.store });
  if (out.ok) { location.hash = `#/dungeon/ficha/${encodeURIComponent(out.sheetId || "")}`; return; }
  status.textContent = out.issues.join(" ");
}

function wireView(main, bytes) {
  const status = main.querySelector("#ficha-ver-status");
  main.querySelector('[data-ficha="download"]')?.addEventListener("click", () => download(bytes, "ficha.voxchar"));
  main.querySelector('[data-ficha="use-template"]')?.addEventListener("click", () => useAsTemplate(bytes, status));
}

/** Rota de visualização, sem o fragmento (a mesma de `VOXCHAR_VIEW_ROUTE`, aqui para não esperar o módulo do link). */
const VIEW_ROUTE = "#/ficha/ver";

/**
 * Troca a URL por `#/ficha/ver` (o fragmento não fica na barra nem no histórico). Síncrona, para rodar antes de qualquer `await`.
 * @returns {void}
 */
export function scrubFichaUrl() {
  try { history.replaceState(null, "", `${location.pathname}${location.search}${VIEW_ROUTE}`); } catch { /* ignore */ }
}

async function mountShell() {
  return render.renderShell(makeShellProps(await getActiveUser(), "profile", "Ficha"));
}

/**
 * Abre a visualização do link: troca a URL na entrada, antes de qualquer `await`, e só então lê e valida o conteúdo
 * (o hash completo, capturado no parse da rota, é o que chega ao parser). Não grava nada.
 * @param {{hash?: string}} [route] Rota com o `location.hash` completo capturado no parse.
 * @param {{parse?: Function, mountShell?: Function}} [deps] Substitutos para teste (leitor do link e montagem do shell).
 * @returns {Promise<void>} Conclui após montar a tela.
 */
export async function showFichaVer(route = {}, deps = {}) {
  scrubFichaUrl();
  const link = await import("../dungeon/voxchar-link.js");
  const parse = deps.parse ?? link.parseVoxcharLink;
  const main = await (deps.mountShell ?? mountShell)();
  const out = await parse(route.hash || "");
  main.innerHTML = out.ok ? renderFichaView(out.doc) : renderFichaError(out.issues);
  if (out.ok) wireView(main, out.bytes);
}
