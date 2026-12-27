/**
 * @module render/genesis-entry
 * Modal de entrada (gênese): as três portas (criar conta, já tenho conta, continuar sem conta), primeiro acesso com
 * nome ou e-mail + Senha Soberana, cartão do kit de e-mail (ADR-032 Emenda 1), volta para quem já tem conta e o
 * passo do pacto. A cena do cabeçalho (céu de fim de tarde no deserto, dois sóis) é desenhada só em CSS, sem imagem.
 * `oauth-modals.js` reexporta.
 */
import { renderPactStepHtml } from "./welcome-pact.js";
import * as localAccount from "../identity/index.js";
import { escapeHtml } from "./util.js";
import { renderImportPanelHtml } from "./oauth-import.js";
import { createFocusTrap } from "./focus-trap.js";

let genesisTrap = null;

/** Passos em que as três portas ficam à vista; no pacto a escolha já foi feita. */
const PORTA_STEPS = new Set(["entry", "have"]);

/** Id do botão "Continuar sem conta" do modal de entrada (ligado em `app/onboarding.js`). */
const GENESIS_CONTINUAR_ID = "btn-genesis-continuar";

/**
 * Esc na confirmação da conta: volta às palavras ou, se a conta já entrou (sem "Voltar"), segue.
 *
 * @param {HTMLElement|null} container
 * @returns {boolean} `true` se a confirmação estava aberta.
 */
function leaveConfirmStep(container) {
  const step = container?.querySelector?.('[data-genesis-step="confirm"]');
  if (!step || step.hidden) return false;
  const back = step.querySelector("#btn-genesis-confirm-back");
  (back.hidden ? step.querySelector("#btn-genesis-confirm-yes") : back).click();
  return true;
}

/**
 * Trata a tecla Esc na entrada: na confirmação da conta volta às palavras (ou segue, se a conta já entrou); volta ao
 * passo inicial quando está num passo interno; no passo inicial sai sem
 * conta ("Continuar sem conta") e, onde essa porta não existe, pula o nome.
 *
 * @param {HTMLElement|null} container
 */
function handleGenesisEscape(container) {
  if (leaveConfirmStep(container)) return;
  const have = container?.querySelector?.('[data-genesis-step="have"]');
  if (have && !have.hidden) {
    showGenesisStep(container, "entry");
    return;
  }
  const leave = container?.querySelector?.(`#${GENESIS_CONTINUAR_ID}`) || container?.querySelector?.("#btn-oauth-skip");
  leave?.click?.();
}

/**
 * Cena decorativa da vitrine: céu de fim de tarde no deserto, dois sóis e dunas, só com CSS (sem imagem, sem rede).
 * Escondida do leitor de tela; a animação dos sóis só roda sem `prefers-reduced-motion`.
 *
 * @returns {string} Marcação da cena.
 */
export function renderVitrineCenaHtml() {
  return `<div class="vitrine-cena" aria-hidden="true"><span class="vitrine-cena__sol vitrine-cena__sol--maior"></span><span class="vitrine-cena__sol vitrine-cena__sol--menor"></span><span class="vitrine-cena__duna vitrine-cena__duna--fundo"></span><span class="vitrine-cena__duna vitrine-cena__duna--frente"></span></div>`;
}

/**
 * As três portas da entrada, sempre à vista acima do formulário: a porta do passo aberto fica marcada.
 * "Continuar sem conta" fecha a entrada sem criar nada.
 *
 * @returns {string}
 */
function renderGenesisPortasHtml() {
  return `
          <div class="genesis-portas" role="group" aria-label="Como você quer seguir">
            <button type="button" class="agora-btn agora-btn--secondary genesis-porta" data-genesis-go="entry" aria-pressed="true">Criar conta</button>
            <button type="button" class="agora-btn agora-btn--secondary genesis-porta" data-genesis-go="have" aria-pressed="false">Já tenho conta</button>
            <button type="button" class="agora-btn agora-btn--ghost genesis-porta" id="${GENESIS_CONTINUAR_ID}">Continuar sem conta</button>
          </div>`;
}

