/**
 * @file Amostra de pele da Praça (clara e sóbria) nas telas do ato cívico: abrir uma proposta e votar, "Hoje na sua comunidade",
 * conta em 2 passos e proteção da conta. Compõe só tokens existentes; as classes `ds-am-*` vivem em `.storybook/amostra.css`
 * e são da galeria até a pele ser aprovada. Os textos são exemplo, não dados reais; a marcação não é a do app.
 */
import { anexarRelatorioAlvos, ladoALado } from "../_lib.js";

export default { title: "Telas/Praça (amostra)", parameters: { layout: "fullscreen" } };

/** Só o tamanho do celular. O tema vem da barra de ferramentas ou da URL (`globals=tema:claro`); fixá-lo aqui impediria o lado a lado. */
const CELULAR = { viewport: { value: "mobile390" } };

/** Ícones de linha, sem imagem externa. Sempre acompanhados de texto; por isso `aria-hidden`. */
const ICONE = {
  check: `<svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 8.5l3.2 3.2L13 4.8"/></svg>`,
  relogio: `<svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="8" cy="8" r="6"/><path d="M8 4.5V8l2.2 1.4"/></svg>`,
  escudo: `<svg viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M10 2l6.5 2.4v5c0 4-2.7 6.5-6.5 8-3.8-1.5-6.5-4-6.5-8v-5L10 2z"/></svg>`,
  voltar: `<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 3L5 8l5 5"/></svg>`,
  aviso: `<svg viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M10 3l8 14H2L10 3z"/><path d="M10 8.5v3.5M10 14.6v.1"/></svg>`,
};

/**
 * Cabeça da tela: botão de voltar com rótulo e o nome da comunidade em texto.
 * @param {string} destino Texto do botão de voltar.
 * @param {string} comunidade Nome da comunidade.
 * @returns {string} HTML.
 */
const topo = (destino, comunidade) => `<div class="ds-am-topo"><a class="ds-am-voltar" href="#">${ICONE.voltar}${destino}</a><p class="ds-am-comunidade">${comunidade}</p></div>`;

/**
 * Opção de voto: rádio nativo (teclado e leitor de tela de graça), corpo ≥ 56 px, escolha marcada por borda grossa, símbolo e rótulo.
 * @param {string} valor Valor do rádio.
 * @param {string} rotulo Texto principal.
 * @param {string} ajuda Texto de apoio.
 * @param {boolean} marcada Se já vem escolhida.
 * @returns {string} HTML.
 */
const opcao = (valor, rotulo, ajuda, marcada = false) => `<label class="ds-am-opcao"><input type="radio" name="voto" value="${valor}"${marcada ? " checked" : ""}>
  <span class="ds-am-opcao-corpo"><span class="ds-am-opcao-marca">${ICONE.check}</span><span>${rotulo}<span class="ds-am-opcao-ajuda">${ajuda}</span></span></span></label>`;

/**
 * Liga o botão de confirmar só depois de escolher uma opção (comportamento da amostra, não do app).
 * @param {HTMLElement} raiz Elemento da tela.
 * @returns {void}
 */
function ligarUrna(raiz) {
  const botao = raiz.querySelector("[data-confirmar]");
  const dica = raiz.querySelector("[data-dica]");
  if (!botao) return;
  raiz.querySelectorAll("input[name=voto]").forEach((r) =>
    r.addEventListener("change", () => {
      botao.disabled = false;
      botao.removeAttribute("aria-disabled");
      if (dica) dica.textContent = "Você pode mudar de ideia até o prazo.";
    }),
  );
}

/**
 * Liga "Já guardei" só depois das três palavras preenchidas (a conferência real fica a cargo do app).
 * @param {HTMLElement} raiz Elemento da tela.
 * @returns {void}
 */
function ligarConferencia(raiz) {
  const botao = raiz.querySelector("[data-ja-guardei]");
  const campos = [...raiz.querySelectorAll("[data-palavra]")];
  if (!botao) return;
  const atualizar = () => {
    const ok = campos.every((c) => c.value.trim().length > 1);
    botao.disabled = !ok;
  };
  campos.forEach((c) => c.addEventListener("input", atualizar));
}

/**
 * Liga o botão "Mostrar" da senha: alterna o tipo do campo, o rótulo e `aria-pressed`.
 * @param {HTMLElement} raiz Elemento da tela.
 * @returns {void}
 */
function ligarMostrarSenha(raiz) {
  const botao = raiz.querySelector("[data-mostrar]");
  const campo = raiz.querySelector("#am-senha");
  if (!botao || !campo) return;
  botao.addEventListener("click", () => {
    const vendo = campo.type === "text";
    campo.type = vendo ? "password" : "text";
    botao.textContent = vendo ? "Mostrar" : "Ocultar";
    botao.setAttribute("aria-pressed", String(!vendo));
  });
}

