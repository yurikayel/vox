/**
 * @file Guardiões, partes 3b e 3d — tela `#/guardioes`: escolher guardiões entre os laços mútuos, dividir e
 * enviar, ver quantos confirmaram, trocar ou tirar todos, e parar de guardar a volta de alguém. Spec: `docs/specs/guardioes-v0.md` §5–§6.
 */

import * as render from "../render.js";
import * as share from "../share.js";
import * as contacts from "../contacts.js";
import * as social from "../social.js";
import * as guardians from "../identity/index.js";
import { getAuthorDisplaySync } from "../profile-directory.js";
import { shortId } from "../short-id.js";
import { phraseNeedsPassphrase } from "../identity/index.js";
import * as localAccount from "../identity/index.js";
import {
  describeStop,
  describeThreshold,
  renderGuardianChooserHtml,
  renderGuardianStatusHtml,
  renderGuardiansScreenHtml,
  renderHeldListHtml,
} from "../render/guardians.js";
import { filterMutualTies, removeAllGuardians, retryRevocations, sendGuardianShares, stopGuarding } from "./guardians-flow.js";
import { getActiveUser, makeShellProps } from "./context.js";

/**
 * Nome exibido da pessoa: contato, reserva, nome conhecido ou rota abreviada.
 *
 * @param {string} routeId Rota da pessoa.
 * @param {string} [fallback=""] Nome de reserva.
 * @returns {string}
 */
function labelFor(routeId, fallback = "") {
  const contact = contacts.listContacts().find((c) => c.routeId === routeId);
  return contact?.label || fallback || getAuthorDisplaySync(routeId) || shortId(routeId);
}

/**
 * Lista as pessoas que podem ser guardiãs (vínculo mútuo).
 *
 * @returns {Promise<{routeId: string, name: string}[]>}
 */
async function loadCandidates() {
  const pool = [...contacts.listContacts().map((c) => c.routeId), ...social.getWatchedProfiles()];
  return (await filterMutualTies(pool)).map((routeId) => ({ routeId, name: labelFor(routeId) }));
}

/**
 * Estado da divisão da conta: confirmações, nomes dos guardiões e o que falta em cada um.
 *
 * @param {string} me Rota da dona.
 * @returns {object|null}
 */
function ownerStatus(me) {
  const split = guardians.getOwnerSplit(me);
  const people = guardians.describeOwnerSplit(me);
  if (!split && !people.leaving.length) return null;
  const named = Object.fromEntries(Object.entries(people).map(([key, ids]) => [key, ids.map((id) => labelFor(id))]));
  return { ...guardians.countConfirmed(me), ...named, names: (split?.guardians || []).map((g) => labelFor(g.routeId)) };
}

/**
 * Mostra ou limpa o erro do formulário de guardiões.
 *
 * @param {string} text Mensagem (vazia limpa).
 */
function showError(text) {
  const el = document.getElementById("guardian-error");
  if (!el) return;
  el.hidden = !text;
  el.textContent = text || "";
}

/**
 * Rotas dos guardiões marcados no formulário.
 *
 * @returns {string[]}
 */
function chosenGuardians() {
  return [...document.querySelectorAll('#form-guardians input[name="guardian"]:checked')].map((el) => el.value);
}

/**
 * Atualiza o texto do limiar com os guardiões marcados.
 */
function syncHint() {
  const hint = document.getElementById("guardian-hint");
  const m = Number(document.getElementById("guardian-m")?.value) || guardians.DEFAULT_M;
  if (hint) hint.textContent = describeThreshold(m, chosenGuardians().length);
}

const FAILURES = {
  "not-mutual": "Só dá para escolher quem tem laço mútuo com você.",
  "no-key": "Ainda não temos a chave de mensagem de alguém da lista. Peça para a pessoa abrir a Vox e tente de novo.",
  partial: "Nem todos os pedaços saíram. Quem não recebeu continua com a escolha anterior, se tinha uma. Escolha de novo para enviar a todos.",
  "storage-full": "O navegador está sem espaço para anotar a divisão. Libere espaço do site e escolha os guardiões de novo.",
};

/**
 * Diz por que o envio falhou. No envio pela metade a escolha já mudou, então a tela é redesenhada antes: o estado antigo não vale mais.
 *
 * @param {string} reason
 * @returns {Promise<void>}
 */
async function showFailure(reason) {
  if (reason === "partial") await showGuardians();
  showError(FAILURES[reason] || "Não deu para enviar.");
}

/**
 * Valida a escolha e envia os pedaços aos guardiões.
 *
 * @returns {Promise<void>}
 */
async function submitGuardians() {
  const chosen = chosenGuardians();
  const m = Number(document.getElementById("guardian-m")?.value) || guardians.DEFAULT_M;
  if (chosen.length < 3 || m > chosen.length) return showError(describeThreshold(m, chosen.length));
  const btn = document.getElementById("btn-guardians-send");
  if (btn) btn.disabled = true;
  try {
    const res = await sendGuardianShares({ guardians: chosen, m, passphrase: document.getElementById("guardian-pass")?.value || "" });
    if (!res.ok) return await showFailure(res.reason);
    share.showToast("Pedaços enviados. A saída vale quando o mínimo confirmar.");
    await showGuardians();
  } catch (err) {
    showError(err?.message || "Não deu para enviar.");
  } finally {
    if (btn) btn.disabled = false;
  }
}

const REMOVE_CONFIRM =
  "Tirar todos os guardiões? Cada um recebe a revogação e apaga o pedaço. A conta fica sem esta saída até você escolher de novo ou ter a frase no papel.";

/**
 * Remove todos os guardiões depois de confirmar.
 */
async function removeAll() {
  if (!confirm(REMOVE_CONFIRM)) return;
  await removeAllGuardians();
  share.showToast("Guardiões tirados. A revogação vai para cada um.");
  await showGuardians();
}

/**
 * Liga o formulário de guardiões e os botões da tela.
 */
function bindScreen() {
  const form = document.getElementById("form-guardians");
  form?.addEventListener("change", syncHint);
  form?.addEventListener("submit", (e) => {
    e.preventDefault();
    void submitGuardians();
  });
  document.getElementById("btn-guardians-remove")?.addEventListener("click", () => void removeAll());
  document.querySelectorAll("[data-stop-guarding]").forEach((btn) =>
    btn.addEventListener("click", async () => {
      share.showToast(describeStop(await stopGuarding(btn.dataset.stopGuarding)));
      await showGuardians();
    })
  );
  syncHint();
}

/** Abre a tela dos guardiões da conta ativa. */
export async function showGuardians() {
  const user = await getActiveUser();
  const me = await localAccount.getRouteId();
  const main = render.renderShell(makeShellProps(user, "profile", "Guardiões"));
  const [candidates, needsPassphrase, held] = await Promise.all([loadCandidates(), phraseNeedsPassphrase(), guardians.listHeldBy(me)]);
  const status = ownerStatus(me);
  main.innerHTML = renderGuardiansScreenHtml({
    statusHtml: renderGuardianStatusHtml(status, { knowsPast: guardians.hasSplitHistory(me) }),
    chooserHtml: renderGuardianChooserHtml({ candidates, m: status?.m || guardians.DEFAULT_M, needsPassphrase, hasSplit: Boolean(status?.n) }),
    heldHtml: renderHeldListHtml(held.map((h) => ({ owner: h.owner, name: labelFor(h.owner, h.ownerName) }))),
  });
  bindScreen();
  retryRevocations().catch(() => {});
}