/**
 * Envolve o corpo de um passo da entrada, com botão de voltar opcional.
 *
 * @param {string} key
 * @param {string} bodyHtml
 * @param {object} [options={}]
 * @returns {string}
 */
function genesisStep(key, bodyHtml, { back = "", hidden = true } = {}) {
  const backBtn = back ? `<button type="button" class="genesis-back" data-genesis-go="${back}"><span aria-hidden="true">←</span> Voltar</button>` : "";
  return `<section class="genesis-step" data-genesis-step="${key}"${hidden ? " hidden" : ""}>${backBtn}${bodyHtml}</section>`;
}

/** Chegou por convite: diz quem chamou e que essa pessoa entra nos contatos. `invite.name` vazio: sem nome. */
function renderInviteLeadHtml(invite) {
  if (!invite) return "";
  const who = invite.name ? `<strong>${escapeHtml(invite.name)}</strong>` : "Alguém";
  return `<p class="genesis-lead genesis-lead--invite">${who} te chamou para a Vox. Ao entrar, essa pessoa já fica nos seus contatos.</p>`;
}

/**
 * Tela de entrada (gênese): primeiro o nome e um só botão principal; e-mail e senha ficam recolhidos em "Proteger com
 * e-mail e senha (opcional)". Só nome cria a conta; com senha, o e-mail é obrigatório (validado em `app/onboarding-email.js`).
 *
 * @param {string} currentName
 * @param {object|null} [invite=null]
 * @param {boolean} [requireName=false] Convite de mesa: nome e idade são pedidos, então "Pular" não aparece.
 * @returns {string}
 */
function renderGenesisEntryHtml(currentName, invite = null, requireName = false) {
  return `
          <h2 id="oauth-enrich-title" class="genesis-panel-title">Entrar na Vox</h2>
          ${renderInviteLeadHtml(invite)}
          <p class="genesis-lead">Sua conta é uma chave que nasce neste aparelho. Para começar, basta o nome.</p>
          <form id="form-oauth-custom-name" class="genesis-inline-form genesis-inline-form--stack">
            <input type="text" id="oauth-custom-name-input" class="agora-inscription genesis-input" maxlength="30" autocomplete="nickname" placeholder="Seu nome ou apelido" value="${currentName}" aria-label="Nome ou apelido" />
            <details class="genesis-proteger" id="oauth-entry-protect">
              <summary class="genesis-proteger__summary">Proteger com e-mail e senha (opcional)</summary>
              <div class="genesis-proteger__body">
                <input type="email" id="oauth-entry-email-input" class="agora-inscription genesis-input" autocomplete="username" placeholder="Seu e-mail" aria-label="Seu e-mail" />
                <p class="genesis-skip-note genesis-note-left">Seu e-mail fica neste aparelho. A Vox só prepara um rascunho com o seu kit no app de e-mail, e quem envia é você.</p>
                <div class="genesis-pass-row">
                  <input type="password" id="oauth-entry-pass-input" class="agora-inscription genesis-input" autocomplete="new-password" minlength="12" placeholder="Senha de 12 ou mais" aria-label="Senha Soberana (12 ou mais caracteres)" />
                  <button type="button" id="btn-oauth-toggle-pass" class="agora-btn agora-btn--secondary" aria-pressed="false">Mostrar senha</button>
                </div>
                <p class="genesis-skip-note genesis-note-left">O e-mail leva só o link e o código do seu cofre, que só abrem com a sua senha. A frase de 12 palavras nunca vai por e-mail: anote em papel quando a Vox mostrar.</p>
              </div>
            </details>
            <button type="submit" id="btn-oauth-save-name" class="agora-btn agora-btn--primary">Criar conta</button>
          </form>
          <div id="oauth-email-kit-slot" class="oauth-email-kit-slot" hidden></div>
          ${requireName ? "" : `<div class="genesis-links">
            <button type="button" id="btn-oauth-skip" class="genesis-link">Pular, escolho o nome depois</button>
          </div>
          <p class="genesis-skip-note" id="oauth-skip-note">Sem nome, você não aparece no diretório.</p>`}`;
}

