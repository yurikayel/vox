/** @file Modal de boas-vindas (pacto): mosaico de fotos reais, prova social e 3 pilares. */
import { renderAdultCheckHtml } from "../age-gate.js";

const IMG = "images/welcome";

const MOSAIC = Object.freeze([
  { src: "riso-celular", alt: "Mulher sorrindo ao celular" },
  { src: "roda-amigos", alt: "Amigos abraçados olhando o horizonte" },
  { src: "brinde-mesa", alt: "Turma brindando em volta da mesa" },
  { src: "artista-rua", alt: "Artista sorrindo diante de um mural" },
  { src: "turma-notebook", alt: "Colegas rindo juntos diante do notebook" },
  { src: "maos-juntas", alt: "Grupo unindo as mãos no centro da roda" },
]);

const AVATARS = Object.freeze(["mei", "yara", "andre", "fernanda", "pri", "kaue"]);

const PILLARS = Object.freeze([
  { icon: "🛡️", title: "Seus dados são seus", desc: "Suas mensagens e publicações pertencem a você. Nenhuma empresa controla sua conta." },
  { icon: "🤝", title: "Rede cooperativa", desc: "Cada aparelho ajuda a levar os posts adiante — sem servidores caros nem dono." },
  { icon: "🎛️", title: "Controle total", desc: "Usa só o Wi‑Fi quando você quiser e respeita um limite diário de internet. Pause a ajuda à malha quando quiser." },
]);

/**
 * Mosaico de imagens da tela do pacto.
 *
 * @returns {string}
 */
function renderMosaic() {
  const tiles = MOSAIC.map(
    (m, i) =>
      `<img class="welcome-tile welcome-tile--${i + 1}" src="${IMG}/${m.src}.jpg" alt="${m.alt}" loading="eager" decoding="async" width="360" height="360">`,
  ).join("");
  return `
    <div class="welcome-hero">
      <div class="welcome-mosaic">${tiles}</div>
      <div class="welcome-hero-fade" aria-hidden="true"></div>
      <div class="welcome-hero-copy">
        <span class="welcome-kicker">Vox · rede social sem dono</span>
        <h2 id="pact-welcome-title" class="welcome-title">Bem-vindo ao Vox</h2>
        <p class="welcome-sub">Sua turma, sua família e seu bairro conversando direto de aparelho pra aparelho.</p>
      </div>
    </div>`;
}

/**
 * Pilha de avatares da tela do pacto.
 *
 * @returns {string}
 */
function renderAvatarStack() {
  const faces = AVATARS.map(
    (a) => `<img src="${IMG}/av-${a}.jpg" alt="" width="36" height="36" loading="eager" decoding="async">`,
  ).join("");
  return `
    <div class="welcome-social">
      <div class="welcome-avatars" aria-hidden="true">${faces}</div>
      <p class="welcome-social-text">Chame quem você gosta: <strong>amigos, família e vizinhos</strong> no mesmo lugar.</p>
    </div>`;
}

/**
 * Cartão de um pilar do pacto.
 *
 * @param {object} p
 * @returns {string}
 */
function renderPillar(p) {
  return `
    <li class="modal-feature welcome-pillar">
      <span class="modal-feature-icon welcome-pillar-icon" aria-hidden="true">${p.icon}</span>
      <div>
        <strong>${p.title}</strong>
        <p class="desc modal-feature-desc">${p.desc}</p>
      </div>
    </li>`;
}

/**
 * Última etapa do onboarding: confirmação 18+ (ADR-020) e botões de entrada.
 * @returns {string}
 */
export function renderPactStepHtml() {
  return `
    <h2 class="genesis-panel-title">Último passo</h2>
    ${renderAvatarStack()}
    ${renderAdultCheckHtml()}
    <div class="modal-actions modal-actions--stack">
      <button id="btn-pact-accept" class="agora-btn agora-btn--primary agora-btn--block btn-pact-continue">Entrar na roda</button>
      <button id="btn-pact-settings" class="agora-btn agora-btn--ghost agora-btn--block btn-pact-settings">Ajustar rede depois</button>
    </div>`;
}

/**
 * Overlay do pacto de boas-vindas com mosaico, pilares e ações.
 * @returns {string}
 */
export function renderPactModalHtml() {
  return `
    <div class="modal-overlay modal-sheet" id="pact-modal-overlay" role="dialog" aria-modal="true" aria-labelledby="pact-welcome-title">
      <div class="modal-dialog modal-card welcome-card">
        ${renderMosaic()}
        <div class="welcome-body">
          ${renderAvatarStack()}
          <ul class="welcome-pillars">${PILLARS.map(renderPillar).join("")}</ul>
          ${renderAdultCheckHtml()}
          <div class="modal-actions modal-actions--stack">
            <button id="btn-pact-accept" class="btn btn-primary btn-pact-continue">Entrar na roda</button>
            <button id="btn-pact-settings" class="btn btn-outline btn-pact-settings">Ajustar rede depois</button>
          </div>
        </div>
      </div>
    </div>`;
}

const WAIT_TEXT = Object.freeze({
  sem_responsavel: "Peça a um responsável com 18 anos ou mais para aprovar sua conta.",
  pendente: "Peça a um responsável com 18 anos ou mais para aprovar sua conta.",
  expirado: "O vínculo com seu responsável venceu. Peça um novo.",
  revogado: "Seu responsável encerrou o vínculo. Peça um novo.",
  bloqueado: "Escolha sua idade no pacto para continuar.",
  vinculado: "Sua conta já tem responsável vinculado.",
});

/**
 * Tela de espera do adolescente sem responsável válido: só leitura, com o código do pedido para o responsável aprovar.
 * @param {string} state Estado do acesso (`accessState`).
 * @param {{type: string, minorRouteId: string, nonce: string, createdAt: number}|null} request Pedido ativo, se houver.
 * @returns {string}
 */
export function renderGuardianWaitHtml(state, request) {
  const code = request ? JSON.stringify(request).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`) : "";
  return `
    <div class="modal-overlay modal-sheet" id="guardian-wait-overlay" role="dialog" aria-modal="true" aria-labelledby="guardian-wait-title">
      <div class="modal-dialog modal-card">
        <h2 id="guardian-wait-title">Falta um responsável</h2>
        <p>${WAIT_TEXT[state] || WAIT_TEXT.sem_responsavel}</p>
        <p>Enquanto isso você pode ler, mas não publicar, mandar mensagens nem usar Pix ou Feira.</p>
        ${code ? `<label for="guardian-request-code">Código do pedido (envie ao responsável)</label><textarea id="guardian-request-code" readonly rows="3">${code}</textarea>
        <label for="guardian-response-input">Cole aqui o código que seu responsável mandar</label>
        <textarea id="guardian-response-input" rows="3" maxlength="6000"></textarea>
        <button type="button" class="btn btn-primary" id="btn-guardian-accept">Validar</button>
        <p id="guardian-feedback" role="status"></p>` : ""}
      </div>
    </div>`;
}