/** Proposta aberta, antes de votar: título em serifa, prazo em texto, aviso honesto, três opções e o botão principal na base. */
export const PropostaAberta = {
  globals: CELULAR,
  render: () => `<main class="ds-am-tela">
    ${topo("Hoje", "Associação Vila Nova")}
    <p class="ds-am-selo ds-am-selo--aberta">${ICONE.relogio}Aberta · fecha amanhã, 20h</p>
    <h1 class="ds-am-titulo">Reformar a quadra com o dinheiro do bazar?</h1>
    <p class="ds-am-resumo">O bazar rendeu R$ 1.240. A proposta é gastar tudo na cobertura da quadra e deixar o piso para o ano que vem.</p>
    <p class="ds-am-aviso-honesto"><strong>Enquete informal</strong>As contas não são verificadas. O resultado mostra o que o grupo pensa; não vale como ata.</p>
    <fieldset class="ds-am-urna"><legend>Qual é o seu voto?</legend>
      ${opcao("sim", "Sim, aprovar", "Gastar na cobertura")}
      ${opcao("nao", "Não, rejeitar", "Manter o dinheiro no caixa")}
      ${opcao("abst", "Abstenção", "Conto no quórum, sem escolher lado")}
    </fieldset>
    <div class="ds-am-barra">
      <button type="button" class="ds-am-btn" data-confirmar disabled aria-disabled="true">Confirmar meu voto</button>
      <p class="ds-am-ajuda-btn" data-dica role="status">Escolha uma opção para continuar.</p>
    </div>
  </main>`,
  play: ({ canvasElement }) => {
    ligarUrna(canvasElement);
    return anexarRelatorioAlvos(canvasElement);
  },
};

/** Depois de votar: recibo em texto, resultado com número e rótulo (a barra só reforça) e a saída para compartilhar. */
export const PropostaVotada = {
  globals: CELULAR,
  render: () => `<main class="ds-am-tela">
    ${topo("Hoje", "Associação Vila Nova")}
    <p class="ds-am-selo ds-am-selo--aberta">${ICONE.relogio}Aberta · fecha amanhã, 20h</p>
    <h1 class="ds-am-titulo">Reformar a quadra com o dinheiro do bazar?</h1>
    <div class="ds-am-recibo" role="status">${ICONE.check}<p><strong>Seu voto: Sim.</strong> Ele ficou guardado neste aparelho. Você pode mudar até o prazo.</p></div>
    <h2 class="ds-am-divisor">Como está agora</h2>
    <ul class="ds-am-resultado">
      <li class="ds-am-resultado-linha"><div class="ds-am-resultado-texto"><span>Sim</span><span>12 votos · 60%</span></div><div class="ds-am-trilho"><i style="width:60%"></i></div></li>
      <li class="ds-am-resultado-linha"><div class="ds-am-resultado-texto"><span>Não</span><span>6 votos · 30%</span></div><div class="ds-am-trilho ds-am-trilho--nao"><i style="width:30%"></i></div></li>
      <li class="ds-am-resultado-linha"><div class="ds-am-resultado-texto"><span>Abstenção</span><span>2 votos · 10%</span></div><div class="ds-am-trilho ds-am-trilho--abst"><i style="width:10%"></i></div></li>
    </ul>
    <p class="ds-am-aviso-honesto"><strong>Enquete informal</strong>20 contas votaram. Não dá para saber se são 20 pessoas diferentes.</p>
    <button type="button" class="ds-am-btn ds-am-btn--secundario">Compartilhar no WhatsApp</button>
  </main>`,
  play: ({ canvasElement }) => anexarRelatorioAlvos(canvasElement),
};

/** Abertura do dia: a home é a comunidade. Cartão de votação em destaque, aviso com resposta em um toque, próxima mesa. */
export const HojeNaComunidade = {
  globals: CELULAR,
  render: () => `<main class="ds-am-tela">
    <h1 class="ds-am-h1">Hoje na sua comunidade</h1>
    <p class="ds-am-sub">Associação Vila Nova · 14 pessoas</p>
    <ul class="ds-am-lista">
      <li class="ds-am-cartao ds-am-cartao--destaque">
        <span class="ds-am-cartao-tipo">Votação aberta</span>
        <h2>Reformar a quadra com o dinheiro do bazar?</h2>
        <p>Fecha amanhã, 20h. Você ainda não votou.</p>
        <a class="ds-am-btn" href="#">Abrir e votar</a>
      </li>
      <li class="ds-am-cartao">
        <span class="ds-am-cartao-tipo">Aviso · assembleia</span>
        <h2>Sábado, 15h, no salão da igreja</h2>
        <p>Você vai?</p>
        <div class="ds-am-trio" role="group" aria-label="Sua resposta ao aviso">
          <button type="button" class="ds-am-btn ds-am-btn--secundario">Vou</button>
          <button type="button" class="ds-am-btn ds-am-btn--discreto">Talvez</button>
          <button type="button" class="ds-am-btn ds-am-btn--discreto">Ciente</button>
        </div>
      </li>
      <li class="ds-am-cartao">
        <span class="ds-am-cartao-tipo">Próxima mesa</span>
        <h2>Mesa de Tormenta20 · quinta, 19h</h2>
        <p>Abre no subVersus. Dá para voltar para a Praça a qualquer hora.</p>
        <a class="ds-am-btn ds-am-btn--discreto" href="#">Ver a mesa</a>
      </li>
    </ul>
    <p class="ds-am-offline">Sem internet agora. O que já chegou continua aqui.</p>
  </main>`,
  play: ({ canvasElement }) => anexarRelatorioAlvos(canvasElement),
};