/**
 * Cartão de confirmação do kit enviado por `mailto:` (ADR-032 §6.5).
 * @param {{ email?: string, mailtoUrl?: string }} [opts] Destinatário e link `mailto:`.
 * @returns {string} HTML do cartão.
 */
export function renderEmailKitCardHtml({ email = "", mailtoUrl = "" } = {}) {
  return `
          <div class="card oauth-email-kit-card" id="oauth-email-kit-card" role="region" aria-label="Confirme o envio do seu e-mail de segurança">
            <h3 class="genesis-panel-title">Confirme o envio do seu e-mail de segurança</h3>
            <p class="genesis-lead">Para: <strong id="email-kit-recipient">${escapeHtml(email)}</strong> <button type="button" id="btn-email-kit-fix-email" class="genesis-link">Corrigir e-mail</button></p>
            <p class="genesis-skip-note genesis-note-left">O rascunho já abriu no seu app de e-mail (a Vox não envia sozinha). Se não abriu, copie ou baixe uma cópia. A sua senha nunca vai no e-mail.</p>
            <div class="oauth-email-kit-actions">
              <a id="btn-email-kit-open-app" class="agora-btn agora-btn--primary" href="${escapeHtml(mailtoUrl)}">Abrir app de e-mail</a>
              <button type="button" id="btn-email-kit-copy" class="agora-btn agora-btn--secondary">Copiar e-mail pronto</button>
              <button type="button" id="btn-email-kit-download" class="agora-btn agora-btn--secondary">Baixar cópia (.txt)</button>
            </div>
            <div class="genesis-links">
              <button type="button" id="btn-email-kit-confirm" class="agora-btn agora-btn--primary">Já enviei / Continuar</button>
              <button type="button" id="btn-email-kit-later" class="genesis-link">Continuar sem confirmar</button>
            </div>
          </div>`;
}

/**
 * Conta que já existe (ADR-037 §3.4): um caminho principal, e-mail e senha, que procura neste aparelho, nos servidores
 * escolhidos e na malha. Link ou código do e-mail, frase, guardiões, QR e arquivos ficam em "Outras formas de voltar".
 */
function renderGenesisHaveHtml() {
  return `
          <h2 class="genesis-panel-title">Já tenho conta</h2>
          <p class="genesis-lead">Digite o e-mail e a senha que você usou. Procuramos seu cofre neste aparelho e na sua rede, sem servidor de contas.</p>
          <form id="form-oauth-restore-passphrase" class="genesis-inline-form genesis-inline-form--stack">
            <input type="email" id="oauth-restore-email-input" class="agora-inscription genesis-input" autocomplete="username" placeholder="Seu e-mail" aria-label="Seu e-mail" />
            <input type="password" id="oauth-sovereign-passphrase-input" class="agora-inscription genesis-input" placeholder="Sua senha" autocomplete="current-password" aria-label="Sua senha" />
            <button type="submit" id="btn-oauth-restore-passphrase" class="agora-btn agora-btn--primary">Entrar</button>
            <p id="oauth-mesh-status" class="genesis-lead" role="status" aria-live="polite"></p>
            <details class="genesis-other-ways" id="genesis-other-ways">
              <summary>Outras formas de voltar</summary>
              <p class="genesis-lead"><strong>Link ou código do e-mail:</strong> cole abaixo (com a senha acima). É o caminho mais rápido.</p>
              <textarea id="oauth-restore-kit-text" class="genesis-input" rows="2" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="Link #/sync?b=…, código VOX1:… ou texto do e-mail" aria-label="Link ou código do e-mail"></textarea>
              <p class="genesis-lead"><strong>Frase:</strong> as 12 (ou 24) palavras na ordem. Não precisa de internet.</p>
              <textarea id="oauth-restore-phrase" class="genesis-input" rows="2" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="Frase de recuperação: 12 ou 24 palavras" aria-label="Frase de recuperação"></textarea>
              <p class="genesis-lead"><strong>Guardiões:</strong> <a href="#/voltar">peça a volta aos seus guardiões</a>.</p>
              <p class="genesis-lead"><strong>Outro aparelho:</strong> nele, abra Perfil → QR para outro aparelho e aponte a câmera deste.</p>
              <p class="genesis-lead"><strong>Arquivo:</strong> o arquivo de acesso ou os backups do e-mail (.txt / .voxid).</p>
              <input type="file" id="oauth-restore-files" class="genesis-input" accept=".txt,.voxid,.json,text/plain,application/json" multiple aria-label="Arquivo de acesso ou backups (.txt / .voxid)" />
            </details>
          </form>`;
}

