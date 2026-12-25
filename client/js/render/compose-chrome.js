/** @file Peças compartilhadas do compositor (tela 9 do guia de design): tipo de registro e painel de assinatura. */
import { escapeHtml } from "./util.js";

const COMPOSE_TYPES = [
  { key: "topic", label: "Publicação social", hint: "Fotos e diálogo", href: (c) => `#/compose/topic${c ? `?c=${encodeURIComponent(c)}` : ""}` },
  { key: "proposal", label: "Deliberação cívica", hint: "Votação da comunidade", href: (c) => `#/compose/proposal?c=${encodeURIComponent(c || "vox")}` },
  { key: "listing", label: "Feira local", hint: "Troca entre vizinhos", href: (c) => `#/compose/listing${c ? `?c=${encodeURIComponent(c)}` : ""}` },
  { key: "community", label: "Nova comunidade", hint: "Fundar um círculo", href: () => "#/compose/community" },
];

/**
 * Grade de tipos de registro (publicação, proposta, feira, comunidade) com rota ativa.
 * @param {string} activeKey Chave do tipo marcado (`topic`, `proposal`, …).
 * @param {string} [communityId=""] ID para montar query `?c=` nos links.
 * @returns {string}
 */
export function renderComposeTypeSelector(activeKey, communityId = "") {
  const items = COMPOSE_TYPES.map((t) => {
    const active = t.key === activeKey;
    return `<a class="agora-compose-type${active ? " is-active" : ""}" href="${t.href(communityId)}"${active ? ' aria-current="page"' : ""}>
        <span class="agora-compose-type-label">${escapeHtml(t.label)}</span>
        <span class="agora-compose-type-hint">${escapeHtml(t.hint)}</span>
      </a>`;
  }).join("");
  return `<nav class="agora-compose-types" aria-label="Tipo de registro"><p class="agora-field-label">Tipo de registro</p><div class="agora-compose-types-grid">${items}</div></nav>`;
}

/**
 * Painel que explica assinatura local antes de publicar.
 * @returns {string}
 */
export function renderComposeSignaturePanel() {
  return `
    <section class="agora-signature-panel" aria-label="Sua assinatura">
      <p class="agora-signature-body">Toda publicação é assinada neste aparelho com a sua chave e passa direto para as pessoas do círculo, sem intermediários.</p>
    </section>`;
}

/** @type {string} Id da região de anúncio pós-publicação (foco de teclado + leitor de tela). */
export const COMPOSE_PUBLISH_STATUS_ID = "vox-compose-publish-status";

const PUBLISH_STATUS_STYLE =
  "position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;border:0";

/**
 * Gatilho do compositor inline quando ele está recolhido; `null` se está aberto.
 *
 * @returns {HTMLElement|null}
 */
function inlineCollapsedTrigger() {
  const root = document.getElementById?.("feed-inline-composer");
  if (!root?.classList.contains("is-collapsed")) return null;
  const collapsed = root.querySelector(".inline-composer-collapsed");
  if (!collapsed || collapsed.classList.contains("hidden")) return null;
  return collapsed;
}

/**
 * Há um post em escrita: compositor aberto com o foco, com texto ou com anexo à mostra.
 *
 * @returns {boolean}
 */
export function isWritingPost() {
  const form = document.getElementById?.("form-inline-topic");
  if (!form || form.classList.contains("hidden")) return false;
  const preview = document.getElementById("inline-topic-preview-wrap");
  return Boolean(document.activeElement?.closest?.("#form-inline-topic") || document.getElementById("inline-topic-body")?.value?.trim() || (preview && !preview.hidden));
}

/** O campo está diferente de como a tela o desenhou (um voto já assinado vem preenchido, e isso não é escrita). */
function isEdited(field) {
  if (field.options) return field.selectedIndex !== Math.max(0, [...field.options].findIndex((o) => o.defaultSelected));
  return field.type === "checkbox" ? field.checked !== field.defaultChecked : field.value !== field.defaultValue;
}

/**
 * Formulários de assembleia (convocação e voto) em escrita: com o foco, ou com algo mudado e não enviado.
 *
 * @param {ParentNode} [root=document] Onde procurar.
 * @returns {HTMLFormElement[]}
 */
export function writtenAssemblyForms(root = globalThis.document) {
  const focused = globalThis.document?.activeElement?.closest?.("[data-assembly-form]");
  return [...(root?.querySelectorAll?.("[data-assembly-form]") || [])]
    .filter((form) => form === focused || [...form.querySelectorAll("input, textarea, select")].some(isEdited));
}

/**
 * Garante a região de status do compositor (no DOM ou criada sob demanda no feed).
 * @returns {HTMLElement|null}
 */
export function ensureComposePublishStatus() {
  const doc = typeof document !== "undefined" ? document : null;
  if (!doc?.body) return null;
  let region = doc.getElementById(COMPOSE_PUBLISH_STATUS_ID);
  if (region) return region;
  region = doc.createElement("div");
  region.id = COMPOSE_PUBLISH_STATUS_ID;
  region.tabIndex = -1;
  region.setAttribute("role", "status");
  region.setAttribute("aria-live", "polite");
  region.setAttribute("aria-atomic", "true");
  region.style.cssText = PUBLISH_STATUS_STYLE;
  doc.body.appendChild(region);
  return region;
}

/**
 * Após publicar com sucesso: foco no gatilho recolhido do feed ou na região de anúncio.
 * @param {{ message?: string }} [opts] Texto opcional para leitores de tela na região de status.
 * @returns {void}
 */
export function focusAfterComposePublish({ message = "" } = {}) {
  const collapsed = inlineCollapsedTrigger();
  if (collapsed) {
    collapsed.focus({ preventScroll: true });
    return;
  }
  const region = ensureComposePublishStatus();
  if (!region) return;
  if (message) {
    region.textContent = "";
    queueMicrotask(() => { region.textContent = message; });
  }
  region.focus({ preventScroll: true });
}