/** Conta em 2 passos, só na hora de votar: nome e senha deste aparelho. Cada passo diz o que acontece e o que não acontece. */
export const ContaPasso1 = {
  globals: CELULAR,
  render: () => `<main class="ds-am-tela">
    ${topo("Voltar à proposta", "Associação Vila Nova")}
    <p class="ds-am-passos">Passo 1 de 2</p>
    <div class="ds-am-passos-trilho" aria-hidden="true"><i data-feito></i><i></i></div>
    <h1 class="ds-am-h1">Como te chamam?</h1>
    <p class="ds-am-sub">Para o seu voto ter nome na comunidade. Pode ser o apelido.</p>
    <div class="ds-am-campo"><label for="am-nome">Seu nome</label><input id="am-nome" type="text" autocomplete="nickname" maxlength="40"><small>Os outros membros veem este nome.</small></div>
    <div class="ds-am-barra"><button type="button" class="ds-am-btn">Continuar para a senha</button></div>
  </main>`,
  play: ({ canvasElement }) => anexarRelatorioAlvos(canvasElement),
};

/** Passo 2: senha local, com "Mostrar" e a verdade sobre recuperação dita antes, não depois. */
export const ContaPasso2 = {
  globals: CELULAR,
  render: () => `<main class="ds-am-tela">
    ${topo("Voltar", "Associação Vila Nova")}
    <p class="ds-am-passos">Passo 2 de 2</p>
    <div class="ds-am-passos-trilho" aria-hidden="true"><i data-feito></i><i data-feito></i></div>
    <h1 class="ds-am-h1">Crie uma senha</h1>
    <p class="ds-am-sub">Ela fica só neste aparelho. Ninguém na Vox consegue redefinir por você.</p>
    <div class="ds-am-campo"><label for="am-senha">Senha</label>
      <div class="ds-am-campo-linha"><input id="am-senha" type="password" autocomplete="new-password" minlength="8"><button type="button" class="ds-am-btn ds-am-btn--discreto" aria-controls="am-senha" aria-pressed="false" data-mostrar>Mostrar</button></div>
      <small>Pelo menos 8 caracteres. Depois do voto, a Vox mostra como proteger a conta.</small></div>
    <div class="ds-am-barra"><button type="button" class="ds-am-btn">Criar conta e votar</button></div>
  </main>`,
  play: ({ canvasElement }) => {
    ligarMostrarSenha(canvasElement);
    return anexarRelatorioAlvos(canvasElement);
  },
};

/** Proteja sua conta: situação em texto, a pessoa de confiança como caminho principal e "Já guardei" só depois de provar 3 palavras. */
export const ProtejaSuaConta = {
  globals: CELULAR,
  render: () => `<main class="ds-am-tela">
    ${topo("Hoje", "Sua conta")}
    <h1 class="ds-am-h1">Proteja sua conta</h1>
    <div class="ds-am-situacao" role="status">${ICONE.aviso}<p><strong>Sem proteção ainda.</strong> Se você perder este celular, não há como recuperar o voto nem o nome.</p></div>
    <div class="ds-am-caminhos">
      <button type="button" class="ds-am-btn">${ICONE.escudo.replace("<svg", '<svg width="20" height="20"')}Guardar com pessoa de confiança</button>
      <button type="button" class="ds-am-btn ds-am-btn--secundario">Anotar as 12 palavras no papel</button>
    </div>
    <h2 class="ds-am-divisor">Anotou as palavras? Confirme.</h2>
    <p class="ds-am-sub">Digite as palavras 3, 7 e 11 da sua lista.</p>
    <div class="ds-am-trinca">
      <div class="ds-am-campo"><label for="am-p3">Palavra 3</label><input id="am-p3" data-palavra autocomplete="off" autocapitalize="none" spellcheck="false"></div>
      <div class="ds-am-campo"><label for="am-p7">Palavra 7</label><input id="am-p7" data-palavra autocomplete="off" autocapitalize="none" spellcheck="false"></div>
      <div class="ds-am-campo"><label for="am-p11">Palavra 11</label><input id="am-p11" data-palavra autocomplete="off" autocapitalize="none" spellcheck="false"></div>
    </div>
    <button type="button" class="ds-am-btn" data-ja-guardei disabled>Já guardei</button>
    <p class="ds-am-ajuda-btn">Preencha as três palavras para ativar o botão.</p>
  </main>`,
  play: ({ canvasElement }) => {
    ligarConferencia(canvasElement);
    return anexarRelatorioAlvos(canvasElement);
  },
};

/** A proposta aberta nos dois temas, lado a lado. */
export const PropostaClaroEEscuro = { render: () => ladoALado("telas-praça-amostra--proposta-aberta") };

/** "Hoje na sua comunidade" nos dois temas, lado a lado. */
export const HojeClaroEEscuro = { render: () => ladoALado("telas-praça-amostra--hoje-na-comunidade") };