/**
 * Confirmação da conta que as palavras abrem, antes de entrar nela; também pergunta o nome quando ninguém o conhece.
 * Textos e botões são preenchidos por `app/onboarding-email.js`.
 *
 * @returns {string}
 */
function renderGenesisConfirmHtml() {
  return `
          <h2 id="genesis-confirm-title" class="genesis-panel-title" tabindex="-1">Esta é a sua conta?</h2>
          <p id="genesis-confirm-text" class="genesis-lead" role="status" aria-live="polite"></p>
          <div class="genesis-inline-form genesis-inline-form--stack">
            <input type="text" id="genesis-confirm-name" class="agora-inscription genesis-input" maxlength="30" autocomplete="nickname" placeholder="Seu nome ou apelido (opcional)" aria-label="Seu nome ou apelido (opcional)" hidden />
            <button type="button" id="btn-genesis-confirm-yes" class="agora-btn agora-btn--primary">É esta mesmo</button>
            <button type="button" id="btn-genesis-confirm-back" class="agora-btn agora-btn--secondary">Voltar e corrigir</button>
          </div>`;
}

/**
 * Pedido só do nome, para quem já tem conta e idade confirmada e abriu um convite de mesa sem nome escolhido.
 * @param {string} currentName Nome atual, já escapado.
 * @returns {string} Marcação do painel.
 */
function renderNameOnlyHtml(currentName) {
  return `
        <section class="genesis-panel genesis-panel--steps" id="oauth-name-only">
          <div id="oauth-enrich-error" class="oauth-enrich-error" role="alert" hidden></div>
          <h2 id="oauth-enrich-title" class="genesis-panel-title">Falta o seu nome</h2>
          <p class="genesis-lead">Para entrar na mesa, escolha um nome ou apelido. A sua conta continua a mesma.</p>
          <form id="form-oauth-custom-name" class="genesis-inline-form genesis-inline-form--stack">
            <input type="text" id="oauth-custom-name-input" class="agora-inscription genesis-input" maxlength="30" autocomplete="nickname" placeholder="Seu nome ou apelido" value="${currentName}" aria-label="Nome ou apelido" />
            <button type="submit" id="btn-oauth-save-name" class="agora-btn agora-btn--primary">Salvar e entrar na mesa</button>
          </form>
          <div class="genesis-links"><button type="button" id="${GENESIS_CONTINUAR_ID}" class="genesis-link">Agora não</button></div>
        </section>`;
}

/** Onboarding em duas telas para quem é novo: entrada e pacto (18+). "Já tenho conta" é o desvio. */
function renderGenesisStepsHtml(currentName, invite = null, requireName = false) {
  return `
        <section class="genesis-panel genesis-panel--steps">
          ${renderGenesisPortasHtml()}
          <div id="oauth-enrich-error" class="oauth-enrich-error" role="alert" hidden></div>
          ${genesisStep("entry", renderGenesisEntryHtml(currentName, invite, requireName), { hidden: false })}
          ${genesisStep("have", renderGenesisHaveHtml(), { back: "entry" })}
          ${genesisStep("confirm", renderGenesisConfirmHtml())}
          ${genesisStep("pact", renderPactStepHtml())}
        </section>`;
}

/**
 * Escolhe o painel do modal de entrada: importação, só o nome ou as etapas da entrada.
 * @param {{ mode: string, currentName: string, invite: object|null, requireName: boolean, nameOnly: boolean }} o
 * @returns {string} Marcação do painel.
 */
function renderEnrichPanelHtml({ mode, currentName, invite, requireName, nameOnly }) {
  if (mode === "import") return renderImportPanelHtml();
  return nameOnly ? renderNameOnlyHtml(currentName) : renderGenesisStepsHtml(currentName, invite, requireName);
}

/**
 * Onboarding — tela 12 do guia de design, em etapas (uma decisão por tela).
 * @param {HTMLElement} container
 * @param {{ invite?: { name: string } | null, mode?: "entry" | "import", requireName?: boolean, nameOnly?: boolean }} [opts] `invite`: a entrada diz quem chamou;
 *   `mode: "import"`: só importar nome e foto (Perfil), sem a entrada;
 *   `requireName`: entrada por convite de mesa, sem o "Pular, escolho o nome depois";
 *   `nameOnly`: conta que já entrou e só não tem nome, no convite de mesa (só o pedido do nome)
 */
export function renderOAuthEnrich(container, { invite = null, mode = "entry", requireName = false, nameOnly = false } = {}) {
  if (!container) return;
  const currentName = escapeHtml(localAccount.getDisplayName() || "");
  container.innerHTML = `
    <div class="modal-overlay oauth-enrich-overlay genesis-overlay" id="oauth-enrich-overlay" role="dialog" aria-modal="true" aria-label="Entrar na Vox">
      <div class="genesis-shell genesis-shell--steps oauth-enrich-dialog">
        <header class="genesis-hero">
          ${mode === "import" ? "" : renderVitrineCenaHtml()}
          <div class="genesis-brand">
            <img class="genesis-brand-mark" src="icons/icon-white-192.png" width="48" height="48" alt="" decoding="async" />
            <p class="genesis-brand-name">Vox</p>
          </div>
          <h1 class="genesis-title">Sua voz. <span>Sua chave.</span></h1>
        </header>
        ${renderEnrichPanelHtml({ mode, currentName, invite, requireName, nameOnly })}
      </div>
    </div>`;
  genesisTrap?.deactivate();
  genesisTrap = createFocusTrap(container, { onEscape: () => handleGenesisEscape(container) });
  genesisTrap.activate();
  if (!showGenesisStep(container, "entry")) {
    container.querySelector?.("input, button:not(.genesis-back)")?.focus?.({ preventScroll: true });
  }
}

/**
 * Marca a porta do passo aberto e esconde as portas fora dos passos de escolha (pacto).
 *
 * @param {ParentNode|null} root Contêiner do modal de entrada.
 * @param {string} key Passo aberto.
 * @returns {void}
 */
function syncGenesisPortas(root, key) {
  const portas = root?.querySelector?.(".genesis-portas");
  if (!portas) return;
  portas.hidden = !PORTA_STEPS.has(key);
  portas.querySelectorAll?.("[data-genesis-go]")?.forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.genesisGo === key)));
}

/**
 * Mostra só a etapa `key` do onboarding e foca o primeiro campo dela.
 * @param {ParentNode|null} root contêiner do modal de entrada
 * @param {string} key nome da etapa (`data-genesis-step`)
 * @returns {boolean} se a etapa existe
 */
export function showGenesisStep(root, key) {
  const steps = root?.querySelectorAll?.("[data-genesis-step]") || [];
  let target = null;
  steps.forEach((s) => {
    const on = s.dataset.genesisStep === key;
    s.hidden = !on;
    if (on) target = s;
  });
  syncGenesisPortas(root, key);
  target?.querySelector("input, button:not(.genesis-back)")?.focus({ preventScroll: true });
  return Boolean(target);
}

/**
 * Fecha o modal de entrada, esvaziando o contêiner e devolvendo o foco a quem abriu.
 * @param {HTMLElement|null} container
 */
export function closeOAuthEnrich(container) {
  if (container) container.innerHTML = "";
  genesisTrap?.deactivate();
  genesisTrap = null;
}
